import sys
from collections.abc import Generator
from decimal import Decimal
from pathlib import Path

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

from app.core.database import Base, get_db  # noqa: E402
from app.core.seed import seed_locations  # noqa: E402
from app.main import app  # noqa: E402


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
        seed_locations(session)
        yield session
    Base.metadata.drop_all(bind=engine)


def _new_client(db_session: Session) -> TestClient:
    """Create an isolated TestClient with its own cookie jar (simulating separate user browsers)."""

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app)


def _register_user(client: TestClient, email: str, full_name: str) -> dict:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": full_name,
            "email": email,
            "password": "Password123!",
        },
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_priority_1_email_verified_invite_blocks_uninvited_link_paste_and_enforces_rbac(
    db_session: Session,
) -> None:
    huy_client = _new_client(db_session)
    ban_client = _new_client(db_session)
    nam_client = _new_client(db_session)
    linh_client = _new_client(db_session)
    outsider_client = _new_client(db_session)

    try:
        _register_user(huy_client, "huy@tripfellow.com", "Huy Leader")
        ban_user = _register_user(ban_client, "ban@tripfellow.com", "Ban Member")
        _register_user(nam_client, "nam@tripfellow.com", "Nam Member")
        _register_user(linh_client, "linh@tripfellow.com", "Linh Member")
        _register_user(outsider_client, "outsider@tripfellow.com", "Nguoi La")

        dalat_places = huy_client.get(
            "/api/v1/locations", params={"city": "dalat"}
        ).json()
        assert len(dalat_places) == 20

        create_res = huy_client.post(
            "/api/v1/trips",
            json={
                "title": "Đà Lạt Hội Bạn Thân",
                "destination": "Đà Lạt",
                "start_date": "2026-12-26",
                "end_date": "2026-12-28",
                "total_budget": 100000,
                "base_currency": "VND",
                "initial_activities": [
                    {
                        "location_id": dalat_places[0]["location_id"],
                        "day_index": 0,
                        "start_time": "08:30",
                    },
                    {
                        "location_id": dalat_places[1]["location_id"],
                        "day_index": 1,
                        "start_time": "14:00",
                    },
                ],
            },
        )
        assert create_res.status_code == 201, create_res.text
        trip = create_res.json()
        trip_id = trip["trip_id"]
        trip_code = trip["trip_code"]
        invite_token = trip["invite_token"]
        first_activity_id = trip["activities"][0]["activity_id"]

        # 1. BEFORE Leader invites any email: even if someone pastes the /join/{invite_token} link,
        #    they MUST be blocked with 403!
        assert (
            outsider_client.post(f"/api/v1/trips/join/{invite_token}").status_code
            == 403
        )
        assert (
            ban_client.post(f"/api/v1/trips/join/{invite_token}").status_code == 403
        )
        assert outsider_client.get(f"/api/v1/trips/{trip_code}").status_code == 403

        # 2. Huy invites Ban, Nam, and Linh specifically by email
        personal_tokens: dict[str, str] = {}
        for email_addr in (
            "ban@tripfellow.com",
            "nam@tripfellow.com",
            "linh@tripfellow.com",
        ):
            inv_res = huy_client.post(
                f"/api/v1/trips/{trip_id}/invitations",
                json={"email": email_addr},
            )
            assert inv_res.status_code == 201, inv_res.text
            matched = next(
                x
                for x in inv_res.json()["pending_invitations"]
                if x["invited_email"] == email_addr
            )
            personal_tokens[email_addr] = matched["invite_token"]

        # Outsider is NOT in the invited email list:
        # Both the shared join link AND Ban's personal link MUST return 403!
        assert (
            outsider_client.post(f"/api/v1/trips/join/{invite_token}").status_code
            == 403
        )
        assert (
            outsider_client.post(
                f"/api/v1/trips/join/{personal_tokens['ban@tripfellow.com']}"
            ).status_code
            == 403
        )
        assert outsider_client.get("/api/v1/trips/my-invitations").json() == []

        # 3. Invited accounts see their pending invitation in-app AND can join via link
        ban_pending = ban_client.get("/api/v1/trips/my-invitations").json()
        assert len(ban_pending) == 1
        assert ban_pending[0]["trip_code"] == trip_code

        assert (
            ban_client.post(
                f"/api/v1/trips/join/{personal_tokens['ban@tripfellow.com']}"
            ).status_code
            == 200
        )
        assert (
            nam_client.post(f"/api/v1/trips/join/{invite_token}").status_code == 200
        )
        assert (
            linh_client.post(f"/api/v1/trips/join/{invite_token}").status_code == 200
        )

        # Outsider STILL blocked from viewing or joining!
        assert outsider_client.get(f"/api/v1/trips/{trip_code}").status_code == 403
        assert (
            outsider_client.post(f"/api/v1/trips/join/{invite_token}").status_code
            == 403
        )

        # 4. Invited member WITHOUT leader authorization CAN view trip & comment,
        #    but CANNOT edit trip, invite others, or modify activities
        ban_view = ban_client.get(f"/api/v1/trips/{trip_code}")
        assert ban_view.status_code == 200
        assert ban_view.json()["member_count"] == 4
        assert ban_view.json()["role"] == "member"

        assert (
            ban_client.post(
                f"/api/v1/trips/{trip_id}/invitations",
                json={"email": "outsider@tripfellow.com"},
            ).status_code
            == 403
        )

        comment_res = ban_client.post(
            f"/api/v1/trips/{trip_id}/activities/{first_activity_id}/comments",
            json={"content": "Chốt đi chỗ này lúc 8h30 nha anh em!"},
        )
        assert comment_res.status_code == 201

        assert (
            ban_client.patch(
                f"/api/v1/trips/{trip_id}", json={"title": "Hack Title"}
            ).status_code
            == 403
        )
        assert (
            ban_client.post(
                f"/api/v1/trips/{trip_id}/activities",
                json={"title": "Unauthorized Stop", "day_index": 0, "start_time": "10:00"},
            ).status_code
            == 403
        )

        # 5. Huy delegates/authorizes Ban to "leader" -> Ban can now edit schedule!
        promote_res = huy_client.patch(
            f"/api/v1/trips/{trip_id}/members/{ban_user['user_id']}/role",
            json={"role": "leader"},
        )
        assert promote_res.status_code == 200
        assert (
            ban_client.post(
                f"/api/v1/trips/{trip_id}/activities",
                json={
                    "location_id": dalat_places[2]["location_id"],
                    "day_index": 2,
                    "start_time": "09:30",
                },
            ).status_code
            == 201
        )
    finally:
        app.dependency_overrides.clear()


def test_priority_2_equal_expense_split_updates_outer_personal_budget_25k_of_100k(
    db_session: Session,
) -> None:
    huy_client = _new_client(db_session)
    ban_client = _new_client(db_session)
    nam_client = _new_client(db_session)
    linh_client = _new_client(db_session)
    minh_client = _new_client(db_session)

    try:
        huy = _register_user(huy_client, "huy2@tripfellow.com", "Huy")
        ban = _register_user(ban_client, "ban2@tripfellow.com", "Bạn")
        nam = _register_user(nam_client, "nam2@tripfellow.com", "Nam")
        linh = _register_user(linh_client, "linh2@tripfellow.com", "Linh")
        _register_user(minh_client, "minh2@tripfellow.com", "Minh")

        trip = huy_client.post(
            "/api/v1/trips",
            json={
                "title": "Ăn Nướng Đà Lạt",
                "destination": "Đà Lạt",
                "start_date": "2026-12-26",
                "end_date": "2026-12-28",
                "total_budget": 100000,
                "base_currency": "VND",
            },
        ).json()
        trip_id = trip["trip_id"]
        trip_code = trip["trip_code"]
        invite_token = trip["invite_token"]

        for email_addr, c in [
            ("ban2@tripfellow.com", ban_client),
            ("nam2@tripfellow.com", nam_client),
            ("linh2@tripfellow.com", linh_client),
            ("minh2@tripfellow.com", minh_client),
        ]:
            assert (
                huy_client.post(
                    f"/api/v1/trips/{trip_id}/invitations",
                    json={"email": email_addr},
                ).status_code
                == 201
            )
            assert c.post(f"/api/v1/trips/join/{invite_token}").status_code == 200

        # Huy pays 100,000 VND for BBQ dinner with 4 people (Huy, Bạn, Nam, Linh)
        exp_res = huy_client.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "Đi ăn nướng 4 người",
                "amount": 100000,
                "category": "Food & drinks",
                "paid_by_user_id": huy["user_id"],
                "participant_user_ids": [
                    huy["user_id"],
                    ban["user_id"],
                    nam["user_id"],
                    linh["user_id"],
                ],
            },
        )
        assert exp_res.status_code == 201, exp_res.text

        for attendee_client in (huy_client, ban_client, nam_client, linh_client):
            outer_list = attendee_client.get("/api/v1/trips").json()
            assert Decimal(str(outer_list[0]["my_spent"])) == Decimal("25000.00")
            assert Decimal(str(outer_list[0]["total_budget"])) == Decimal("100000.00")
            detail = attendee_client.get(f"/api/v1/trips/{trip_code}").json()
            assert Decimal(str(detail["my_spent"])) == Decimal("25000.00")

        # Minh (5th member NOT listed in the BBQ meal) stays 0 / 100,000!
        minh_outer = minh_client.get("/api/v1/trips").json()
        assert Decimal(str(minh_outer[0]["my_spent"])) == Decimal("0.00")
    finally:
        app.dependency_overrides.clear()


def test_priority_3_all_catalog_places_and_day_stops_have_lat_lon_coordinates(
    db_session: Session,
) -> None:
    client = _new_client(db_session)
    try:
        _register_user(client, "mapper@tripfellow.com", "Map Tester")

        all_places = client.get("/api/v1/locations", params={"limit": 200}).json()
        assert len(all_places) == 98
        for place in all_places:
            assert place["latitude"] is not None
            assert place["longitude"] is not None
            assert 8.0 <= place["latitude"] <= 24.0
            assert 102.0 <= place["longitude"] <= 110.5

        hue_places = [p for p in all_places if p["city_slug"] == "hue"]
        trip = client.post(
            "/api/v1/trips",
            json={
                "title": "Huế 3 Ngày Bản Đồ",
                "destination": "Huế",
                "start_date": "2026-12-26",
                "end_date": "2026-12-28",
                "total_budget": 500000,
                "base_currency": "VND",
                "initial_activities": [
                    {"location_id": hue_places[0]["location_id"], "day_index": 0, "start_time": "08:00"},
                    {"location_id": hue_places[1]["location_id"], "day_index": 0, "start_time": "10:30"},
                    {"location_id": hue_places[2]["location_id"], "day_index": 1, "start_time": "09:00"},
                    {"location_id": hue_places[3]["location_id"], "day_index": 2, "start_time": "15:00"},
                ],
            },
        ).json()

        by_day: dict[int, list[tuple[float, float]]] = {0: [], 1: [], 2: []}
        for act in trip["activities"]:
            loc = act["location"]
            assert loc is not None
            by_day[act["day_index"]].append((loc["latitude"], loc["longitude"]))

        assert len(by_day[0]) == 2
        assert len(by_day[1]) == 1
        assert len(by_day[2]) == 1
    finally:
        app.dependency_overrides.clear()
