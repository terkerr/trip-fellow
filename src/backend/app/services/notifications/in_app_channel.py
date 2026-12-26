import uuid
from collections.abc import Iterable

from sqlalchemy.orm import Session

from app.models.notification import Notification
from app.services.notifications.types import NotificationEvent


class InAppChannel:
    """Persists notifications in PostgreSQL for all target members except the actor."""

    name = "in_app"

    def deliver(
        self,
        db: Session,
        event: NotificationEvent,
        recipient_ids: Iterable[uuid.UUID],
    ) -> int:
        """Create Notification rows for deduplicated recipients excluding actor_id."""
        seen: set[uuid.UUID] = set()
        rows: list[Notification] = []
        for uid in recipient_ids:
            if uid in seen:
                continue
            if event.actor_id is not None and uid == event.actor_id:
                continue
            seen.add(uid)
            rows.append(
                Notification(
                    user_id=uid,
                    trip_id=event.trip_id,
                    actor_id=event.actor_id,
                    category=event.category_value,
                    event_type=event.event_type_value,
                    title=event.title[:255],
                    message=event.message,
                    metadata_json=dict(event.metadata) if event.metadata else None,
                    is_read=False,
                )
            )

        if not rows:
            return 0
        db.add_all(rows)
        db.commit()
        return len(rows)

    async def send(self, event: NotificationEvent, **kwargs: object) -> bool:
        """Adapter entry point requiring `db` and `recipient_ids` keyword arguments."""
        db = kwargs.get("db")
        recipient_ids = kwargs.get("recipient_ids")
        if not isinstance(db, Session) or recipient_ids is None:
            return False
        count = self.deliver(db, event, recipient_ids)  # type: ignore[arg-type]
        return count > 0
