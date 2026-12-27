import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core import database
from app.models.activity import Activity
from app.models.notification import WeatherAlertState
from app.models.trip import Trip
from app.services.notifications.dispatcher import dispatch_trip_event, is_category_enabled
from app.services.notifications.types import (
    NotificationCategory,
    NotificationEvent,
    NotificationEventType,
)
from app.services.weather.open_meteo import (
    HourlyForecastPoint,
    WeatherFetchError,
    fetch_hourly_forecast,
    geocode_place,
)
from app.services.weather.wmo_codes import (
    describe_wmo_code,
    is_severe_wmo_code,
    wmo_severity_rank,
)

logger = logging.getLogger(__name__)

ALERT_LOOKAHEAD_HOURS = 6
ALERT_RAIN_PROB_THRESHOLD = 70
ALERT_COOLDOWN = timedelta(hours=3)
WAKING_HOUR_START = 6
WAKING_HOUR_END = 21  # Exclusive: active during 06:00–20:59 local time


@dataclass(frozen=True)
class ResolvedCoordinates:
    latitude: float
    longitude: float
    label: str
    source: str  # "activity" | "trip_cache" | "geocoding"


@dataclass(frozen=True)
class PeriodSummary:
    label: str
    temp_min: float | None
    temp_max: float | None
    max_rain_prob: int
    max_wind_kmh: float
    weather_code: int | None
    description: str
    emoji: str

    def format_line(self) -> str:
        temp_text = (
            f"{self.temp_min:.0f}–{self.temp_max:.0f}°C"
            if self.temp_min is not None and self.temp_max is not None
            else "N/A"
        )
        return (
            f"{self.emoji} {self.description}, {temp_text}, "
            f"rain {self.max_rain_prob}%, wind {self.max_wind_kmh:.0f} km/h"
        )


def _safe_zoneinfo(timezone_name: str | None) -> ZoneInfo:
    if timezone_name:
        try:
            return ZoneInfo(timezone_name)
        except ZoneInfoNotFoundError:
            logger.warning("Invalid trip timezone %r; falling back to Asia/Ho_Chi_Minh.", timezone_name)
    return ZoneInfo("Asia/Ho_Chi_Minh")


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _get_or_create_alert_state(db: Session, trip: Trip) -> WeatherAlertState:
    if trip.weather_alert_state is not None:
        return trip.weather_alert_state
    state = db.scalar(
        select(WeatherAlertState).where(WeatherAlertState.trip_id == trip.trip_id)
    )
    if state is None:
        state = WeatherAlertState(trip_id=trip.trip_id)
        db.add(state)
        trip.weather_alert_state = state
    return state


async def resolve_trip_coordinates(
    db: Session,
    trip: Trip,
    target_date: date,
) -> ResolvedCoordinates | None:
    """Resolve coordinates using 3-tier priority: activity -> cached trip -> Open-Meteo Geocoding."""
    day_activities = sorted(
        (a for a in (trip.activities or []) if a.activity_date == target_date),
        key=lambda a: (a.order_index, a.start_time),
    )
    for act in day_activities:
        loc = act.location
        if loc is not None and loc.latitude is not None and loc.longitude is not None:
            label = loc.name or act.location_name or trip.destination
            return ResolvedCoordinates(
                latitude=float(loc.latitude),
                longitude=float(loc.longitude),
                label=label,
                source="activity",
            )

    if trip.weather_lat is not None and trip.weather_lng is not None:
        return ResolvedCoordinates(
            latitude=float(trip.weather_lat),
            longitude=float(trip.weather_lng),
            label=trip.weather_location_label or trip.destination,
            source="trip_cache",
        )

    geocoded = await geocode_place(trip.destination)
    if geocoded is None:
        return None

    trip.weather_lat = geocoded.latitude
    trip.weather_lng = geocoded.longitude
    trip.weather_location_label = geocoded.label
    db.commit()
    return ResolvedCoordinates(
        latitude=geocoded.latitude,
        longitude=geocoded.longitude,
        label=geocoded.label,
        source="geocoding",
    )


def _summarize_period(
    label: str,
    points: list[HourlyForecastPoint],
) -> PeriodSummary | None:
    if not points:
        return None
    temps = [p.temperature_c for p in points if p.temperature_c is not None]
    rain_probs = [
        p.precipitation_probability for p in points if p.precipitation_probability is not None
    ]
    winds = [p.wind_speed_kmh for p in points if p.wind_speed_kmh is not None]
    codes = [p.weather_code for p in points if p.weather_code is not None]

    notable_code = max(codes, key=wmo_severity_rank) if codes else None
    description, emoji = describe_wmo_code(notable_code)
    return PeriodSummary(
        label=label,
        temp_min=min(temps) if temps else None,
        temp_max=max(temps) if temps else None,
        max_rain_prob=max(rain_probs) if rain_probs else 0,
        max_wind_kmh=max(winds) if winds else 0.0,
        weather_code=notable_code,
        description=description,
        emoji=emoji,
    )


def _build_actionable_tip(
    periods: list[PeriodSummary],
    outdoor_count: int,
) -> str:
    worst_code = max(
        (p.weather_code for p in periods if p.weather_code is not None),
        key=wmo_severity_rank,
        default=None,
    )
    max_rain = max((p.max_rain_prob for p in periods), default=0)
    max_temp = max((p.temp_max for p in periods if p.temp_max is not None), default=None)
    max_wind = max((p.max_wind_kmh for p in periods), default=0.0)

    outdoor_note = ""
    if outdoor_count > 0:
        noun = "activity" if outdoor_count == 1 else "activities"
        outdoor_note = f" You have {outdoor_count} outdoor {noun} scheduled."

    if worst_code in {95, 96, 99, 82}:
        return f"Thunderstorms or violent showers expected — consider indoor backup plans.{outdoor_note}"
    if is_severe_wmo_code(worst_code) or max_rain >= 60:
        return f"High chance of rain — pack an umbrella or raincoat.{outdoor_note}"
    if max_temp is not None and max_temp >= 33:
        return "Hot conditions ahead — stay hydrated, wear sunscreen, and take shade breaks."
    if max_wind >= 35:
        return "Gusty winds expected — bring a light windbreaker and secure loose items."
    return "Generally favorable weather for sightseeing. Enjoy your day!"


def build_briefing_event(
    trip: Trip,
    coords: ResolvedCoordinates,
    target_date: date,
    points: list[HourlyForecastPoint],
) -> NotificationEvent | None:
    """Build an English evening briefing event for `target_date`."""
    day_points = [p for p in points if p.local_time.date() == target_date]
    if not day_points:
        return None

    morning = _summarize_period("Morning", [p for p in day_points if 6 <= p.local_time.hour < 12])
    afternoon = _summarize_period("Afternoon", [p for p in day_points if 12 <= p.local_time.hour < 18])
    evening = _summarize_period("Evening", [p for p in day_points if 18 <= p.local_time.hour < 23])
    periods = [p for p in (morning, afternoon, evening) if p is not None]
    if not periods:
        fallback = _summarize_period("Full Day", day_points)
        if fallback is None:
            return None
        periods = [fallback]

    outdoor_count = sum(
        1
        for a in (trip.activities or [])
        if a.activity_date == target_date and a.is_outdoor
    )
    tip = _build_actionable_tip(periods, outdoor_count)

    temps_all = [p.temperature_c for p in day_points if p.temperature_c is not None]
    temp_span = (
        f"{min(temps_all):.0f}–{max(temps_all):.0f}°C"
        if temps_all
        else "N/A"
    )
    max_rain = max((p.max_rain_prob for p in periods), default=0)

    discord_fields: list[dict[str, Any]] = [
        {"name": "Location", "value": coords.label, "inline": True},
        {"name": "Date", "value": str(target_date), "inline": True},
    ]
    for period in periods:
        discord_fields.append(
            {"name": period.label, "value": period.format_line(), "inline": False}
        )
    discord_fields.append({"name": "Tip", "value": tip, "inline": False})

    message_lines = [
        f"Forecast for {coords.label} on {target_date} ({temp_span}, peak rain risk {max_rain}%):"
    ]
    for period in periods:
        message_lines.append(f"• {period.label}: {period.format_line()}")
    message_lines.append(f"Tip: {tip}")

    return NotificationEvent(
        trip_id=trip.trip_id,
        trip_title=trip.title,
        category=NotificationCategory.WEATHER,
        event_type=NotificationEventType.WEATHER_BRIEFING,
        title=f"Daily Weather Briefing — {target_date}",
        message="\n".join(message_lines),
        actor_id=None,
        metadata={
            "target_date": str(target_date),
            "location_label": coords.label,
            "coord_source": coords.source,
            "max_rain_prob": max_rain,
            "outdoor_activities_count": outdoor_count,
            "discord_fields": discord_fields,
        },
    )


def _select_lookahead_points(
    points: list[HourlyForecastPoint],
    now_local: datetime,
    hours: int = ALERT_LOOKAHEAD_HOURS,
) -> list[HourlyForecastPoint]:
    naive_now = now_local.replace(tzinfo=None)
    window_start = naive_now.replace(minute=0, second=0, microsecond=0)
    window_end = window_start + timedelta(hours=hours)
    return [
        p
        for p in points
        if window_start <= p.local_time.replace(tzinfo=None) <= window_end
    ]


def evaluate_severe_alert(
    trip: Trip,
    coords: ResolvedCoordinates,
    now_local: datetime,
    points: list[HourlyForecastPoint],
    *,
    force_demo_event: bool = False,
) -> tuple[NotificationEvent | None, int | None, bool]:
    """Evaluate next 6 hours for severe weather hazards.

    Returns (event, worst_wmo_code, severity_detected).
    """
    window_points = _select_lookahead_points(points, now_local, ALERT_LOOKAHEAD_HOURS)
    if not window_points:
        return None, None, False

    rain_probs = [
        p.precipitation_probability
        for p in window_points
        if p.precipitation_probability is not None
    ]
    codes = [p.weather_code for p in window_points if p.weather_code is not None]
    temps = [p.temperature_c for p in window_points if p.temperature_c is not None]
    winds = [p.wind_speed_kmh for p in window_points if p.wind_speed_kmh is not None]

    max_rain = max(rain_probs) if rain_probs else 0
    worst_code = max(codes, key=wmo_severity_rank) if codes else None
    description, emoji = describe_wmo_code(worst_code)
    temp_range = (
        f"{min(temps):.0f}–{max(temps):.0f}°C"
        if temps
        else "N/A"
    )
    max_wind = max(winds) if winds else 0.0

    has_severe_code = any(is_severe_wmo_code(c) for c in codes)
    severity_detected = max_rain >= ALERT_RAIN_PROB_THRESHOLD or has_severe_code

    if not severity_detected and not force_demo_event:
        return None, worst_code, False

    start_label = window_points[0].local_time.strftime("%H:%M")
    end_label = window_points[-1].local_time.strftime("%H:%M")
    window_label = f"{start_label}–{end_label} ({now_local.date()})"

    outdoor_today = [
        a
        for a in (trip.activities or [])
        if a.activity_date == now_local.date() and a.is_outdoor
    ]
    discord_fields: list[dict[str, Any]] = [
        {"name": "Location", "value": coords.label, "inline": True},
        {"name": "Window", "value": window_label, "inline": True},
        {"name": "Condition", "value": f"{emoji} {description}", "inline": True},
        {"name": "Peak Rain Risk", "value": f"{max_rain}%", "inline": True},
        {"name": "Temp Range", "value": temp_range, "inline": True},
        {"name": "Peak Wind", "value": f"{max_wind:.0f} km/h", "inline": True},
    ]

    if severity_detected:
        reasons: list[str] = []
        if has_severe_code:
            reasons.append(f"{description.lower()}")
        if max_rain >= ALERT_RAIN_PROB_THRESHOLD:
            reasons.append(f"{max_rain}% rain probability")
        reason_text = " and ".join(reasons) or "severe weather"

        outdoor_note = ""
        if outdoor_today:
            titles = ", ".join(a.title for a in outdoor_today[:3])
            suffix = f" (+{len(outdoor_today) - 3} more)" if len(outdoor_today) > 3 else ""
            outdoor_note = f" Outdoor plans affected: {titles}{suffix}."
            discord_fields.append(
                {
                    "name": "Outdoor Activities Affected",
                    "value": f"{titles}{suffix}",
                    "inline": False,
                }
            )

        title = f"Severe Weather Alert — {coords.label}"
        message = (
            f"Warning: {emoji} {reason_text} expected in the next {ALERT_LOOKAHEAD_HOURS} hours "
            f"({start_label}–{end_label}). Temp {temp_range}, wind up to {max_wind:.0f} km/h."
            f"{outdoor_note}"
        )
    else:
        title = f"Weather Check — No Severe Hazard ({coords.label})"
        message = (
            f"No severe weather detected in {coords.label} over the next {ALERT_LOOKAHEAD_HOURS} hours "
            f"({start_label}–{end_label}). Expect {emoji} {description.lower()}, "
            f"temp {temp_range}, peak rain risk {max_rain}%, wind up to {max_wind:.0f} km/h."
        )

    event = NotificationEvent(
        trip_id=trip.trip_id,
        trip_title=trip.title,
        category=NotificationCategory.WEATHER,
        event_type=NotificationEventType.WEATHER_ALERT,
        title=title,
        message=message,
        actor_id=None,
        metadata={
            "location_label": coords.label,
            "coord_source": coords.source,
            "severity_detected": severity_detected,
            "worst_wmo_code": worst_code,
            "max_rain_prob": max_rain,
            "discord_fields": discord_fields,
        },
    )
    return event, worst_code, severity_detected


def _load_trip_for_weather(db: Session, trip_id: uuid.UUID) -> Trip | None:
    stmt = (
        select(Trip)
        .where(Trip.trip_id == trip_id)
        .options(
            selectinload(Trip.members),
            selectinload(Trip.activities).selectinload(Activity.location),
            selectinload(Trip.weather_alert_state),
        )
    )
    return db.scalar(stmt)


async def run_weather_check_cycle(
    *,
    session_factory: Callable[[], Session] | None = None,
    now_utc: datetime | None = None,
) -> dict[str, int]:
    """Evaluate evening briefings and day-of severe alerts for all active/upcoming trips."""
    factory = session_factory or database.SessionLocal
    current_utc = _as_utc(now_utc) or datetime.now(UTC)
    min_end_date = current_utc.date() - timedelta(days=1)

    stats = {
        "trips_checked": 0,
        "briefings_sent": 0,
        "alerts_sent": 0,
        "errors": 0,
    }

    db = factory()
    try:
        stmt = (
            select(Trip)
            .where(Trip.end_date >= min_end_date)
            .options(
                selectinload(Trip.members),
                selectinload(Trip.activities).selectinload(Activity.location),
                selectinload(Trip.weather_alert_state),
            )
        )
        trips = list(db.scalars(stmt).all())

        for trip in trips:
            stats["trips_checked"] += 1
            try:
                tz = _safe_zoneinfo(trip.timezone)
                now_local = current_utc.astimezone(tz)
                today_local = now_local.date()
                tomorrow_local = today_local + timedelta(days=1)

                state = _get_or_create_alert_state(db, trip)

                needs_briefing = (
                    (trip.start_date - timedelta(days=1)) <= today_local <= (trip.end_date - timedelta(days=1))
                    and now_local.hour >= int(trip.weather_briefing_hour)
                    and state.last_briefing_for_date != tomorrow_local
                )

                last_alerted_utc = _as_utc(state.last_alerted_at)
                cooldown_elapsed = (
                    last_alerted_utc is None
                    or (current_utc - last_alerted_utc) >= ALERT_COOLDOWN
                )
                needs_alert_check = (
                    trip.start_date <= today_local <= trip.end_date
                    and WAKING_HOUR_START <= now_local.hour < WAKING_HOUR_END
                    and cooldown_elapsed
                )

                if not needs_briefing and not needs_alert_check:
                    continue

                target_for_coords = tomorrow_local if needs_briefing else today_local
                coords = await resolve_trip_coordinates(db, trip, target_for_coords)
                if coords is None:
                    logger.warning(
                        "Skipping weather check for trip_id=%s: unable to resolve coordinates for %r.",
                        trip.trip_id,
                        trip.destination,
                    )
                    continue

                points = await fetch_hourly_forecast(
                    coords.latitude,
                    coords.longitude,
                    tz.key,
                    forecast_days=2,
                )
                state.last_checked_at = current_utc

                webhook_url = trip.discord_webhook_url
                category_enabled = is_category_enabled(trip, NotificationCategory.WEATHER)
                member_user_ids = [m.user_id for m in trip.members]

                if needs_briefing:
                    briefing_event = build_briefing_event(
                        trip, coords, tomorrow_local, points
                    )
                    if briefing_event is not None:
                        state.last_briefing_for_date = tomorrow_local
                        db.commit()
                        await dispatch_trip_event(
                            briefing_event,
                            webhook_url=webhook_url,
                            category_enabled=category_enabled,
                            member_user_ids=member_user_ids,
                            session_factory=factory,
                        )
                        stats["briefings_sent"] += 1

                if needs_alert_check:
                    alert_event, worst_code, severity_detected = evaluate_severe_alert(
                        trip,
                        coords,
                        now_local,
                        points,
                        force_demo_event=False,
                    )
                    if severity_detected and alert_event is not None:
                        state.last_alert_code = worst_code
                        state.last_alerted_at = current_utc
                        db.commit()
                        await dispatch_trip_event(
                            alert_event,
                            webhook_url=webhook_url,
                            category_enabled=category_enabled,
                            member_user_ids=member_user_ids,
                            session_factory=factory,
                        )
                        stats["alerts_sent"] += 1
                    else:
                        db.commit()
            except Exception:
                db.rollback()
                stats["errors"] += 1
                logger.exception(
                    "Weather check failed for trip_id=%s.",
                    trip.trip_id,
                )
    finally:
        db.close()

    return stats


async def trigger_manual_weather_check(
    db: Session,
    trip_id: uuid.UUID,
    *,
    mode: str = "briefing",
    session_factory: Callable[[], Session] | None = None,
    now_utc: datetime | None = None,
) -> dict[str, Any]:
    """Run a live Open-Meteo weather check immediately for demo/manual verification.

    Does NOT modify `last_briefing_for_date` or `last_alerted_at` so manual demos
    never suppress scheduled runs.
    """
    trip = _load_trip_for_weather(db, trip_id)
    if trip is None:
        raise WeatherFetchError("Trip workspace not found.")

    tz = _safe_zoneinfo(trip.timezone)
    current_utc = _as_utc(now_utc) or datetime.now(UTC)
    now_local = current_utc.astimezone(tz)
    target_date = now_local.date() + timedelta(days=1) if mode == "briefing" else now_local.date()

    coords = await resolve_trip_coordinates(db, trip, target_date)
    if coords is None:
        raise WeatherFetchError(
            f"Could not resolve weather coordinates for destination '{trip.destination}'."
        )

    points = await fetch_hourly_forecast(
        coords.latitude,
        coords.longitude,
        tz.key,
        forecast_days=2,
    )

    severity_detected = False
    if mode == "alert":
        event, _, severity_detected = evaluate_severe_alert(
            trip,
            coords,
            now_local,
            points,
            force_demo_event=True,
        )
        if event is None:
            raise WeatherFetchError("No hourly forecast data available for the next 6 hours.")
    else:
        event = build_briefing_event(trip, coords, target_date, points)
        if event is None:
            event = build_briefing_event(trip, coords, now_local.date(), points)
        if event is None:
            raise WeatherFetchError("No forecast data available from Open-Meteo.")

    result = await dispatch_trip_event(
        event,
        webhook_url=trip.discord_webhook_url,
        category_enabled=True,
        member_user_ids=[m.user_id for m in trip.members],
        session_factory=session_factory or database.SessionLocal,
    )

    return {
        "ok": True,
        "mode": mode,
        "location_label": coords.label,
        "coord_source": coords.source,
        "title": event.title,
        "severity_detected": severity_detected,
        "in_app_count": int(result.get("in_app_count", 0)),
        "discord_sent": bool(result.get("discord_sent", False)),
        "discord_connected": bool(trip.discord_webhook_url),
        "message": event.message,
    }
