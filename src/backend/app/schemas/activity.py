import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.location import LocationResponse

TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"


class ActivityCreateRequest(BaseModel):
    """Create a new scheduled activity inside a trip day."""

    location_id: uuid.UUID | None = None
    title: str | None = Field(default=None, max_length=255)
    description: str | None = None
    category: str | None = Field(default=None, max_length=100)
    location_name: str | None = Field(default=None, max_length=255)
    activity_date: date | None = None
    day_index: int | None = Field(default=None, ge=0, le=60)
    start_time: str = Field(default="09:00", pattern=TIME_PATTERN)
    end_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    order_index: int | None = Field(default=None, ge=0)
    estimated_cost: Decimal = Field(default=Decimal("0.00"), ge=0)
    is_outdoor: bool | None = None

    @field_validator("title", "category", "location_name", "description")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_fields(self) -> "ActivityCreateRequest":
        if self.location_id is None and not self.title:
            raise ValueError("Activity title is required when no catalog location is selected.")
        if self.activity_date is None and self.day_index is None:
            raise ValueError("Either activity_date or day_index must be provided.")
        if self.end_time is not None and self.end_time < self.start_time:
            raise ValueError("end_time must be equal to or after start_time.")
        return self


class ActivityUpdateRequest(BaseModel):
    """Update fields on an existing itinerary activity."""

    location_id: uuid.UUID | None = None
    clear_location: bool = False
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    category: str | None = Field(default=None, min_length=1, max_length=100)
    location_name: str | None = Field(default=None, max_length=255)
    activity_date: date | None = None
    day_index: int | None = Field(default=None, ge=0, le=60)
    start_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    end_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    order_index: int | None = Field(default=None, ge=0)
    estimated_cost: Decimal | None = Field(default=None, ge=0)
    is_outdoor: bool | None = None
    version: int | None = Field(default=None, ge=1)

    @field_validator("title", "category", "location_name", "description")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ActivityReorderItem(BaseModel):
    """Target day and position for an activity during drag-and-drop reordering."""

    activity_id: uuid.UUID
    activity_date: date | None = None
    day_index: int | None = Field(default=None, ge=0, le=60)
    order_index: int = Field(..., ge=0)

    @model_validator(mode="after")
    def validate_day_target(self) -> "ActivityReorderItem":
        if self.activity_date is None and self.day_index is None:
            raise ValueError("Either activity_date or day_index must be provided.")
        return self


class ActivityReorderRequest(BaseModel):
    """Batch reorder payload for moving/resequencing trip activities."""

    items: list[ActivityReorderItem] = Field(..., min_length=1)


class ActivityCommentCreateRequest(BaseModel):
    """Create a discussion comment on a scheduled activity."""

    content: str = Field(..., min_length=1, max_length=2000)

    @field_validator("content")
    @classmethod
    def strip_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Comment cannot be empty.")
        return cleaned


class ActivityCommentResponse(BaseModel):
    """Comment entry displayed in the activity discussion drawer."""

    model_config = ConfigDict(from_attributes=True)

    comment_id: uuid.UUID
    activity_id: uuid.UUID
    user_id: uuid.UUID
    author_name: str
    author_email: str
    content: str
    created_at: datetime


class ActivityResponse(BaseModel):
    """Serialized itinerary activity with optional linked catalog location."""

    model_config = ConfigDict(from_attributes=True)

    activity_id: uuid.UUID
    trip_id: uuid.UUID
    location_id: uuid.UUID | None = None
    title: str
    description: str | None = None
    category: str
    location_name: str | None = None
    activity_date: date
    day_index: int
    start_time: str
    end_time: str | None = None
    order_index: int
    estimated_cost: Decimal
    is_outdoor: bool
    transit_distance_km: float | None = None
    transit_duration_mins: int | None = None
    version: int
    created_at: datetime
    updated_at: datetime
    comments_count: int = 0
    location: LocationResponse | None = None
