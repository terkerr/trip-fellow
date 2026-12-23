"""add weather_alerts and ai_prompt_logs tables and backfill deterministic coordinates

Revision ID: 0006_planner_extensions_tables
Revises: 0005_auth_otp_sessions_profile
Create Date: 2026-12-23 00:05:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from app.core.seed import compute_deterministic_coords

# revision identifiers, used by Alembic.
revision: str = "0006_planner_extensions_tables"
down_revision: Union[str, None] = "0005_auth_otp_sessions_profile"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "weather_alerts",
        sa.Column("alert_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("activity_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("alert_date", sa.Date(), nullable=False),
        sa.Column("condition", sa.String(length=64), nullable=False),
        sa.Column("severity", sa.String(length=32), nullable=False, server_default="info"),
        sa.Column("temperature_c", sa.Float(), nullable=True),
        sa.Column("precipitation_prob", sa.Integer(), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("dismissed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "fetched_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["activity_id"], ["activities.activity_id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.trip_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("alert_id"),
    )
    op.create_index(op.f("ix_weather_alerts_trip_id"), "weather_alerts", ["trip_id"], unique=False)
    op.create_index(
        op.f("ix_weather_alerts_activity_id"),
        "weather_alerts",
        ["activity_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_weather_alerts_alert_date"),
        "weather_alerts",
        ["alert_date"],
        unique=False,
    )

    op.create_table(
        "ai_prompt_logs",
        sa.Column("prompt_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("destination", sa.String(length=255), nullable=False),
        sa.Column("duration_days", sa.Integer(), nullable=False),
        sa.Column(
            "budget",
            sa.Numeric(precision=14, scale=2),
            nullable=False,
            server_default=sa.text("0.00"),
        ),
        sa.Column("travel_style", sa.String(length=100), nullable=True),
        sa.Column("prompt_text", sa.Text(), nullable=False),
        sa.Column("response_json", sa.JSON(), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="success"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.trip_id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("prompt_id"),
    )
    op.create_index(op.f("ix_ai_prompt_logs_trip_id"), "ai_prompt_logs", ["trip_id"], unique=False)
    op.create_index(op.f("ix_ai_prompt_logs_user_id"), "ai_prompt_logs", ["user_id"], unique=False)

    # Backfill deterministic coordinates for existing catalog locations lacking lat/lon
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT location_id, city_slug, name FROM locations "
            "WHERE latitude IS NULL OR longitude IS NULL"
        )
    ).fetchall()
    for location_id, city_slug, name in rows:
        coords = compute_deterministic_coords(city_slug, name)
        if coords:
            bind.execute(
                sa.text(
                    "UPDATE locations SET latitude = :lat, longitude = :lon "
                    "WHERE location_id = :loc_id"
                ),
                {"lat": coords[0], "lon": coords[1], "loc_id": location_id},
            )


def downgrade() -> None:
    op.drop_index(op.f("ix_ai_prompt_logs_user_id"), table_name="ai_prompt_logs")
    op.drop_index(op.f("ix_ai_prompt_logs_trip_id"), table_name="ai_prompt_logs")
    op.drop_table("ai_prompt_logs")

    op.drop_index(op.f("ix_weather_alerts_alert_date"), table_name="weather_alerts")
    op.drop_index(op.f("ix_weather_alerts_activity_id"), table_name="weather_alerts")
    op.drop_index(op.f("ix_weather_alerts_trip_id"), table_name="weather_alerts")
    op.drop_table("weather_alerts")
