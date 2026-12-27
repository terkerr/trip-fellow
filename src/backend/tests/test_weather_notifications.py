"""Automated tests for Open-Meteo weather briefings, severe alerts, and scheduler cycle."""

import asyncio
import sys
import uuid
from collections.abc import Generator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.activity import Activity  # noqa: E402
from app.models.location import Location  # noqa: E402
from app.models.notification import Notification, WeatherAlertState  # noqa: E402
from app.models.trip import Trip  # noqa: E402
from app.services.weather.open_meteo import (  # noqa: E402
    GeocodedLocation,
    HourlyForecastPoint,
    WeatherFetchError,
)
from app.services.weather.weather_service import (  # noqa: E402
    resolve_trip_coordinates,
    run_weather_check_cycle,
    trigger_manual_weather_check,
)

VALID_WEBHOOK = "https://discord.com/api/webhooks/111222333444555666/weather-token-xyz"


@compiles(UUID, "sqlite")
def _compile_uuid_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(type_, compiler, **kw):
    return "JSON"


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    with TestingSessionLocal() as session:
        yield session
    Base.metadata.drop_all(bind=engine)


def _session_factory(db_session: Session):
    return sessionmaker(autocommit=False, autoflush=False, bind=db_session.get_bind())


def _new_client(db_session: Session) -> TestClient:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app)


def _register_user(client: TestClient, email: str, full_name: str) -> dict:
    res = client.post(
        "/api/v1/auth/register",
        json={"full_name": full_name, "email": email, "password": "Password123!"},
    )
    assert res.status_code == 201, res.text
    payload = res.json()
    if payload.get("requires_verification") and payload.get("dev_otp"):
        verify = client.post(
            "/api/v1/auth/verify-otp",
            json={"email": email, "code": payload["dev_otp"]},
        )
        assert verify.status_code == 200, verify.text
        return verify.json()
    return payload


def _create_trip(
    db_session: Session,
    *,
    start_date: date,
    end_date: date,
    destination: str = "Da Lat",
    timezone: str = "Asia/Ho_Chi_Minh",
    weather_briefing_hour: int = 20,
    notify_weather: bool = True,
    discord_webhook_url: str | None = VALID_WEBHOOK,
) -> tuple[Trip, TestClient, dict]:
    client = _new_client(db_session)
    user = _register_user(client, f"w-{uuid.uuid4().hex[:6]}@tripfellow.com", "Weather Tester")
    res = client.post(
        "/api/v1/trips",
        json={
            "title": "Weather Test Trip",
            "destination": destination,
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "total_budget": 100000,
            "base_currency": "VND",
        },
    )
    assert res.status_code == 201, res.text
    trip = db_session.get(Trip, uuid.UUID(res.json()["trip_id"]))
    assert trip is not None
    trip.timezone = timezone
    trip.weather_briefing_hour = weather_briefing_hour
    trip.notify_weather = notify_weather
    trip.discord_webhook_url = discord_webhook_url
    db_session.commit()
    db_session.refresh(trip)
    return trip, client, user


def _make_day_points(
    target_date: date,
    *,
    temp_c: float = 24.0,
    rain_prob: int = 20,
    wmo_code: int = 2,
    wind_kmh: float = 12.0,
) -> list[HourlyForecastPoint]:
    return [
        HourlyForecastPoint(
            local_time=datetime(target_date.year, target_date.month, target_date.day, hour, 0),
            temperature_c=temp_c,
            apparent_temperature_c=temp_c,
            precipitation_probability=rain_prob,
            weather_code=wmo_code,
            wind_speed_kmh=wind_kmh,
        )
        for hour in range(24)
    ]


@pytest.fixture(autouse=True)
def mock_discord_delivery(monkeypatch: pytest.MonkeyPatch) -> list[dict]:
    sent: list[dict] = []

    async def _fake_send(webhook_url: str, payload: dict, *, timeout: float = 5.0):
        sent.append({"url": webhook_url, "payload": payload})
        return True, None

    monkeypatch.setattr(
        "app.services.notifications.discord_channel.send_discord_message",
        _fake_send,
    )
    return sent


def test_three_tier_coordinate_resolution_and_caching(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    try:
        today = date(2026, 12, 27)
        trip, _c, _u = _create_trip(db_session, start_date=today, end_date=today + timedelta(days=2))

        geocode_calls: list[str] = []

        async def _fake_geocode(query: str, *, timeout: float = 5.0):
            geocode_calls.append(query)
            return GeocodedLocation(latitude=11.9404, longitude=108.4583, label="Da Lat, Lam Dong, Vietnam")

        monkeypatch.setattr("app.services.weather.weather_service.geocode_place", _fake_geocode)

        # Tier 3: no activity coords, no cache -> calls Open-Meteo Geocoding once & caches on trip
        coords3 = asyncio.run(resolve_trip_coordinates(db_session, trip, today))
        assert coords3 is not None
        assert coords3.source == "geocoding"
        assert coords3.label == "Da Lat, Lam Dong, Vietnam"
        assert len(geocode_calls) == 1
        db_session.refresh(trip)
        assert trip.weather_lat == pytest.approx(11.9404)
        assert trip.weather_lng == pytest.approx(108.4583)

        # Tier 2: cached trip coords -> skips Geocoding
        coords2 = asyncio.run(resolve_trip_coordinates(db_session, trip, today))
        assert coords2 is not None
        assert coords2.source == "trip_cache"
        assert len(geocode_calls) == 1

        # Tier 1: activity on target_date with linked location lat/lng takes priority over cache
        loc = Location(
            city="Đà Lạt",
            city_slug="dalat",
            label="cafe",
            name="Cloud Hill Cafe",
            address="Cau Dat",
            latitude=11.8321,
            longitude=108.5542,
        )
        db_session.add(loc)
        db_session.flush()
        act = Activity(
            trip_id=trip.trip_id,
            location_id=loc.location_id,
            title="Sunrise Coffee",
            category="cafe",
            activity_date=today,
            start_time="06:00",
            order_index=0,
            is_outdoor=True,
        )
        db_session.add(act)
        db_session.commit()
        db_session.refresh(trip)

        coords1 = asyncio.run(resolve_trip_coordinates(db_session, trip, today))
        assert coords1 is not None
        assert coords1.source == "activity"
        assert coords1.label == "Cloud Hill Cafe"
        assert coords1.latitude == pytest.approx(11.8321)
        assert len(geocode_calls) == 1

        # Geocoding failure returns None gracefully
        trip2, _c2, _u2 = _create_trip(
            db_session, start_date=today, end_date=today + timedelta(days=1), destination="NowherePlace"
        )

        async def _none_geocode(_query: str, *, timeout: float = 5.0):
            return None

        monkeypatch.setattr("app.services.weather.weather_service.geocode_place", _none_geocode)
        assert asyncio.run(resolve_trip_coordinates(db_session, trip2, today)) is None
    finally:
        app.dependency_overrides.clear()


def test_evening_briefing_timezone_idempotency_end_date_cutoff_and_toggle(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    mock_discord_delivery: list[dict],
) -> None:
    try:
        # Trip is 2026-12-28 .. 2026-12-30; evening before start is 2026-12-27 20:00 ICT (13:00 UTC)
        trip, _c, _u = _create_trip(
            db_session,
            start_date=date(2026, 12, 28),
            end_date=date(2026, 12, 30),
            timezone="Asia/Ho_Chi_Minh",
            weather_briefing_hour=20,
            notify_weather=True,
        )
        trip.weather_lat = 11.94
        trip.weather_lng = 108.45
        trip.weather_location_label = "Da Lat"
        db_session.commit()

        async def _fake_forecast(_lat, _lng, _tz, *, forecast_days=2, timeout=5.0):
            return (
                _make_day_points(date(2026, 12, 27), wmo_code=1)
                + _make_day_points(date(2026, 12, 28), rain_prob=65, wmo_code=61)
                + _make_day_points(date(2026, 12, 29), wmo_code=0)
                + _make_day_points(date(2026, 12, 30), wmo_code=0)
                + _make_day_points(date(2026, 12, 31), wmo_code=0)
            )

        monkeypatch.setattr("app.services.weather.weather_service.fetch_hourly_forecast", _fake_forecast)
        factory = _session_factory(db_session)

        # 19:59 local (12:59 UTC): too early for briefing_hour=20
        stats_early = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 27, 12, 59, tzinfo=UTC),
            )
        )
        assert stats_early["briefings_sent"] == 0

        # 20:05 local (13:05 UTC): briefing sent for tomorrow (2026-12-28)
        stats_send = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 27, 13, 5, tzinfo=UTC),
            )
        )
        assert stats_send["briefings_sent"] == 1
        assert len(mock_discord_delivery) == 1
        embed = mock_discord_delivery[0]["payload"]["embeds"][0]
        assert "2026-12-28" in embed["title"]

        # Idempotent re-run at 20:30 local (13:30 UTC): does NOT resend
        stats_dup = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 27, 13, 30, tzinfo=UTC),
            )
        )
        assert stats_dup["briefings_sent"] == 0
        assert len(mock_discord_delivery) == 1

        # end_date cutoff: on 2026-12-30 at 20:00 local (13:00 UTC), NO briefing for 2026-12-31
        stats_end = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 30, 13, 0, tzinfo=UTC),
            )
        )
        assert stats_end["briefings_sent"] == 0

        # notify_weather=False skips Discord while still running briefing cycle
        trip.notify_weather = False
        trip.timezone = "Invalid/Timezone"  # also exercises fallback to Asia/Ho_Chi_Minh
        db_session.commit()
        stats_muted = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 28, 13, 15, tzinfo=UTC),
            )
        )
        assert stats_muted["briefings_sent"] == 1
        assert len(mock_discord_delivery) == 1  # Discord still at 1 (skipped!)
    finally:
        app.dependency_overrides.clear()


def test_severe_alert_thresholds_quiet_hours_and_cooldown(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    mock_discord_delivery: list[dict],
) -> None:
    try:
        trip_day = date(2026, 12, 28)
        trip, _c, _u = _create_trip(
            db_session,
            start_date=trip_day,
            end_date=trip_day + timedelta(days=1),
            timezone="Asia/Ho_Chi_Minh",
            weather_briefing_hour=22,
        )
        trip.weather_lat = 11.94
        trip.weather_lng = 108.45
        trip.weather_location_label = "Da Lat"
        db_session.add_all(
            [
                Activity(
                    trip_id=trip.trip_id,
                    title=f"Outdoor Trail {i}",
                    category="sightseeing",
                    activity_date=trip_day,
                    start_time=f"0{8 + i}:00",
                    order_index=i,
                    is_outdoor=True,
                )
                for i in range(4)
            ]
        )
        db_session.commit()

        current_forecast: dict[str, list[HourlyForecastPoint]] = {"points": []}

        async def _dynamic_forecast(_lat, _lng, _tz, *, forecast_days=2, timeout=5.0):
            return current_forecast["points"]

        monkeypatch.setattr("app.services.weather.weather_service.fetch_hourly_forecast", _dynamic_forecast)
        factory = _session_factory(db_session)

        # Severe forecast (thunderstorm + 85% rain)
        current_forecast["points"] = _make_day_points(trip_day, rain_prob=85, wmo_code=95, wind_kmh=40.0)

        # Quiet hours: 05:30 local (22:30 UTC prev day) -> skipped
        s_early = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 27, 22, 30, tzinfo=UTC),
            )
        )
        assert s_early["alerts_sent"] == 0

        # Quiet hours: 21:00 local (14:00 UTC) -> skipped (exclusive upper bound)
        s_late = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 28, 14, 0, tzinfo=UTC),
            )
        )
        assert s_late["alerts_sent"] == 0

        # Mild forecast at 10:00 local (03:00 UTC): rain < 70%, mild WMO -> no alert
        current_forecast["points"] = _make_day_points(trip_day, rain_prob=40, wmo_code=2)
        s_mild = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 28, 3, 0, tzinfo=UTC),
            )
        )
        assert s_mild["alerts_sent"] == 0

        # Severe forecast at 10:15 local (03:15 UTC): triggers alert & lists outdoor activities (+1 more)
        current_forecast["points"] = _make_day_points(trip_day, rain_prob=75, wmo_code=95, wind_kmh=38.0)
        s_alert = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 28, 3, 15, tzinfo=UTC),
            )
        )
        assert s_alert["alerts_sent"] == 1
        assert len(mock_discord_delivery) == 1
        embed = mock_discord_delivery[0]["payload"]["embeds"][0]
        assert "Severe Weather Alert" in embed["title"]
        assert "(+1 more)" in embed["description"]

        # Within 3-hour cooldown (12:30 local = 05:30 UTC): suppressed
        s_cool = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 28, 5, 30, tzinfo=UTC),
            )
        )
        assert s_cool["alerts_sent"] == 0

        # After 3-hour cooldown (13:20 local = 06:20 UTC): sends new alert
        s_after = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(2026, 12, 28, 6, 20, tzinfo=UTC),
            )
        )
        assert s_after["alerts_sent"] == 1
        assert len(mock_discord_delivery) == 2
    finally:
        app.dependency_overrides.clear()


def test_manual_weather_check_does_not_mutate_scheduler_state_and_handles_errors(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    mock_discord_delivery: list[dict],
) -> None:
    try:
        today = date(2026, 12, 28)
        trip, client, _u = _create_trip(
            db_session,
            start_date=today,
            end_date=today + timedelta(days=2),
            notify_weather=False,  # manual check bypasses mute toggle
        )
        trip.weather_lat = 11.94
        trip.weather_lng = 108.45
        trip.weather_location_label = "Da Lat"
        db_session.commit()

        async def _clear_forecast(_lat, _lng, _tz, *, forecast_days=2, timeout=5.0):
            return _make_day_points(today, rain_prob=10, wmo_code=0) + _make_day_points(
                today + timedelta(days=1), rain_prob=15, wmo_code=1
            )

        monkeypatch.setattr("app.services.weather.weather_service.fetch_hourly_forecast", _clear_forecast)
        factory = _session_factory(db_session)

        # Manual alert demo check on clear forecast -> "No Severe Hazard", Discord still sent
        result = asyncio.run(
            trigger_manual_weather_check(
                db_session,
                trip.trip_id,
                mode="alert",
                session_factory=factory,
                now_utc=datetime(2026, 12, 28, 4, 0, tzinfo=UTC),
            )
        )
        assert result["ok"] is True
        assert result["severity_detected"] is False
        assert result["discord_sent"] is True
        assert "No Severe Hazard" in result["title"]

        # Scheduler state columns must remain untouched
        state = db_session.scalar(select(WeatherAlertState).where(WeatherAlertState.trip_id == trip.trip_id))
        assert state is None

        # REST endpoint manual briefing check succeeds
        api_res = client.post(
            f"/api/v1/trips/{trip.trip_id}/notifications/weather-check",
            json={"mode": "briefing"},
        )
        assert api_res.status_code == 200, api_res.text
        assert api_res.json()["mode"] == "briefing"
        assert api_res.json()["discord_sent"] is True

        # Open-Meteo error returns HTTP 502 cleanly
        async def _fail_forecast(_lat, _lng, _tz, *, forecast_days=2, timeout=5.0):
            raise WeatherFetchError("Open-Meteo unavailable")

        monkeypatch.setattr("app.services.weather.weather_service.fetch_hourly_forecast", _fail_forecast)
        err_res = client.post(
            f"/api/v1/trips/{trip.trip_id}/notifications/weather-check",
            json={"mode": "briefing"},
        )
        assert err_res.status_code == 502
        assert "Open-Meteo unavailable" in err_res.json()["detail"]

        # Per-trip error isolation in scheduler cycle
        cycle_day = today
        trip2, _c2, _u2 = _create_trip(
            db_session,
            start_date=cycle_day,
            end_date=cycle_day + timedelta(days=1),
        )
        trip2.weather_lat = 10.0
        trip2.weather_lng = 106.0
        db_session.commit()

        call_count = 0

        async def _flaky_forecast(_lat, _lng, _tz, *, forecast_days=2, timeout=5.0):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                raise WeatherFetchError("Transient error on first trip")
            return _make_day_points(cycle_day, rain_prob=80, wmo_code=95)

        monkeypatch.setattr("app.services.weather.weather_service.fetch_hourly_forecast", _flaky_forecast)
        stats = asyncio.run(
            run_weather_check_cycle(
                session_factory=factory,
                now_utc=datetime(cycle_day.year, cycle_day.month, cycle_day.day, 5, 0, tzinfo=UTC),
            )
        )
        assert stats["trips_checked"] >= 2
        assert stats["errors"] == 1
        assert stats["alerts_sent"] == 1
        # actor_id=None on weather events means the trip creator receives the in-app notification
        assert len(db_session.scalars(select(Notification)).all()) >= 3
    finally:
        app.dependency_overrides.clear()
