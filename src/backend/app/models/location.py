import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

_JSONListType = JSON().with_variant(JSONB(astext_type=Text()), "postgresql")


class Location(Base):
    """Curated catalog destinations (seeded from JSON) and user-added places."""

    __tablename__ = "locations"
    __table_args__ = (
        Index("ix_locations_city_slug_label", "city_slug", "label"),
        UniqueConstraint(
            "city_slug",
            "name",
            "source_file",
            name="uq_locations_catalog_entry",
        ),
    )

    location_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    city: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    city_slug: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    label: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    rating: Mapped[float | None] = mapped_column(Float, nullable=True)
    review_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    address: Mapped[str] = mapped_column(String(512), nullable=False)
    opening_hours: Mapped[list[str] | None] = mapped_column(_JSONListType, nullable=True)
    phone_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    website: Mapped[str | None] = mapped_column(String(512), nullable=True)
    menu_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    booking_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    booking_time: Mapped[list[str] | None] = mapped_column(_JSONListType, nullable=True)
    google_maps_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    mapbox_place_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_catalog: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    source_file: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
