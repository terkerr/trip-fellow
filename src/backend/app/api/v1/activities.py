import uuid
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.api.v1.trips import (
    get_trip_and_membership,
    infer_is_outdoor,
    serialize_activity,
)
from app.core.database import get_db
from app.models.activity import Activity, ActivityComment
from app.models.location import Location
from app.models.trip import Trip
from app.models.user import User
from app.schemas.activity import (
    ActivityCommentCreateRequest,
    ActivityCommentResponse,
    ActivityCreateRequest,
    ActivityReorderRequest,
    ActivityResponse,
    ActivityUpdateRequest,
)
from app.schemas.auth import MessageResponse

router = APIRouter(prefix="/trips/{trip_id}/activities", tags=["Activities"])


def _resolve_activity_date(
    trip: Trip,
    *,
    activity_date: date | None,
    day_index: int | None,
) -> date:
    """Resolve and validate an activity date within the trip's [start_date, end_date]."""
    if activity_date is not None:
        resolved = activity_date
    elif day_index is not None:
        resolved = trip.start_date + timedelta(days=day_index)
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Either activity_date or day_index must be specified.",
        )

    if resolved < trip.start_date or resolved > trip.end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Activity date {resolved} must fall between {trip.start_date} and {trip.end_date}.",
        )
    return resolved


def _get_activity_or_404(
    db: Session,
    trip_uuid: uuid.UUID,
    activity_id: uuid.UUID,
) -> Activity:
    stmt = (
        select(Activity)
        .where(Activity.activity_id == activity_id, Activity.trip_id == trip_uuid)
        .options(
            selectinload(Activity.location),
            selectinload(Activity.comments).selectinload(ActivityComment.user),
        )
    )
    activity = db.scalar(stmt)
    if not activity:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Activity not found in this trip.",
        )
    return activity


@router.get("", response_model=list[ActivityResponse])
def list_activities(
    trip_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ActivityResponse]:
    """List all scheduled activities for a trip, ordered by day and sequence."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, load_details=True)
    ordered = sorted(
        trip.activities,
        key=lambda a: (a.activity_date, a.order_index, a.start_time, a.created_at),
    )
    return [serialize_activity(a, trip.start_date) for a in ordered]


@router.post("", response_model=ActivityResponse, status_code=status.HTTP_201_CREATED)
def create_activity(
    trip_id: str,
    payload: ActivityCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ActivityResponse:
    """Create a new scheduled activity on a trip day (Trip Leader only)."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, require_leader=True)

    resolved_date = _resolve_activity_date(
        trip, activity_date=payload.activity_date, day_index=payload.day_index
    )

    location: Location | None = None
    if payload.location_id is not None:
        location = db.get(Location, payload.location_id)
        if not location:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected catalog location not found.",
            )

    order_index = payload.order_index
    if order_index is None:
        max_order = db.scalar(
            select(func.max(Activity.order_index)).where(
                Activity.trip_id == trip.trip_id,
                Activity.activity_date == resolved_date,
            )
        )
        order_index = 0 if max_order is None else max_order + 1

    category = payload.category or (location.label if location else "địa điểm tham quan")
    title = payload.title or (location.name if location else "Planned Activity")
    location_name = payload.location_name or (location.name if location else None)
    description = (
        payload.description
        if payload.description is not None
        else (location.description if location else None)
    )
    is_outdoor = (
        payload.is_outdoor
        if payload.is_outdoor is not None
        else infer_is_outdoor(category)
    )

    activity = Activity(
        trip_id=trip.trip_id,
        location_id=location.location_id if location else None,
        title=title,
        description=description,
        category=category,
        location_name=location_name,
        activity_date=resolved_date,
        start_time=payload.start_time,
        end_time=payload.end_time,
        order_index=order_index,
        estimated_cost=payload.estimated_cost,
        is_outdoor=is_outdoor,
    )
    db.add(activity)
    trip.version += 1
    db.commit()

    created = _get_activity_or_404(db, trip.trip_id, activity.activity_id)
    return serialize_activity(created, trip.start_date)


@router.post("/reorder", response_model=list[ActivityResponse])
def reorder_activities(
    trip_id: str,
    payload: ActivityReorderRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ActivityResponse]:
    """Reorder or move activities across days atomically (Trip Leader only)."""
    trip, _ = get_trip_and_membership(
        db, trip_id, current_user, require_leader=True, load_details=True
    )

    activities_by_id = {a.activity_id: a for a in trip.activities}
    for item in payload.items:
        activity = activities_by_id.get(item.activity_id)
        if not activity:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Activity {item.activity_id} not found in this trip.",
            )
        target_date = _resolve_activity_date(
            trip, activity_date=item.activity_date, day_index=item.day_index
        )
        activity.activity_date = target_date
        activity.order_index = item.order_index
        activity.version += 1

    trip.version += 1
    db.commit()

    refreshed, _ = get_trip_and_membership(db, trip_id, current_user, load_details=True)
    ordered = sorted(
        refreshed.activities,
        key=lambda a: (a.activity_date, a.order_index, a.start_time, a.created_at),
    )
    return [serialize_activity(a, refreshed.start_date) for a in ordered]


@router.patch("/{activity_id}", response_model=ActivityResponse)
def update_activity(
    trip_id: str,
    activity_id: uuid.UUID,
    payload: ActivityUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ActivityResponse:
    """Update an existing scheduled activity (Trip Leader only)."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, require_leader=True)
    activity = _get_activity_or_404(db, trip.trip_id, activity_id)

    if payload.version is not None and payload.version != activity.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This activity was updated by someone else. Refresh and try again.",
        )

    if payload.activity_date is not None or payload.day_index is not None:
        activity.activity_date = _resolve_activity_date(
            trip, activity_date=payload.activity_date, day_index=payload.day_index
        )

    new_start = payload.start_time if payload.start_time is not None else activity.start_time
    new_end = payload.end_time if "end_time" in payload.model_fields_set else activity.end_time
    if new_end is not None and new_end < new_start:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="end_time must be equal to or after start_time.",
        )
    activity.start_time = new_start
    if "end_time" in payload.model_fields_set:
        activity.end_time = payload.end_time

    if payload.clear_location:
        activity.location_id = None
    elif payload.location_id is not None:
        location = db.get(Location, payload.location_id)
        if not location:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected catalog location not found.",
            )
        activity.location_id = location.location_id
        if payload.location_name is None:
            activity.location_name = location.name

    if payload.title is not None:
        activity.title = payload.title
    if "description" in payload.model_fields_set:
        activity.description = payload.description
    if payload.category is not None:
        activity.category = payload.category
    if "location_name" in payload.model_fields_set and payload.location_name is not None:
        activity.location_name = payload.location_name
    if payload.order_index is not None:
        activity.order_index = payload.order_index
    if payload.estimated_cost is not None:
        activity.estimated_cost = payload.estimated_cost
    if payload.is_outdoor is not None:
        activity.is_outdoor = payload.is_outdoor

    activity.version += 1
    trip.version += 1
    db.commit()

    refreshed = _get_activity_or_404(db, trip.trip_id, activity_id)
    return serialize_activity(refreshed, trip.start_date)


@router.delete("/{activity_id}", response_model=MessageResponse)
def delete_activity(
    trip_id: str,
    activity_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    """Remove an activity from the trip schedule (Trip Leader only)."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, require_leader=True)
    activity = _get_activity_or_404(db, trip.trip_id, activity_id)
    db.delete(activity)
    trip.version += 1
    db.commit()
    return MessageResponse(message="Activity removed from itinerary.")


@router.get("/{activity_id}/comments", response_model=list[ActivityCommentResponse])
def list_activity_comments(
    trip_id: str,
    activity_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ActivityCommentResponse]:
    """List discussion comments for a trip activity."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user)
    activity = _get_activity_or_404(db, trip.trip_id, activity_id)
    return [
        ActivityCommentResponse(
            comment_id=comment.comment_id,
            activity_id=comment.activity_id,
            user_id=comment.user_id,
            author_name=comment.user.full_name,
            author_email=comment.user.email,
            content=comment.content,
            created_at=comment.created_at,
        )
        for comment in activity.comments
    ]


@router.post(
    "/{activity_id}/comments",
    response_model=ActivityCommentResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_activity_comment(
    trip_id: str,
    activity_id: uuid.UUID,
    payload: ActivityCommentCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ActivityCommentResponse:
    """Post a discussion comment on a scheduled activity."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user)
    activity = _get_activity_or_404(db, trip.trip_id, activity_id)

    comment = ActivityComment(
        activity_id=activity.activity_id,
        user_id=current_user.user_id,
        content=payload.content,
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)

    return ActivityCommentResponse(
        comment_id=comment.comment_id,
        activity_id=comment.activity_id,
        user_id=comment.user_id,
        author_name=current_user.full_name,
        author_email=current_user.email,
        content=comment.content,
        created_at=comment.created_at,
    )
