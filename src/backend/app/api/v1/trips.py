import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.seed import resolve_city_meta, strip_accents
from app.models.activity import Activity
from app.models.location import Location
from app.models.trip import Trip, TripMember, generate_trip_code
from app.models.user import User
from app.schemas.activity import ActivityResponse
from app.schemas.auth import MessageResponse
from app.schemas.location import LocationResponse
from app.schemas.trip import (
    TripCreateRequest,
    TripDetailResponse,
    TripImportRequest,
    TripMemberResponse,
    TripSummaryResponse,
    TripUpdateRequest,
)

router = APIRouter(prefix="/trips", tags=["Trips"])

_OUTDOOR_LABELS = {
    "địa điểm tham quan",
    "công viên giải trí",
    "khu nghỉ dưỡng",
    "outdoors",
}


def infer_is_outdoor(category: str | None) -> bool:
    """Determine a sensible outdoor default from a place label or category."""
    if not category:
        return False
    return category.strip().lower() in _OUTDOOR_LABELS


def get_trip_and_membership(
    db: Session,
    trip_ref: uuid.UUID | str,
    user: User,
    *,
    require_leader: bool = False,
    load_details: bool = False,
) -> tuple[Trip, TripMember]:
    """Load a trip by UUID or numeric trip_code and verify user membership."""
    parsed_uuid: uuid.UUID | None = None
    if isinstance(trip_ref, uuid.UUID):
        parsed_uuid = trip_ref
    else:
        try:
            parsed_uuid = uuid.UUID(str(trip_ref))
        except ValueError:
            parsed_uuid = None

    if parsed_uuid is not None:
        stmt = select(Trip).where(Trip.trip_id == parsed_uuid)
    else:
        stmt = select(Trip).where(Trip.trip_code == str(trip_ref).strip())
    if load_details:
        stmt = stmt.options(
            selectinload(Trip.members).selectinload(TripMember.user),
            selectinload(Trip.activities).selectinload(Activity.location),
            selectinload(Trip.activities).selectinload(Activity.comments),
        )
    else:
        stmt = stmt.options(
            selectinload(Trip.members),
            selectinload(Trip.activities),
        )

    trip = db.scalar(stmt)
    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip workspace not found.",
        )

    membership = next(
        (member for member in trip.members if member.user_id == user.user_id),
        None,
    )
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this trip workspace.",
        )
    if require_leader and membership.role != "leader":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the Trip Leader can modify this trip itinerary.",
        )
    return trip, membership


def serialize_activity(activity: Activity, trip_start_date: date) -> ActivityResponse:
    """Convert an Activity ORM instance into an ActivityResponse schema."""
    return ActivityResponse(
        activity_id=activity.activity_id,
        trip_id=activity.trip_id,
        location_id=activity.location_id,
        title=activity.title,
        description=activity.description,
        category=activity.category,
        location_name=activity.location_name,
        activity_date=activity.activity_date,
        day_index=(activity.activity_date - trip_start_date).days,
        start_time=activity.start_time,
        end_time=activity.end_time,
        order_index=activity.order_index,
        estimated_cost=activity.estimated_cost,
        is_outdoor=activity.is_outdoor,
        transit_distance_km=activity.transit_distance_km,
        transit_duration_mins=activity.transit_duration_mins,
        version=activity.version,
        created_at=activity.created_at,
        updated_at=activity.updated_at,
        comments_count=len(activity.comments) if activity.comments is not None else 0,
        location=LocationResponse.model_validate(activity.location)
        if activity.location
        else None,
    )


def serialize_trip_summary(trip: Trip, role: str) -> TripSummaryResponse:
    """Convert a Trip ORM instance into a TripSummaryResponse schema."""
    duration_days = (trip.end_date - trip.start_date).days + 1
    trip_status = "Past" if trip.end_date < date.today() else "Upcoming"
    estimated_total = sum(
        (a.estimated_cost for a in trip.activities),
        Decimal("0.00"),
    )
    return TripSummaryResponse(
        trip_id=trip.trip_id,
        trip_code=trip.trip_code,
        created_by=trip.created_by,
        title=trip.title,
        destination=trip.destination,
        destination_slug=trip.destination_slug,
        description=trip.description,
        start_date=trip.start_date,
        end_date=trip.end_date,
        duration_days=duration_days,
        total_budget=trip.total_budget,
        base_currency=trip.base_currency,
        travel_style=trip.travel_style,
        cover_image=trip.cover_image,
        invite_token=trip.invite_token,
        is_public=trip.is_public,
        version=trip.version,
        created_at=trip.created_at,
        updated_at=trip.updated_at,
        status=trip_status,
        role=role,
        member_count=len(trip.members),
        activity_count=len(trip.activities),
        estimated_activities_cost=estimated_total,
    )


def serialize_trip_detail(trip: Trip, role: str) -> TripDetailResponse:
    """Convert a Trip ORM instance into a full TripDetailResponse."""
    summary = serialize_trip_summary(trip, role)
    members = [
        TripMemberResponse(
            user_id=member.user.user_id,
            full_name=member.user.full_name,
            email=member.user.email,
            avatar_url=member.user.avatar_url,
            role=member.role,
            joined_at=member.joined_at,
        )
        for member in sorted(trip.members, key=lambda m: (m.role != "leader", m.joined_at))
    ]
    sorted_activities = sorted(
        trip.activities,
        key=lambda a: (a.activity_date, a.order_index, a.start_time, a.created_at),
    )
    activities = [serialize_activity(a, trip.start_date) for a in sorted_activities]
    return TripDetailResponse(
        **summary.model_dump(),
        members=members,
        activities=activities,
    )


@router.get("", response_model=list[TripSummaryResponse])
def list_trips(
    status_filter: str = Query(default="all", alias="status"),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[TripSummaryResponse]:
    """List trips accessible to the authenticated user, sorted by nearest departure."""
    stmt = (
        select(Trip)
        .join(TripMember, TripMember.trip_id == Trip.trip_id)
        .where(TripMember.user_id == current_user.user_id)
        .options(selectinload(Trip.members), selectinload(Trip.activities))
        .order_by(Trip.start_date.asc(), Trip.created_at.desc())
    )
    trips = list(db.scalars(stmt).all())

    results: list[TripSummaryResponse] = []
    normalized_filter = status_filter.strip().lower()
    needle = strip_accents(q).lower().strip() if q and q.strip() else ""

    for trip in trips:
        membership = next(
            (m for m in trip.members if m.user_id == current_user.user_id),
            None,
        )
        role = membership.role if membership else "member"
        summary = serialize_trip_summary(trip, role)
        if normalized_filter in {"upcoming", "past"} and summary.status.lower() != normalized_filter:
            continue
        if needle:
            haystack = strip_accents(f"{trip.title} {trip.destination}").lower()
            if needle not in haystack:
                continue
        results.append(summary)

    return results


@router.post("", response_model=TripDetailResponse, status_code=status.HTTP_201_CREATED)
def create_trip(
    payload: TripCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Create a new trip workspace with optional initial activities from the location catalog."""
    city_meta = resolve_city_meta(payload.destination)
    destination_slug = city_meta["city_slug"] if city_meta else None
    cover_image = city_meta["cover_image"] if city_meta else "/images/default-trip.svg"

    location_ids = {
        item.location_id for item in payload.initial_activities if item.location_id is not None
    }
    locations_by_id: dict[uuid.UUID, Location] = {}
    if location_ids:
        found_locations = db.scalars(
            select(Location).where(Location.location_id.in_(location_ids))
        ).all()
        locations_by_id = {loc.location_id: loc for loc in found_locations}
        missing = location_ids - set(locations_by_id.keys())
        if missing:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more selected catalog locations were not found.",
            )

    trip_code = generate_trip_code()
    while db.scalar(select(Trip.trip_id).where(Trip.trip_code == trip_code)) is not None:
        trip_code = generate_trip_code()

    trip = Trip(
        trip_code=trip_code,
        created_by=current_user.user_id,
        title=payload.title,
        destination=payload.destination,
        destination_slug=destination_slug,
        description=payload.description,
        start_date=payload.start_date,
        end_date=payload.end_date,
        total_budget=payload.total_budget,
        base_currency=payload.base_currency,
        travel_style=payload.travel_style,
        cover_image=cover_image,
    )
    db.add(trip)
    db.flush()

    db.add(
        TripMember(
            trip_id=trip.trip_id,
            user_id=current_user.user_id,
            role="leader",
        )
    )

    day_counters: dict[int, int] = {}
    for item in payload.initial_activities:
        loc = locations_by_id.get(item.location_id) if item.location_id else None
        order_idx = item.order_index
        if order_idx is None:
            order_idx = day_counters.get(item.day_index, 0)
            day_counters[item.day_index] = order_idx + 1

        category = item.category or (loc.label if loc else "địa điểm tham quan")
        title = item.title or (loc.name if loc else "Planned Activity")
        location_name = item.location_name or (loc.name if loc else None)
        description = item.description if item.description is not None else (loc.description if loc else None)
        is_outdoor = (
            item.is_outdoor
            if item.is_outdoor is not None
            else infer_is_outdoor(category)
        )

        db.add(
            Activity(
                trip_id=trip.trip_id,
                location_id=loc.location_id if loc else None,
                title=title,
                description=description,
                category=category,
                location_name=location_name,
                activity_date=payload.start_date + timedelta(days=item.day_index),
                start_time=item.start_time,
                end_time=item.end_time,
                order_index=order_idx,
                estimated_cost=item.estimated_cost,
                is_outdoor=is_outdoor,
            )
        )

    db.commit()

    created_trip, membership = get_trip_and_membership(
        db, trip.trip_id, current_user, load_details=True
    )
    return serialize_trip_detail(created_trip, membership.role)


@router.get("/{trip_id}", response_model=TripDetailResponse)
def get_trip(
    trip_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Return full trip details, collaborators, and ordered itinerary activities."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, load_details=True
    )
    return serialize_trip_detail(trip, membership.role)


@router.patch("/{trip_id}", response_model=TripDetailResponse)
def update_trip(
    trip_id: str,
    payload: TripUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Update trip details or schedule date range (Trip Leader only)."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, require_leader=True, load_details=True
    )

    if payload.version is not None and payload.version != trip.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Trip was modified by another collaborator. Refresh and retry.",
        )

    new_start = payload.start_date or trip.start_date
    new_end = payload.end_date or trip.end_date
    if new_end < new_start:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="end_date must be on or after start_date.",
        )
    if (new_end - new_start).days + 1 > 30:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Trip duration cannot exceed 30 days.",
        )

    # If start_date shifts while duration stays >= existing activities or user changes range:
    out_of_range = [
        a for a in trip.activities if a.activity_date < new_start or a.activity_date > new_end
    ]
    if out_of_range:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f"{len(out_of_range)} scheduled activities fall outside {new_start} to {new_end}. "
                "Move or remove those activities before shortening the trip dates."
            ),
        )

    if payload.title is not None:
        trip.title = payload.title
    if payload.destination is not None:
        trip.destination = payload.destination
        city_meta = resolve_city_meta(payload.destination)
        trip.destination_slug = city_meta["city_slug"] if city_meta else None
        trip.cover_image = (
            city_meta["cover_image"] if city_meta else "/images/default-trip.svg"
        )
    if "description" in payload.model_fields_set:
        trip.description = payload.description
    if payload.start_date is not None:
        trip.start_date = payload.start_date
    if payload.end_date is not None:
        trip.end_date = payload.end_date
    if payload.total_budget is not None:
        trip.total_budget = payload.total_budget
    if payload.base_currency is not None:
        trip.base_currency = payload.base_currency
    if "travel_style" in payload.model_fields_set:
        trip.travel_style = payload.travel_style

    trip.version += 1
    db.commit()

    refreshed, _ = get_trip_and_membership(db, trip_id, current_user, load_details=True)
    return serialize_trip_detail(refreshed, membership.role)


@router.delete("/{trip_id}", response_model=MessageResponse)
def delete_trip(
    trip_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    """Permanently delete a trip workspace and its activities (Trip Leader only)."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, require_leader=True)
    db.delete(trip)
    db.commit()
    return MessageResponse(message="Trip deleted successfully.")


@router.get("/{trip_id}/export")
def export_trip_json(
    trip_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Export a trip and its daily itinerary in Trip Fellow JSON format (UC 2.19)."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, load_details=True
    )
    detail = serialize_trip_detail(trip, membership.role)
    return {
        "version": 1,
        "trip": {
            "title": detail.title,
            "destination": detail.destination,
            "start_date": detail.start_date.isoformat(),
            "end_date": detail.end_date.isoformat(),
            "total_budget": float(detail.total_budget),
            "base_currency": detail.base_currency,
            "travel_style": detail.travel_style,
        },
        "activities": [
            {
                "day_index": activity.day_index,
                "activity_date": activity.activity_date.isoformat(),
                "start_time": activity.start_time,
                "end_time": activity.end_time,
                "title": activity.title,
                "location_id": str(activity.location_id) if activity.location_id else None,
                "location_name": activity.location_name,
                "category": activity.category,
                "estimated_cost": float(activity.estimated_cost),
                "description": activity.description,
                "is_outdoor": activity.is_outdoor,
            }
            for activity in detail.activities
        ],
    }


@router.post("/{trip_id}/import", response_model=TripDetailResponse)
def import_trip_json(
    trip_id: str,
    payload: TripImportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Import activities from a Trip Fellow JSON export into an existing trip (UC 2.20)."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, require_leader=True, load_details=True
    )

    duration_days = (trip.end_date - trip.start_date).days + 1

    if payload.replace_existing:
        for existing in list(trip.activities):
            db.delete(existing)
        db.flush()

    location_ids = {
        item.location_id for item in payload.activities if item.location_id is not None
    }
    valid_location_ids: set[uuid.UUID] = set()
    if location_ids:
        found = db.scalars(
            select(Location.location_id).where(Location.location_id.in_(location_ids))
        ).all()
        valid_location_ids = set(found)

    day_orders: dict[date, int] = {}
    if not payload.replace_existing:
        for existing in trip.activities:
            day_orders[existing.activity_date] = max(
                day_orders.get(existing.activity_date, -1) + 1,
                existing.order_index + 1,
            )

    for item in payload.activities:
        if item.day_index is not None:
            if item.day_index >= duration_days:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Imported activity day_index {item.day_index} exceeds trip duration ({duration_days} days).",
                )
            target_date = trip.start_date + timedelta(days=item.day_index)
        else:
            assert item.activity_date is not None
            if item.activity_date < trip.start_date or item.activity_date > trip.end_date:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Imported activity date {item.activity_date} falls outside trip dates.",
                )
            target_date = item.activity_date

        order_index = day_orders.get(target_date, 0)
        day_orders[target_date] = order_index + 1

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
                order_index=order_index,
                estimated_cost=item.estimated_cost,
                is_outdoor=item.is_outdoor,
            )
        )

    trip.version += 1
    db.commit()

    refreshed, _ = get_trip_and_membership(db, trip_id, current_user, load_details=True)
    return serialize_trip_detail(refreshed, membership.role)
