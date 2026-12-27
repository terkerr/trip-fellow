import secrets
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.seed import resolve_city_meta, strip_accents
from app.models.activity import Activity
from app.models.expense import Expense
from app.models.location import Location
from app.models.trip import Trip, TripInvitation, TripMember, generate_trip_code
from app.models.user import User
from app.services.notifications.dispatcher import (
    build_session_factory,
    dispatch_trip_event,
    is_category_enabled,
)
from app.services.notifications.types import (
    NotificationCategory,
    NotificationEvent,
    NotificationEventType,
)
from app.schemas.activity import ActivityResponse
from app.schemas.auth import MessageResponse
from app.schemas.location import LocationResponse
from app.schemas.trip import (
    MyPendingInvitationResponse,
    TripCreateRequest,
    TripDetailResponse,
    TripEmailInviteRequest,
    TripImportRequest,
    TripInvitationResponse,
    TripInvitePreviewResponse,
    TripLeaveRequest,
    TripMemberResponse,
    TripMemberRoleUpdateRequest,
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
            selectinload(Trip.invitations),
            selectinload(Trip.activities).selectinload(Activity.location),
            selectinload(Trip.activities).selectinload(Activity.comments),
            selectinload(Trip.expenses).selectinload(Expense.splits),
        )
    else:
        stmt = stmt.options(
            selectinload(Trip.members),
            selectinload(Trip.activities),
            selectinload(Trip.expenses).selectinload(Expense.splits),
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


def _compute_expense_totals(
    trip: Trip,
    current_user_id: uuid.UUID | None,
) -> tuple[Decimal, Decimal, int]:
    """Compute (my_spent, total_spent, expense_count) for a trip from persisted expenses."""
    expenses = trip.expenses or []
    total_spent = sum((Decimal(e.amount) for e in expenses), Decimal("0.00"))
    my_spent = Decimal("0.00")
    if current_user_id is not None:
        for expense in expenses:
            for split in expense.splits or []:
                if split.user_id == current_user_id:
                    my_spent += Decimal(split.share_amount)
    return my_spent, total_spent, len(expenses)


def serialize_trip_summary(
    trip: Trip,
    role: str,
    current_user_id: uuid.UUID | None = None,
) -> TripSummaryResponse:
    """Convert a Trip ORM instance into a TripSummaryResponse schema."""
    duration_days = (trip.end_date - trip.start_date).days + 1
    trip_status = "Past" if trip.end_date < date.today() else "Upcoming"
    estimated_total = sum(
        (a.estimated_cost for a in trip.activities),
        Decimal("0.00"),
    )
    my_spent, total_spent, expense_count = _compute_expense_totals(trip, current_user_id)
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
        my_spent=my_spent,
        total_spent=total_spent,
        expense_count=expense_count,
    )


def serialize_trip_detail(
    trip: Trip,
    role: str,
    current_user_id: uuid.UUID | None = None,
) -> TripDetailResponse:
    """Convert a Trip ORM instance into a full TripDetailResponse."""
    summary = serialize_trip_summary(trip, role, current_user_id=current_user_id)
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
    pending_invites = [
        TripInvitationResponse.model_validate(inv)
        for inv in (trip.invitations or [])
        if inv.status == "pending"
    ]
    sorted_activities = sorted(
        trip.activities,
        key=lambda a: (a.activity_date, a.order_index, a.start_time, a.created_at),
    )
    activities = [serialize_activity(a, trip.start_date) for a in sorted_activities]
    return TripDetailResponse(
        **summary.model_dump(),
        members=members,
        pending_invitations=pending_invites,
        activities=activities,
    )


def _resolve_authorized_invitation(
    db: Session,
    invite_token: str,
    current_user: User,
) -> tuple[Trip, TripMember | None, TripInvitation | None]:
    """Resolve an invite token and strictly verify the caller's email is invited (or already a member)."""
    cleaned_token = invite_token.strip()
    user_email = current_user.email.strip().lower()

    specific_inv = db.scalar(
        select(TripInvitation).where(TripInvitation.invite_token == cleaned_token)
    )
    if specific_inv is not None:
        trip_stmt = (
            select(Trip)
            .where(Trip.trip_id == specific_inv.trip_id)
            .options(
                selectinload(Trip.members).selectinload(TripMember.user),
                selectinload(Trip.invitations),
            )
        )
        trip = db.scalar(trip_stmt)
    else:
        trip_stmt = (
            select(Trip)
            .where(Trip.invite_token == cleaned_token)
            .options(
                selectinload(Trip.members).selectinload(TripMember.user),
                selectinload(Trip.invitations),
            )
        )
        trip = db.scalar(trip_stmt)

    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation link is invalid or has been revoked.",
        )

    existing_member = next(
        (m for m in trip.members if m.user_id == current_user.user_id),
        None,
    )
    if existing_member is not None:
        return trip, existing_member, None

    # If the token belongs to a specific email invite, reject if another email tries to use it
    if specific_inv is not None and specific_inv.invited_email.lower() != user_email:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Account '{current_user.email}' was not invited with this link. "
                "Sign in with the invited email address or ask the Trip Leader to invite you."
            ),
        )

    matching_inv = next(
        (
            inv
            for inv in trip.invitations
            if inv.invited_email.lower() == user_email and inv.status == "pending"
        ),
        None,
    )
    if matching_inv is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Account '{current_user.email}' has not been invited to this trip. "
                "Ask the Trip Leader to invite your email in Travel Buddies first."
            ),
        )
    return trip, None, matching_inv


@router.get("/my-invitations", response_model=list[MyPendingInvitationResponse])
def list_my_pending_invitations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[MyPendingInvitationResponse]:
    """List pending trip invitations addressed to the authenticated user's email."""
    user_email = current_user.email.strip().lower()
    stmt = (
        select(TripInvitation)
        .where(
            TripInvitation.invited_email == user_email,
            TripInvitation.status == "pending",
        )
        .options(
            selectinload(TripInvitation.trip).selectinload(Trip.members),
            selectinload(TripInvitation.inviter),
        )
        .order_by(TripInvitation.created_at.desc())
    )
    invitations = list(db.scalars(stmt).all())
    results: list[MyPendingInvitationResponse] = []
    for inv in invitations:
        if not inv.trip:
            continue
        if any(m.user_id == current_user.user_id for m in inv.trip.members):
            continue
        results.append(
            MyPendingInvitationResponse(
                invitation_id=inv.invitation_id,
                invite_token=inv.invite_token,
                trip_id=inv.trip.trip_id,
                trip_code=inv.trip.trip_code,
                title=inv.trip.title,
                destination=inv.trip.destination,
                start_date=inv.trip.start_date,
                end_date=inv.trip.end_date,
                duration_days=(inv.trip.end_date - inv.trip.start_date).days + 1,
                inviter_name=inv.inviter.full_name if inv.inviter else "Trip Leader",
                created_at=inv.created_at,
            )
        )
    return results


@router.post(
    "/my-invitations/{invitation_id}/decline",
    response_model=MessageResponse,
)
def decline_my_invitation(
    invitation_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    """Decline and remove a pending trip invitation addressed to the current user."""
    inv = db.get(TripInvitation, invitation_id)
    if not inv or inv.invited_email.lower() != current_user.email.strip().lower():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found.",
        )
    db.delete(inv)
    db.commit()
    return MessageResponse(message="Invitation declined.")


@router.get("/invite/{invite_token}", response_model=TripInvitePreviewResponse)
def preview_trip_invite(
    invite_token: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripInvitePreviewResponse:
    """Preview trip metadata only if the caller's email has been invited (or is already a member)."""
    trip, existing_member, _ = _resolve_authorized_invitation(
        db, invite_token, current_user
    )
    leader_member = next(
        (m for m in trip.members if m.role == "leader"),
        trip.members[0] if trip.members else None,
    )
    leader_name = (
        leader_member.user.full_name
        if leader_member and leader_member.user
        else "Trip Leader"
    )
    return TripInvitePreviewResponse(
        trip_id=trip.trip_id,
        trip_code=trip.trip_code,
        title=trip.title,
        destination=trip.destination,
        start_date=trip.start_date,
        end_date=trip.end_date,
        duration_days=(trip.end_date - trip.start_date).days + 1,
        member_count=len(trip.members),
        leader_name=leader_name,
        already_member=existing_member is not None,
        current_role=existing_member.role if existing_member else None,
    )


@router.post("/join/{invite_token}", response_model=TripDetailResponse)
def join_trip_by_invite(
    invite_token: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Accept a trip invitation link strictly for invited email addresses."""
    trip, existing_member, matching_inv = _resolve_authorized_invitation(
        db, invite_token, current_user
    )
    did_join = existing_member is None
    if did_join:
        assert matching_inv is not None
        matching_inv.status = "accepted"
        matching_inv.accepted_at = datetime.now(UTC)
        db.add(
            TripMember(
                trip_id=trip.trip_id,
                user_id=current_user.user_id,
                role="member",
            )
        )
        trip.version += 1
        db.commit()

    joined_trip, membership = get_trip_and_membership(
        db, trip.trip_id, current_user, load_details=True
    )
    if did_join:
        member_count = len(joined_trip.members)
        background_tasks.add_task(
            dispatch_trip_event,
            NotificationEvent(
                trip_id=joined_trip.trip_id,
                trip_title=joined_trip.title,
                category=NotificationCategory.MEMBERS_TRIP,
                event_type=NotificationEventType.MEMBER_JOINED,
                title="New Member Joined",
                message=f"{current_user.full_name} joined the trip.",
                actor_id=current_user.user_id,
                metadata={
                    "discord_fields": [
                        {
                            "name": "Member",
                            "value": current_user.full_name,
                            "inline": True,
                        },
                        {
                            "name": "Members",
                            "value": str(member_count),
                            "inline": True,
                        },
                    ]
                },
            ),
            webhook_url=joined_trip.discord_webhook_url,
            category_enabled=is_category_enabled(
                joined_trip, NotificationCategory.MEMBERS_TRIP
            ),
            member_user_ids=[m.user_id for m in joined_trip.members],
            session_factory=build_session_factory(db),
        )
    return serialize_trip_detail(
        joined_trip,
        membership.role,
        current_user_id=current_user.user_id,
    )


@router.post(
    "/{trip_id}/invitations",
    response_model=TripDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
def invite_member_by_email(
    trip_id: str,
    payload: TripEmailInviteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Authorize a specific email address to join this trip workspace (Trip Leader only)."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, require_leader=True, load_details=True
    )
    target_email = payload.email.strip().lower()

    if any(
        m.user and m.user.email.strip().lower() == target_email
        for m in trip.members
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{target_email} is already a member of this trip.",
        )

    existing_inv = next(
        (
            inv
            for inv in trip.invitations
            if inv.invited_email.lower() == target_email
        ),
        None,
    )
    new_token = secrets.token_urlsafe(16)
    while (
        db.scalar(
            select(TripInvitation.invitation_id).where(
                TripInvitation.invite_token == new_token
            )
        )
        is not None
    ):
        new_token = secrets.token_urlsafe(16)

    if existing_inv is not None:
        if existing_inv.status == "pending":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"An invitation is already pending for {target_email}.",
            )
        existing_inv.status = "pending"
        existing_inv.invite_token = new_token
        existing_inv.invited_by = current_user.user_id
        existing_inv.accepted_at = None
    else:
        db.add(
            TripInvitation(
                trip_id=trip.trip_id,
                invited_email=target_email,
                invite_token=new_token,
                invited_by=current_user.user_id,
                status="pending",
            )
        )

    trip.version += 1
    db.commit()
    db.expire_all()

    refreshed, _ = get_trip_and_membership(
        db, trip.trip_id, current_user, load_details=True
    )
    return serialize_trip_detail(
        refreshed,
        membership.role,
        current_user_id=current_user.user_id,
    )


@router.delete(
    "/{trip_id}/invitations/{invitation_id}",
    response_model=TripDetailResponse,
)
def revoke_email_invitation(
    trip_id: str,
    invitation_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Cancel a pending email invitation so that email can no longer join (Trip Leader only)."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, require_leader=True, load_details=True
    )
    target_inv = next(
        (inv for inv in trip.invitations if inv.invitation_id == invitation_id),
        None,
    )
    if not target_inv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found in this trip.",
        )
    db.delete(target_inv)
    trip.version += 1
    db.commit()
    db.expire_all()

    refreshed, _ = get_trip_and_membership(
        db, trip.trip_id, current_user, load_details=True
    )
    return serialize_trip_detail(
        refreshed,
        membership.role,
        current_user_id=current_user.user_id,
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
        .options(
            selectinload(Trip.members),
            selectinload(Trip.activities),
            selectinload(Trip.expenses).selectinload(Expense.splits),
        )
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
        summary = serialize_trip_summary(
            trip, role, current_user_id=current_user.user_id
        )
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
    return serialize_trip_detail(
        created_trip,
        membership.role,
        current_user_id=current_user.user_id,
    )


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
    return serialize_trip_detail(
        trip,
        membership.role,
        current_user_id=current_user.user_id,
    )


@router.post("/{trip_id}/invite/regenerate", response_model=TripDetailResponse)
def regenerate_invite_token(
    trip_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Rotate the shareable invitation link so previous links can no longer be used (Trip Leader only)."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, require_leader=True, load_details=True
    )
    new_token = secrets.token_urlsafe(16)
    while db.scalar(select(Trip.trip_id).where(Trip.invite_token == new_token)) is not None:
        new_token = secrets.token_urlsafe(16)
    trip.invite_token = new_token
    trip.version += 1
    db.commit()

    refreshed, _ = get_trip_and_membership(db, trip.trip_id, current_user, load_details=True)
    return serialize_trip_detail(
        refreshed,
        membership.role,
        current_user_id=current_user.user_id,
    )


def _role_display_label(role: str) -> str:
    return "Trip Leader" if role == "leader" else "Member"


def _truncate_preview(text: str | None, limit: int = 80) -> str:
    if not text:
        return "None"
    cleaned = text.strip()
    if not cleaned:
        return "None"
    return cleaned if len(cleaned) <= limit else cleaned[: limit - 1].rstrip() + "…"


@router.patch(
    "/{trip_id}/members/{member_user_id}/role",
    response_model=TripDetailResponse,
)
def update_member_role(
    trip_id: str,
    member_user_id: uuid.UUID,
    payload: TripMemberRoleUpdateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Delegate or revoke Trip Leader editing permissions for a trip collaborator (Trip Leader only)."""
    trip, _ = get_trip_and_membership(
        db, trip_id, current_user, require_leader=True, load_details=True
    )
    target = next(
        (m for m in trip.members if m.user_id == member_user_id),
        None,
    )
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member not found in this trip.",
        )

    if target.role == "leader" and payload.role == "member":
        leader_count = sum(1 for m in trip.members if m.role == "leader")
        if leader_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot demote the sole remaining Trip Leader. Promote another member first.",
            )

    old_role = target.role
    role_changed = old_role != payload.role
    target_name = target.user.full_name if target.user else "A member"
    member_user_ids = [m.user_id for m in trip.members]
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.MEMBERS_TRIP)
    trip_title = trip.title
    trip_uuid = trip.trip_id

    target.role = payload.role
    trip.version += 1
    db.commit()

    if role_changed:
        old_label = _role_display_label(old_role)
        new_label = _role_display_label(payload.role)
        background_tasks.add_task(
            dispatch_trip_event,
            NotificationEvent(
                trip_id=trip_uuid,
                trip_title=trip_title,
                category=NotificationCategory.MEMBERS_TRIP,
                event_type=NotificationEventType.MEMBER_ROLE_UPDATED,
                title="Member Role Updated",
                message=(
                    f"{current_user.full_name} changed {target_name}'s role "
                    f"from {old_label} to {new_label}."
                ),
                actor_id=current_user.user_id,
                metadata={
                    "target_user_id": str(member_user_id),
                    "old_role": old_role,
                    "new_role": payload.role,
                    "discord_fields": [
                        {"name": "Member", "value": target_name, "inline": True},
                        {
                            "name": "Role",
                            "value": f"{old_label} → {new_label}",
                            "inline": True,
                        },
                    ],
                },
            ),
            webhook_url=webhook_url,
            category_enabled=category_enabled,
            member_user_ids=member_user_ids,
            session_factory=build_session_factory(db),
        )

    refreshed, caller_membership = get_trip_and_membership(
        db, trip_uuid, current_user, load_details=True
    )
    return serialize_trip_detail(
        refreshed,
        caller_membership.role,
        current_user_id=current_user.user_id,
    )


@router.delete(
    "/{trip_id}/members/{member_user_id}",
    response_model=TripDetailResponse,
)
def remove_trip_member(
    trip_id: str,
    member_user_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripDetailResponse:
    """Remove a collaborator from a trip workspace (Trip Leader only)."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, require_leader=True, load_details=True
    )
    if member_user_id == current_user.user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Use the leave endpoint to exit a trip yourself.",
        )
    target = next(
        (m for m in trip.members if m.user_id == member_user_id),
        None,
    )
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member not found in this trip.",
        )

    target_name = target.user.full_name if target.user else "A member"
    member_user_ids = [m.user_id for m in trip.members]
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.MEMBERS_TRIP)
    trip_title = trip.title
    trip_uuid = trip.trip_id

    db.delete(target)
    trip.version += 1
    db.commit()

    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip_uuid,
            trip_title=trip_title,
            category=NotificationCategory.MEMBERS_TRIP,
            event_type=NotificationEventType.MEMBER_REMOVED,
            title="Member Removed",
            message=f"{current_user.full_name} removed {target_name} from the trip.",
            actor_id=current_user.user_id,
            metadata={
                "removed_user_id": str(member_user_id),
                "discord_fields": [
                    {"name": "Member", "value": target_name, "inline": True},
                    {
                        "name": "Removed By",
                        "value": current_user.full_name,
                        "inline": True,
                    },
                ],
            },
        ),
        webhook_url=webhook_url,
        category_enabled=category_enabled,
        member_user_ids=member_user_ids,
        session_factory=build_session_factory(db),
    )

    refreshed, _ = get_trip_and_membership(
        db, trip_uuid, current_user, load_details=True
    )
    return serialize_trip_detail(
        refreshed,
        membership.role,
        current_user_id=current_user.user_id,
    )


@router.post("/{trip_id}/leave", response_model=MessageResponse)
def leave_trip(
    trip_id: str,
    background_tasks: BackgroundTasks,
    payload: TripLeaveRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    """Leave a trip workspace, requiring leader handoff if caller is the sole leader of a group trip."""
    trip, membership = get_trip_and_membership(
        db, trip_id, current_user, load_details=True
    )
    other_members = [m for m in trip.members if m.user_id != current_user.user_id]
    if not other_members:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You are the only member of this trip. Delete the trip instead.",
        )

    successor: TripMember | None = None
    other_leaders = [m for m in other_members if m.role == "leader"]
    if membership.role == "leader" and not other_leaders:
        new_leader_id = payload.new_leader_id if payload else None
        if not new_leader_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Assign a new Trip Leader before leaving this trip.",
            )
        successor = next(
            (m for m in other_members if m.user_id == new_leader_id),
            None,
        )
        if not successor:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected successor is not a member of this trip.",
            )
        successor.role = "leader"

    successor_name = (
        successor.user.full_name if successor and successor.user else None
    )
    remaining_member_ids = [m.user_id for m in other_members]
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.MEMBERS_TRIP)
    trip_title = trip.title
    trip_uuid = trip.trip_id

    db.delete(membership)
    trip.version += 1
    db.commit()

    if successor_name:
        message = (
            f"{current_user.full_name} left the trip and handed over "
            f"Trip Leader to {successor_name}."
        )
        discord_fields = [
            {"name": "Member", "value": current_user.full_name, "inline": True},
            {"name": "New Leader", "value": successor_name, "inline": True},
        ]
    else:
        message = f"{current_user.full_name} left the trip."
        discord_fields = [
            {"name": "Member", "value": current_user.full_name, "inline": True},
        ]

    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip_uuid,
            trip_title=trip_title,
            category=NotificationCategory.MEMBERS_TRIP,
            event_type=NotificationEventType.MEMBER_LEFT,
            title="Member Left",
            message=message,
            actor_id=current_user.user_id,
            metadata={"discord_fields": discord_fields},
        ),
        webhook_url=webhook_url,
        category_enabled=category_enabled,
        member_user_ids=remaining_member_ids,
        session_factory=build_session_factory(db),
    )
    return MessageResponse(message="You have left the trip workspace.")


@router.patch("/{trip_id}", response_model=TripDetailResponse)
def update_trip(
    trip_id: str,
    payload: TripUpdateRequest,
    background_tasks: BackgroundTasks,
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

    old_title = trip.title
    old_destination = trip.destination
    old_description = trip.description
    old_start = trip.start_date
    old_end = trip.end_date
    old_budget = Decimal(trip.total_budget)
    old_currency = trip.base_currency
    old_style = trip.travel_style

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

    changed_labels: list[str] = []
    discord_fields: list[dict[str, object]] = []
    if trip.title != old_title:
        changed_labels.append("title")
        discord_fields.append(
            {
                "name": "Title",
                "value": f"{_truncate_preview(old_title)} → {_truncate_preview(trip.title)}",
                "inline": False,
            }
        )
    if trip.destination != old_destination:
        changed_labels.append("destination")
        discord_fields.append(
            {
                "name": "Destination",
                "value": f"{old_destination} → {trip.destination}",
                "inline": True,
            }
        )
    if trip.start_date != old_start or trip.end_date != old_end:
        changed_labels.append("dates")
        discord_fields.append(
            {
                "name": "Dates",
                "value": f"{old_start} to {old_end} → {trip.start_date} to {trip.end_date}",
                "inline": False,
            }
        )
    if Decimal(trip.total_budget) != old_budget:
        changed_labels.append("budget")
        discord_fields.append(
            {
                "name": "Budget",
                "value": f"{old_budget:,.2f} {old_currency} → {Decimal(trip.total_budget):,.2f} {trip.base_currency}",
                "inline": True,
            }
        )
    if trip.base_currency != old_currency:
        changed_labels.append("currency")
        discord_fields.append(
            {
                "name": "Currency",
                "value": f"{old_currency} → {trip.base_currency}",
                "inline": True,
            }
        )
    if trip.travel_style != old_style:
        changed_labels.append("travel style")
        discord_fields.append(
            {
                "name": "Travel Style",
                "value": f"{old_style or 'None'} → {trip.travel_style or 'None'}",
                "inline": True,
            }
        )
    if trip.description != old_description:
        changed_labels.append("description")
        discord_fields.append(
            {
                "name": "Description",
                "value": _truncate_preview(trip.description, 120),
                "inline": False,
            }
        )

    trip_uuid = trip.trip_id
    trip_title = trip.title
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.MEMBERS_TRIP)
    member_user_ids = [m.user_id for m in trip.members]

    trip.version += 1
    db.commit()

    if changed_labels:
        background_tasks.add_task(
            dispatch_trip_event,
            NotificationEvent(
                trip_id=trip_uuid,
                trip_title=trip_title,
                category=NotificationCategory.MEMBERS_TRIP,
                event_type=NotificationEventType.TRIP_UPDATED,
                title="Trip Details Updated",
                message=(
                    f"{current_user.full_name} updated the trip: "
                    f"{', '.join(changed_labels)}."
                ),
                actor_id=current_user.user_id,
                metadata={
                    "changed_fields": changed_labels,
                    "discord_fields": discord_fields,
                },
            ),
            webhook_url=webhook_url,
            category_enabled=category_enabled,
            member_user_ids=member_user_ids,
            session_factory=build_session_factory(db),
        )

    refreshed, _ = get_trip_and_membership(db, trip_uuid, current_user, load_details=True)
    return serialize_trip_detail(
        refreshed,
        membership.role,
        current_user_id=current_user.user_id,
    )


@router.delete("/{trip_id}", response_model=MessageResponse)
def delete_trip(
    trip_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    """Permanently delete a trip workspace and its activities (Trip Leader only)."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user, require_leader=True)

    deleted_trip_id = str(trip.trip_id)
    trip_title = trip.title
    destination = trip.destination
    start_date = trip.start_date
    end_date = trip.end_date
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.MEMBERS_TRIP)
    member_user_ids = [m.user_id for m in trip.members]

    db.delete(trip)
    db.commit()

    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=None,
            trip_title=trip_title,
            category=NotificationCategory.MEMBERS_TRIP,
            event_type=NotificationEventType.TRIP_DELETED,
            title="Trip Deleted",
            message=(
                f"{current_user.full_name} permanently deleted \"{trip_title}\" "
                f"({destination}, {start_date} to {end_date})."
            ),
            actor_id=current_user.user_id,
            metadata={
                "deleted_trip_id": deleted_trip_id,
                "discord_fields": [
                    {"name": "Destination", "value": destination, "inline": True},
                    {
                        "name": "Dates",
                        "value": f"{start_date} to {end_date}",
                        "inline": True,
                    },
                    {
                        "name": "Deleted By",
                        "value": current_user.full_name,
                        "inline": True,
                    },
                ],
            },
        ),
        webhook_url=webhook_url,
        category_enabled=category_enabled,
        member_user_ids=member_user_ids,
        session_factory=build_session_factory(db),
    )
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
    detail = serialize_trip_detail(
        trip,
        membership.role,
        current_user_id=current_user.user_id,
    )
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
    return serialize_trip_detail(
        refreshed,
        membership.role,
        current_user_id=current_user.user_id,
    )
