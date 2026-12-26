import logging
import uuid
from collections.abc import Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, selectinload, sessionmaker

from app.core import database
from app.models.trip import Trip
from app.services.notifications.discord_channel import DiscordChannel
from app.services.notifications.in_app_channel import InAppChannel
from app.services.notifications.types import NotificationCategory, NotificationEvent

logger = logging.getLogger(__name__)

_in_app_channel = InAppChannel()
_discord_channel = DiscordChannel()


def build_session_factory(db: Session) -> Callable[[], Session]:
    """Derive an independent sessionmaker from `db.get_bind()` when it is an Engine.

    Prevents BackgroundTasks during isolated SQLite/test runs from writing to
    the global PostgreSQL `SessionLocal` engine.
    """
    bind = db.get_bind()
    if isinstance(bind, Engine):
        return sessionmaker(autocommit=False, autoflush=False, bind=bind)
    return database.SessionLocal


def is_category_enabled(trip: Trip, category: NotificationCategory | str) -> bool:
    """Check whether Discord delivery is enabled on a trip for the given category."""
    value = category.value if isinstance(category, NotificationCategory) else str(category)
    mapping = {
        NotificationCategory.MEMBERS_TRIP.value: bool(trip.notify_members_trip),
        NotificationCategory.SCHEDULE.value: bool(trip.notify_schedule),
        NotificationCategory.EXPENSES.value: bool(trip.notify_expenses),
        NotificationCategory.WEATHER.value: bool(trip.notify_weather),
    }
    return mapping.get(value, True)


async def dispatch_trip_event(
    event: NotificationEvent,
    *,
    webhook_url: str | None = None,
    category_enabled: bool | None = None,
    member_user_ids: list[uuid.UUID] | None = None,
    session_factory: Callable[[], Session] | None = None,
) -> dict[str, Any]:
    """Dispatch a normalized trip event to In-App and Discord channels safely.

    Uses an independent DB session from `session_factory` (defaulting to
    `app.core.database.SessionLocal`) so it can execute inside FastAPI `BackgroundTasks`
    or scheduled jobs without sharing a closed request session.
    """
    factory = session_factory or database.SessionLocal
    resolved_webhook = webhook_url
    resolved_category_enabled = category_enabled
    resolved_recipients = (
        list(event.recipient_ids)
        if event.recipient_ids is not None
        else (list(member_user_ids) if member_user_ids is not None else None)
    )

    in_app_count = 0
    discord_sent = False

    db = factory()
    try:
        needs_trip_lookup = event.trip_id is not None and (
            resolved_recipients is None
            or resolved_webhook is None
            or resolved_category_enabled is None
        )
        if needs_trip_lookup and event.trip_id is not None:
            stmt = (
                select(Trip)
                .where(Trip.trip_id == event.trip_id)
                .options(selectinload(Trip.members))
            )
            trip = db.scalar(stmt)
            if trip is not None:
                if resolved_recipients is None:
                    resolved_recipients = [m.user_id for m in trip.members]
                if resolved_webhook is None:
                    resolved_webhook = trip.discord_webhook_url
                if resolved_category_enabled is None:
                    resolved_category_enabled = is_category_enabled(
                        trip, event.category_value
                    )

        if resolved_category_enabled is None:
            resolved_category_enabled = True

        if resolved_recipients:
            in_app_count = _in_app_channel.deliver(db, event, resolved_recipients)
    except Exception:
        db.rollback()
        logger.exception(
            "In-App notification dispatch failed for event=%s trip_id=%s.",
            event.event_type_value,
            event.trip_id,
        )
    finally:
        db.close()

    try:
        if resolved_webhook:
            discord_sent = await _discord_channel.send(
                event,
                webhook_url=resolved_webhook,
                category_enabled=resolved_category_enabled,
            )
    except Exception:
        logger.exception(
            "Discord notification dispatch failed for event=%s trip_id=%s.",
            event.event_type_value,
            event.trip_id,
        )

    return {"in_app_count": in_app_count, "discord_sent": discord_sent}
