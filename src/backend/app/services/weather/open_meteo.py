import logging
from dataclasses import dataclass
from datetime import datetime

import httpx

logger = logging.getLogger(__name__)

OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
OPEN_METEO_TIMEOUT_SECONDS = 5.0
HOURLY_VARIABLES = (
    "temperature_2m,"
    "precipitation_probability,"
    "weather_code,"
    "wind_speed_10m,"
    "apparent_temperature"
)


class WeatherFetchError(RuntimeError):
    """Raised when live weather or geocoding data cannot be fetched from Open-Meteo."""


@dataclass(frozen=True)
class GeocodedLocation:
    """Resolved coordinate and display label returned by Open-Meteo Geocoding API."""

    latitude: float
    longitude: float
    label: str


@dataclass(frozen=True)
class HourlyForecastPoint:
    """Single local-time hourly weather observation from Open-Meteo Forecast API."""

    local_time: datetime
    temperature_c: float | None
    apparent_temperature_c: float | None
    precipitation_probability: int | None
    weather_code: int | None
    wind_speed_kmh: float | None


def _safe_float(values: list[object], idx: int) -> float | None:
    if idx >= len(values) or values[idx] is None:
        return None
    try:
        return float(values[idx])  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


def _safe_int(values: list[object], idx: int) -> int | None:
    if idx >= len(values) or values[idx] is None:
        return None
    try:
        return int(round(float(values[idx])))  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


async def geocode_place(
    query: str,
    *,
    timeout: float = OPEN_METEO_TIMEOUT_SECONDS,
) -> GeocodedLocation | None:
    """Resolve a place name into latitude/longitude using Open-Meteo Geocoding API."""
    cleaned = query.strip()
    if not cleaned:
        return None

    params = {
        "name": cleaned,
        "count": 1,
        "language": "en",
        "format": "json",
    }
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.get(OPEN_METEO_GEOCODING_URL, params=params)
            response.raise_for_status()
            data = response.json()
    except Exception:
        logger.exception("Open-Meteo geocoding failed for query=%r.", cleaned)
        return None

    results = data.get("results") if isinstance(data, dict) else None
    if not isinstance(results, list) or not results:
        return None

    top = results[0]
    if not isinstance(top, dict):
        return None

    lat = top.get("latitude")
    lng = top.get("longitude")
    if lat is None or lng is None:
        return None

    name_parts = [
        str(part).strip()
        for part in (top.get("name"), top.get("admin1"), top.get("country"))
        if part and str(part).strip()
    ]
    label = ", ".join(dict.fromkeys(name_parts)) or cleaned
    return GeocodedLocation(
        latitude=float(lat),
        longitude=float(lng),
        label=label,
    )


async def fetch_hourly_forecast(
    latitude: float,
    longitude: float,
    timezone_name: str,
    *,
    forecast_days: int = 2,
    timeout: float = OPEN_METEO_TIMEOUT_SECONDS,
) -> list[HourlyForecastPoint]:
    """Fetch hourly weather forecasts from Open-Meteo Forecast API."""
    params = {
        "latitude": round(float(latitude), 5),
        "longitude": round(float(longitude), 5),
        "hourly": HOURLY_VARIABLES,
        "timezone": timezone_name,
        "forecast_days": forecast_days,
    }
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.get(OPEN_METEO_FORECAST_URL, params=params)
            response.raise_for_status()
            payload = response.json()
    except Exception as exc:
        logger.exception(
            "Open-Meteo forecast failed for lat=%s lng=%s tz=%s.",
            latitude,
            longitude,
            timezone_name,
        )
        raise WeatherFetchError("Failed to fetch forecast data from Open-Meteo.") from exc

    hourly = payload.get("hourly") if isinstance(payload, dict) else None
    if not isinstance(hourly, dict):
        raise WeatherFetchError("Open-Meteo returned an unexpected forecast payload.")

    raw_times = hourly.get("time") or []
    temps = hourly.get("temperature_2m") or []
    apparents = hourly.get("apparent_temperature") or []
    probs = hourly.get("precipitation_probability") or []
    codes = hourly.get("weather_code") or []
    winds = hourly.get("wind_speed_10m") or []

    points: list[HourlyForecastPoint] = []
    for idx, raw_time in enumerate(raw_times):
        try:
            local_dt = datetime.fromisoformat(str(raw_time))
        except ValueError:
            continue
        points.append(
            HourlyForecastPoint(
                local_time=local_dt,
                temperature_c=_safe_float(temps, idx),
                apparent_temperature_c=_safe_float(apparents, idx),
                precipitation_probability=_safe_int(probs, idx),
                weather_code=_safe_int(codes, idx),
                wind_speed_kmh=_safe_float(winds, idx),
            )
        )
    return points
