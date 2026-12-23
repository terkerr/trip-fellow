"""Smart Planner extension endpoints: Weather Alerts (UC 2.13) and AI Itinerary (UC 2.15 & 2.16).

Note: Route Metrics & Mapping (UC 2.12 — GET /api/v1/trips/{trip_id}/routes) is reserved
for Diệp Minh Khánh Tuân. See docs/agents/TEAM_HANDOFF.md (Workstream C).
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Literal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.trips import get_trip_and_membership, serialize_trip_detail
from app.core.database import get_db
from app.models.activity import Activity
from app.models.location import Location
from app.models.planner import WeatherAlert
from app.models.user import User
from app.schemas.planner import (
    AiGenerateRequest,
    AiGenerateResponse,
    AiImportRequest,
    TripWeatherResponse,
    WeatherAlertItem,
)
from app.schemas.trip import TripDetailResponse
from app.services.ai_planner import generate_ai_itinerary
from app.services.weather import get_trip_weather_and_alerts

router = APIRouter(prefix="/trips/{trip_id}", tags=["Smart Planner Extensions"])


@router.get("/weather", response_model=TripWeatherResponse)
def get_trip_weather(
    trip_id: str,
    simulate: Literal["storm", "rain", "clear"] | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripWeatherResponse:
    """Retrieve daily weather forecasts and flag outdoor activity risk alerts (UC 2.13)."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, load_details=True)
    return get_trip_weather_and_alerts(
        db,
        trip,
        current_user,
        force_condition=simulate,
    )


@router.patch("/weather/{alert_id}/dismiss", response_model=WeatherAlertItem)
def dismiss_weather_alert(
    trip_id: str,
    alert_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> WeatherAlertItem:
    """Acknowledge and dismiss a persisted weather alert for a trip (UC 2.13)."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, load_details=True)
    alert = db.scalar(
        select(WeatherAlert).where(
            WeatherAlert.alert_id == alert_id,
            WeatherAlert.trip_id == trip.trip_id,
        )
    )
    if not alert:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Weather alert not found for this trip.",
        )
    alert.dismissed = True
    db.commit()
    db.refresh(alert)

    activity_titles = {a.activity_id: a.title for a in trip.activities}
    return WeatherAlertItem(
        alert_id=alert.alert_id,
        trip_id=alert.trip_id,
        activity_id=alert.activity_id,
        activity_title=activity_titles.get(alert.activity_id) if alert.activity_id else None,
        alert_date=alert.alert_date,
        condition=alert.condition,
        severity=alert.severity,
        temperature_c=alert.temperature_c,
        precipitation_prob=alert.precipitation_prob,
        message=alert.message,
        dismissed=alert.dismissed,
        fetched_at=alert.fetched_at,
    )


@router.post("/ai-generate", response_model=AiGenerateResponse)
def ai_generate_trip_itinerary(
    trip_id: str,
    payload: AiGenerateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AiGenerateResponse:
    """Generate a structured multi-day AI itinerary draft for preview (UC 2.15)."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, require_leader=True)
    return generate_ai_itinerary(db, trip, current_user, payload)


@router.post("/ai-import", response_model=TripDetailResponse)
def ai_import_trip_itinerary(
    trip_id: str,
    payload: AiImportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Import selected AI-generated activities into the trip planner (UC 2.16)."""
    trip, membership = get_trip_and_membership(
        db,
        trip_id,
        current_user,
        require_leader=True,
        load_details=True,
    )
    duration_days = (trip.end_date - trip.start_date).days + 1

    for item in payload.items:
        if item.day_index < 0 or item.day_index >= duration_days:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"AI activity \"{item.title}\" targets Day {item.day_index + 1}, "
                    f"which exceeds this trip's {duration_days}-day range."
                ),
            )
        if item.end_time is not None and item.end_time < item.start_time:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"AI activity \"{item.title}\" has end_time earlier than start_time.",
            )

    if payload.mode == "replace":
        for existing in list(trip.activities):
            db.delete(existing)
        db.flush()

    location_ids = {item.location_id for item in payload.items if item.location_id is not None}
    valid_location_ids: set[uuid.UUID] = set()
    if location_ids:
        found = db.scalars(
            select(Location.location_id).where(Location.location_id.in_(location_ids))
        ).all()
        valid_location_ids = set(found)

    day_orders: dict[date, int] = {}
    if payload.mode == "append":
        for existing in trip.activities:
            day_orders[existing.activity_date] = max(
                day_orders.get(existing.activity_date, 0),
                existing.order_index + 1,
            )

    for item in payload.items:
        target_date = trip.start_date + timedelta(days=item.day_index)
        order_idx = day_orders.get(target_date, 0)
        day_orders[target_date] = order_idx + 1
        loc_id = item.location_id if item.location_id in valid_location_ids else None
        db.add(
            Activity(
                trip_id=trip.trip_id,
                location_id=loc_id,
                title=item.title,
                description=item.description,
                category=item.category,
                location_name=item.location_name,
                activity_date=target_date,
                start_time=item.start_time,
                end_time=item.end_time,
                order_index=order_idx,
                estimated_cost=item.estimated_cost,
                is_outdoor=item.is_outdoor,
            )
        )

    trip.version += 1
    db.commit()

    refreshed, _ = get_trip_and_membership(db, trip.trip_id, current_user, load_details=True)
    return serialize_trip_detail(refreshed, membership.role)
