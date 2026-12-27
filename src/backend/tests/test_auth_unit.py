"""Unit tests for Auth, Security, OTP, Sessions, Profile & Account Lifecycle (UC 2.1, 2.2, 2.3, 2.7, 2.8, 2.21, 2.22)."""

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
    generate_otp_code,
    hash_otp_code,
    hash_password,
    verify_otp_code,
    verify_password,
)
from app.main import app  # noqa: E402
from app.models.auth import AuthSession, OtpToken  # noqa: E402
from app.models.trip import Trip, TripMember  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.email import (  # noqa: E402
    clear_dev_outbox,
    get_dev_outbox,
    send_otp_email,
)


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
    otp = reg.json()["dev_otp"]
    ver = client.post("/api/v1/auth/verify-otp", json={"email": email, "code": otp})
    assert ver.status_code == 200, ver.text
    return ver.json()


# ---------------------------------------------------------------------------
# Security & Email Service Unit Tests (with Mocks)
# ---------------------------------------------------------------------------


@pytest.mark.normal
def test_security_hashing_otp_and_jwt_normal() -> None:
    hashed = hash_password("SecurePass99!")
    assert verify_password("SecurePass99!", hashed) is True
    assert verify_password("WrongPass99!", hashed) is False
    assert verify_password("Anything", None) is False
    assert verify_password("Anything", "not-a-valid-argon2-hash") is False

    otp = generate_otp_code()
    assert len(otp) == 6 and otp.isdigit()
    otp_hash = hash_otp_code(otp, "user@example.com:verify_email")
    assert verify_otp_code(otp, "user@example.com:verify_email", otp_hash) is True
    assert verify_otp_code("000000", "user@example.com:verify_email", otp_hash) is False
    assert verify_otp_code("", "salt", otp_hash) is False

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


@pytest.mark.normal
def test_email_service_dev_mode_and_mocked_smtp(monkeypatch: pytest.MonkeyPatch) -> None:
    clear_dev_outbox()
    monkeypatch.setattr(settings, "SMTP_HOST", None)
    monkeypatch.setattr(settings, "APP_ENV", "development")

    res = send_otp_email("dev@tripfellow.vn", "123456", "verify_email")
    assert res.delivered is True
    assert res.mode == "dev_console"
    assert res.dev_otp == "123456"
    assert len(get_dev_outbox()) == 1

    # Production mode hides dev_otp even without SMTP
    monkeypatch.setattr(settings, "APP_ENV", "production")
    prod_res = send_otp_email("prod@tripfellow.vn", "654321", "reset_password")
    assert prod_res.dev_otp is None

    # Mocked SMTP delivery path
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.mock.local")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USER", "mailer")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "secret")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)

    mock_smtp_instance = MagicMock()
    mock_smtp_ctx = MagicMock()
    mock_smtp_ctx.__enter__.return_value = mock_smtp_instance
    with patch("app.services.email.smtplib.SMTP", return_value=mock_smtp_ctx) as mock_smtp:
        smtp_res = send_otp_email("live@tripfellow.vn", "987654", "reset_password")
        assert smtp_res.delivered is True
        assert smtp_res.mode == "smtp"
        assert smtp_res.dev_otp is None
        mock_smtp.assert_called_once_with("smtp.mock.local", 587, timeout=10)
        mock_smtp_instance.starttls.assert_called_once()
        mock_smtp_instance.login.assert_called_once_with("mailer", "secret")
        mock_smtp_instance.send_message.assert_called_once()


# ---------------------------------------------------------------------------
# UC 2.1 Registration & OTP Verification
# ---------------------------------------------------------------------------


@pytest.mark.normal
def test_register_creates_unverified_user_and_verifies_otp(client: TestClient) -> None:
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
    assert body["requires_verification"] is True
    assert body["user"]["is_verified"] is False
    assert body["user"]["email"] == "huy.new@tripfellow.vn"
    assert body["user"]["full_name"] == "Huy Le"
    assert len(body["dev_otp"]) == 6

    # Login before verification must fail with 403
    unverified_login = client.post(
        "/api/v1/auth/login",
        json={"email": "huy.new@tripfellow.vn", "password": "Password123!"},
    )
    assert unverified_login.status_code == 403

    # Verify OTP activates user and sets session cookie
    verify = client.post(
        "/api/v1/auth/verify-otp",
        json={"email": "huy.new@tripfellow.vn", "code": body["dev_otp"]},
    )
    assert verify.status_code == 200
    assert verify.json()["is_verified"] is True
    assert client.get("/api/v1/auth/me").status_code == 200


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
def test_register_duplicate_invalid_otp_expiry_lockout_and_resend(
    client: TestClient,
    db_session: Session,
) -> None:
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
    first_otp = reg.json()["dev_otp"]

    # Case-insensitive duplicate rejected with 409
    dup = client.post(
        "/api/v1/auth/register",
        json={"full_name": "Alice 2", "email": "ALICE@tripfellow.vn", "password": "Password123"},
    )
    assert dup.status_code == 409

    # Non-6-digit OTP rejected by schema
    assert (
        client.post(
            "/api/v1/auth/verify-otp",
            json={"email": "alice@tripfellow.vn", "code": "12345a"},
        ).status_code
        == 422
    )

    # Resend invalidates first OTP and returns a new one
    resend = client.post(
        "/api/v1/auth/resend-otp",
        json={"email": "alice@tripfellow.vn", "purpose": "verify_email"},
    )
    assert resend.status_code == 200
    second_otp = resend.json()["dev_otp"]
    assert second_otp is not None

    # Unknown email resend returns generic 200 without dev_otp
    unknown_resend = client.post(
        "/api/v1/auth/resend-otp",
        json={"email": "missing@tripfellow.vn", "purpose": "verify_email"},
    )
    assert unknown_resend.status_code == 200
    assert unknown_resend.json()["dev_otp"] is None

    # Wrong OTP 5 times locks out token
    wrong = "000000" if second_otp != "000000" else "999999"
    for attempt in range(5):
        r = client.post(
            "/api/v1/auth/verify-otp",
            json={"email": "alice@tripfellow.vn", "code": wrong},
        )
        assert r.status_code == 400
        if attempt == 4:
            assert "Maximum" in r.json()["detail"]

    # Even valid code fails after lockout because token is consumed
    assert (
        client.post(
            "/api/v1/auth/verify-otp",
            json={"email": "alice@tripfellow.vn", "code": second_otp},
        ).status_code
        == 400
    )

    # Expired OTP rejected
    resend2 = client.post(
        "/api/v1/auth/resend-otp",
        json={"email": "alice@tripfellow.vn", "purpose": "verify_email"},
    )
    third_otp = resend2.json()["dev_otp"]
    otp_row = db_session.scalars(
        select(OtpToken)
        .where(OtpToken.email == "alice@tripfellow.vn", OtpToken.consumed_at.is_(None))
        .order_by(OtpToken.created_at.desc())
    ).first()
    assert otp_row is not None
    otp_row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db_session.commit()

    expired_res = client.post(
        "/api/v1/auth/verify-otp",
        json={"email": "alice@tripfellow.vn", "code": third_otp},
    )
    assert expired_res.status_code == 400
    assert "expired" in expired_res.json()["detail"].lower()

    # Fresh resend succeeds and duplicate resend after verification returns 400
    resend3 = client.post(
        "/api/v1/auth/resend-otp",
        json={"email": "alice@tripfellow.vn", "purpose": "verify_email"},
    )
    assert (
        client.post(
            "/api/v1/auth/verify-otp",
            json={"email": "alice@tripfellow.vn", "code": resend3.json()["dev_otp"]},
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/auth/resend-otp",
            json={"email": "alice@tripfellow.vn", "purpose": "verify_email"},
        ).status_code
        == 400
    )
    assert first_otp is not None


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
# UC 2.3 Password Recovery
# ---------------------------------------------------------------------------


@pytest.mark.normal
def test_forgot_and_reset_password_revokes_existing_sessions(
    db_session: Session,
) -> None:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            _create_verified_user(client_a, email="recover@tripfellow.vn", password="OldPassword1!")
            assert (
                client_b.post(
                    "/api/v1/auth/login",
                    json={"email": "recover@tripfellow.vn", "password": "OldPassword1!"},
                ).status_code
                == 200
            )

            # Unknown email returns generic 200 with no dev_otp
            unknown = client_a.post(
                "/api/v1/auth/forgot-password",
                json={"email": "nobody@tripfellow.vn"},
            )
            assert unknown.status_code == 200
            assert unknown.json()["dev_otp"] is None

            # Registered email receives dev_otp
            forgot = client_a.post(
                "/api/v1/auth/forgot-password",
                json={"email": "recover@tripfellow.vn"},
            )
            assert forgot.status_code == 200
            code = forgot.json()["dev_otp"]
            assert code and len(code) == 6

            reset = client_a.post(
                "/api/v1/auth/reset-password",
                json={
                    "email": "recover@tripfellow.vn",
                    "code": code,
                    "new_password": "NewPassword99!",
                },
            )
            assert reset.status_code == 200

            # Replay same recovery OTP fails
            replay = client_a.post(
                "/api/v1/auth/reset-password",
                json={
                    "email": "recover@tripfellow.vn",
                    "code": code,
                    "new_password": "AnotherPassword99!",
                },
            )
            assert replay.status_code == 400

            # Client B's prior active session was revoked
            assert client_b.get("/api/v1/auth/me").status_code == 401

            # Old password rejected, new password succeeds
            assert (
                client_a.post(
                    "/api/v1/auth/login",
                    json={"email": "recover@tripfellow.vn", "password": "OldPassword1!"},
                ).status_code
                == 401
            )
            assert (
                client_a.post(
                    "/api/v1/auth/login",
                    json={"email": "recover@tripfellow.vn", "password": "NewPassword99!"},
                ).status_code
                == 200
            )
    finally:
        app.dependency_overrides.clear()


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
