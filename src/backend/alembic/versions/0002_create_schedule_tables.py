"""create schedule tables (locations, trips, trip_members, activities, activity_comments)

Revision ID: 0002_create_schedule_tables
Revises: 0001_create_users
Create Date: 2026-11-28 00:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0002_create_schedule_tables"
down_revision: Union[str, None] = "0001_create_users"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(
        postgresql.JSONB(astext_type=sa.Text()), "postgresql"
    )

    op.create_table(
        "locations",
        sa.Column("location_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("city", sa.String(length=100), nullable=False),
        sa.Column("city_slug", sa.String(length=64), nullable=False),
        sa.Column("label", sa.String(length=100), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("rating", sa.Float(), nullable=True),
        sa.Column("review_count", sa.Integer(), nullable=True),
        sa.Column("address", sa.String(length=512), nullable=False),
        sa.Column("opening_hours", json_type, nullable=True),
        sa.Column("phone_number", sa.String(length=64), nullable=True),
        sa.Column("website", sa.String(length=512), nullable=True),
        sa.Column("menu_url", sa.String(length=512), nullable=True),
        sa.Column("booking_url", sa.String(length=512), nullable=True),
        sa.Column("booking_time", json_type, nullable=True),
        sa.Column("google_maps_url", sa.String(length=512), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("mapbox_place_id", sa.String(length=255), nullable=True),
        sa.Column("latitude", sa.Float(), nullable=True),
        sa.Column("longitude", sa.Float(), nullable=True),
        sa.Column("is_catalog", sa.Boolean(), nullable=False),
        sa.Column("source_file", sa.String(length=100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("location_id"),
        sa.UniqueConstraint(
            "city_slug",
            "name",
            "source_file",
            name="uq_locations_catalog_entry",
        ),
    )
    op.create_index(op.f("ix_locations_city"), "locations", ["city"], unique=False)
    op.create_index(
        op.f("ix_locations_city_slug"), "locations", ["city_slug"], unique=False
    )
    op.create_index(op.f("ix_locations_label"), "locations", ["label"], unique=False)
    op.create_index(
        "ix_locations_city_slug_label",
        "locations",
        ["city_slug", "label"],
        unique=False,
    )

    op.create_table(
        "trips",
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("destination", sa.String(length=255), nullable=False),
        sa.Column("destination_slug", sa.String(length=64), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("total_budget", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("base_currency", sa.String(length=10), nullable=False),
        sa.Column("travel_style", sa.String(length=100), nullable=True),
        sa.Column("cover_image", sa.String(length=512), nullable=True),
        sa.Column("invite_token", sa.String(length=64), nullable=False),
        sa.Column("public_share_token", sa.String(length=64), nullable=True),
        sa.Column("is_public", sa.Boolean(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.user_id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("trip_id"),
        sa.UniqueConstraint("invite_token"),
        sa.UniqueConstraint("public_share_token"),
    )
    op.create_index(
        op.f("ix_trips_created_by"), "trips", ["created_by"], unique=False
    )
    op.create_index(
        op.f("ix_trips_destination_slug"),
        "trips",
        ["destination_slug"],
        unique=False,
    )

    op.create_table(
        "trip_members",
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column(
            "joined_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["trip_id"], ["trips.trip_id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.user_id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("trip_id", "user_id"),
    )

    op.create_table(
        "activities",
        sa.Column("activity_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("category", sa.String(length=100), nullable=False),
        sa.Column("location_name", sa.String(length=255), nullable=True),
        sa.Column("activity_date", sa.Date(), nullable=False),
        sa.Column("start_time", sa.String(length=10), nullable=False),
        sa.Column("end_time", sa.String(length=10), nullable=True),
        sa.Column("order_index", sa.Integer(), nullable=False),
        sa.Column("estimated_cost", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("is_outdoor", sa.Boolean(), nullable=False),
        sa.Column("transit_distance_km", sa.Float(), nullable=True),
        sa.Column("transit_duration_mins", sa.Integer(), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["location_id"], ["locations.location_id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["trip_id"], ["trips.trip_id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("activity_id"),
    )
    op.create_index(
        op.f("ix_activities_activity_date"),
        "activities",
        ["activity_date"],
        unique=False,
    )
    op.create_index(
        op.f("ix_activities_location_id"),
        "activities",
        ["location_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_activities_trip_id"), "activities", ["trip_id"], unique=False
    )

    op.create_table(
        "activity_comments",
        sa.Column("comment_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("activity_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["activity_id"], ["activities.activity_id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.user_id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("comment_id"),
    )
    op.create_index(
        op.f("ix_activity_comments_activity_id"),
        "activity_comments",
        ["activity_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_activity_comments_user_id"),
        "activity_comments",
        ["user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_activity_comments_user_id"), table_name="activity_comments"
    )
    op.drop_index(
        op.f("ix_activity_comments_activity_id"), table_name="activity_comments"
    )
    op.drop_table("activity_comments")

    op.drop_index(op.f("ix_activities_trip_id"), table_name="activities")
    op.drop_index(op.f("ix_activities_location_id"), table_name="activities")
    op.drop_index(op.f("ix_activities_activity_date"), table_name="activities")
    op.drop_table("activities")

    op.drop_table("trip_members")

    op.drop_index(op.f("ix_trips_destination_slug"), table_name="trips")
    op.drop_index(op.f("ix_trips_created_by"), table_name="trips")
    op.drop_table("trips")

    op.drop_index("ix_locations_city_slug_label", table_name="locations")
    op.drop_index(op.f("ix_locations_label"), table_name="locations")
    op.drop_index(op.f("ix_locations_city_slug"), table_name="locations")
    op.drop_index(op.f("ix_locations_city"), table_name="locations")
    op.drop_table("locations")
