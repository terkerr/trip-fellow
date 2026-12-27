import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.expenses import (
    _build_overview,
    _load_trip_with_expenses,
    format_money,
    summarize_transfers,
)
from app.api.v1.trips import get_trip_and_membership
from app.core.database import get_db
from app.models.notification import Notification
from app.models.trip import Trip
from app.models.user import User
from app.schemas.notification import (
    NotificationCategory,
    NotificationFeedResponse,
    NotificationItemResponse,
    TripNotificationSettingsResponse,
    TripNotificationSettingsUpdateRequest,
    TripNotificationSettingsUpdateResponse,
    WeatherCheckRequest,
)
from app.services.notifications.discord_channel import send_discord_message
from app.services.notifications.dispatcher import (
    build_session_factory,
    dispatch_trip_event,
)
from app.services.notifications.formatters import build_discord_payload
from app.services.notifications.types import (
    NotificationCategory as CategoryEnum,
    NotificationEvent,
    NotificationEventType,
)
from app.services.weather.open_meteo import WeatherFetchError
from app.services.weather.weather_service import trigger_manual_weather_check

router = APIRouter(tags=["Notifications"])


def _serialize_trip_settings(
    trip: Trip,
    *,
    is_leader: bool,
) -> TripNotificationSettingsResponse:
    return TripNotificationSettingsResponse(
        trip_id=trip.trip_id,
        discord_connected=bool(trip.discord_webhook_url),
        discord_webhook_url=trip.discord_webhook_url if is_leader else None,
        discord_invite_url=trip.discord_invite_url,
        notify_members_trip=bool(trip.notify_members_trip),
        notify_schedule=bool(trip.notify_schedule),
        notify_expenses=bool(trip.notify_expenses),
        notify_weather=bool(trip.notify_weather),
        weather_briefing_hour=int(trip.weather_briefing_hour),
        timezone=trip.timezone,
        weather_location_label=trip.weather_location_label,
    )


@router.get("/notifications", response_model=NotificationFeedResponse)
def list_my_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NotificationFeedResponse:
    """Return the authenticated user's global notification feed and unread count."""
    base_filter = [Notification.user_id == current_user.user_id]
    unread_count = db.scalar(
        select(func.count(Notification.notification_id)).where(
            *base_filter,
            Notification.is_read.is_(False),
        )
    ) or 0

    feed_filter = list(base_filter)
    if unread_only:
        feed_filter.append(Notification.is_read.is_(False))

    total = db.scalar(
        select(func.count(Notification.notification_id)).where(*feed_filter)
    ) or 0
    rows = db.scalars(
        select(Notification)
        .where(*feed_filter)
        .order_by(Notification.created_at.desc(), Notification.notification_id.desc())
        .limit(limit)
        .offset(offset)
    ).all()

    return NotificationFeedResponse(
        items=[NotificationItemResponse.model_validate(row) for row in rows],
        unread_count=int(unread_count),
        total=int(total),
        limit=limit,
        offset=offset,
    )


@router.patch(
    "/notifications/{notification_id}/read",
    response_model=NotificationItemResponse,
)
def mark_notification_read(
    notification_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NotificationItemResponse:
    """Mark a single notification belonging to the current user as read."""
    row = db.scalar(
        select(Notification).where(
            Notification.notification_id == notification_id,
            Notification.user_id == current_user.user_id,
        )
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found.",
        )
    if not row.is_read:
        row.is_read = True
        db.commit()
        db.refresh(row)
    return NotificationItemResponse.model_validate(row)


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, int]:
    """Mark all unread notifications for the current user as read."""
    result = db.execute(
        update(Notification)
        .where(
            Notification.user_id == current_user.user_id,
            Notification.is_read.is_(False),
        )
        .values(is_read=True)
    )
    db.commit()
    return {"updated_count": int(result.rowcount or 0)}


@router.get(
    "/trips/{trip_id}/notifications",
    response_model=NotificationFeedResponse,
)
def list_trip_notifications(
    trip_id: str,
    category: NotificationCategory | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> NotificationFeedResponse:
    """Return the current user's notification feed for a specific trip workspace."""
    trip, _ = get_trip_and_membership(db, trip_id, current_user)
    base_filter = [
        Notification.user_id == current_user.user_id,
        Notification.trip_id == trip.trip_id,
    ]
    unread_count = db.scalar(
        select(func.count(Notification.notification_id)).where(
            *base_filter,
            Notification.is_read.is_(False),
        )
    ) or 0

    feed_filter = list(base_filter)
    if category is not None:
        feed_filter.append(Notification.category == category)

    total = db.scalar(
        select(func.count(Notification.notification_id)).where(*feed_filter)
    ) or 0
    rows = db.scalars(
        select(Notification)
        .where(*feed_filter)
        .order_by(Notification.created_at.desc(), Notification.notification_id.desc())
        .limit(limit)
        .offset(offset)
    ).all()

    return NotificationFeedResponse(
        items=[NotificationItemResponse.model_validate(row) for row in rows],
        unread_count=int(unread_count),
        total=int(total),
        limit=limit,
        offset=offset,
    )


@router.get(
    "/trips/{trip_id}/notification-settings",
    response_model=TripNotificationSettingsResponse,
)
def get_trip_notification_settings(
    trip_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripNotificationSettingsResponse:
    """Return trip notification settings, hiding `discord_webhook_url` from non-leaders."""
    trip, membership = get_trip_and_membership(db, trip_id, current_user)
    return _serialize_trip_settings(trip, is_leader=membership.role == "leader")


@router.patch(
    "/trips/{trip_id}/notification-settings",
    response_model=TripNotificationSettingsUpdateResponse,
)
def update_trip_notification_settings(
    trip_id: str,
    payload: TripNotificationSettingsUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripNotificationSettingsUpdateResponse:
    """Update notification and weather settings for a trip (Leader or Co-leader)."""
    trip, membership = get_trip_and_membership(
        db,
        trip_id,
        current_user,
        require_manager=True,
        lock=True,
    )

    fields = payload.model_fields_set
    if "discord_webhook_url" in fields:
        if membership.role != "leader":
            raise HTTPException(403, "Only the Leader may change the Discord webhook.")
        trip.discord_webhook_url = payload.discord_webhook_url
    if "discord_invite_url" in fields:
        if membership.role != "leader":
            raise HTTPException(
                403,
                "Only the Leader may change the Discord invite link.",
            )
        trip.discord_invite_url = payload.discord_invite_url
    if "notify_members_trip" in fields and payload.notify_members_trip is not None:
        trip.notify_members_trip = payload.notify_members_trip
    if "notify_schedule" in fields and payload.notify_schedule is not None:
        trip.notify_schedule = payload.notify_schedule
    if "notify_expenses" in fields and payload.notify_expenses is not None:
        trip.notify_expenses = payload.notify_expenses
    if "notify_weather" in fields and payload.notify_weather is not None:
        trip.notify_weather = payload.notify_weather
    if "weather_briefing_hour" in fields and payload.weather_briefing_hour is not None:
        trip.weather_briefing_hour = payload.weather_briefing_hour
    if "timezone" in fields and payload.timezone is not None:
        trip.timezone = payload.timezone

    warning: str | None = None
    if "discord_webhook_url" in fields and trip.discord_webhook_url:
        today_local = datetime.now(ZoneInfo(trip.timezone)).date()
        duplicate_trip_id = db.scalar(
            select(Trip.trip_id)
            .where(
                Trip.trip_id != trip.trip_id,
                Trip.discord_webhook_url == trip.discord_webhook_url,
                Trip.end_date >= today_local,
            )
            .limit(1)
        )
        if duplicate_trip_id is not None:
            warning = (
                "This Discord webhook URL is already connected to another active trip. "
                "Messages from both trips will be prefixed with [Trip Name]."
            )

    db.commit()
    db.refresh(trip)

    base = _serialize_trip_settings(trip, is_leader=membership.role == "leader")
    return TripNotificationSettingsUpdateResponse(
        **base.model_dump(),
        warning=warning,
    )


@router.post("/trips/{trip_id}/notifications/test-discord")
async def test_trip_discord_webhook(
    trip_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, object]:
    """Only the Leader can test the configured Discord webhook."""
    trip, membership = get_trip_and_membership(db, trip_id, current_user)
    if membership.role != "leader":
        raise HTTPException(403, "Only the Leader may test the Discord webhook.")
    if not trip.discord_webhook_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Discord webhook URL is not configured for this trip.",
        )

    event = NotificationEvent(
        trip_id=trip.trip_id,
        trip_title=trip.title,
        category=CategoryEnum.MEMBERS_TRIP,
        event_type=NotificationEventType.TEST_DISCORD,
        title="Discord Connection Verified",
        message=(
            f"This is a test notification triggered by {current_user.full_name}. "
            "Your trip updates and weather alerts will be delivered to this channel."
        ),
        actor_id=current_user.user_id,
        metadata={
            "discord_fields": [
                {"name": "Destination", "value": trip.destination, "inline": True},
                {"name": "Timezone", "value": trip.timezone, "inline": True},
            ]
        },
    )
    ok, error_detail = await send_discord_message(
        trip.discord_webhook_url,
        build_discord_payload(event),
    )
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=error_detail or "Failed to deliver test message to Discord.",
        )
    return {"ok": True, "message": "Test notification sent to Discord."}


@router.post("/trips/{trip_id}/notifications/balance-summary")
def send_trip_balance_summary(
    trip_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, object]:
    """Compute current trip balances and dispatch a full summary (Leader or Co-leader)."""
    get_trip_and_membership(db, trip_id, current_user, require_manager=True)
    trip, _ = _load_trip_with_expenses(db, trip_id, current_user)
    overview = _build_overview(trip, current_user)

    base_currency = overview.base_currency
    total_spent_text = format_money(overview.total_spent, base_currency)
    unsettled_count = len(overview.suggested_transfers)
    all_settled = unsettled_count == 0

    if all_settled:
        remaining_line = "All balances are settled!"
    else:
        noun = "transfer" if unsettled_count == 1 else "transfers"
        remaining_line = f"{unsettled_count} suggested {noun} to settle all debts."

    balance_lines: list[str] = []
    for bal in overview.balances:
        if bal.net > 0:
            balance_lines.append(
                f"• {bal.full_name}: +{format_money(bal.net, base_currency)} (receives)"
            )
        elif bal.net < 0:
            balance_lines.append(
                f"• {bal.full_name}: -{format_money(abs(bal.net), base_currency)} (owes)"
            )
        else:
            balance_lines.append(f"• {bal.full_name}: settled")

    net_balances_text = "\n".join(balance_lines) if balance_lines else "No balances recorded."
    transfers_text = summarize_transfers(overview.suggested_transfers, base_currency)
    discord_connected = bool(trip.discord_webhook_url)

    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip.trip_id,
            trip_title=trip.title,
            category=CategoryEnum.EXPENSES,
            event_type=NotificationEventType.BALANCE_SUMMARY,
            title="Trip Balance Summary",
            message=(
                f"Total spent: {total_spent_text} across {overview.member_count} members. "
                f"{remaining_line}"
            ),
            actor_id=current_user.user_id,
            metadata={
                "total_spent": str(overview.total_spent),
                "base_currency": base_currency,
                "unsettled_count": unsettled_count,
                "all_settled": all_settled,
                "discord_fields": [
                    {"name": "Total Spent", "value": total_spent_text, "inline": True},
                    {"name": "Members", "value": str(overview.member_count), "inline": True},
                    {"name": "Net Balances", "value": net_balances_text, "inline": False},
                    {"name": "Suggested Transfers", "value": transfers_text, "inline": False},
                ],
            },
        ),
        webhook_url=trip.discord_webhook_url,
        category_enabled=True,
        member_user_ids=[m.user_id for m in trip.members],
        session_factory=build_session_factory(db),
    )

    return {
        "ok": True,
        "discord_connected": discord_connected,
        "total_spent": str(overview.total_spent),
        "base_currency": base_currency,
        "unsettled_count": unsettled_count,
        "all_settled": all_settled,
        "message": "Balance summary dispatched.",
    }


@router.post("/trips/{trip_id}/notifications/weather-check")
async def trigger_trip_weather_check(
    trip_id: str,
    payload: WeatherCheckRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, object]:
    """Fetch live Open-Meteo weather and dispatch immediately for demo/testing (Leader or Co-leader)."""
    trip, _ = get_trip_and_membership(
        db,
        trip_id,
        current_user,
        require_manager=True,
    )
    mode = payload.mode if payload is not None else "briefing"
    try:
        return await trigger_manual_weather_check(
            db,
            trip.trip_id,
            mode=mode,
            session_factory=build_session_factory(db),
        )
    except WeatherFetchError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
