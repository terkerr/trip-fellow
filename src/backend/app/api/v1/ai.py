from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import get_current_user
from app.core.config import GEMINI_NOT_CONFIGURED_MESSAGE, settings
from app.models.user import User
from app.schemas.ai import (
    AiCityOption,
    AiStatusResponse,
    AnalyzeTripRequest,
    AnalyzeTripResponse,
)
from app.services.gemini_client import GeminiError
from app.services.location_filter import (
    CITY_DATA_FILES,
    LocationDataNotFoundError,
    filter_locations,
    load_city_locations,
    resolve_city_option,
)
from app.services.trip_analyzer import analyze_trip_requirements

router = APIRouter(prefix="/ai", tags=["AI Trip Analysis"])


@router.get("/status", response_model=AiStatusResponse)
def get_ai_status() -> AiStatusResponse:
    """Return whether Gemini API is configured without exposing the API key."""
    configured = settings.gemini_enabled
    return AiStatusResponse(
        configured=configured,
        model=settings.GEMINI_MODEL,
        message=None if configured else GEMINI_NOT_CONFIGURED_MESSAGE,
    )


@router.get("/cities", response_model=list[AiCityOption])
def list_ai_cities() -> list[AiCityOption]:
    """Return cities that have local JSON data files for AI filtering."""
    return CITY_DATA_FILES


@router.post("/analyze-trip", response_model=AnalyzeTripResponse)
def analyze_trip(
    payload: AnalyzeTripRequest,
    current_user: User = Depends(get_current_user),  # noqa: ARG001
) -> AnalyzeTripResponse:
    """Parse natural-language trip requirements with Gemini and filter city places in Python."""
    try:
        parsed = analyze_trip_requirements(payload)
    except GeminiError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.message,
        ) from exc

    target_city = payload.city or parsed.trip_info.city
    try:
        city_option = resolve_city_option(target_city)
        raw_locations = load_city_locations(city_option)
    except LocationDataNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc

    matched_locations, unmet_hard_constraints = filter_locations(raw_locations, parsed)

    return AnalyzeTripResponse(
        parsed=parsed,
        city=city_option.city,
        data_file=city_option.data_file,
        total_available=len(raw_locations),
        total_matched=len(matched_locations),
        unmet_hard_constraints=unmet_hard_constraints,
        locations=matched_locations,
    )
