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
