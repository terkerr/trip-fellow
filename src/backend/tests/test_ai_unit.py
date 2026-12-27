"""Unit tests for AI itinerary generation services/router and Open-Meteo/scheduler utilities."""

from __future__ import annotations

import asyncio
import json
import sys
from collections.abc import Generator
from datetime import date
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.core.database import Base, get_db
from app.core.seed import seed_locations
from app.main import app
from app.schemas.ai import (
    AdvancedPreferencesInput,
    AnalyzeTripRequest,
    HardConstraintsParsed,
    ParsedTripRequirements,
    SoftPreferencesParsed,
    TripInfoParsed,
)
from app.services import gemini_client, itinerary_generator, location_filter, trip_analyzer
from app.services.gemini_client import GeminiError
from app.services.location_filter import LocationDataNotFoundError
from app.services.weather import open_meteo, scheduler, wmo_codes


@compiles(UUID, "sqlite")
def _compile_uuid_sqlite(_type, _compiler, **_kw):
    return "CHAR(36)"


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(_type, _compiler, **_kw):
    return "JSON"


@pytest.fixture()
def ai_client() -> Generator[TestClient, None, None]:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(bind=engine)
    with TestingSessionLocal() as db:
        seed_locations(db)

    def _override_get_db() -> Generator[Session, None, None]:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def _register(client: TestClient, email: str = "ai-tester@example.com") -> None:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "AI Tester",
            "email": email,
            "password": "Password123!",
        },
    )
    assert res.status_code == 201


@pytest.mark.normal
def test_gemini_client_success_and_fallback_normal(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setattr(settings, "GEMINI_MODEL", "gemini-primary-test")

    resp_503 = MagicMock(spec=httpx.Response)
    resp_503.status_code = 503
    resp_503.json.return_value = {"error": {"message": "Overloaded"}}
    resp_503.text = "Overloaded"

    resp_200 = MagicMock(spec=httpx.Response)
    resp_200.status_code = 200
    resp_200.json.return_value = {
        "candidates": [{"content": {"parts": [{"text": '{"ok": true}'}]}}]
    }

    with patch.object(gemini_client, "_call_model", side_effect=[resp_503, resp_200]) as mocked:
        result = gemini_client.generate_json("Return JSON")
        assert result == '{"ok": true}'
        assert mocked.call_count == 2


@pytest.mark.error
def test_gemini_client_error_cases(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    with pytest.raises(GeminiError) as exc_unconf:
        gemini_client.generate_json("hello")
    assert exc_unconf.value.status_code == 503

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(settings, "GEMINI_MODEL", "gemini-test")

    with patch.object(gemini_client, "_call_model", side_effect=httpx.TimeoutException("timeout")):
        with pytest.raises(GeminiError) as exc_to:
            gemini_client.generate_json("hello")
        assert exc_to.value.status_code == 504

    with patch.object(gemini_client, "_call_model", side_effect=httpx.ConnectError("offline")):
        with pytest.raises(GeminiError) as exc_net:
            gemini_client.generate_json("hello")
        assert exc_net.value.status_code == 502

    for code, expected in [(401, 502), (429, 429), (500, 502)]:
        r = MagicMock(spec=httpx.Response)
        r.status_code = code
        r.json.side_effect = ValueError("not json")
        r.text = f"err {code}"
        with patch.object(gemini_client, "_call_model", return_value=r):
            with pytest.raises(GeminiError) as exc_http:
                gemini_client.generate_json("hello")
            assert exc_http.value.status_code == expected

    empty_cands = MagicMock(spec=httpx.Response)
    empty_cands.status_code = 200
    empty_cands.json.return_value = {"candidates": []}
    with patch.object(gemini_client, "_call_model", return_value=empty_cands):
        with pytest.raises(GeminiError):
            gemini_client.generate_json("hello")

    empty_text = MagicMock(spec=httpx.Response)
    empty_text.status_code = 200
    empty_text.json.return_value = {"candidates": [{"content": {"parts": [{"text": "   "}]}}]}
    with patch.object(gemini_client, "_call_model", return_value=empty_text):
        with pytest.raises(GeminiError):
            gemini_client.generate_json("hello")


@pytest.mark.normal
def test_trip_analyzer_overrides_form_fields_and_advanced_prefs_normal() -> None:
    raw_json = """```json
    {
      "trip_info": {"city": "Hà Nội", "duration_days": 5, "budget": 1000000, "currency": "USD"},
      "hard_constraints": {"must_visit": ["Đại Nội Huế"], "avoid_categories": ["nightlife"]},
      "preferences": {"interests": ["history"], "categories": ["temple"]},
      "notes": "Calm cultural trip"
    }
    ```"""
    req = AnalyzeTripRequest(
        prompt="Visit Hue heritage sites and temples",
        city="Huế",
        duration_days=2,
        budget=3500000,
        currency="VND",
        travelers_group="families",
        vegetarian_only=True,
        advanced_preferences=AdvancedPreferencesInput(
            indoor_outdoor="mixed",
            crowd_level="low",
            travel_pace="relaxed",
            low_walking=True,
            family_friendly=True,
            low_weather_dependency=True,
            prefer_free_or_budget=True,
        ),
    )
    with patch.object(trip_analyzer, "generate_json", return_value=raw_json):
        parsed = trip_analyzer.analyze_trip_requirements(req)

    assert parsed.trip_info.city == "Huế"
    assert parsed.trip_info.duration_days == 2
    assert parsed.trip_info.budget == 3500000
    assert parsed.trip_info.currency == "VND"
    assert parsed.trip_info.travelers_group == "families"
    assert parsed.trip_info.travel_pace == "relaxed"
    assert parsed.hard_constraints.vegetarian_only is True
    assert parsed.preferences.low_walking is True
    assert parsed.preferences.family_friendly is True
    assert parsed.preferences.low_weather_dependency is True
    assert parsed.preferences.prefer_free_or_budget is True


@pytest.mark.error
def test_trip_analyzer_rejects_malformed_json_and_bad_schema_error() -> None:
    req = AnalyzeTripRequest(prompt="Visit Da Lat for 2 days", city="Đà Lạt")
    with patch.object(trip_analyzer, "generate_json", return_value="{not json"):
        with pytest.raises(GeminiError) as exc1:
            trip_analyzer.analyze_trip_requirements(req)
        assert exc1.value.status_code == 502

    with patch.object(
        trip_analyzer,
        "generate_json",
        return_value=json.dumps({"trip_info": "not-an-object"}),
    ):
        with pytest.raises(GeminiError) as exc2:
            trip_analyzer.analyze_trip_requirements(req)
        assert exc2.value.status_code == 502


@pytest.mark.bva
def test_location_filter_constraints_scoring_and_boundaries_bva() -> None:
    hue_opt = location_filter.resolve_city_option("Hue")
    assert hue_opt.city_slug == "hue"
    raw = location_filter.load_city_locations(hue_opt)
    assert len(raw) >= 15

    with pytest.raises(LocationDataNotFoundError):
        location_filter.resolve_city_option("")
    with pytest.raises(LocationDataNotFoundError):
        location_filter.resolve_city_option("Atlantis")

    sample_name = str(raw[0]["name"])
    sample_pref = str(raw[1]["name"])
    parsed = ParsedTripRequirements(
        trip_info=TripInfoParsed(city="Huế", duration_days=2, travel_pace="relaxed"),
        hard_constraints=HardConstraintsParsed(
            must_visit=[sample_name, "Nonexistent Palace 999"],
            avoid_categories=["nightlife", "Lăng Khải Định"],
            avoid_tags=["bars"],
            avoid_places=["Excluded Spot"],
            vegetarian_only=True,
        ),
        preferences=SoftPreferencesParsed(
            preferred_places=[sample_pref],
            categories=["temple", "attraction", "vegetarian_restaurant"],
            tags=["heritage", "history", "quiet"],
            price_levels=["free", "budget"],
            suitable_for=["families", "history_lovers"],
            indoor_outdoor="mixed",
            crowd_level="low",
            low_walking=True,
            family_friendly=True,
            low_weather_dependency=True,
            prefer_free_or_budget=True,
        ),
    )
    items, unmet = location_filter.filter_locations(raw, parsed)
    assert items[0].match_type == "must_visit"
    assert items[0].name == sample_name
    assert any("Nonexistent Palace 999" in msg for msg in unmet)
    assert all((i.category or "").lower() != "nightlife" for i in items if i.match_type != "must_visit")


@pytest.mark.normal
def test_itinerary_generator_and_ai_endpoints_normal(
    ai_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _register(ai_client)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "test-key")

    status_res = ai_client.get("/api/v1/ai/status")
    assert status_res.status_code == 200
    assert status_res.json()["configured"] is True

    cities_res = ai_client.get("/api/v1/ai/cities")
    assert cities_res.status_code == 200
    assert len(cities_res.json()) == 5

    dalat_opt = location_filter.resolve_city_option("Da Lat")
    dalat_raw = location_filter.load_city_locations(dalat_opt)
    place_a = str(dalat_raw[0]["id"])
    place_b = str(dalat_raw[1]["id"])

    analyzed_json = json.dumps(
        {
            "trip_info": {"city": "Đà Lạt", "duration_days": 2, "budget": 2000000, "currency": "VND"},
            "hard_constraints": {"must_visit": [str(dalat_raw[0]["name"])], "vegetarian_only": False},
            "preferences": {"interests": ["nature", "coffee"], "travel_pace": "balanced"},
            "notes": "Scenic getaway",
        }
    )
    generated_json = json.dumps(
        {
            "title": "Da Lat 2-Day Escape",
            "summary": "Relaxing pine hills and coffee stops.",
            "days": [
                {
                    "day_number": 1,
                    "title": "Day 1 Highlands",
                    "summary": "Core highlights",
                    "activities": [
                        {
                            "location_id": place_a,
                            "start_time": "09:00",
                            "end_time": "10:30",
                            "reason": "Must-visit highlight",
                        },
                        {
                            "location_id": None,
                            "generic_title": "Lunch",
                            "start_time": "12:00",
                            "end_time": "13:00",
                            "reason": "Local break",
                        },
                        {
                            "location_id": "invented-fake-id",
                            "start_time": "14:00",
                            "end_time": "15:00",
                        },
                    ],
                },
                {
                    "day_number": 2,
                    "title": "Day 2 Gardens",
                    "summary": "Easy morning",
                    "activities": [
                        {
                            "location_id": place_b,
                            "start_time": "10:00",
                            "end_time": "09:00",
                            "reason": "Reversed end time fallback check",
                        }
                    ],
                },
            ],
        }
    )

    with patch.object(trip_analyzer, "generate_json", return_value=analyzed_json):
        an_res = ai_client.post(
            "/api/v1/ai/analyze-trip",
            json={"prompt": "2 days in Da Lat with nature and coffee", "city": "Đà Lạt", "duration_days": 2},
        )
        assert an_res.status_code == 200
        assert an_res.json()["city"] == "Đà Lạt"
        assert an_res.json()["total_matched"] > 0

    with (
        patch.object(trip_analyzer, "generate_json", return_value=analyzed_json),
        patch.object(itinerary_generator, "generate_json", return_value=generated_json),
    ):
        gen_res = ai_client.post(
            "/api/v1/ai/generate-itinerary",
            json={
                "prompt": "2 days in Da Lat",
                "city": "Đà Lạt",
                "duration_days": 2,
                "start_date": str(date.today()),
                "variation_seed": 2,
            },
        )
        assert gen_res.status_code == 200
        preview = gen_res.json()
        assert len(preview["days"]) == 2
        # Every day has meals auto-guaranteed (breakfast/lunch/dinner) and fake ID stripped
        for day in preview["days"]:
            assert len(day["activities"]) >= 3
            assert all(a["location_id"] != "invented-fake-id" for a in day["activities"])

    confirm_payload = {
        "title": preview["title"],
        "destination": "Đà Lạt",
        "start_date": str(date.today()),
        "duration_days": 2,
        "total_budget": 2000000,
        "base_currency": "VND",
        "travel_style": "balanced",
        "days": [
            {
                "day_number": d["day_number"],
                "day_index": d["day_index"],
                "title": d["title"],
                "activities": [
                    {
                        "location_id": a["location_id"],
                        "name": a["name"],
                        "start_time": a["start_time"],
                        "end_time": a["end_time"],
                        "reason": a.get("reason"),
                        "description": a.get("description"),
                        "is_generic": a.get("is_generic", False),
                    }
                    for a in d["activities"]
                ],
            }
            for d in preview["days"]
        ],
    }
    conf_res = ai_client.post("/api/v1/ai/confirm-trip", json=confirm_payload)
    assert conf_res.status_code == 201
    created = conf_res.json()
    assert created["destination"] == "Đà Lạt"
    assert len(created["activities"]) >= 6


@pytest.mark.error
def test_ai_endpoints_error_and_vegetarian_fallback_error(ai_client: TestClient) -> None:
    _register(ai_client, "ai-err@example.com")

    with patch.object(trip_analyzer, "generate_json", side_effect=GeminiError("Rate limited", 429)):
        r1 = ai_client.post("/api/v1/ai/analyze-trip", json={"prompt": "Trip to Hue", "city": "Huế"})
        assert r1.status_code == 429
        r2 = ai_client.post("/api/v1/ai/generate-itinerary", json={"prompt": "Trip to Hue", "city": "Huế"})
        assert r2.status_code == 429

    bad_city_confirm = ai_client.post(
        "/api/v1/ai/confirm-trip",
        json={"title": "Unknown", "destination": "Mars", "duration_days": 1, "days": []},
    )
    assert bad_city_confirm.status_code == 404

    # Vegetarian generic meal fallback when no vegetarian venues exist in food_pool
    days = [
        itinerary_generator.ItineraryDayPreview(
            day_number=1, day_index=0, title="Day 1", activities=[]
        )
    ]
    warnings = itinerary_generator._ensure_three_meals_per_day(
        days,
        food_pool=[{"id": "meat-1", "name": "BBQ", "category": "restaurant", "tags": ["seafood"]}],
        seen_ids=set(),
        vegetarian_only=True,
    )
    assert warnings
    assert len(days[0].activities) == 3
    assert all(a.is_generic and "Vegetarian" in a.name for a in days[0].activities)


@pytest.mark.normal
def test_open_meteo_wmo_codes_and_scheduler_normal() -> None:
    assert wmo_codes.describe_wmo_code(None)[0] == "Variable weather"
    assert wmo_codes.describe_wmo_code(95)[0] == "Thunderstorm"
    assert wmo_codes.is_severe_wmo_code(None) is False
    assert wmo_codes.is_severe_wmo_code(95) is True
    assert wmo_codes.is_severe_wmo_code(0) is False
    for code, expected_rank in [(None, -1), (99, 6), (65, 5), (63, 4), (61, 3), (51, 2), (45, 1), (0, 0)]:
        assert wmo_codes.wmo_severity_rank(code) == expected_rank

    assert open_meteo._safe_float(["12.5", "bad", None], 0) == 12.5
    assert open_meteo._safe_float(["12.5", "bad", None], 1) is None
    assert open_meteo._safe_float(["12.5", "bad", None], 5) is None
    assert open_meteo._safe_int(["80.4", "bad", None], 0) == 80
    assert open_meteo._safe_int(["80.4", "bad", None], 1) is None

    async def _run_async_checks() -> None:
        assert await open_meteo.geocode_place("   ") is None

        geo_resp = MagicMock()
        geo_resp.raise_for_status.return_value = None
        geo_resp.json.return_value = {
            "results": [{"name": "Da Lat", "admin1": "Lam Dong", "country": "Vietnam", "latitude": 11.94, "longitude": 108.45}]
        }
        forecast_resp = MagicMock()
        forecast_resp.raise_for_status.return_value = None
        forecast_resp.json.return_value = {
            "hourly": {
                "time": ["2026-12-24T09:00", "invalid-date"],
                "temperature_2m": [21.5, 22.0],
                "apparent_temperature": [21.0, 22.0],
                "precipitation_probability": [75, 10],
                "weather_code": [63, 0],
                "wind_speed_10m": [12.0, 5.0],
            }
        }

        mock_client = AsyncMock()
        mock_client.__aenter__.return_value = mock_client
        mock_client.get.side_effect = [geo_resp, forecast_resp]

        with patch("app.services.weather.open_meteo.httpx.AsyncClient", return_value=mock_client):
            loc = await open_meteo.geocode_place("Da Lat")
            assert loc is not None and loc.label == "Da Lat, Lam Dong, Vietnam"
            pts = await open_meteo.fetch_hourly_forecast(11.94, 108.45, "Asia/Ho_Chi_Minh")
            assert len(pts) == 1
            assert pts[0].precipitation_probability == 75

        # Error handling in geocode & fetch_hourly_forecast
        err_client = AsyncMock()
        err_client.__aenter__.return_value = err_client
        err_client.get.side_effect = httpx.ConnectError("network error")
        with patch("app.services.weather.open_meteo.httpx.AsyncClient", return_value=err_client):
            assert await open_meteo.geocode_place("Hue") is None
            with pytest.raises(open_meteo.WeatherFetchError):
                await open_meteo.fetch_hourly_forecast(16.46, 107.59, "Asia/Ho_Chi_Minh")

        # Scheduler tick & start/stop with mocked scheduler
        with patch.object(scheduler, "run_weather_check_cycle", new=AsyncMock(return_value={"checked": 1})):
            await scheduler._weather_tick_job()
        with patch.object(scheduler, "run_weather_check_cycle", new=AsyncMock(side_effect=RuntimeError("boom"))):
            await scheduler._weather_tick_job()

    asyncio.run(_run_async_checks())

    fake_sched = MagicMock()
    fake_sched.running = False
    with patch.object(scheduler, "scheduler", fake_sched):
        scheduler.start_weather_scheduler()
        fake_sched.add_job.assert_called_once()
        fake_sched.start.assert_called_once()
        fake_sched.running = True
        scheduler.stop_weather_scheduler()
        fake_sched.shutdown.assert_called_once_with(wait=False)
