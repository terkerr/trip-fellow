import sys
from collections.abc import Generator
from datetime import date, timedelta
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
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
from app.core.seed import load_catalog_records, seed_locations  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Location  # noqa: E402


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


@pytest.fixture()
def client(db_session: Session) -> Generator[TestClient, None, None]:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def _register_and_login(
    client: TestClient,
    email: str = "planner@tripfellow.com",
    full_name: str = "Minh Nguyen",
) -> None:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": full_name,
            "email": email,
            "password": "StrongPassword123",
        },
    )
    assert res.status_code == 201, res.text


@pytest.mark.normal
def test_seed_locations_loads_all_five_json_files_idempotently(db_session: Session) -> None:
    records = load_catalog_records()
    assert len(records) == 147

    # Running seed_locations again must not duplicate catalog entries
    second_run = seed_locations(db_session)
    assert second_run == {"inserted": 0, "updated": 0, "total": 147}

    stored = db_session.scalars(select(Location).where(Location.is_catalog.is_(True))).all()
    assert len(stored) == 147
    assert {loc.city_slug for loc in stored} == {
        "dalat",
        "hanoi",
        "hue",
        "nhatrang",
        "vungtau",
    }


def test_locations_endpoints_filter_and_search(client: TestClient) -> None:
    _register_and_login(client)

    dest_res = client.get("/api/v1/locations/destinations")
    assert dest_res.status_code == 200
    destinations = dest_res.json()
    assert len(destinations) == 5
    counts = {d["city_slug"]: d["total_places"] for d in destinations}
    assert counts == {
        "dalat": 30,
        "hanoi": 29,
        "hue": 30,
        "nhatrang": 28,
        "vungtau": 30,
    }

    # Filter by city (with or without accents) and label
    dalat_cafes = client.get("/api/v1/locations", params={"city": "Đà Lạt", "label": "cafe"})
    assert dalat_cafes.status_code == 200
    assert len(dalat_cafes.json()) == 6
    assert all(p["city_slug"] == "dalat" and p["label"] == "cafe" for p in dalat_cafes.json())

    # Accent-insensitive search
    search_res = client.get("/api/v1/locations", params={"city": "dalat", "q": "datanla"})
    assert search_res.status_code == 200
    names = [p["name"] for p in search_res.json()]
    assert any("Datanla" in n for n in names)

    # Custom location creation
    custom_res = client.post(
        "/api/v1/locations",
        json={
            "city": "Đà Lạt",
            "label": "cafe",
            "name": "Quán Cà Phê Riêng",
            "address": "123 Trần Phú, Đà Lạt",
        },
    )
    assert custom_res.status_code == 201
    assert custom_res.json()["is_catalog"] is False


def test_trip_and_schedule_full_lifecycle(client: TestClient) -> None:
    _register_and_login(client)

    # Fetch 2 catalog places from Huế
    hue_places = client.get("/api/v1/locations", params={"city": "hue"}).json()
    assert len(hue_places) == 30
    place_1 = hue_places[0]
    place_2 = hue_places[1]

    # Create trip with initial activities picked from DB catalog
    create_res = client.post(
        "/api/v1/trips",
        json={
            "title": "Hành trình Cố Đô Huế",
            "destination": "Huế",
            "start_date": "2026-12-01",
            "end_date": "2026-12-03",
            "total_budget": 4500000,
            "base_currency": "VND",
            "travel_style": "Culture & discovery",
            "initial_activities": [
                {
                    "location_id": place_1["location_id"],
                    "day_index": 0,
                    "start_time": "08:30",
                    "estimated_cost": 150000,
                },
                {
                    "location_id": place_2["location_id"],
                    "day_index": 1,
                    "start_time": "09:30",
                    "estimated_cost": 200000,
                },
            ],
        },
    )
    assert create_res.status_code == 201, create_res.text
    trip = create_res.json()
    trip_id = trip["trip_id"]
    assert trip["destination_slug"] == "hue"
    assert trip["duration_days"] == 3
    assert trip["activity_count"] == 2
    assert float(trip["estimated_activities_cost"]) == 350000.0
    assert trip["activities"][0]["location"]["name"] == place_1["name"]

    # List trips
    list_res = client.get("/api/v1/trips")
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1

    # Add a custom activity on Day 3 (day_index 2)
    add_res = client.post(
        f"/api/v1/trips/{trip_id}/activities",
        json={
            "title": "Dạo thuyền sông Hương",
            "location_name": "Bến Tòa Khâm, Huế",
            "category": "địa điểm tham quan",
            "day_index": 2,
            "start_time": "18:30",
            "end_time": "20:00",
            "estimated_cost": 100000,
            "is_outdoor": True,
        },
    )
    assert add_res.status_code == 201, add_res.text
    custom_activity = add_res.json()
    assert custom_activity["day_index"] == 2

    # Reorder activities: move custom activity to Day 1 (day_index 0) first position
    act_1_id = trip["activities"][0]["activity_id"]
    reorder_res = client.post(
        f"/api/v1/trips/{trip_id}/activities/reorder",
        json={
            "items": [
                {
                    "activity_id": custom_activity["activity_id"],
                    "day_index": 0,
                    "order_index": 0,
                },
                {
                    "activity_id": act_1_id,
                    "day_index": 0,
                    "order_index": 1,
                },
            ]
        },
    )
    assert reorder_res.status_code == 200, reorder_res.text
    day0_titles = [
        a["title"] for a in reorder_res.json() if a["day_index"] == 0
    ]
    assert day0_titles == ["Dạo thuyền sông Hương", place_1["name"]]

    # Update activity & test optimistic concurrency conflict
    patch_act = client.patch(
        f"/api/v1/trips/{trip_id}/activities/{custom_activity['activity_id']}",
        json={"title": "Nghe ca Huế sông Hương", "estimated_cost": 120000},
    )
    assert patch_act.status_code == 200
    assert patch_act.json()["version"] == 3  # created(1) -> reorder(2) -> patch(3)

    stale_act = client.patch(
        f"/api/v1/trips/{trip_id}/activities/{custom_activity['activity_id']}",
        json={"title": "Stale edit", "version": 1},
    )
    assert stale_act.status_code == 409

    # Comments on activity
    comment_res = client.post(
        f"/api/v1/trips/{trip_id}/activities/{act_1_id}/comments",
        json={"content": "Remember to arrive early before tour buses!"},
    )
    assert comment_res.status_code == 201
    comments_list = client.get(
        f"/api/v1/trips/{trip_id}/activities/{act_1_id}/comments"
    )
    assert comments_list.status_code == 200
    assert len(comments_list.json()) == 1

    # Export and re-import JSON
    export_res = client.get(f"/api/v1/trips/{trip_id}/export")
    assert export_res.status_code == 200
    exported = export_res.json()
    assert len(exported["activities"]) == 3

    import_res = client.post(
        f"/api/v1/trips/{trip_id}/import",
        json={
            "version": 1,
            "replace_existing": True,
            "activities": [
                {
                    "day_index": 0,
                    "start_time": "09:00",
                    "title": "Imported Morning Visit",
                    "category": "địa điểm tham quan",
                    "estimated_cost": 50000,
                }
            ],
        },
    )
    assert import_res.status_code == 200
    assert import_res.json()["activity_count"] == 1

    # Date shortening fails if existing activities would fall outside
    # (move activity to day 2 first or test end_date before start_date)
    bad_dates = client.patch(
        f"/api/v1/trips/{trip_id}",
        json={"start_date": "2026-12-05", "end_date": "2026-12-06"},
    )
    assert bad_dates.status_code == 422

    # Another user cannot read or mutate this trip
    client.post("/api/v1/auth/logout")
    _register_and_login(client, email="other@tripfellow.com", full_name="Other User")
    forbidden_res = client.get(f"/api/v1/trips/{trip_id}")
    assert forbidden_res.status_code == 403


@pytest.mark.bva
@pytest.mark.error
def test_trip_update_delete_and_validation_edge_cases(client: TestClient) -> None:
    # Unauthenticated requests must fail with 401
    assert client.get("/api/v1/trips").status_code == 401
    assert client.get("/api/v1/locations").status_code == 401

    _register_and_login(client, email="edge@tripfellow.com")

    # Invalid date range rejected
    bad_trip = client.post(
        "/api/v1/trips",
        json={
            "title": "Bad Dates",
            "destination": "Đà Lạt",
            "start_date": "2026-12-10",
            "end_date": "2026-12-08",
            "total_budget": 1000000,
            "base_currency": "VND",
        },
    )
    assert bad_trip.status_code == 422

    # Create valid upcoming trip (dynamic future dates so test never expires)
    future_start = (date.today() + timedelta(days=10)).isoformat()
    future_end = (date.today() + timedelta(days=12)).isoformat()
    res = client.post(
        "/api/v1/trips",
        json={
            "title": "Vũng Tàu Cuối Tuần",
            "destination": "Vũng Tàu",
            "start_date": future_start,
            "end_date": future_end,
            "total_budget": 3000000,
            "base_currency": "VND",
        },
    )
    assert res.status_code == 201
    trip_id = res.json()["trip_id"]
    assert res.json()["destination_slug"] == "vungtau"

    # Update trip destination & metadata
    upd = client.patch(
        f"/api/v1/trips/{trip_id}",
        json={"title": "Nha Trang Biển Gọi", "destination": "Nha Trang", "version": 1},
    )
    assert upd.status_code == 200
    assert upd.json()["destination_slug"] == "nhatrang"
    assert upd.json()["cover_image"] == "/images/nhatrang.svg"
    assert upd.json()["version"] == 2

    # Stale trip version returns 409
    stale = client.patch(
        f"/api/v1/trips/{trip_id}",
        json={"title": "Conflict", "version": 1},
    )
    assert stale.status_code == 409

    # Add and delete activity
    act_res = client.post(
        f"/api/v1/trips/{trip_id}/activities",
        json={
            "title": "Tắm biển Bãi Sau",
            "day_index": 0,
            "start_time": "08:00",
            "end_time": "10:00",
        },
    )
    assert act_res.status_code == 201
    act_id = act_res.json()["activity_id"]

    del_act = client.delete(f"/api/v1/trips/{trip_id}/activities/{act_id}")
    assert del_act.status_code == 200

    # Filter trips
    filtered = client.get("/api/v1/trips", params={"status": "upcoming", "q": "Nha Trang"})
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1

    # Delete trip
    del_trip = client.delete(f"/api/v1/trips/{trip_id}")
    assert del_trip.status_code == 200
    assert client.get(f"/api/v1/trips/{trip_id}").status_code == 404


def test_alembic_migration_chain_is_linear_and_valid() -> None:
    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    script = ScriptDirectory.from_config(alembic_cfg)

    heads = script.get_heads()
    assert heads == ["0009_add_discord_invite_url"]

    revisions = [rev.revision for rev in script.walk_revisions()]
    assert revisions == [
        "0009_add_discord_invite_url",
        "0008_auth_otp_sessions_profile",
        "0007_trip_roles_and_requests",
        "0006_notifications_and_weather",
        "0005_expenses_and_coords",
        "0004_add_trip_code",
        "0003_seed_locations",
        "0002_create_schedule_tables",
        "0001_create_users",
    ]


def test_seed_locations_without_autocommit_and_json_integrity(db_session: Session) -> None:
    # Verify non-committing mode (used by Alembic 0003) works idempotently
    db_session.query(Location).filter(Location.is_catalog.is_(True)).delete()
    db_session.commit()

    res = seed_locations(db_session, commit=False)
    assert res == {"inserted": 147, "updated": 0, "total": 147}
    db_session.commit()

    count = len(db_session.scalars(select(Location).where(Location.is_catalog.is_(True))).all())
    assert count == 147


def test_clear_optional_fields_and_import_append_vs_replace(client: TestClient) -> None:
    _register_and_login(client, "clearfields@tripfellow.com")
    create_res = client.post(
        "/api/v1/trips",
        json={
            "title": "Hội An Weekend",
            "destination": "Hội An",
            "description": "Initial notes",
            "start_date": "2026-12-10",
            "end_date": "2026-12-11",
            "total_budget": 1000,
            "base_currency": "USD",
            "travel_style": "Culture",
        },
    )
    assert create_res.status_code == 201
    trip = create_res.json()
    trip_id = trip["trip_id"]
    assert trip["description"] == "Initial notes"
    assert trip["travel_style"] == "Culture"

    # Empty trip export should return valid structure with 0 activities
    empty_export = client.get(f"/api/v1/trips/{trip_id}/export")
    assert empty_export.status_code == 200
    assert empty_export.json()["activities"] == []

    # Explicitly clearing nullable trip fields via PATCH persists null
    clear_trip = client.patch(
        f"/api/v1/trips/{trip_id}",
        json={"description": None, "travel_style": None, "version": 1},
    )
    assert clear_trip.status_code == 200
    assert clear_trip.json()["description"] is None
    assert clear_trip.json()["travel_style"] is None

    # Create activity then append vs replace import
    act = client.post(
        f"/api/v1/trips/{trip_id}/activities",
        json={
            "title": "Existing Stop",
            "day_index": 0,
            "start_time": "08:00",
            "end_time": "09:00",
        },
    )
    assert act.status_code == 201

    append_res = client.post(
        f"/api/v1/trips/{trip_id}/import",
        json={
            "version": 1,
            "replace_existing": False,
            "activities": [
                {
                    "day_index": 1,
                    "start_time": "10:00",
                    "title": "Appended Lantern Walk",
                    "category": "địa điểm tham quan",
                }
            ],
        },
    )
    assert append_res.status_code == 200
    assert append_res.json()["activity_count"] == 2

    replace_res = client.post(
        f"/api/v1/trips/{trip_id}/import",
        json={
            "version": 1,
            "replace_existing": True,
            "activities": [
                {
                    "day_index": 0,
                    "start_time": "14:00",
                    "title": "Replaced Coffee Stop",
                    "category": "cafe",
                }
            ],
        },
    )
    assert replace_res.status_code == 200
    assert replace_res.json()["activity_count"] == 1
    assert replace_res.json()["activities"][0]["title"] == "Replaced Coffee Stop"


@pytest.mark.normal
def test_export_trip_and_create_new_trip_from_imported_json(
    client: TestClient,
) -> None:
    _register_and_login(client, "exporter@tripfellow.com", "Exporter A")
    dalat_places = client.get("/api/v1/locations", params={"city": "dalat"}).json()
    p0, p1 = dalat_places[0], dalat_places[1]

    created = client.post(
        "/api/v1/trips",
        json={
            "title": "Đà Lạt Gửi Bạn Bè",
            "destination": "Đà Lạt",
            "description": "Lịch trình chuẩn 2 ngày",
            "start_date": "2027-03-10",
            "end_date": "2027-03-11",
            "total_budget": 2500000,
            "base_currency": "VND",
            "travel_style": "Food & chill",
            "initial_activities": [
                {
                    "location_id": p0["location_id"],
                    "day_index": 0,
                    "start_time": "08:30",
                    "estimated_cost": 50000,
                },
                {
                    "location_id": p1["location_id"],
                    "day_index": 1,
                    "start_time": "14:00",
                    "estimated_cost": 120000,
                },
            ],
        },
    )
    assert created.status_code == 201
    exported = client.get(f"/api/v1/trips/{created.json()['trip_id']}/export").json()
    assert exported["trip"]["description"] == "Lịch trình chuẩn 2 ngày"
    assert len(exported["activities"]) == 2

    # Simulate sending the exported JSON to another user (even if location_id UUID came from another DB)
    client.post("/api/v1/auth/logout")
    _register_and_login(client, "importer@tripfellow.com", "Importer B")

    foreign_activities = [
        {
            **exported["activities"][0],
            "location_id": "00000000-0000-0000-0000-000000000099",
        },
        exported["activities"][1],
    ]
    imported_res = client.post(
        "/api/v1/trips/import-new",
        json={
            **exported["trip"],
            "start_date": "2027-04-01",
            "end_date": "2027-04-02",
            "activities": foreign_activities,
        },
    )
    assert imported_res.status_code == 201, imported_res.text
    new_trip = imported_res.json()
    assert new_trip["title"] == "Đà Lạt Gửi Bạn Bè"
    assert new_trip["description"] == "Lịch trình chuẩn 2 ngày"
    assert new_trip["role"] == "leader"
    assert new_trip["activity_count"] == 2
    assert new_trip["activities"][0]["activity_date"] == "2027-04-01"
    assert new_trip["activities"][1]["activity_date"] == "2027-04-02"
    # Auto-matched catalog place by name even though foreign UUID did not exist locally!
    assert new_trip["activities"][0]["location"]["name"] == p0["name"]


@pytest.mark.bva
def test_import_new_trip_validates_day_bounds_and_duration(
    client: TestClient,
) -> None:
    _register_and_login(client, "importbva@tripfellow.com", "Importer BVA")
    # Out-of-range day_index (>= duration_days) -> 422
    bad_day = client.post(
        "/api/v1/trips/import-new",
        json={
            "title": "Out of Bounds Import",
            "destination": "Huế",
            "start_date": "2027-05-01",
            "end_date": "2027-05-02",
            "total_budget": 0,
            "base_currency": "VND",
            "activities": [
                {
                    "day_index": 3,
                    "start_time": "09:00",
                    "title": "Day 4 on 2-day trip",
                    "category": "cafe",
                }
            ],
        },
    )
    assert bad_day.status_code == 422

    # > 30-day trip rejected -> 422
    too_long = client.post(
        "/api/v1/trips/import-new",
        json={
            "title": "Too Long Import",
            "destination": "Huế",
            "start_date": "2027-05-01",
            "end_date": "2027-06-15",
            "activities": [],
        },
    )
    assert too_long.status_code == 422



