import re
import uuid
from datetime import datetime
from typing import Any, Literal
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator

ALLOWED_DISCORD_WEBHOOK_HOSTS = frozenset({"discord.com", "discordapp.com"})
_DISCORD_WEBHOOK_PATH_RE = re.compile(r"^/api/webhooks/\d+/[A-Za-z0-9._-]+/?$")
ALLOWED_DISCORD_INVITE_SHORT_HOST = "discord.gg"
ALLOWED_DISCORD_INVITE_FULL_HOSTS = frozenset({"discord.com", "discordapp.com"})
_DISCORD_INVITE_SHORT_PATH_RE = re.compile(r"^/[A-Za-z0-9-]+/?$")
_DISCORD_INVITE_FULL_PATH_RE = re.compile(r"^/invite/[A-Za-z0-9-]+/?$")

NotificationCategory = Literal[
    "members_trip",
    "schedule",
    "expenses",
    "weather",
]

NotificationEventType = Literal[
    "JOIN_REQUEST",
    "JOIN_APPROVED",
    "JOIN_DECLINED",
    "CO_LEADER_NOMINATION",
    "NOMINATION_RESULT",
    "MEMBER_JOINED",
    "MEMBER_LEFT",
    "MEMBER_REMOVED",
    "MEMBER_ROLE_UPDATED",
    "TRIP_UPDATED",
    "TRIP_DELETED",
    "ACTIVITY_CREATED",
    "ACTIVITY_UPDATED",
    "ACTIVITY_DELETED",
    "AI_ITINERARY_IMPORTED",
    "EXPENSE_CREATED",
    "EXPENSE_UPDATED",
    "EXPENSE_DELETED",
    "SETTLEMENT_RECORDED",
    "SETTLEMENT_REVERSED",
    "BALANCE_SUMMARY",
    "WEATHER_BRIEFING",
    "WEATHER_ALERT",
    "TEST_DISCORD",
]


def validate_discord_webhook_url(value: str | None) -> str | None:
    """Validate and normalize a Discord incoming webhook URL (SSRF-safe).

    Empty or whitespace-only values are normalized to None to disconnect Discord.
    """
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 512:
        raise ValueError("Discord webhook URL must be at most 512 characters.")
    if any(ch.isspace() or ord(ch) < 32 for ch in cleaned):
        raise ValueError("Discord webhook URL must not contain whitespace or control characters.")

    parsed = urlsplit(cleaned)
    if parsed.scheme != "https":
        raise ValueError("Discord webhook URL must use HTTPS.")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("Discord webhook URL must not include credentials.")
    if parsed.port is not None:
        raise ValueError("Discord webhook URL must not specify a custom port.")
    if parsed.hostname is None or parsed.hostname.lower() not in ALLOWED_DISCORD_WEBHOOK_HOSTS:
        raise ValueError(
            "Discord webhook URL host must be discord.com or discordapp.com."
        )
    if parsed.query or parsed.fragment:
        raise ValueError("Discord webhook URL must not include query parameters or fragments.")
    if not _DISCORD_WEBHOOK_PATH_RE.match(parsed.path):
        raise ValueError(
            "Discord webhook URL must match https://discord.com/api/webhooks/<id>/<token>."
        )
    return cleaned.rstrip("/")


def validate_discord_invite_url(value: str | None) -> str | None:
    """Validate and normalize a Discord server invite URL.

    Empty or whitespace-only values are normalized to None to clear the invite link.
    """
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 255:
        raise ValueError("Discord invite URL must be at most 255 characters.")
    if any(ch.isspace() or ord(ch) < 32 for ch in cleaned):
        raise ValueError(
            "Discord invite URL must not contain whitespace or control characters."
        )

    parsed = urlsplit(cleaned)
    if parsed.scheme != "https":
        raise ValueError("Discord invite URL must use HTTPS.")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("Discord invite URL must not include credentials.")
    if parsed.port is not None:
        raise ValueError("Discord invite URL must not specify a custom port.")
    if parsed.query or parsed.fragment:
        raise ValueError(
            "Discord invite URL must not include query parameters or fragments."
        )

    host = (parsed.hostname or "").lower()
    if host == ALLOWED_DISCORD_INVITE_SHORT_HOST:
        if not _DISCORD_INVITE_SHORT_PATH_RE.match(parsed.path):
            raise ValueError(
                "Discord invite URL must match https://discord.gg/<code>."
            )
    elif host in ALLOWED_DISCORD_INVITE_FULL_HOSTS:
        if not _DISCORD_INVITE_FULL_PATH_RE.match(parsed.path):
            raise ValueError(
                "Discord invite URL must match https://discord.com/invite/<code>."
            )
    else:
        raise ValueError(
            "Discord invite URL host must be discord.gg, discord.com, or discordapp.com."
        )

    return cleaned.rstrip("/")


def validate_timezone_name(value: str) -> str:
    """Validate an IANA timezone identifier using the standard library ZoneInfo."""
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Timezone cannot be empty.")
    try:
        ZoneInfo(cleaned)
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"Unknown IANA timezone: {cleaned}") from exc
    return cleaned


class NotificationItemResponse(BaseModel):
    """Single notification entry returned by global and trip feeds."""

    model_config = ConfigDict(from_attributes=True)

    notification_id: uuid.UUID
    user_id: uuid.UUID
    trip_id: uuid.UUID | None = None
    actor_id: uuid.UUID | None = None
    category: str
    event_type: str
    title: str
    message: str
    metadata_json: dict[str, Any] | None = None
    is_read: bool
    created_at: datetime


class NotificationFeedResponse(BaseModel):
    """Paginated notification feed along with unread badge count."""

    items: list[NotificationItemResponse]
    unread_count: int
    total: int
    limit: int
    offset: int


class TripNotificationSettingsResponse(BaseModel):
    """Per-trip notification and weather settings.

    `discord_webhook_url` is only populated when the requester has role `"leader"`.
    `discord_invite_url` is visible to all trip members so they can join the server.
    """

    trip_id: uuid.UUID
    discord_connected: bool
    discord_webhook_url: str | None = None
    discord_invite_url: str | None = None
    notify_members_trip: bool
    notify_schedule: bool
    notify_expenses: bool
    notify_weather: bool
    weather_briefing_hour: int
    timezone: str
    weather_location_label: str | None = None


class TripNotificationSettingsUpdateRequest(BaseModel):
    """Partial update payload for trip notification and weather settings."""

    discord_webhook_url: str | None = None
    discord_invite_url: str | None = None
    notify_members_trip: bool | None = None
    notify_schedule: bool | None = None
    notify_expenses: bool | None = None
    notify_weather: bool | None = None
    weather_briefing_hour: int | None = Field(default=None, ge=0, le=23)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)

    @field_validator("discord_webhook_url")
    @classmethod
    def check_webhook_url(cls, value: str | None) -> str | None:
        return validate_discord_webhook_url(value)

    @field_validator("discord_invite_url")
    @classmethod
    def check_invite_url(cls, value: str | None) -> str | None:
        return validate_discord_invite_url(value)

    @field_validator("timezone")
    @classmethod
    def check_timezone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return validate_timezone_name(value)


class TripNotificationSettingsUpdateResponse(TripNotificationSettingsResponse):
    """Updated trip notification settings with optional non-blocking warning."""

    warning: str | None = None


class WeatherCheckRequest(BaseModel):
    """Manual demo trigger payload for checking live weather on a trip."""

    mode: Literal["briefing", "alert"] = "briefing"
