"""Automated tests for TripFellow notifications, Discord webhooks, RBAC, and Phase 3 hooks."""

import asyncio
import logging
import sys
import uuid
from collections.abc import Generator
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.notification import Notification  # noqa: E402
from app.models.trip import Trip  # noqa: E402
from app.schemas.notification import (  # noqa: E402
    validate_discord_invite_url,
    validate_discord_webhook_url,
)
from app.services.notifications.discord_channel import (  # noqa: E402
    mask_webhook_url,
    send_discord_message,
)
from app.services.notifications.dispatcher import (  # noqa: E402
    build_session_factory,
    dispatch_trip_event,
)
from app.services.notifications.formatters import build_discord_payload  # noqa: E402
from app.services.notifications.types import (  # noqa: E402
    NotificationCategory,
    NotificationEvent,
    NotificationEventType,
)

VALID_WEBHOOK = "https://discord.com/api/webhooks/123456789012345678/super-secret-token-abc"
VALID_WEBHOOK_LEGACY = "https://discordapp.com/api/webhooks/987654321098765432/legacy-token-xyz"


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

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    with TestingSessionLocal() as session:
        yield session
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(autouse=True)
def mock_discord_http(monkeypatch: pytest.MonkeyPatch) -> list[dict]:
    """Intercept all outbound Discord HTTP POST requests (zero live network calls)."""
    captured: list[dict] = []

    async def _fake_send(webhook_url: str, payload: dict, *, timeout: float = 5.0):
        captured.append({"url": webhook_url, "payload": payload, "timeout": timeout})
        return True, None

    monkeypatch.setattr(
        "app.services.notifications.discord_channel.send_discord_message",
        _fake_send,
    )
    monkeypatch.setattr(
        "app.api.v1.notifications.send_discord_message",
        _fake_send,
    )
    return captured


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
    return res.json()


def _create_trip_with_members(
    db_session: Session,
    *,
    title: str = "Da Lat Weekend",
    destination: str = "Da Lat",
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    today = date.today()
    s_date = start_date or (today + timedelta(days=2))
    e_date = end_date or (s_date + timedelta(days=2))

    leader_client = _new_client(db_session)
    member_client = _new_client(db_session)
    third_client = _new_client(db_session)
    outsider_client = _new_client(db_session)

    leader = _register_user(leader_client, f"leader-{uuid.uuid4().hex[:6]}@tripfellow.com", "Leader Alice")
    member = _register_user(member_client, f"member-{uuid.uuid4().hex[:6]}@tripfellow.com", "Member Bob")
    third = _register_user(third_client, f"third-{uuid.uuid4().hex[:6]}@tripfellow.com", "Member Carol")
    outsider = _register_user(outsider_client, f"outsider-{uuid.uuid4().hex[:6]}@tripfellow.com", "Outsider Eve")

    create_res = leader_client.post(
        "/api/v1/trips",
        json={
            "title": title,
            "destination": destination,
            "start_date": s_date.isoformat(),
            "end_date": e_date.isoformat(),
            "total_budget": 1000000,
            "base_currency": "VND",
        },
    )
    assert create_res.status_code == 201, create_res.text
    trip = create_res.json()
    trip_id = trip["trip_id"]
    invite_token = trip["invite_token"]

    for email, client in ((member["email"], member_client), (third["email"], third_client)):
        inv_res = leader_client.post(f"/api/v1/trips/{trip_id}/invitations", json={"email": email})
        assert inv_res.status_code == 201, inv_res.text
        join_res = client.post(f"/api/v1/trips/join/{invite_token}")
        assert join_res.status_code == 200, join_res.text

    return {
        "trip": trip,
        "trip_id": trip_id,
        "trip_code": trip["trip_code"],
        "leader": leader,
        "member": member,
        "third": third,
        "outsider": outsider,
        "leader_client": leader_client,
        "member_client": member_client,
        "third_client": third_client,
        "outsider_client": outsider_client,
    }


def _all_notifications(db_session: Session) -> list[Notification]:
    db_session.expire_all()
    return list(
        db_session.scalars(
            select(Notification).order_by(Notification.created_at.asc(), Notification.notification_id.asc())
        ).all()
    )


@pytest.mark.normal
def test_co_leader_settings_scope_and_demotion(
    db_session: Session,
    mock_discord_http: list[dict],
) -> None:
    """Co-leaders can schedule alerts, while only the Leader controls the webhook."""
    try:
        ctx = _create_trip_with_members(db_session)
        leader, co = ctx["leader_client"], ctx["member_client"]
        path = "/api/v1/trips/" + ctx["trip_code"]
        role = path + "/members/" + ctx["member"]["user_id"] + "/role"
        settings = path + "/notification-settings"
        assert leader.patch(role, json={"role": "co_leader"}).status_code == 200
        assert leader.patch(settings, json={
            "discord_webhook_url": VALID_WEBHOOK, "notify_weather": True,
        }).status_code == 200

        assert co.get(settings).json()["discord_webhook_url"] is None
        edit = co.patch(settings, json={"weather_briefing_hour": 18})
        assert edit.status_code == 200
        assert edit.json()["weather_briefing_hour"] == 18
        assert edit.json()["discord_webhook_url"] is None
        for value in (None, VALID_WEBHOOK):
            denied = co.patch(settings, json={
                "notify_weather": False, "discord_webhook_url": value,
            })
            assert denied.status_code == 403
        persisted = leader.get(settings).json()
        assert persisted["discord_webhook_url"] == VALID_WEBHOOK
        assert persisted["notify_weather"] is True
        assert co.post(path + "/notifications/test-discord").status_code == 403
        assert not mock_discord_http

        assert leader.patch(role, json={"role": "member"}).status_code == 200
        assert co.patch(settings, json={"notify_weather": False}).status_code == 403
        for action in ("test-discord", "balance-summary", "weather-check"):
            assert co.post(path + "/notifications/" + action).status_code == 403
        assert co.get(settings).json()["discord_webhook_url"] is None
    finally:
        app.dependency_overrides.clear()


@pytest.mark.normal
def test_rbac_webhook_masking_and_disconnect(
    db_session: Session,
    mock_discord_http: list[dict],
) -> None:
    try:
        ctx = _create_trip_with_members(db_session)
        trip_id = ctx["trip_id"]
        leader_c = ctx["leader_client"]
        member_c = ctx["member_client"]
        outsider_c = ctx["outsider_client"]

        # Unconfigured test-discord returns 400 for leader
        assert leader_c.post(f"/api/v1/trips/{trip_id}/notifications/test-discord").status_code == 400

        # Leader saves Discord webhook and custom settings
        upd = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={
                "discord_webhook_url": VALID_WEBHOOK,
                "notify_expenses": False,
                "weather_briefing_hour": 19,
                "timezone": "Asia/Ho_Chi_Minh",
            },
        )
        assert upd.status_code == 200, upd.text
        body = upd.json()
        assert body["discord_connected"] is True
        assert body["discord_webhook_url"] == VALID_WEBHOOK
        assert body["notify_expenses"] is False
        assert body["weather_briefing_hour"] == 19
        assert body["warning"] is None

        # Regular member sees discord_connected=True, NEVER the raw URL
        member_settings = member_c.get(f"/api/v1/trips/{trip_id}/notification-settings")
        assert member_settings.status_code == 200
        assert member_settings.json()["discord_connected"] is True
        assert member_settings.json()["discord_webhook_url"] is None

        # Regular member is forbidden from mutating settings or triggering manual actions
        assert member_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"notify_weather": False},
        ).status_code == 403
        assert member_c.post(f"/api/v1/trips/{trip_id}/notifications/test-discord").status_code == 403
        assert member_c.post(f"/api/v1/trips/{trip_id}/notifications/balance-summary").status_code == 403
        assert member_c.post(
            f"/api/v1/trips/{trip_id}/notifications/weather-check",
            json={"mode": "briefing"},
        ).status_code == 403

        # Regular member CAN read the trip notification feed
        assert member_c.get(f"/api/v1/trips/{trip_id}/notifications").status_code == 200

        # Outsider gets 403 across all trip-scoped notification endpoints
        assert outsider_c.get(f"/api/v1/trips/{trip_id}/notifications").status_code == 403
        assert outsider_c.get(f"/api/v1/trips/{trip_id}/notification-settings").status_code == 403
        assert outsider_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings", json={"notify_schedule": False}
        ).status_code == 403
        assert outsider_c.post(f"/api/v1/trips/{trip_id}/notifications/test-discord").status_code == 403
        assert outsider_c.post(f"/api/v1/trips/{trip_id}/notifications/balance-summary").status_code == 403
        assert outsider_c.post(f"/api/v1/trips/{trip_id}/notifications/weather-check").status_code == 403

        # Leader triggers test-discord successfully
        test_res = leader_c.post(f"/api/v1/trips/{trip_id}/notifications/test-discord")
        assert test_res.status_code == 200, test_res.text
        assert test_res.json()["ok"] is True
        assert any(call["url"] == VALID_WEBHOOK for call in mock_discord_http)

        # Leader disconnects Discord with empty/null URL
        disc = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_webhook_url": "   "},
        )
        assert disc.status_code == 200
        assert disc.json()["discord_connected"] is False
        assert disc.json()["discord_webhook_url"] is None
    finally:
        app.dependency_overrides.clear()


@pytest.mark.error
@pytest.mark.parametrize(
    "bad_url",
    [
        "http://discord.com/api/webhooks/123456/token",
        "https://evil.example/api/webhooks/123456/token",
        "https://127.0.0.1/api/webhooks/123456/token",
        "https://169.254.169.254/latest/meta-data/",
        "https://user:pass@discord.com/api/webhooks/123456/token",
        "https://discord.com:8443/api/webhooks/123456/token",
        "https://discord.com/api/webhooks/123456/token?wait=true",
        "https://discord.com/api/webhooks/not-a-number/token",
        "https://discord.com/other/path",
    ],
)
def test_ssrf_webhook_validation_rejects_unsafe_urls(bad_url: str) -> None:
    with pytest.raises(ValueError):
        validate_discord_webhook_url(bad_url)


@pytest.mark.bva
def test_ssrf_webhook_validation_accepts_official_hosts_and_normalizes_trailing_slash() -> None:
    assert validate_discord_webhook_url(VALID_WEBHOOK + "/") == VALID_WEBHOOK
    assert validate_discord_webhook_url(VALID_WEBHOOK_LEGACY) == VALID_WEBHOOK_LEGACY
    assert validate_discord_webhook_url("") is None
    assert validate_discord_webhook_url(None) is None


@pytest.mark.error
def test_discord_channel_masks_secret_token_on_timeout_and_http_error(
    caplog: pytest.LogCaptureFixture,
) -> None:
    assert "super-secret-token-abc" not in mask_webhook_url(VALID_WEBHOOK)
    assert mask_webhook_url(VALID_WEBHOOK).endswith("/***")

    mock_client_timeout = AsyncMock()
    mock_client_timeout.__aenter__.return_value = mock_client_timeout
    mock_client_timeout.__aexit__.return_value = None
    mock_client_timeout.post.side_effect = httpx.ReadTimeout("timed out")

    with (
        patch("app.services.notifications.discord_channel.httpx.AsyncClient", return_value=mock_client_timeout),
        caplog.at_level(logging.WARNING),
    ):
        ok, err = asyncio.run(send_discord_message(VALID_WEBHOOK, {"content": "hi"}))

    assert ok is False
    assert err is not None and "timed out" in err.lower()
    assert "super-secret-token-abc" not in caplog.text
    assert "***" in caplog.text

    caplog.clear()
    mock_response = httpx.Response(status_code=500, request=httpx.Request("POST", VALID_WEBHOOK))
    mock_client_err = AsyncMock()
    mock_client_err.__aenter__.return_value = mock_client_err
    mock_client_err.__aexit__.return_value = None
    mock_client_err.post.return_value = mock_response

    with (
        patch("app.services.notifications.discord_channel.httpx.AsyncClient", return_value=mock_client_err),
        caplog.at_level(logging.WARNING),
    ):
        ok2, err2 = asyncio.run(send_discord_message(VALID_WEBHOOK, {"content": "hi"}))

    assert ok2 is False
    assert err2 == "Discord returned HTTP 500."
    assert "super-secret-token-abc" not in caplog.text


@pytest.mark.bva
def test_duplicate_active_webhook_warning_does_not_leak_other_trip_title(
    db_session: Session,
) -> None:
    try:
        leader_c = _new_client(db_session)
        _register_user(leader_c, "dup@tripfellow.com", "Dup Leader")
        today = date.today()
        secret_trip_title = "Secret Executive Retreat"

        # Active trip 1
        t1 = leader_c.post(
            "/api/v1/trips",
            json={
                "title": secret_trip_title,
                "destination": "Da Lat",
                "start_date": today.isoformat(),
                "end_date": (today + timedelta(days=3)).isoformat(),
                "total_budget": 100000,
                "base_currency": "VND",
            },
        ).json()
        assert leader_c.patch(
            f"/api/v1/trips/{t1['trip_id']}/notification-settings",
            json={"discord_webhook_url": VALID_WEBHOOK},
        ).json()["warning"] is None

        # Active trip 2 reuses same webhook -> generic warning WITHOUT other trip title
        t2 = leader_c.post(
            "/api/v1/trips",
            json={
                "title": "Second Active Trip",
                "destination": "Hue",
                "start_date": today.isoformat(),
                "end_date": (today + timedelta(days=2)).isoformat(),
                "total_budget": 100000,
                "base_currency": "VND",
            },
        ).json()
        res2 = leader_c.patch(
            f"/api/v1/trips/{t2['trip_id']}/notification-settings",
            json={"discord_webhook_url": VALID_WEBHOOK},
        )
        assert res2.status_code == 200
        warning = res2.json()["warning"]
        assert warning is not None
        assert "[Trip Name]" in warning
        assert secret_trip_title not in warning

        # Past/ended trip with same webhook should NOT trigger duplicate warning
        past_trip = leader_c.post(
            "/api/v1/trips",
            json={
                "title": "Old Ended Trip",
                "destination": "Hanoi",
                "start_date": (today - timedelta(days=10)).isoformat(),
                "end_date": (today - timedelta(days=5)).isoformat(),
                "total_budget": 100000,
                "base_currency": "VND",
            },
        ).json()
        assert leader_c.patch(
            f"/api/v1/trips/{past_trip['trip_id']}/notification-settings",
            json={"discord_webhook_url": VALID_WEBHOOK_LEGACY},
        ).json()["warning"] is None

        new_trip = leader_c.post(
            "/api/v1/trips",
            json={
                "title": "Fresh Trip",
                "destination": "Vung Tau",
                "start_date": today.isoformat(),
                "end_date": (today + timedelta(days=2)).isoformat(),
                "total_budget": 100000,
                "base_currency": "VND",
            },
        ).json()
        assert leader_c.patch(
            f"/api/v1/trips/{new_trip['trip_id']}/notification-settings",
            json={"discord_webhook_url": VALID_WEBHOOK_LEGACY},
        ).json()["warning"] is None
    finally:
        app.dependency_overrides.clear()


@pytest.mark.error
def test_dispatcher_category_toggle_and_channel_error_isolation(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = _create_trip_with_members(db_session)
    trip = db_session.get(Trip, uuid.UUID(ctx["trip_id"]))
    assert trip is not None
    trip.discord_webhook_url = VALID_WEBHOOK
    trip.notify_expenses = False
    db_session.commit()

    discord_calls: list[dict] = []

    async def _capture_discord(webhook_url: str, payload: dict, *, timeout: float = 5.0):
        discord_calls.append({"url": webhook_url, "payload": payload})
        return True, None

    monkeypatch.setattr(
        "app.services.notifications.discord_channel.send_discord_message",
        _capture_discord,
    )

    event = NotificationEvent(
        trip_id=trip.trip_id,
        trip_title=trip.title,
        category=NotificationCategory.EXPENSES,
        event_type=NotificationEventType.EXPENSE_CREATED,
        title="New Expense Added",
        message="Alice added Coffee.",
        actor_id=uuid.UUID(ctx["leader"]["user_id"]),
    )

    # Category disabled: In-App still persists for non-actors, Discord skipped
    result = asyncio.run(
        dispatch_trip_event(event, session_factory=build_session_factory(db_session))
    )
    assert result["in_app_count"] == 2
    assert result["discord_sent"] is False
    assert discord_calls == []

    # In-App exception must NOT prevent Discord delivery
    monkeypatch.setattr(
        "app.services.notifications.dispatcher._in_app_channel.deliver",
        lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("db boom")),
    )
    result2 = asyncio.run(
        dispatch_trip_event(
            event,
            webhook_url=VALID_WEBHOOK,
            category_enabled=True,
            member_user_ids=[uuid.UUID(ctx["member"]["user_id"])],
            session_factory=build_session_factory(db_session),
        )
    )
    assert result2["in_app_count"] == 0
    assert result2["discord_sent"] is True
    assert len(discord_calls) == 1

    # Discord embed prefix check
    payload = build_discord_payload(event)
    assert payload["embeds"][0]["title"].startswith(f"[{trip.title}]")


@pytest.mark.bva
def test_in_app_feed_pagination_read_unread_and_trip_delete_set_null(
    db_session: Session,
    mock_discord_http: list[dict],
) -> None:
    try:
        ctx = _create_trip_with_members(db_session)
        trip_id = ctx["trip_id"]
        leader_c = ctx["leader_client"]
        member_c = ctx["member_client"]
        third_c = ctx["third_client"]

        assert leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_webhook_url": VALID_WEBHOOK},
        ).status_code == 200

        # Bob already received MEMBER_JOINED when Carol joined (if applicable); add 2 activities
        for idx, title in enumerate(("Morning Coffee", "Night Market")):
            res = leader_c.post(
                f"/api/v1/trips/{trip_id}/activities",
                json={"title": title, "day_index": 0, "start_time": f"0{8 + idx}:00"},
            )
            assert res.status_code == 201, res.text

        # Feed check for Bob (non-actor) vs Alice (actor excluded)
        bob_feed = member_c.get("/api/v1/notifications", params={"limit": 2, "offset": 0}).json()
        assert bob_feed["total"] >= 2
        assert bob_feed["unread_count"] == bob_feed["total"]
        assert len(bob_feed["items"]) == 2

        # Actor exclusion: Alice received 2 MEMBER_JOINED (Bob & Carol), 0 schedule for her own activities
        alice_sched = leader_c.get(
            f"/api/v1/trips/{trip_id}/notifications", params={"category": "schedule"}
        ).json()
        assert alice_sched["total"] == 0
        alice_members = leader_c.get(
            f"/api/v1/trips/{trip_id}/notifications", params={"category": "members_trip"}
        ).json()
        assert alice_members["total"] == 2

        # Trip-scoped category filter
        sched_feed = member_c.get(
            f"/api/v1/trips/{trip_id}/notifications", params={"category": "schedule"}
        ).json()
        assert sched_feed["total"] == 2
        assert all(item["category"] == "schedule" for item in sched_feed["items"])

        # Mark single notification read; Carol cannot mark Bob's notification (404)
        first_id = bob_feed["items"][0]["notification_id"]
        assert third_c.patch(f"/api/v1/notifications/{first_id}/read").status_code == 404
        mark_res = member_c.patch(f"/api/v1/notifications/{first_id}/read")
        assert mark_res.status_code == 200
        assert mark_res.json()["is_read"] is True

        unread_only = member_c.get("/api/v1/notifications", params={"unread_only": True}).json()
        assert unread_only["unread_count"] == bob_feed["total"] - 1

        # Read-all clears Bob's unread items without affecting Carol
        carol_before = third_c.get("/api/v1/notifications").json()["unread_count"]
        read_all = member_c.post("/api/v1/notifications/read-all").json()
        assert read_all["updated_count"] == unread_only["unread_count"]
        assert member_c.get("/api/v1/notifications").json()["unread_count"] == 0
        assert third_c.get("/api/v1/notifications").json()["unread_count"] == carol_before

        # Delete trip: historical rows preserved with trip_id=NULL (ON DELETE SET NULL),
        # plus a new TRIP_DELETED notification delivered to non-actors
        del_res = leader_c.delete(f"/api/v1/trips/{trip_id}")
        assert del_res.status_code == 200, del_res.text

        rows = _all_notifications(db_session)
        bob_rows = [r for r in rows if r.user_id == uuid.UUID(ctx["member"]["user_id"])]
        assert any(r.event_type == "ACTIVITY_CREATED" and r.trip_id is None for r in bob_rows)
        assert any(r.event_type == "TRIP_DELETED" and r.trip_id is None for r in bob_rows)
        assert any(c["payload"]["embeds"][0]["title"].endswith("Trip Deleted") for c in mock_discord_http)
    finally:
        app.dependency_overrides.clear()


@pytest.mark.normal
def test_phase3_hooks_trips_activities_and_ai_single_summary(
    db_session: Session,
    mock_discord_http: list[dict],
) -> None:
    try:
        ctx = _create_trip_with_members(db_session, title="Hooks Demo Trip")
        trip_id = ctx["trip_id"]
        leader_c = ctx["leader_client"]
        member_c = ctx["member_client"]
        third_c = ctx["third_client"]
        member_id = ctx["member"]["user_id"]
        third_id = ctx["third"]["user_id"]

        # Configure Discord webhook
        assert leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_webhook_url": VALID_WEBHOOK},
        ).status_code == 200

        # 1. trips.py hooks: role-change, update, remove, leave (join already occurred above)
        assert leader_c.patch(
            f"/api/v1/trips/{trip_id}/members/{member_id}/role",
            json={"role": "co_leader"},
        ).status_code == 200
        assert leader_c.patch(
            f"/api/v1/trips/{trip_id}",
            json={"title": "Hooks Demo Trip Updated"},
        ).status_code == 200

        # 2. activities.py hooks: create, update, reorder, delete
        a1 = leader_c.post(
            f"/api/v1/trips/{trip_id}/activities",
            json={"title": "Stop One", "day_index": 0, "start_time": "08:00"},
        ).json()
        a2 = leader_c.post(
            f"/api/v1/trips/{trip_id}/activities",
            json={"title": "Stop Two", "day_index": 0, "start_time": "10:00"},
        ).json()
        assert leader_c.patch(
            f"/api/v1/trips/{trip_id}/activities/{a1['activity_id']}",
            json={"title": "Stop One Renamed"},
        ).status_code == 200
        assert leader_c.post(
            f"/api/v1/trips/{trip_id}/activities/reorder",
            json={
                "items": [
                    {"activity_id": a2["activity_id"], "day_index": 0, "order_index": 0},
                    {"activity_id": a1["activity_id"], "day_index": 0, "order_index": 1},
                ]
            },
        ).status_code == 200
        assert leader_c.delete(
            f"/api/v1/trips/{trip_id}/activities/{a1['activity_id']}"
        ).status_code == 200

        # Carol leaves; Alice removes Bob (after demoting or removing directly)
        assert third_c.post(f"/api/v1/trips/{trip_id}/leave").status_code == 200
        assert leader_c.delete(f"/api/v1/trips/{trip_id}/members/{member_id}").status_code == 200

        rows = _all_notifications(db_session)
        event_types = {r.event_type for r in rows}
        for expected in (
            "MEMBER_JOINED",
            "MEMBER_ROLE_UPDATED",
            "TRIP_UPDATED",
            "ACTIVITY_CREATED",
            "ACTIVITY_UPDATED",
            "ACTIVITY_DELETED",
            "MEMBER_LEFT",
            "MEMBER_REMOVED",
        ):
            assert expected in event_types, f"Missing event_type {expected}"

        # Actor exclusion: Leader never got their own activity/trip notifications
        leader_id = uuid.UUID(ctx["leader"]["user_id"])
        assert not any(r.user_id == leader_id and r.actor_id == leader_id for r in rows)

        # Verify Carol received events before leaving and Leader got MEMBER_LEFT
        assert any(
            r.user_id == leader_id and r.event_type == "MEMBER_LEFT" and r.actor_id == uuid.UUID(third_id)
            for r in rows
        )

        # 3. ai.py hook: POST /ai/confirm-trip emits ONE AI_ITINERARY_IMPORTED summary, not N ACTIVITY_CREATED
        dispatched: list[NotificationEvent] = []

        async def _spy_dispatch(event: NotificationEvent, **_kwargs):
            dispatched.append(event)
            return {"in_app_count": 0, "discord_sent": False}

        with patch("app.api.v1.ai.dispatch_trip_event", side_effect=_spy_dispatch):
            ai_res = leader_c.post(
                "/api/v1/ai/confirm-trip",
                json={
                    "title": "AI Da Lat Trip",
                    "destination": "Da Lat",
                    "duration_days": 2,
                    "total_budget": 500000,
                    "base_currency": "VND",
                    "days": [
                        {
                            "day_number": 1,
                            "day_index": 0,
                            "title": "Day 1",
                            "activities": [
                                {"location_id": "__generic_breakfast", "name": "Breakfast", "start_time": "08:00", "is_generic": True},
                                {"location_id": "__generic_lunch", "name": "Lunch", "start_time": "12:00", "is_generic": True},
                            ],
                        },
                        {
                            "day_number": 2,
                            "day_index": 1,
                            "title": "Day 2",
                            "activities": [
                                {"location_id": "__generic_dinner", "name": "Dinner", "start_time": "19:00", "is_generic": True},
                            ],
                        },
                    ],
                },
            )
        assert ai_res.status_code == 201, ai_res.text
        assert len(dispatched) == 1
        assert dispatched[0].event_type == NotificationEventType.AI_ITINERARY_IMPORTED
        assert dispatched[0].metadata["activity_count"] == 3
    finally:
        app.dependency_overrides.clear()


@pytest.mark.normal
def test_phase3_expense_hooks_option_a_settlement_and_balance_summary(
    db_session: Session,
    mock_discord_http: list[dict],
) -> None:
    try:
        ctx = _create_trip_with_members(db_session, title="Expenses Trip")
        trip_id = ctx["trip_id"]
        leader_c = ctx["leader_client"]
        member_c = ctx["member_client"]
        third_c = ctx["third_client"]
        leader_id = ctx["leader"]["user_id"]
        member_id = ctx["member"]["user_id"]
        third_id = ctx["third"]["user_id"]

        # Disable notify_expenses on Discord to verify balance-summary still sends (category_enabled=True)
        assert leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_webhook_url": VALID_WEBHOOK, "notify_expenses": False},
        ).status_code == 200

        # Create expense: Leader pays 300,000 VND split equally across 3 (Bob & Carol each owe 100,000)
        exp_res = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "Group Hotpot",
                "amount": 300000,
                "category": "Food & drinks",
                "paid_by_user_id": leader_id,
                "participant_user_ids": [leader_id, member_id, third_id],
            },
        )
        assert exp_res.status_code == 201, exp_res.text
        expense_id = exp_res.json()["expenses"][0]["expense_id"]

        # Delete a second temporary expense -> EXPENSE_DELETED
        exp2 = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "Mistake Entry",
                "amount": 60000,
                "category": "Other",
                "paid_by_user_id": leader_id,
                "participant_user_ids": [leader_id, member_id],
            },
        )
        assert exp2.status_code == 201
        exp2_id = next(e["expense_id"] for e in exp2.json()["expenses"] if e["description"] == "Mistake Entry")
        assert leader_c.delete(f"/api/v1/trips/{trip_id}/expenses/{exp2_id}").status_code == 200
        assert expense_id != exp2_id

        # Option A: manual balance-summary sends full breakdown even when notify_expenses=False
        mock_discord_http.clear()
        summary_res = leader_c.post(f"/api/v1/trips/{trip_id}/notifications/balance-summary")
        assert summary_res.status_code == 200, summary_res.text
        summary_body = summary_res.json()
        assert summary_body["ok"] is True
        assert summary_body["discord_connected"] is True
        assert summary_body["unsettled_count"] == 2
        assert summary_body["all_settled"] is False
        assert len(mock_discord_http) == 1
        embed = mock_discord_http[0]["payload"]["embeds"][0]
        field_names = {f["name"] for f in embed["fields"]}
        assert {"Total Spent", "Members", "Net Balances", "Suggested Transfers"}.issubset(field_names)

        # Partial settlement (Bob pays Alice 100,000) -> remaining transfer mentioned
        s1 = member_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": member_id,
                "to_user_id": leader_id,
                "amount": 100000,
                "payment_method": "Bank Transfer",
            },
        )
        assert s1.status_code == 201, s1.text
        s1_id = s1.json()["settlements"][0]["settlement_id"]

        # Final settlement (Carol pays Alice 100,000) -> "All balances are settled!"
        s2 = third_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": third_id,
                "to_user_id": leader_id,
                "amount": 100000,
                "payment_method": "Cash",
            },
        )
        assert s2.status_code == 201, s2.text

        # Undo Bob's settlement -> SETTLEMENT_REVERSED
        assert leader_c.delete(f"/api/v1/trips/{trip_id}/expenses/settlements/{s1_id}").status_code == 200

        rows = _all_notifications(db_session)
        assert any(r.event_type == "EXPENSE_CREATED" for r in rows)
        assert any(r.event_type == "EXPENSE_DELETED" for r in rows)
        assert any(r.event_type == "BALANCE_SUMMARY" for r in rows)

        recorded = [r for r in rows if r.event_type == "SETTLEMENT_RECORDED"]
        assert any(r.metadata_json and r.metadata_json.get("all_settled") is False for r in recorded)
        assert any(
            r.metadata_json
            and r.metadata_json.get("all_settled") is True
            and "All balances are settled!" in r.message
            for r in recorded
        )
        assert any(r.event_type == "SETTLEMENT_REVERSED" for r in rows)
    finally:
        app.dependency_overrides.clear()


@pytest.mark.parametrize(
    "bad_invite_url",
    [
        "http://discord.gg/tripfellow",
        "http://discord.com/invite/tripfellow",
        "javascript:alert(1)",
        "https://evil.example/invite/tripfellow",
        "https://127.0.0.1/invite/tripfellow",
        "https://user:pass@discord.gg/tripfellow",
        "https://discord.gg:8443/tripfellow",
        "https://discord.gg/tripfellow?ref=1",
        "https://discord.gg/tripfellow#section",
        "https://discord.gg/",
        "https://discord.gg/extra/path",
        "https://discord.com/tripfellow",
        "https://discord.com/invite/",
        "https://discord.com/invite/bad_underscore",
    ],
)
def test_discord_invite_url_validation_rejects_unsafe_urls(bad_invite_url: str) -> None:
    with pytest.raises(ValueError):
        validate_discord_invite_url(bad_invite_url)


def test_discord_invite_url_validation_accepts_official_hosts_and_blank() -> None:
    assert (
        validate_discord_invite_url("https://discord.gg/Trip-123/")
        == "https://discord.gg/Trip-123"
    )
    assert (
        validate_discord_invite_url("https://discord.com/invite/DaLat-2026")
        == "https://discord.com/invite/DaLat-2026"
    )
    assert (
        validate_discord_invite_url("https://discordapp.com/invite/Hue-789/")
        == "https://discordapp.com/invite/Hue-789"
    )
    assert validate_discord_invite_url("") is None
    assert validate_discord_invite_url("   ") is None
    assert validate_discord_invite_url(None) is None


def test_discord_invite_url_rbac_set_read_and_clear(db_session: Session) -> None:
    try:
        ctx = _create_trip_with_members(db_session)
        trip_id = ctx["trip_id"]
        leader_c = ctx["leader_client"]
        member_c = ctx["member_client"]

        # Reject invalid invite URLs with 422
        bad_res = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_invite_url": "http://discord.gg/insecure"},
        )
        assert bad_res.status_code == 422

        bad_domain_res = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_invite_url": "https://evil.example/invite/abc"},
        )
        assert bad_domain_res.status_code == 422

        # Leader sets both webhook and server invite URL
        set_res = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={
                "discord_webhook_url": VALID_WEBHOOK,
                "discord_invite_url": "https://discord.gg/TripFellow-01/",
            },
        )
        assert set_res.status_code == 200, set_res.text
        assert set_res.json()["discord_invite_url"] == "https://discord.gg/TripFellow-01"
        assert set_res.json()["discord_webhook_url"] == VALID_WEBHOOK

        # Regular member CAN read discord_invite_url while discord_webhook_url stays None
        member_get = member_c.get(f"/api/v1/trips/{trip_id}/notification-settings")
        assert member_get.status_code == 200
        assert member_get.json()["discord_connected"] is True
        assert member_get.json()["discord_webhook_url"] is None
        assert member_get.json()["discord_invite_url"] == "https://discord.gg/TripFellow-01"

        # Regular member receives 403 when attempting to edit discord_invite_url
        member_patch = member_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_invite_url": "https://discord.gg/other"},
        )
        assert member_patch.status_code == 403

        # Co-leader CAN read discord_invite_url, but receives 403 when editing it
        promote_res = leader_c.patch(
            f"/api/v1/trips/{trip_id}/members/{ctx['member']['user_id']}/role",
            json={"role": "co_leader"},
        )
        assert promote_res.status_code == 200
        co_get = member_c.get(f"/api/v1/trips/{trip_id}/notification-settings")
        assert co_get.status_code == 200
        assert co_get.json()["discord_invite_url"] == "https://discord.gg/TripFellow-01"
        assert co_get.json()["discord_webhook_url"] is None
        co_patch = member_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_invite_url": "https://discord.gg/co-leader-try"},
        )
        assert co_patch.status_code == 403

        # Updating another setting without discord_invite_url preserves it
        preserve_res = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"notify_schedule": False},
        )
        assert preserve_res.status_code == 200
        assert preserve_res.json()["discord_invite_url"] == "https://discord.gg/TripFellow-01"

        # Leader clears discord_invite_url with empty string
        clear_empty = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_invite_url": ""},
        )
        assert clear_empty.status_code == 200
        assert clear_empty.json()["discord_invite_url"] is None
        assert member_c.get(
            f"/api/v1/trips/{trip_id}/notification-settings"
        ).json()["discord_invite_url"] is None

        # Leader sets discord.com/invite/... and clears with null
        set_full = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_invite_url": "https://discord.com/invite/DaLat2026"},
        )
        assert set_full.status_code == 200
        assert set_full.json()["discord_invite_url"] == "https://discord.com/invite/DaLat2026"

        clear_null = leader_c.patch(
            f"/api/v1/trips/{trip_id}/notification-settings",
            json={"discord_invite_url": None},
        )
        assert clear_null.status_code == 200
        assert clear_null.json()["discord_invite_url"] is None
    finally:
        app.dependency_overrides.clear()
