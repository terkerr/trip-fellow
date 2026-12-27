import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

from app.schemas.activity import ActivityResponse, TIME_PATTERN


class InitialActivityInput(BaseModel):
    """Activity seed item provided when creating a new trip workspace."""

    location_id: uuid.UUID | None = None
    title: str | None = Field(default=None, max_length=255)
    description: str | None = None
    category: str | None = Field(default=None, max_length=100)
    location_name: str | None = Field(default=None, max_length=255)
    day_index: int = Field(default=0, ge=0, le=60)
    start_time: str = Field(default="09:00", pattern=TIME_PATTERN)
    end_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    estimated_cost: Decimal = Field(default=Decimal("0.00"), ge=0)
    is_outdoor: bool | None = None
    order_index: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_title_or_location(self) -> "InitialActivityInput":
        if self.location_id is None and not (self.title and self.title.strip()):
            raise ValueError("Either location_id or title is required for each initial activity.")
        if self.end_time is not None and self.end_time < self.start_time:
            raise ValueError("end_time must be equal to or after start_time.")
        return self


class TripCreateRequest(BaseModel):
    """Payload to create a trip workspace and optional initial schedule."""

    title: str = Field(..., min_length=1, max_length=255)
    destination: str = Field(..., min_length=1, max_length=255)
    description: str | None = None
    start_date: date
    end_date: date
    total_budget: Decimal = Field(default=Decimal("0.00"), ge=0)
    base_currency: str = Field(default="VND", min_length=3, max_length=10)
    travel_style: str | None = Field(default=None, max_length=100)
    initial_activities: list[InitialActivityInput] = Field(default_factory=list, max_length=200)

    @field_validator("title", "destination")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned

    @field_validator("base_currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        return value.strip().upper()

    @field_validator("description", "travel_style")
    @classmethod
    def strip_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_dates(self) -> "TripCreateRequest":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date.")
        duration_days = (self.end_date - self.start_date).days + 1
        if duration_days > 30:
            raise ValueError("Trip duration cannot exceed 30 days.")
        for item in self.initial_activities:
            if item.day_index >= duration_days:
                raise ValueError(
                    f"Initial activity day_index {item.day_index} exceeds trip duration ({duration_days} days)."
                )
        return self


class TripUpdateRequest(BaseModel):
    """Payload to update an existing trip's metadata or dates."""

    title: str | None = Field(default=None, min_length=1, max_length=255)
    destination: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    total_budget: Decimal | None = Field(default=None, ge=0)
    base_currency: str | None = Field(default=None, min_length=3, max_length=10)
    travel_style: str | None = Field(default=None, max_length=100)
    version: int | None = Field(default=None, ge=1)

    @field_validator("title", "destination", "description", "travel_style")
    @classmethod
    def strip_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("base_currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip().upper()


class TripMemberResponse(BaseModel):
    """Trip collaborator summary."""

    user_id: uuid.UUID
    full_name: str
    email: str
    avatar_url: str | None = None
    role: str
    joined_at: datetime


class TripMemberRoleUpdateRequest(BaseModel):
    """Update a trip collaborator's workspace role."""

    role: Literal["leader", "co_leader", "member"]
    confirm_transfer: bool = False


class LinkPolicy(BaseModel):
    """Whether a shared link creates a request or immediately admits a user."""

    requires_approval: bool


class PendingJoin(BaseModel):
    """Acknowledgement without disclosing the member-only trip response."""

    status: Literal["pending"] = "pending"


class RequestDecision(BaseModel):
    """Decision made by a manager for a single pending request."""

    approve: bool


class TripRequestResponse(BaseModel):
    """Manager view of a pending request."""

    request_id: uuid.UUID
    kind: Literal["join", "promotion"]
    user_id: uuid.UUID
    full_name: str
    email: str
    requested_by_name: str
    created_at: datetime


class TripLeaveRequest(BaseModel):
    """Optional successor leader ID when the sole leader leaves a multi-member trip."""

    new_leader_id: uuid.UUID | None = None


class TripEmailInviteRequest(BaseModel):
    """Invite a specific traveler account by email address."""

    email: EmailStr

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class TripInvitationResponse(BaseModel):
    """Pending or accepted email-targeted invitation record."""

    model_config = ConfigDict(from_attributes=True)

    invitation_id: uuid.UUID
    trip_id: uuid.UUID
    invited_email: str
    invite_token: str
    status: str
    created_at: datetime
    accepted_at: datetime | None = None


class MyPendingInvitationResponse(BaseModel):
    """Pending trip invitation addressed to the currently authenticated user's email."""

    invitation_id: uuid.UUID
    invite_token: str
    trip_id: uuid.UUID
    trip_code: str
    title: str
    destination: str
    start_date: date
    end_date: date
    duration_days: int
    inviter_name: str
    created_at: datetime


class TripInvitePreviewResponse(BaseModel):
    """Safe preview metadata for a shareable trip invitation token."""

    trip_id: uuid.UUID
    trip_code: str
    title: str
    destination: str
    start_date: date
    end_date: date
    duration_days: int
    member_count: int
    leader_name: str
    requires_approval: bool
    request_pending: bool
    already_member: bool
    current_role: str | None = None


class TripSummaryResponse(BaseModel):
    """Trip summary card payload for My Trips and Overview views."""

    model_config = ConfigDict(from_attributes=True)

    trip_id: uuid.UUID
    trip_code: str
    created_by: uuid.UUID
    title: str
    destination: str
    destination_slug: str | None = None
    description: str | None = None
    start_date: date
    end_date: date
    duration_days: int
    total_budget: Decimal
    base_currency: str
    travel_style: str | None = None
    cover_image: str | None = None
    invite_token: str | None = None
    link_requires_approval: bool | None = None
    is_public: bool
    version: int
    created_at: datetime
    updated_at: datetime
    status: str
    role: str
    member_count: int
    activity_count: int
    estimated_activities_cost: Decimal
    my_spent: Decimal = Decimal("0.00")
    total_spent: Decimal = Decimal("0.00")
    expense_count: int = 0


class TripDetailResponse(TripSummaryResponse):
    """Full trip workspace payload including members, pending invites, and ordered itinerary."""

    members: list[TripMemberResponse]
    pending_requests: list[TripRequestResponse] = Field(default_factory=list)
    pending_invitations: list[TripInvitationResponse] = Field(default_factory=list)
    activities: list[ActivityResponse]


class TripImportActivityInput(BaseModel):
    """Activity entry accepted when importing a JSON itinerary."""

    day_index: int | None = Field(default=None, ge=0, le=60)
    activity_date: date | None = None
    start_time: str = Field(default="09:00", pattern=TIME_PATTERN)
    end_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    title: str = Field(..., min_length=1, max_length=255)
    location_id: uuid.UUID | None = None
    location_name: str | None = Field(default=None, max_length=255)
    category: str = Field(default="địa điểm tham quan", min_length=1, max_length=100)
    estimated_cost: Decimal = Field(default=Decimal("0.00"), ge=0)
    description: str | None = None
    is_outdoor: bool = False

    @model_validator(mode="after")
    def validate_day_or_date(self) -> "TripImportActivityInput":
        if self.day_index is None and self.activity_date is None:
            raise ValueError("Imported activity must specify day_index or activity_date.")
        return self


class TripImportRequest(BaseModel):
    """JSON itinerary import payload."""

    version: int = Field(default=1, ge=1, le=10)
    replace_existing: bool = True
    activities: list[TripImportActivityInput] = Field(..., max_length=200)


class TripImportNewRequest(BaseModel):
    """Payload to create a brand-new trip workspace directly from an exported Trip JSON."""

    title: str = Field(..., min_length=1, max_length=255)
    destination: str = Field(..., min_length=1, max_length=255)
    description: str | None = None
    start_date: date
    end_date: date
    total_budget: Decimal = Field(default=Decimal("0.00"), ge=0)
    base_currency: str = Field(default="VND", min_length=3, max_length=10)
    travel_style: str | None = Field(default=None, max_length=100)
    activities: list[TripImportActivityInput] = Field(default_factory=list, max_length=200)

    @field_validator("title", "destination")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned

    @field_validator("base_currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        return value.strip().upper()

    @field_validator("description", "travel_style")
    @classmethod
    def strip_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_dates(self) -> "TripImportNewRequest":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date.")
        duration_days = (self.end_date - self.start_date).days + 1
        if duration_days > 30:
            raise ValueError("Trip duration cannot exceed 30 days.")
        return self
