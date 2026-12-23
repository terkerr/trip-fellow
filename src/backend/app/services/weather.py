"""Weather forecast & outdoor risk alert service (OpenWeather + deterministic fallback, UC 2.13)."""

from __future__ import annotations

import hashlib
import logging
from datetime import date, timedelta
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.seed import CITY_CENTERS, resolve_city_meta
from app.models.planner import WeatherAlert
from app.models.trip import Trip
from app.models.user import User
from app.schemas.planner import (
    DayWeatherForecast,
    TripWeatherResponse,
    WeatherAlertItem,
)

logger = logging.getLogger(__name__)

_CITY_CLIMATE_BASE: dict[str, tuple[float, int]] = {
    "dalat": (20.5, 65),
    "hanoi": (24.0, 45),
    "hue": (25.5, 70),
    "nhatrang": (28.5, 35),
    "vungtau": (29.0, 40),
}


def _deterministic_day_forecast(
    destination: str,
    city_slug: str | None,
    target_date: date,
) -> dict[str, Any]:
    """Produce a realistic deterministic forecast when OpenWeather API is unavailable."""
    base_temp, base_rain = _CITY_CLIMATE_BASE.get(city_slug or "", (26.0, 45))
    seed_str = f"{(city_slug or destination).strip().lower()}:{target_date.isoformat()}"
    digest = hashlib.sha256(seed_str.encode("utf-8")).digest()
    temp_delta = ((digest[0] % 7) - 3) * 0.8
    rain_offset = (digest[1] % 55) - 15
    precip = max(5, min(95, base_rain + rain_offset))
    temp_c = round(base_temp + temp_delta, 1)

    if precip >= 80:
        condition = "storm"
        severity = "high"
        summary = f"Thunderstorm risk ({precip}% rain, {temp_c}°C). Consider indoor alternatives."
    elif precip >= 60:
        condition = "rain"
        severity = "warning"
        summary = f"Likely rain showers ({precip}% rain, {temp_c}°C). Bring rain gear for outdoor stops."
    elif precip >= 35:
        condition = "cloudy"
        severity = "info"
        summary = f"Partly cloudy ({precip}% rain chance, {temp_c}°C). Pleasant travel conditions."
    else:
        condition = "clear"
        severity = "info"
        summary = f"Clear skies ({precip}% rain chance, {temp_c}°C). Great for outdoor exploration."

    return {
        "condition": condition,
        "temperature_c": temp_c,
        "precipitation_prob": precip,
        "severity": severity,
        "summary": summary,
    }


def _fetch_openweather_forecast(lat: float, lon: float) -> dict[date, dict[str, Any]]:
    """Fetch 5-day / 3-hour forecast from OpenWeather and aggregate by calendar date."""
    response = httpx.get(
        "https://api.openweathermap.org/data/2.5/forecast",
        params={
            "lat": lat,
            "lon": lon,
            "appid": settings.OPENWEATHER_API_KEY,
            "units": "metric",
        },
        timeout=6.0,
    )
    response.raise_for_status()
    payload = response.json()
    grouped: dict[date, list[dict[str, Any]]] = {}
    for entry in payload.get("list") or []:
        dt_txt = str(entry.get("dt_txt", ""))[:10]
        if len(dt_txt) != 10:
            continue
        d = date.fromisoformat(dt_txt)
        grouped.setdefault(d, []).append(entry)

    result: dict[date, dict[str, Any]] = {}
    for d, items in grouped.items():
        temps = [float(i["main"]["temp"]) for i in items if "main" in i and "temp" in i["main"]]
        pops = [int(round(float(i.get("pop", 0.0)) * 100)) for i in items]
        weather_mains = [
            str((i.get("weather") or [{}])[0].get("main", "Clear")).lower()
            for i in items
        ]
        max_pop = max(pops) if pops else 0
        avg_temp = round(sum(temps) / len(temps), 1) if temps else 25.0

        if any("thunder" in w or "storm" in w for w in weather_mains) or max_pop >= 80:
            condition, severity = "storm", "high"
            summary = f"Storm forecast ({max_pop}% rain, {avg_temp}°C). Review outdoor stops."
        elif any("rain" in w or "drizzle" in w for w in weather_mains) or max_pop >= 60:
            condition, severity = "rain", "warning"
            summary = f"Rain expected ({max_pop}% rain, {avg_temp}°C). Pack rain protection."
        elif any("cloud" in w for w in weather_mains):
            condition, severity = "cloudy", "info"
            summary = f"Cloudy ({max_pop}% rain chance, {avg_temp}°C)."
        else:
            condition, severity = "clear", "info"
            summary = f"Clear weather ({max_pop}% rain chance, {avg_temp}°C)."

        result[d] = {
            "condition": condition,
            "temperature_c": avg_temp,
            "precipitation_prob": max_pop,
            "severity": severity,
            "summary": summary,
        }
    return result


def get_trip_weather_and_alerts(
    db: Session,
    trip: Trip,
    current_user: User,
    *,
    force_condition: str | None = None,
) -> TripWeatherResponse:
    """Fetch forecasts for trip dates, persist outdoor risk alerts, and respect user prefs."""
    duration_days = (trip.end_date - trip.start_date).days + 1
    city_meta = resolve_city_meta(trip.destination)
    city_slug = trip.destination_slug or (city_meta["city_slug"] if city_meta else None)
    coords = CITY_CENTERS.get(city_slug or "", (16.0544, 108.2022))

    provider = "openweather" if settings.openweather_enabled else "deterministic_local"
    fallback_notice: str | None = None
    live_forecasts: dict[date, dict[str, Any]] = {}

    if settings.openweather_enabled:
        try:
            live_forecasts = _fetch_openweather_forecast(coords[0], coords[1])
        except Exception as exc:
            logger.warning("OpenWeather request failed; using fallback forecast: %s", exc)
            provider = "deterministic_fallback"
            fallback_notice = (
                "Live OpenWeather service unavailable; showing deterministic seasonal forecast."
            )

    today = date.today()
    horizon_limit = today + timedelta(days=7)

    existing_alerts = db.scalars(
        select(WeatherAlert).where(WeatherAlert.trip_id == trip.trip_id)
    ).all()
    existing_by_key = {
        (a.activity_id, a.alert_date): a for a in existing_alerts
    }
    activity_titles = {a.activity_id: a.title for a in trip.activities}

    day_forecasts: list[DayWeatherForecast] = []
    active_alert_rows: list[WeatherAlert] = []

    for d_idx in range(duration_days):
        f_date = trip.start_date + timedelta(days=d_idx)
        is_extended = f_date > horizon_limit
        day_acts = [a for a in trip.activities if a.activity_date == f_date]
        outdoor_acts = [a for a in day_acts if a.is_outdoor]

        if force_condition in {"storm", "rain", "clear"}:
            if force_condition == "storm":
                fc = {
                    "condition": "storm",
                    "temperature_c": 21.0,
                    "precipitation_prob": 90,
                    "severity": "high",
                    "summary": "Severe storm alert (90% rain, 21.0°C). Move outdoor plans indoors.",
                }
            elif force_condition == "rain":
                fc = {
                    "condition": "rain",
                    "temperature_c": 22.5,
                    "precipitation_prob": 75,
                    "severity": "warning",
                    "summary": "Rain showers expected (75% rain, 22.5°C). Review outdoor stops.",
                }
            else:
                fc = {
                    "condition": "clear",
                    "temperature_c": 25.0,
                    "precipitation_prob": 10,
                    "severity": "info",
                    "summary": "Clear skies (10% rain chance, 25.0°C). Ideal outdoor weather.",
                }
        elif f_date in live_forecasts:
            fc = live_forecasts[f_date]
        else:
            fc = _deterministic_day_forecast(trip.destination, city_slug, f_date)
            if is_extended:
                fc = {
                    **fc,
                    "summary": (
                        f"Extended forecast not yet available for {f_date.isoformat()}; "
                        f"seasonal estimate: {fc['temperature_c']}°C, {fc['precipitation_prob']}% rain chance."
                    ),
                }

        day_forecasts.append(
            DayWeatherForecast(
                day_index=d_idx,
                forecast_date=f_date,
                condition=fc["condition"],
                temperature_c=fc["temperature_c"],
                precipitation_prob=fc["precipitation_prob"],
                severity=fc["severity"],
                is_extended_horizon=is_extended,
                outdoor_activity_count=len(outdoor_acts),
                summary=fc["summary"],
            )
        )

        # Persist risk alerts ONLY for outdoor activities on rain/storm days
        if fc["condition"] in {"rain", "storm"} and outdoor_acts:
            for act in outdoor_acts:
                key = (act.activity_id, f_date)
                msg = (
                    f"{fc['condition'].title()} risk ({fc['precipitation_prob']}% rain, "
                    f"{fc['temperature_c']}°C) affects outdoor stop \"{act.title}\" on Day {d_idx + 1}."
                )
                alert = existing_by_key.get(key)
                if alert is None:
                    alert = WeatherAlert(
                        trip_id=trip.trip_id,
                        activity_id=act.activity_id,
                        alert_date=f_date,
                        condition=fc["condition"],
                        severity=fc["severity"],
                        temperature_c=fc["temperature_c"],
                        precipitation_prob=fc["precipitation_prob"],
                        message=msg,
                        dismissed=False,
                    )
                    db.add(alert)
                    existing_by_key[key] = alert
                else:
                    alert.condition = fc["condition"]
                    alert.severity = fc["severity"]
                    alert.temperature_c = fc["temperature_c"]
                    alert.precipitation_prob = fc["precipitation_prob"]
                    alert.message = msg
                active_alert_rows.append(alert)

    db.commit()
    for row in active_alert_rows:
        db.refresh(row)

    notif_prefs = current_user.notification_preferences or {}
    notifications_muted = notif_prefs.get("weather_alerts") is False

    serialized_alerts = [
        WeatherAlertItem(
            alert_id=row.alert_id,
            trip_id=row.trip_id,
            activity_id=row.activity_id,
            activity_title=activity_titles.get(row.activity_id) if row.activity_id else None,
            alert_date=row.alert_date,
            condition=row.condition,
            severity=row.severity,
            temperature_c=row.temperature_c,
            precipitation_prob=row.precipitation_prob,
            message=row.message,
            dismissed=row.dismissed,
            fetched_at=row.fetched_at,
        )
        for row in active_alert_rows
    ]

    return TripWeatherResponse(
        trip_id=trip.trip_id,
        destination=trip.destination,
        provider=provider,
        notifications_muted=notifications_muted,
        fallback_notice=fallback_notice,
        days=day_forecasts,
        alerts=serialized_alerts,
    )
