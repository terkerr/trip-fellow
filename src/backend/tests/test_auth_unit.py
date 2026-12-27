"""Unit tests for Auth, Security, Sessions, Profile & Account Lifecycle (UC 2.1, 2.2, 2.7, 2.8, 2.21, 2.22)."""

from __future__ import annotations

import base64
import sys
import uuid
from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from authlib.integrations.starlette_client import OAuthError
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings  # noqa: E402
from app.core.database import Base, get_db  # noqa: E402
from app.core.security import (  # noqa: E402
    as_utc,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.main import app  # noqa: E402
from app.models.auth import AuthSession  # noqa: E402
from app.models.trip import Trip, TripMember  # noqa: E402
from app.models.user import User  # noqa: E402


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


@pytest.fixture()
def client(db_session: Session) -> Generator[TestClient, None, None]:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def _create_verified_user(
    client: TestClient,
    email: str = "traveler@tripfellow.vn",
    full_name: str = "Lê Trần Quang Huy",
    password: str = "Password123!",
) -> dict:
    reg = client.post(
        "/api/v1/auth/register",
        json={"full_name": full_name, "email": email, "password": password},
    )
    assert reg.status_code == 201, reg.text
    return reg.json()


# ---------------------------------------------------------------------------
# Security Unit Tests
# ---------------------------------------------------------------------------


@pytest.mark.normal
def test_security_hashing_and_jwt_normal() -> None:
    hashed = hash_password("SecurePass99!")
    assert verify_password("SecurePass99!", hashed) is True
    assert verify_password("WrongPass99!", hashed) is False
    assert verify_password("Anything", None) is False
    assert verify_password("Anything", "not-a-valid-argon2-hash") is False

    token = create_access_token("sub-1", jti="jti-1", extra_claims={"role": "leader"})
    decoded = decode_access_token(token)
    assert decoded is not None
    assert decoded["sub"] == "sub-1"
    assert decoded["jti"] == "jti-1"
    assert decoded["role"] == "leader"
    assert decode_access_token("invalid.jwt.string") is None

    naive = datetime(2026, 12, 1, 10, 0, 0)
    assert as_utc(naive).tzinfo is UTC
    aware = datetime(2026, 12, 1, 10, 0, 0, tzinfo=UTC)
    assert as_utc(aware) == aware


# ---------------------------------------------------------------------------
# UC 2.1 Direct Registration & Session Activation
# ---------------------------------------------------------------------------


@pytest.mark.normal
def test_register_creates_verified_user_and_starts_session(client: TestClient) -> None:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "  Huy Le  ",
            "email": "HUY.NEW@TripFellow.VN",
            "password": "Password123!",
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["is_verified"] is True
    assert body["email"] == "huy.new@tripfellow.vn"
    assert body["full_name"] == "Huy Le"
    assert body["auth_provider"] == "local"
    assert "dev_otp" not in body

    # Session cookie is already active right after registration
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "huy.new@tripfellow.vn"


@pytest.mark.bva
@pytest.mark.parametrize(
    "password,expected_status",
    [
        ("1234567", 422),  # min - 1
        ("12345678", 201),  # min
        ("a" * 128, 201),  # max
        ("a" * 129, 422),  # max + 1
    ],
)
def test_register_password_length_bva(
    client: TestClient,
    password: str,
    expected_status: int,
) -> None:
    email = f"bva_{len(password)}@tripfellow.vn"
    res = client.post(
        "/api/v1/auth/register",
        json={"full_name": "BVA User", "email": email, "password": password},
    )
    assert res.status_code == expected_status


@pytest.mark.error
def test_register_duplicate_and_validation_errors(client: TestClient) -> None:
    # Blank full_name rejected
    assert (
        client.post(
            "/api/v1/auth/register",
            json={"full_name": "   ", "email": "blank@tripfellow.vn", "password": "Password123"},
        ).status_code
        == 422
    )

    reg = client.post(
        "/api/v1/auth/register",
        json={"full_name": "Alice", "email": "alice@tripfellow.vn", "password": "Password123"},
    )
    assert reg.status_code == 201

    # Case-insensitive duplicate rejected with 409
    dup = client.post(
        "/api/v1/auth/register",
        json={"full_name": "Alice 2", "email": "ALICE@tripfellow.vn", "password": "Password123"},
    )
    assert dup.status_code == 409


# ---------------------------------------------------------------------------
# UC 2.2 Login, Google OAuth (mocked) & Session Validation
# ---------------------------------------------------------------------------


@pytest.mark.normal
def test_login_providers_and_mocked_google_oauth(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    providers = client.get("/api/v1/auth/providers")
    assert providers.status_code == 200
    assert providers.json()["email"] is True
    assert providers.json()["google"] is False
    assert client.get("/api/v1/auth/google/login").status_code == 503
    assert client.get("/api/v1/auth/google/callback").status_code == 503

    # Mock Google OAuth enabled & callback flows
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "mock-client-id")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "mock-secret")
    monkeypatch.setattr(settings, "GOOGLE_REDIRECT_URI", "http://localhost:5173/api/v1/auth/google/callback")

    assert client.get("/api/v1/auth/providers").json()["google"] is True

    fake_google = MagicMock()
    fake_google.authorize_redirect = AsyncMock(
        return_value=MagicMock(status_code=302, headers={"location": "https://accounts.google.com/o/oauth2"})
    )
    fake_google.authorize_access_token = AsyncMock(
        return_value={
            "userinfo": {
                "email": "oauth.user@tripfellow.vn",
                "name": "OAuth Traveler",
                "picture": "https://example.com/pic.png",
                "email_verified": True,
            }
        }
    )

    with patch("app.api.v1.auth.oauth") as mock_oauth:
        mock_oauth.google = fake_google
        cb = client.get("/api/v1/auth/google/callback", follow_redirects=False)
        assert cb.status_code == 302
        assert cb.headers["location"].endswith("/dashboard")

        # Existing user callback without userinfo falls back to userinfo()
        fake_google.authorize_access_token = AsyncMock(return_value={})
        fake_google.userinfo = AsyncMock(
            return_value={"email": "oauth.user@tripfellow.vn", "name": "OAuth Traveler"}
        )
        cb2 = client.get("/api/v1/auth/google/callback", follow_redirects=False)
        assert cb2.status_code == 302

        # Missing email redirects with error
        fake_google.userinfo = AsyncMock(return_value={"name": "No Email"})
        cb_missing = client.get("/api/v1/auth/google/callback", follow_redirects=False)
        assert "google_email_missing" in cb_missing.headers["location"]

        # OAuthError redirects cleanly
        fake_google.authorize_access_token = AsyncMock(side_effect=OAuthError("denied"))
        cb_err = client.get("/api/v1/auth/google/callback", follow_redirects=False)
        assert "google_oauth_failed" in cb_err.headers["location"]


@pytest.mark.error
def test_deps_rejects_missing_tampered_invalid_jti_expired_and_revoked_sessions(
    client: TestClient,
    db_session: Session,
) -> None:
    assert client.get("/api/v1/auth/me").status_code == 401

    client.cookies.set(settings.COOKIE_NAME, "malformed.token")
    assert client.get("/api/v1/auth/me").status_code == 401

    bad_uuid_token = create_access_token(subject="not-a-uuid", jti="not-a-uuid")
    client.cookies.set(settings.COOKIE_NAME, bad_uuid_token)
    assert client.get("/api/v1/auth/me").status_code == 401

    # Valid UUIDs but nonexistent session
    ghost_token = create_access_token(subject=str(uuid.uuid4()), jti=str(uuid.uuid4()))
    client.cookies.set(settings.COOKIE_NAME, ghost_token)
    assert client.get("/api/v1/auth/me").status_code == 401

    # Create real verified user, then mark session expired
    client.cookies.clear()
    _create_verified_user(client, email="session@tripfellow.vn")
    sess = db_session.scalars(select(AuthSession)).first()
    assert sess is not None
    sess.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    db_session.commit()
    assert client.get("/api/v1/auth/me").status_code == 401


# ---------------------------------------------------------------------------
# UC 2.7 & UC 2.8 Profile Update, Avatar BVA & Change Password
# ---------------------------------------------------------------------------


@pytest.mark.bva
def test_profile_update_bio_avatar_bva_and_change_password(
    db_session: Session,
) -> None:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            _create_verified_user(client_a, email="profile@tripfellow.vn", password="InitPassword1!")
            assert (
                client_b.post(
                    "/api/v1/auth/login",
                    json={"email": "profile@tripfellow.vn", "password": "InitPassword1!"},
                ).status_code
                == 200
            )

            tiny_png = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n1234").decode()
            updated = client_a.patch(
                "/api/v1/auth/me",
                json={
                    "full_name": "Updated Traveler",
                    "bio": "B" * 500,  # exact BVA max
                    "avatar_url": tiny_png,
                    "travel_preferences": {"home_currency": "VND", "timezone": "Asia/Ho_Chi_Minh"},
                    "notification_preferences": {"trip_updates": True, "weather_alerts": False},
                },
            )
            assert updated.status_code == 200
            data = updated.json()
            assert data["full_name"] == "Updated Traveler"
            assert len(data["bio"]) == 500
            assert data["avatar_url"] == tiny_png
            assert data["travel_preferences"]["home_currency"] == "VND"

            # Bio 501 chars rejected (BVA max + 1)
            assert (
                client_a.patch("/api/v1/auth/me", json={"bio": "B" * 501}).status_code
                == 422
            )
            # Blank full name rejected
            assert (
                client_a.patch("/api/v1/auth/me", json={"full_name": "   "}).status_code
                == 422
            )
            # Unsupported avatar MIME rejected
            assert (
                client_a.patch(
                    "/api/v1/auth/me",
                    json={"avatar_url": "data:application/pdf;base64,JVBERi0="},
                ).status_code
                == 422
            )
            # Oversized avatar (> 5 MB) rejected
            huge_png = "data:image/png;base64," + base64.b64encode(b"x" * (5 * 1024 * 1024 + 1)).decode()
            assert (
                client_a.patch("/api/v1/auth/me", json={"avatar_url": huge_png}).status_code
                == 422
            )
            # Non-URL string rejected
            assert (
                client_a.patch("/api/v1/auth/me", json={"avatar_url": "javascript:alert(1)"}).status_code
                == 422
            )

            # Change password: wrong current password -> 400
            assert (
                client_a.post(
                    "/api/v1/auth/change-password",
                    json={"current_password": "WrongPassword!", "new_password": "ChangedPass99!"},
                ).status_code
                == 400
            )
            # Change password: valid keeps current session, revokes peer session
            ok_pw = client_a.post(
                "/api/v1/auth/change-password",
                json={"current_password": "InitPassword1!", "new_password": "ChangedPass99!"},
            )
            assert ok_pw.status_code == 200
            assert client_a.get("/api/v1/auth/me").status_code == 200
            assert client_b.get("/api/v1/auth/me").status_code == 401
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# UC 2.21 Logout Current vs All Devices (BUG-07)
# ---------------------------------------------------------------------------


@pytest.mark.normal
def test_logout_current_vs_all_devices_and_idempotency(db_session: Session) -> None:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b, TestClient(app) as client_c:
            # Idempotent unauthenticated logout
            assert client_a.post("/api/v1/auth/logout").status_code == 200

            _create_verified_user(client_a, email="multi@tripfellow.vn", password="Password123!")
            assert (
                client_b.post(
                    "/api/v1/auth/login",
                    json={"email": "multi@tripfellow.vn", "password": "Password123!"},
                ).status_code
                == 200
            )
            assert (
                client_c.post(
                    "/api/v1/auth/login",
                    json={"email": "multi@tripfellow.vn", "password": "Password123!"},
                ).status_code
                == 200
            )

            sessions_res = client_a.get("/api/v1/auth/sessions")
            assert sessions_res.status_code == 200
            assert len(sessions_res.json()) == 3
            assert sum(1 for s in sessions_res.json() if s["is_current"]) == 1

            # Scope "current" revokes only Client A; B & C remain valid
            out_current = client_a.post("/api/v1/auth/logout", json={"scope": "current"})
            assert out_current.status_code == 200
            assert client_a.get("/api/v1/auth/me").status_code == 401
            assert client_b.get("/api/v1/auth/me").status_code == 200
            assert client_c.get("/api/v1/auth/me").status_code == 200

            # Scope "all" revokes both Client B and Client C
            out_all = client_b.post("/api/v1/auth/logout", json={"scope": "all"})
            assert out_all.status_code == 200
            assert client_b.get("/api/v1/auth/me").status_code == 401
            assert client_c.get("/api/v1/auth/me").status_code == 401
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# UC 2.22 Account Deletion & Multi-Member Leader Guard
# ---------------------------------------------------------------------------


@pytest.mark.error
def test_delete_account_blocks_sole_leader_and_anonymizes_on_success(
    client: TestClient,
    db_session: Session,
) -> None:
    user_a = _create_verified_user(client, email="leader@tripfellow.vn", password="DeletePass1!")
    # Create a solo trip owned by user_a
    solo_res = client.post(
        "/api/v1/trips",
        json={
            "title": "Solo Đà Lạt",
            "destination": "Đà Lạt",
            "start_date": "2027-01-10",
            "end_date": "2027-01-12",
            "total_budget": 1000000,
            "base_currency": "VND",
        },
    )
    assert solo_res.status_code == 201
    solo_trip_id = uuid.UUID(solo_res.json()["trip_id"])

    # Create a shared trip with a second member directly in DB to verify guard
    member_b = User(
        email="buddy@tripfellow.vn",
        full_name="Buddy B",
        password_hash=hash_password("BuddyPass1!"),
        is_verified=True,
    )
    db_session.add(member_b)
    db_session.flush()

    shared_res = client.post(
        "/api/v1/trips",
        json={
            "title": "Shared Huế Trip",
            "destination": "Huế",
            "start_date": "2027-02-01",
            "end_date": "2027-02-03",
            "total_budget": 2000000,
            "base_currency": "VND",
        },
    )
    assert shared_res.status_code == 201
    shared_trip_id = uuid.UUID(shared_res.json()["trip_id"])
    db_session.add(
        TripMember(trip_id=shared_trip_id, user_id=member_b.user_id, role="member")
    )
    db_session.commit()

    # Deletion check detects blocking shared trip
    guard = client.get("/api/v1/auth/me/deletion-check")
    assert guard.status_code == 200
    assert guard.json()["can_delete"] is False
    assert len(guard.json()["blocking_trips"]) == 1

    # Wrong phrase -> 422
    assert (
        client.request(
            "DELETE",
            "/api/v1/auth/me",
            json={"password": "DeletePass1!", "confirmation": "delete"},
        ).status_code
        == 422
    )
    # Wrong password -> 401
    assert (
        client.request(
            "DELETE",
            "/api/v1/auth/me",
            json={"password": "WrongPassword!", "confirmation": "DELETE"},
        ).status_code
        == 401
    )
    # Blocked by sole leader shared trip -> 409
    blocked = client.request(
        "DELETE",
        "/api/v1/auth/me",
        json={"password": "DeletePass1!", "confirmation": "DELETE"},
    )
    assert blocked.status_code == 409

    # Transfer leadership from user_a to member_b (respecting single-leader constraint) -> unblocks deletion!
    ma_row = db_session.get(TripMember, (shared_trip_id, uuid.UUID(user_a["user_id"])))
    mb_row = db_session.get(TripMember, (shared_trip_id, member_b.user_id))
    assert ma_row is not None and mb_row is not None
    ma_row.role = "member"
    db_session.flush()
    mb_row.role = "leader"
    db_session.commit()

    assert client.get("/api/v1/auth/me/deletion-check").json()["can_delete"] is True

    deleted = client.request(
        "DELETE",
        "/api/v1/auth/me",
        json={"password": "DeletePass1!", "confirmation": "DELETE"},
    )
    assert deleted.status_code == 200

    # Session revoked, solo trip deleted, shared trip kept, user PII anonymized
    assert client.get("/api/v1/auth/me").status_code == 401
    assert db_session.get(Trip, solo_trip_id) is None
    assert db_session.get(Trip, shared_trip_id) is not None

    anon_user = db_session.get(User, uuid.UUID(user_a["user_id"]))
    assert anon_user is not None
    assert anon_user.deleted_at is not None
    assert anon_user.full_name == "Former Traveler"
    assert anon_user.password_hash is None
    assert anon_user.email.startswith("deleted-")


@pytest.mark.normal
def test_delete_account_manual_and_random_leader_handoff_and_co_leader_rules(
    db_session: Session,
) -> None:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with (
            TestClient(app) as leader_client,
            TestClient(app) as co1_client,
            TestClient(app) as co2_client,
            TestClient(app) as mem1_client,
            TestClient(app) as mem2_client,
        ):
            leader = _create_verified_user(
                leader_client, email="lead.handoff@tripfellow.vn", password="Password123!"
            )
            co1 = _create_verified_user(
                co1_client, email="colead1@tripfellow.vn", password="Password123!"
            )
            co2 = _create_verified_user(
                co2_client, email="colead2@tripfellow.vn", password="Password123!"
            )
            mem1 = _create_verified_user(
                mem1_client, email="mem1@tripfellow.vn", password="Password123!"
            )
            mem2 = _create_verified_user(
                mem2_client, email="mem2@tripfellow.vn", password="Password123!"
            )

            trip_res = leader_client.post(
                "/api/v1/trips",
                json={
                    "title": "Đà Lạt 5 Người",
                    "destination": "Đà Lạt",
                    "start_date": "2027-06-01",
                    "end_date": "2027-06-03",
                    "total_budget": 5000000,
                    "base_currency": "VND",
                },
            )
            assert trip_res.status_code == 201
            trip_id = uuid.UUID(trip_res.json()["trip_id"])

            db_session.add_all(
                [
                    TripMember(
                        trip_id=trip_id,
                        user_id=uuid.UUID(co1["user_id"]),
                        role="co_leader",
                    ),
                    TripMember(
                        trip_id=trip_id,
                        user_id=uuid.UUID(co2["user_id"]),
                        role="co_leader",
                    ),
                    TripMember(
                        trip_id=trip_id,
                        user_id=uuid.UUID(mem1["user_id"]),
                        role="member",
                    ),
                    TripMember(
                        trip_id=trip_id,
                        user_id=uuid.UUID(mem2["user_id"]),
                        role="member",
                    ),
                ]
            )
            db_session.commit()

            # 1. Co-leader #1 deletes account directly without needing to transfer Co-leader role
            co1_guard = co1_client.get("/api/v1/auth/me/deletion-check")
            assert co1_guard.status_code == 200
            assert co1_guard.json()["can_delete"] is True
            assert co1_guard.json()["blocking_trips"] == []

            co1_del = co1_client.request(
                "DELETE",
                "/api/v1/auth/me",
                json={"password": "Password123!", "confirmation": "DELETE"},
            )
            assert co1_del.status_code == 200
            remaining_after_co1 = db_session.scalars(
                select(TripMember).where(TripMember.trip_id == trip_id)
            ).all()
            assert len(remaining_after_co1) == 4
            assert [m.role for m in remaining_after_co1].count("co_leader") == 1

            # 2. Trip Leader checks guard -> sees candidates (Co-leader #2 listed first, plus 2 members)
            lead_guard = leader_client.get("/api/v1/auth/me/deletion-check")
            assert lead_guard.status_code == 200
            guard_body = lead_guard.json()
            assert guard_body["can_delete"] is False
            candidates = guard_body["blocking_trips"][0]["candidates"]
            assert len(candidates) == 3
            assert candidates[0]["user_id"] == co2["user_id"]
            assert candidates[0]["role"] == "co_leader"

            # Manual handoff with missing/invalid assignee -> 422
            bad_manual = leader_client.request(
                "DELETE",
                "/api/v1/auth/me",
                json={
                    "password": "Password123!",
                    "confirmation": "DELETE",
                    "leader_handoff_mode": "manual",
                    "leader_assignments": {str(trip_id): str(uuid.uuid4())},
                },
            )
            assert bad_manual.status_code == 422

            # Random handoff promotes existing Co-leader (#2) to Trip Leader; co-leader slots stay vacant (0)
            random_del = leader_client.request(
                "DELETE",
                "/api/v1/auth/me",
                json={
                    "password": "Password123!",
                    "confirmation": "DELETE",
                    "leader_handoff_mode": "random",
                },
            )
            assert random_del.status_code == 200
            assert db_session.get(TripMember, (trip_id, uuid.UUID(leader["user_id"]))) is None
            co2_member = db_session.get(TripMember, (trip_id, uuid.UUID(co2["user_id"])))
            assert co2_member is not None
            assert co2_member.role == "leader"
            remaining_after_lead = db_session.scalars(
                select(TripMember).where(TripMember.trip_id == trip_id)
            ).all()
            assert [m.role for m in remaining_after_lead].count("co_leader") == 0

            # 3. New Trip Leader (co2) deletes account using manual handoff -> picks mem2 specifically
            manual_del = co2_client.request(
                "DELETE",
                "/api/v1/auth/me",
                json={
                    "password": "Password123!",
                    "confirmation": "DELETE",
                    "leader_handoff_mode": "manual",
                    "leader_assignments": {str(trip_id): mem2["user_id"]},
                },
            )
            assert manual_del.status_code == 200
            mem2_member = db_session.get(TripMember, (trip_id, uuid.UUID(mem2["user_id"])))
            mem1_member = db_session.get(TripMember, (trip_id, uuid.UUID(mem1["user_id"])))
            assert mem2_member is not None and mem2_member.role == "leader"
            assert mem1_member is not None and mem1_member.role == "member"
    finally:
        app.dependency_overrides.clear()
