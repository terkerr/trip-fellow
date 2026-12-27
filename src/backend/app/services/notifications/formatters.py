from datetime import datetime, timezone
from typing import Any

from app.services.notifications.types import (
    NotificationCategory,
    NotificationEvent,
    NotificationEventType,
)

# Discord Embed decimal colors
COLOR_MEMBERS_TRIP = 0x2563EB  # Blue
COLOR_SCHEDULE = 0x0891B2      # Cyan / Indigo
COLOR_EXPENSES = 0x16A34A      # Green
COLOR_WEATHER_INFO = 0xF59E0B  # Amber
COLOR_ALERT = 0xDC2626         # Red (severe weather & trip deletion)

_CATEGORY_LABELS: dict[str, str] = {
    NotificationCategory.MEMBERS_TRIP.value: "Trip & Members",
    NotificationCategory.SCHEDULE.value: "Schedule",
    NotificationCategory.EXPENSES.value: "Expenses",
    NotificationCategory.WEATHER.value: "Weather",
}


def _truncate(text: str, max_length: int) -> str:
    if len(text) <= max_length:
        return text
    return text[: max_length - 1].rstrip() + "…"


def resolve_embed_color(event: NotificationEvent) -> int:
    """Choose a color-coded Discord Embed accent based on event type and category."""
    event_type = event.event_type_value
    if event_type in {
        NotificationEventType.WEATHER_ALERT.value,
        NotificationEventType.TRIP_DELETED.value,
    }:
        return COLOR_ALERT

    category = event.category_value
    if category == NotificationCategory.MEMBERS_TRIP.value:
        return COLOR_MEMBERS_TRIP
    if category == NotificationCategory.SCHEDULE.value:
        return COLOR_SCHEDULE
    if category == NotificationCategory.EXPENSES.value:
        return COLOR_EXPENSES
    return COLOR_WEATHER_INFO


def build_discord_payload(event: NotificationEvent) -> dict[str, Any]:
    """Build a Discord Incoming Webhook payload with a rich English Embed."""
    trip_label = (event.trip_title or "TripFellow Trip").strip()
    prefix = f"[{trip_label}]"
    title_text = event.title.strip()
    full_title = (
        title_text if title_text.startswith(prefix) else f"{prefix} {title_text}"
    )

    category_label = _CATEGORY_LABELS.get(event.category_value, "Notification")
    embed: dict[str, Any] = {
        "author": {"name": _truncate(f"{prefix} · {category_label}", 256)},
        "title": _truncate(full_title, 256),
        "description": _truncate(event.message.strip(), 4096),
        "color": resolve_embed_color(event),
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "footer": {"text": "TripFellow Notifications"},
    }

    raw_fields = event.metadata.get("discord_fields") if event.metadata else None
    if isinstance(raw_fields, list) and raw_fields:
        fields: list[dict[str, Any]] = []
        for item in raw_fields[:25]:
            if not isinstance(item, dict):
                continue
            name = str(item.get("name", "")).strip()
            value = str(item.get("value", "")).strip()
            if not name or not value:
                continue
            fields.append(
                {
                    "name": _truncate(name, 256),
                    "value": _truncate(value, 1024),
                    "inline": bool(item.get("inline", False)),
                }
            )
        if fields:
            embed["fields"] = fields

    return {
        "username": "TripFellow",
        "embeds": [embed],
        "allowed_mentions": {"parse": []},
    }
