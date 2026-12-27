import secrets
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    Index,
    text,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    true,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.activity import Activity
    from app.models.expense import Expense, ExpenseSettlement
    from app.models.notification import WeatherAlertState
    from app.models.user import User


def generate_trip_code() -> str:
    """Generate a random 8-digit numeric code for trip URLs and member invites."""
    return str(secrets.randbelow(90_000_000) + 10_000_000)


class Trip(Base):
    """Collaborative trip workspace and schedule container."""

    __tablename__ = "trips"
    __table_args__ = (
        CheckConstraint(
            "weather_briefing_hour >= 0 AND weather_briefing_hour <= 23",
            name="ck_trips_weather_briefing_hour_range",
        ),
    )

    trip_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    trip_code: Mapped[str] = mapped_column(
        String(12),
        unique=True,
        index=True,
        nullable=False,
        default=generate_trip_code,
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    destination: Mapped[str] = mapped_column(String(255), nullable=False)
    destination_slug: Mapped[str | None] = mapped_column(
        String(64),
        index=True,
        nullable=True,
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    total_budget: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        nullable=False,
        default=Decimal("0.00"),
    )
    base_currency: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        default="VND",
    )
    travel_style: Mapped[str | None] = mapped_column(String(100), nullable=True)
    cover_image: Mapped[str | None] = mapped_column(String(512), nullable=True)
    invite_token: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        nullable=False,
        default=lambda: secrets.token_urlsafe(16),
    )
    link_requires_approval: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=true(), nullable=False
    )
    public_share_token: Mapped[str | None] = mapped_column(
        String(64),
        unique=True,
        nullable=True,
    )
    is_public: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    discord_webhook_url: Mapped[str | None] = mapped_column(
        String(512),
        nullable=True,
    )
    discord_invite_url: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
    )
    notify_members_trip: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=true(),
    )
    notify_schedule: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=true(),
    )
    notify_expenses: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=true(),
    )
    notify_weather: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=true(),
    )
    weather_briefing_hour: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=20,
        server_default="20",
    )
    timezone: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="Asia/Ho_Chi_Minh",
        server_default="Asia/Ho_Chi_Minh",
    )
    weather_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    weather_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    weather_location_label: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    creator: Mapped["User"] = relationship("User", foreign_keys=[created_by])
    members: Mapped[list["TripMember"]] = relationship(
        "TripMember",
        back_populates="trip",
        cascade="all, delete-orphan",
    )
    activities: Mapped[list["Activity"]] = relationship(
        "Activity",
        back_populates="trip",
        cascade="all, delete-orphan",
        order_by="(Activity.activity_date, Activity.order_index, Activity.start_time)",
    )
    expenses: Mapped[list["Expense"]] = relationship(
        "Expense",
        back_populates="trip",
        cascade="all, delete-orphan",
        order_by="(Expense.expense_date.desc(), Expense.created_at.desc())",
    )
    settlements: Mapped[list["ExpenseSettlement"]] = relationship(
        "ExpenseSettlement",
        back_populates="trip",
        cascade="all, delete-orphan",
        order_by="ExpenseSettlement.created_at.desc()",
    )
    requests: Mapped[list["TripRequest"]] = relationship(
        cascade="all, delete-orphan", order_by="TripRequest.created_at"
    )
    invitations: Mapped[list["TripInvitation"]] = relationship(
        "TripInvitation",
        back_populates="trip",
        cascade="all, delete-orphan",
        order_by="TripInvitation.created_at.desc()",
    )
    weather_alert_state: Mapped["WeatherAlertState | None"] = relationship(
        "WeatherAlertState",
        back_populates="trip",
        uselist=False,
        cascade="all, delete-orphan",
    )


class TripMember(Base):
    """Association between users and trip workspaces with role-based permissions."""

    __tablename__ = "trip_members"
    __table_args__ = (
        CheckConstraint("role IN ('leader','co_leader','member')", name="ck_trip_member_role"),
        Index("uq_trip_leader", "trip_id", unique=True,
              postgresql_where=text("role = 'leader'"), sqlite_where=text("role = 'leader'")),
    )

    trip_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("trips.trip_id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    )
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="member")
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    trip: Mapped["Trip"] = relationship("Trip", back_populates="members")
    user: Mapped["User"] = relationship("User", foreign_keys=[user_id])


class TripInvitation(Base):
    """Email-targeted invitation allowing only invited email accounts to join a trip."""

    __tablename__ = "trip_invitations"
    __table_args__ = (
        UniqueConstraint(
            "trip_id",
            "invited_email",
            name="uq_trip_invitations_trip_email",
        ),
    )

    invitation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    trip_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("trips.trip_id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    invited_email: Mapped[str] = mapped_column(
        String(255),
        index=True,
        nullable=False,
    )
    invite_token: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        nullable=False,
        default=lambda: secrets.token_urlsafe(16),
    )
    invited_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    accepted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    trip: Mapped["Trip"] = relationship("Trip", back_populates="invitations")
    inviter: Mapped["User"] = relationship("User", foreign_keys=[invited_by])


class TripRequest(Base):
    """A pending link request or nomination. Decisions consume the row."""

    __tablename__ = "trip_requests"
    __table_args__ = (
        UniqueConstraint("trip_id", "user_id", "kind", name="uq_trip_request"),
        CheckConstraint("kind IN ('join','promotion')", name="ck_trip_request_kind"),
    )
    request_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    trip_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"))
    requested_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    user: Mapped["User"] = relationship(foreign_keys=[user_id])
    requester: Mapped["User"] = relationship(foreign_keys=[requested_by])
