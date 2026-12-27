from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.trips import get_trip_and_membership, serialize_trip_detail
from app.core.config import GEMINI_NOT_CONFIGURED_MESSAGE, settings
from app.core.database import get_db
from app.core.seed import resolve_city_meta
from app.models.activity import Activity
from app.models.location import Location
from app.models.trip import Trip, TripMember, generate_trip_code
from app.models.user import User
from app.schemas.ai import (
    AiCityOption,
    AiStatusResponse,
    AnalyzeTripRequest,
    AnalyzeTripResponse,
    ConfirmAiTripRequest,
    GenerateItineraryRequest,
    GenerateItineraryResponse,
)
from app.schemas.trip import TripDetailResponse
from app.services.gemini_client import GeminiError
from app.services.itinerary_generator import generate_itinerary_preview
from app.services.location_filter import (
    CITY_DATA_FILES,
    LocationDataNotFoundError,
    filter_locations,
    load_city_locations,
    resolve_city_option,
)
from app.services.notifications.dispatcher import (
    build_session_factory,
    dispatch_trip_event,
)
from app.services.notifications.types import (
    NotificationCategory,
    NotificationEvent,
    NotificationEventType,
)
from app.services.trip_analyzer import analyze_trip_requirements

router = APIRouter(prefix="/ai", tags=["AI Trip Analysis"])


@router.get("/status", response_model=AiStatusResponse)
def get_ai_status() -> AiStatusResponse:
    """Return whether Gemini API is configured without exposing the API key."""
    configured = settings.gemini_enabled
    return AiStatusResponse(
        configured=configured,
        model=settings.GEMINI_MODEL,
        message=None if configured else GEMINI_NOT_CONFIGURED_MESSAGE,
    )


@router.get("/cities", response_model=list[AiCityOption])
def list_ai_cities() -> list[AiCityOption]:
    """Return cities that have local JSON data files for AI filtering."""
    return CITY_DATA_FILES


@router.post("/analyze-trip", response_model=AnalyzeTripResponse)
def analyze_trip(
    payload: AnalyzeTripRequest,
    current_user: User = Depends(get_current_user),  # noqa: ARG001
) -> AnalyzeTripResponse:
    """Parse natural-language trip requirements with Gemini and score city places in Python."""
    try:
        parsed = analyze_trip_requirements(payload)
    except GeminiError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.message,
        ) from exc

    target_city = payload.city or parsed.trip_info.city
    try:
        city_option = resolve_city_option(target_city)
        raw_locations = load_city_locations(city_option)
    except LocationDataNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc

    matched_locations, unmet_hard_constraints = filter_locations(raw_locations, parsed)

    return AnalyzeTripResponse(
        parsed=parsed,
        city=city_option.city,
        data_file=city_option.data_file,
        total_available=len(raw_locations),
        total_matched=len(matched_locations),
        unmet_hard_constraints=unmet_hard_constraints,
        locations=matched_locations,
    )


@router.post("/generate-itinerary", response_model=GenerateItineraryResponse)
def generate_itinerary(
    payload: GenerateItineraryRequest,
    current_user: User = Depends(get_current_user),  # noqa: ARG001
) -> GenerateItineraryResponse:
    """Generate a full AI itinerary preview WITHOUT saving anything to the database."""
    try:
        return generate_itinerary_preview(payload)
    except GeminiError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.message,
        ) from exc
    except LocationDataNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc


@router.post(
    "/confirm-trip",
    response_model=TripDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
def confirm_ai_trip(
    payload: ConfirmAiTripRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Persist a user-confirmed AI itinerary as a real Trip + Activity records in PostgreSQL."""
    try:
        city_option = resolve_city_option(payload.destination)
        raw_locations = load_city_locations(city_option)
    except LocationDataNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    valid_by_id = {
        str(loc.get("id")): loc for loc in raw_locations if loc.get("id")
    }

    # Pre-load seeded DB locations for this city to link location_id foreign keys when available
    db_locations = db.scalars(
        select(Location).where(Location.city_slug == city_option.city_slug)
    ).all()
    db_loc_by_name = {loc.name.strip().lower(): loc for loc in db_locations}

    city_meta = resolve_city_meta(city_option.city)
    destination_slug = city_meta["city_slug"] if city_meta else city_option.city_slug
    cover_image = city_meta["cover_image"] if city_meta else "/images/default-trip.svg"

    start_date = payload.start_date or date.today()
    end_date = start_date + timedelta(days=max(payload.duration_days - 1, 0))

    trip_code = generate_trip_code()
    while db.scalar(select(Trip.trip_id).where(Trip.trip_code == trip_code)) is not None:
        trip_code = generate_trip_code()

    trip = Trip(
        trip_code=trip_code,
        created_by=current_user.user_id,
        title=payload.title.strip(),
        destination=city_option.city,
        destination_slug=destination_slug,
        description=payload.description,
        start_date=start_date,
        end_date=end_date,
        total_budget=Decimal(str(payload.total_budget or 0)),
        base_currency=payload.base_currency.strip().upper(),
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

    inserted_activity_count = 0
    for day in payload.days:
        day_index = min(max(day.day_index, 0), max(payload.duration_days - 1, 0))
        activity_date = start_date + timedelta(days=day_index)

        for order_idx, item in enumerate(day.activities):
            if item.is_generic or item.location_id.startswith("__generic_"):
                db.add(
                    Activity(
                        trip_id=trip.trip_id,
                        location_id=None,
                        title=item.name,
                        description=item.description or item.reason,
                        category="dining",
                        location_name=city_option.city,
                        activity_date=activity_date,
                        start_time=item.start_time,
                        end_time=item.end_time,
                        order_index=order_idx,
                        estimated_cost=Decimal("0.00"),
                        is_outdoor=False,
                    )
                )
                inserted_activity_count += 1
                continue

            place = valid_by_id.get(item.location_id)
            if not place:
                # Reject invalid location IDs that do not exist in the city JSON
                continue

            place_name = str(place.get("name") or item.name)
            db_loc = db_loc_by_name.get(place_name.strip().lower())

            description_parts = []
            if item.reason:
                description_parts.append(item.reason)
            if place.get("description"):
                description_parts.append(str(place["description"]))

            io_val = str(place.get("indoor_outdoor") or "").lower()
            is_outdoor = io_val in ("outdoor", "mixed")
            avg_spend = place.get("average_spending")
            est_cost = Decimal(str(avg_spend)) if isinstance(avg_spend, (int, float)) else Decimal("0.00")

            db.add(
                Activity(
                    trip_id=trip.trip_id,
                    location_id=db_loc.location_id if db_loc else None,
                    title=place_name,
                    description="\n".join(description_parts) or None,
                    category=str(place.get("label") or place.get("category") or "địa điểm tham quan"),
                    location_name=str(place.get("address") or place_name),
                    activity_date=activity_date,
                    start_time=item.start_time,
                    end_time=item.end_time,
                    order_index=order_idx,
                    estimated_cost=est_cost,
                    is_outdoor=is_outdoor,
                )
            )
            inserted_activity_count += 1

    db.commit()
    trip_loaded, membership = get_trip_and_membership(
        db,
        trip.trip_id,
        current_user,
        load_details=True,
    )
    day_count = (trip_loaded.end_date - trip_loaded.start_date).days + 1
    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip_loaded.trip_id,
            trip_title=trip_loaded.title,
            category=NotificationCategory.SCHEDULE,
            event_type=NotificationEventType.AI_ITINERARY_IMPORTED,
            title="AI Itinerary Imported",
            message=(
                f"{current_user.full_name} imported {inserted_activity_count} "
                f"activities across {day_count} days for {trip_loaded.destination}."
            ),
            actor_id=current_user.user_id,
            metadata={
                "activity_count": inserted_activity_count,
                "day_count": day_count,
                "discord_fields": [
                    {
                        "name": "Destination",
                        "value": trip_loaded.destination,
                        "inline": True,
                    },
                    {
                        "name": "Dates",
                        "value": f"{trip_loaded.start_date} to {trip_loaded.end_date}",
                        "inline": True,
                    },
                    {
                        "name": "Activities",
                        "value": str(inserted_activity_count),
                        "inline": True,
                    },
                ],
            },
        ),
        webhook_url=trip_loaded.discord_webhook_url,
        category_enabled=True,
        member_user_ids=[m.user_id for m in trip_loaded.members],
        session_factory=build_session_factory(db),
    )
    return serialize_trip_detail(trip_loaded, membership.role)
