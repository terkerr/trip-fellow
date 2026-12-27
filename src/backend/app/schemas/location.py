import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator

from app.core.seed import catalog_estimates


class LocationResponse(BaseModel):
    """Location catalog or custom place payload."""

    model_config = ConfigDict(from_attributes=True)

    location_id: uuid.UUID
    city: str
    city_slug: str
    label: str
    name: str
    rating: float | None = None
    review_count: int | None = None
    address: str
    opening_hours: list[str] | None = None
    phone_number: str | None = None
    website: str | None = None
    menu_url: str | None = None
    booking_url: str | None = None
    booking_time: list[str] | None = None
    google_maps_url: str | None = None
    description: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    is_catalog: bool
    created_at: datetime

    @computed_field
    @property
    def coordinates_estimated(self) -> bool:
        """Mark catalog fallback coordinates so pins do not imply surveyed accuracy."""
        return self.is_catalog and (self.city_slug, self.name) in catalog_estimates()


class LocationCreateRequest(BaseModel):
    """Create a custom place for itinerary activities."""

    city: str = Field(default="Custom", min_length=1, max_length=100)
    label: str = Field(default="địa điểm tham quan", min_length=1, max_length=100)
    name: str = Field(..., min_length=1, max_length=255)
    address: str = Field(..., min_length=1, max_length=512)
    opening_hours: list[str] | None = None
    phone_number: str | None = Field(default=None, max_length=64)
    website: str | None = Field(default=None, max_length=512)
    google_maps_url: str | None = Field(default=None, max_length=512)
    description: str | None = None
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)

    @field_validator("city", "label", "name", "address")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank.")
        return cleaned


class DestinationSummaryResponse(BaseModel):
    """Summary metadata for each seeded destination city."""

    city: str
    city_slug: str
    cover_image: str
    total_places: int
    labels: list[str]
