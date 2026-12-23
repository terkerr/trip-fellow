"""Pydantic v2 schemas for Weather Alerts (UC 2.13) and AI Itinerary Generation/Import (UC 2.15 & 2.16)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


# ---------------------------------------------------------------------------
# UC 2.13 — Weather Alerts
# ---------------------------------------------------------------------------


class WeatherAlertItem(BaseModel):
    """Serialized WeatherAlert database record."""

    model_config = ConfigDict(from_attributes=True)

    alert_id: uuid.UUID
    trip_id: uuid.UUID
    activity_id: uuid.UUID | None = None
    activity_title: str | None = None
    alert_date: date
    condition: str
    severity: str
    temperature_c: float | None = None
    precipitation_prob: int | None = None
    message: str
    dismissed: bool
    fetched_at: datetime


class DayWeatherForecast(BaseModel):
    """Daily weather forecast summary for a trip day."""

    day_index: int
    forecast_date: date
    condition: str
    temperature_c: float
    precipitation_prob: int
    severity: str
    is_extended_horizon: bool = False
    outdoor_activity_count: int = 0
    summary: str


class TripWeatherResponse(BaseModel):
    """Weather forecast and outdoor risk alert response for a trip."""

    trip_id: uuid.UUID
    destination: str
    provider: str
    notifications_muted: bool = False
    fallback_notice: str | None = None
    days: list[DayWeatherForecast]
    alerts: list[WeatherAlertItem]


# ---------------------------------------------------------------------------
# UC 2.15 & UC 2.16 — AI Itinerary Generation & Import
# ---------------------------------------------------------------------------


class AiGenerateRequest(BaseModel):
    """Request payload for generating a structured AI itinerary draft."""

    destination: str = Field(..., min_length=1, max_length=255)
    duration_days: int = Field(..., ge=1, le=30)
    budget: Decimal = Field(default=Decimal("5000000"), ge=Decimal("0"))
    travel_style: str = Field(default="Slow & local", min_length=1, max_length=100)
    prompt_text: str = Field(default="", max_length=1000)

    @field_validator("destination", "travel_style")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank.")
        return cleaned

    @field_validator("prompt_text")
    @classmethod
    def validate_prompt_text(cls, value: str) -> str:
        cleaned = value.strip()
        lowered = cleaned.lower()
        blocked_patterns = (
            "ignore previous instructions",
            "ignore all previous",
            "system prompt:",
            "reveal system prompt",
            "<script",
        )
        for pattern in blocked_patterns:
            if pattern in lowered:
                raise ValueError("Prompt contains disallowed control or script instructions.")
        return cleaned


class AiDraftActivity(BaseModel):
    """Single AI-suggested activity item ready for preview and selective import."""

    draft_id: str
    day_index: int = Field(..., ge=0, le=29)
    start_time: str = Field(..., pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end_time: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    title: str = Field(..., min_length=1, max_length=255)
    location_id: uuid.UUID | None = None
    location_name: str | None = None
    category: str = Field(default="địa điểm tham quan", max_length=100)
    estimated_cost: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    description: str | None = None
    is_outdoor: bool = False


class AiGenerateResponse(BaseModel):
    """Structured AI itinerary preview returned without mutating the workspace."""

    prompt_id: uuid.UUID
    provider: str
    destination: str
    duration_days: int
    budget: Decimal
    travel_style: str
    total_estimated_cost: Decimal
    summary: str
    items: list[AiDraftActivity]


class AiImportItem(BaseModel):
    """Selected activity item submitted for AI itinerary import."""

    day_index: int = Field(..., ge=0, le=29)
    start_time: str = Field(..., pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end_time: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    title: str = Field(..., min_length=1, max_length=255)
    location_id: uuid.UUID | None = None
    location_name: str | None = None
    category: str = Field(default="địa điểm tham quan", max_length=100)
    estimated_cost: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    description: str | None = None
    is_outdoor: bool = False


class AiImportRequest(BaseModel):
    """Payload to import selected AI-generated itinerary items into a trip."""

    prompt_id: uuid.UUID | None = None
    mode: Literal["append", "replace"] = "append"
    items: list[AiImportItem] = Field(..., min_length=1, max_length=200)
