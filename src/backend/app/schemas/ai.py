from datetime import date as DateType
from typing import Literal

from pydantic import BaseModel, Field


class AdvancedPreferencesInput(BaseModel):
    """Optional soft preferences from the expandable frontend form."""

    indoor_outdoor: Literal["indoor", "outdoor", "mixed"] | None = None
    crowd_level: Literal["low", "high"] | None = None
    travel_pace: Literal["relaxed", "balanced", "explore"] | None = None
    low_walking: bool = False
    family_friendly: bool = False
    low_weather_dependency: bool = False
    prefer_free_or_budget: bool = False


class AnalyzeTripRequest(BaseModel):
    """User prompt combined with structured form inputs for AI analysis."""

    prompt: str = Field(..., min_length=3, max_length=2000)
    city: str | None = Field(default=None, max_length=100)
    duration_days: int | None = Field(default=None, ge=1, le=30)
    budget: float | None = Field(default=None, ge=0)
    currency: str = Field(default="VND", max_length=10)
    travelers_group: str | None = Field(default=None, max_length=100)
    interests: list[str] = Field(default_factory=list, max_length=20)
    vegetarian_only: bool = False
    advanced_preferences: AdvancedPreferencesInput | None = None


class TripInfoParsed(BaseModel):
    """High-level trip metadata extracted from prompt + form."""

    city: str | None = None
    duration_days: int | None = None
    budget: float | None = None
    currency: str = "VND"
    travelers_group: str | None = None
    travel_pace: str | None = None


class HardConstraintsParsed(BaseModel):
    """Mandatory requirements that must not be silently ignored."""

    must_visit: list[str] = Field(default_factory=list)
    must_visit_schedule: list[str] = Field(default_factory=list)
    avoid_categories: list[str] = Field(default_factory=list)
    avoid_tags: list[str] = Field(default_factory=list)
    avoid_places: list[str] = Field(default_factory=list)
    vegetarian_only: bool = False


class SoftPreferencesParsed(BaseModel):
    """Soft preferences used to score and prioritize locations, never hard-drop."""

    interests: list[str] = Field(default_factory=list)
    categories: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    price_levels: list[str] = Field(default_factory=list)
    suitable_for: list[str] = Field(default_factory=list)
    preferred_places: list[str] = Field(default_factory=list)
    indoor_outdoor: str | None = None
    crowd_level: str | None = None
    travel_pace: str | None = None
    low_walking: bool = False
    family_friendly: bool = False
    low_weather_dependency: bool = False
    prefer_free_or_budget: bool = False


class ParsedTripRequirements(BaseModel):
    """Unified JSON output produced by Gemini trip requirement analysis."""

    trip_info: TripInfoParsed = Field(default_factory=TripInfoParsed)
    hard_constraints: HardConstraintsParsed = Field(default_factory=HardConstraintsParsed)
    preferences: SoftPreferencesParsed = Field(default_factory=SoftPreferencesParsed)
    notes: str | None = None


class EstimatedVisitDuration(BaseModel):
    """Estimated visit duration in minutes."""

    min_minutes: int | None = None
    max_minutes: int | None = None
    recommended_minutes: int | None = None


class FilteredLocationItem(BaseModel):
    """Trimmed location fields prepared for the next itinerary-generation step."""

    id: str
    name: str
    label: str | None = None
    category: str | None = None
    rating: float | None = None
    opening_hours: list[str] | None = None
    estimated_visit_duration: EstimatedVisitDuration | None = None
    price_level: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    description: str | None = None
    match_type: Literal["must_visit", "preferred", "filtered"] = "filtered"
    match_reasons: list[str] = Field(default_factory=list)
    score: int = 0


class AiCityOption(BaseModel):
    """Supported city backed by a JSON dataset file."""

    city: str
    city_slug: str
    data_file: str


class AiStatusResponse(BaseModel):
    """Gemini integration availability without exposing API credentials."""

    configured: bool
    model: str
    message: str | None = None


class AnalyzeTripResponse(BaseModel):
    """Combined AI analysis JSON, unmet hard constraints, and Python-scored locations."""

    parsed: ParsedTripRequirements
    city: str
    data_file: str
    total_available: int
    total_matched: int
    unmet_hard_constraints: list[str] = Field(default_factory=list)
    locations: list[FilteredLocationItem]


class GenerateItineraryRequest(AnalyzeTripRequest):
    """Request to analyze trip requirements and generate a preview itinerary."""

    start_date: DateType | None = None
    variation_seed: int | None = None


class ItineraryActivityPreview(BaseModel):
    """Single validated stop inside an AI-generated day preview."""

    location_id: str
    name: str
    label: str | None = None
    category: str | None = None
    start_time: str = "09:00"
    end_time: str | None = None
    duration_minutes: int | None = None
    description: str | None = None
    reason: str | None = None
    match_type: Literal["must_visit", "preferred", "suggested"] = "suggested"
    estimated_cost: float = 0.0
    latitude: float | None = None
    longitude: float | None = None
    is_outdoor: bool = False
    is_generic: bool = False


class ItineraryDayPreview(BaseModel):
    """Single day in an AI-generated itinerary preview."""

    day_number: int = Field(..., ge=1)
    day_index: int = Field(..., ge=0)
    date: DateType | None = None
    title: str
    summary: str | None = None
    activities: list[ItineraryActivityPreview] = Field(default_factory=list)


class GenerateItineraryResponse(BaseModel):
    """Complete AI itinerary preview (not yet persisted to PostgreSQL)."""

    title: str
    summary: str | None = None
    city: str
    data_file: str
    duration_days: int
    budget: float | None = None
    currency: str = "VND"
    travelers_group: str | None = None
    travel_pace: str | None = None
    start_date: DateType | None = None
    days: list[ItineraryDayPreview] = Field(default_factory=list)
    unmet_hard_constraints: list[str] = Field(default_factory=list)
    notes: str | None = None


class ConfirmAiTripRequest(BaseModel):
    """Payload submitted when the user clicks Confirm on an AI itinerary preview."""

    title: str = Field(..., min_length=1, max_length=255)
    destination: str = Field(..., min_length=1, max_length=255)
    description: str | None = None
    start_date: DateType | None = None
    duration_days: int = Field(..., ge=1, le=30)
    total_budget: float = Field(default=0.0, ge=0)
    base_currency: str = Field(default="VND", min_length=3, max_length=10)
    travel_style: str | None = Field(default=None, max_length=100)
    days: list[ItineraryDayPreview] = Field(default_factory=list)
