"""add notification settings on trips, notifications table, and weather_alert_states

Revision ID: 0006_notifications_and_weather
Revises: 0005_expenses_and_coords
Create Date: 2026-12-27 05:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0006_notifications_and_weather"
down_revision: Union[str, None] = "0005_expenses_and_coords"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "trips",
        sa.Column("discord_webhook_url", sa.String(length=512), nullable=True),
    )
    op.add_column(
        "trips",
        sa.Column(
            "notify_members_trip",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "trips",
        sa.Column(
            "notify_schedule",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "trips",
        sa.Column(
            "notify_expenses",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "trips",
        sa.Column(
            "notify_weather",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "trips",
        sa.Column(
            "weather_briefing_hour",
            sa.Integer(),
            nullable=False,
            server_default="20",
        ),
    )
    op.add_column(
        "trips",
        sa.Column(
            "timezone",
            sa.String(length=64),
            nullable=False,
            server_default="Asia/Ho_Chi_Minh",
        ),
    )
    op.add_column("trips", sa.Column("weather_lat", sa.Float(), nullable=True))
    op.add_column("trips", sa.Column("weather_lng", sa.Float(), nullable=True))
    op.add_column(
        "trips",
        sa.Column("weather_location_label", sa.String(length=255), nullable=True),
    )
    op.create_check_constraint(
        "ck_trips_weather_briefing_hour_range",
        "trips",
        "weather_briefing_hour >= 0 AND weather_briefing_hour <= 23",
    )

    op.create_table(
        "notifications",
        sa.Column("notification_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("event_type", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("metadata_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "is_read",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.user_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.trip_id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["actor_id"], ["users.user_id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("notification_id"),
    )
    op.create_index(
        op.f("ix_notifications_user_id"),
        "notifications",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_notifications_trip_id"),
        "notifications",
        ["trip_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_notifications_is_read"),
        "notifications",
        ["is_read"],
        unique=False,
    )

    op.create_table(
        "weather_alert_states",
        sa.Column("state_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("last_briefing_for_date", sa.Date(), nullable=True),
        sa.Column("last_alert_code", sa.Integer(), nullable=True),
        sa.Column("last_alerted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.trip_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("state_id"),
        sa.UniqueConstraint("trip_id"),
    )
    op.create_index(
        op.f("ix_weather_alert_states_trip_id"),
        "weather_alert_states",
        ["trip_id"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_weather_alert_states_trip_id"), table_name="weather_alert_states"
    )
    op.drop_table("weather_alert_states")

    op.drop_index(op.f("ix_notifications_is_read"), table_name="notifications")
    op.drop_index(op.f("ix_notifications_trip_id"), table_name="notifications")
    op.drop_index(op.f("ix_notifications_user_id"), table_name="notifications")
    op.drop_table("notifications")

    op.drop_constraint(
        "ck_trips_weather_briefing_hour_range", "trips", type_="check"
    )
    op.drop_column("trips", "weather_location_label")
    op.drop_column("trips", "weather_lng")
    op.drop_column("trips", "weather_lat")
    op.drop_column("trips", "timezone")
    op.drop_column("trips", "weather_briefing_hour")
    op.drop_column("trips", "notify_weather")
    op.drop_column("trips", "notify_expenses")
    op.drop_column("trips", "notify_schedule")
    op.drop_column("trips", "notify_members_trip")
    op.drop_column("trips", "discord_webhook_url")
