from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Protocol
import uuid


class NotificationCategory(str, Enum):
    """High-level notification categories matching trip toggle columns."""

    MEMBERS_TRIP = "members_trip"
    SCHEDULE = "schedule"
    EXPENSES = "expenses"
    WEATHER = "weather"


class NotificationEventType(str, Enum):
    """Specific domain events emitted by TripFellow."""

    JOIN_REQUEST = "JOIN_REQUEST"
    JOIN_APPROVED = "JOIN_APPROVED"
    JOIN_DECLINED = "JOIN_DECLINED"
    CO_LEADER_NOMINATION = "CO_LEADER_NOMINATION"
    NOMINATION_RESULT = "NOMINATION_RESULT"
    MEMBER_JOINED = "MEMBER_JOINED"
    MEMBER_LEFT = "MEMBER_LEFT"
    MEMBER_REMOVED = "MEMBER_REMOVED"
    MEMBER_ROLE_UPDATED = "MEMBER_ROLE_UPDATED"
    TRIP_UPDATED = "TRIP_UPDATED"
    TRIP_DELETED = "TRIP_DELETED"
    ACTIVITY_CREATED = "ACTIVITY_CREATED"
    ACTIVITY_UPDATED = "ACTIVITY_UPDATED"
    ACTIVITY_DELETED = "ACTIVITY_DELETED"
    AI_ITINERARY_IMPORTED = "AI_ITINERARY_IMPORTED"
    EXPENSE_CREATED = "EXPENSE_CREATED"
    EXPENSE_UPDATED = "EXPENSE_UPDATED"
    EXPENSE_DELETED = "EXPENSE_DELETED"
    SETTLEMENT_RECORDED = "SETTLEMENT_RECORDED"
    SETTLEMENT_REVERSED = "SETTLEMENT_REVERSED"
    BALANCE_SUMMARY = "BALANCE_SUMMARY"
    WEATHER_BRIEFING = "WEATHER_BRIEFING"
    WEATHER_ALERT = "WEATHER_ALERT"
    TEST_DISCORD = "TEST_DISCORD"


@dataclass(frozen=True)
class NotificationEvent:
    """Normalized notification event dispatched across configured channels."""

    trip_id: uuid.UUID | None
    trip_title: str
    category: NotificationCategory | str
    event_type: NotificationEventType | str
    title: str
    message: str
    actor_id: uuid.UUID | None = None
    metadata: dict[str, Any] = field(default_factory=dict)
    recipient_ids: list[uuid.UUID] | None = None

    @property
    def category_value(self) -> str:
        return self.category.value if isinstance(self.category, Enum) else str(self.category)

    @property
    def event_type_value(self) -> str:
        return (
            self.event_type.value
            if isinstance(self.event_type, Enum)
            else str(self.event_type)
        )


class NotificationChannel(Protocol):
    """Minimal adapter contract so future channels (Email/Telegram) can plug in cleanly."""

    name: str

    async def send(self, event: NotificationEvent, **kwargs: Any) -> bool:
        """Deliver a notification event and return True when delivery succeeds."""
        ...
