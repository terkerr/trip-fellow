"""FastAPI integration tests for shared expenses CRUD, RBAC, settlements, and notifications."""

import sys
from collections.abc import Generator
from decimal import Decimal
from pathlib import Path
from unittest.mock import AsyncMock, patch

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
from app.models.notification import Notification  # noqa: E402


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


def _new_client(db_session: Session) -> TestClient:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app)


def _register(client: TestClient, email: str, full_name: str) -> dict:
    res = client.post(
        "/api/v1/auth/register",
        json={"full_name": full_name, "email": email, "password": "Password123!"},
    )
    assert res.status_code == 201, res.text
    return res.json()


def _setup_trip(
    db_session: Session,
    *,
    base_currency: str = "VND",
    total_budget: int = 1000000,
):
    leader_c = _new_client(db_session)
    co_c = _new_client(db_session)
    bob_c = _new_client(db_session)
    carol_c = _new_client(db_session)

    leader = _register(leader_c, "alice@example.com", "Alice Leader")
    co = _register(co_c, "coleader@example.com", "Dana CoLeader")
    bob = _register(bob_c, "bob@example.com", "Bob Member")
    carol = _register(carol_c, "carol@example.com", "Carol Member")

    trip = leader_c.post(
        "/api/v1/trips",
        json={
            "title": "Seoul Food Trip",
            "destination": "Seoul",
            "start_date": "2026-12-26",
            "end_date": "2026-12-30",
            "total_budget": total_budget,
            "base_currency": base_currency,
        },
    ).json()
    trip_id = trip["trip_id"]
    token = trip["invite_token"]

    for email, client in [
        ("coleader@example.com", co_c),
        ("bob@example.com", bob_c),
        ("carol@example.com", carol_c),
    ]:
        assert (
            leader_c.post(
                f"/api/v1/trips/{trip_id}/invitations",
                json={"email": email},
            ).status_code
            == 201
        )
        assert client.post(f"/api/v1/trips/join/{token}").status_code == 200

    assert (
        leader_c.patch(
            f"/api/v1/trips/{trip_id}/members/{co['user_id']}/role",
            json={"role": "co_leader"},
        ).status_code
        == 200
    )

    return {
        "trip_id": trip_id,
        "clients": {"leader": leader_c, "co": co_c, "bob": bob_c, "carol": carol_c},
        "users": {"leader": leader, "co": co, "bob": bob, "carol": carol},
    }


def _notifications(db_session: Session) -> list[Notification]:
    db_session.expire_all()
    return list(db_session.scalars(select(Notification).order_by(Notification.created_at)))


@pytest.mark.normal
@pytest.mark.error
def test_expense_patch_edit_rbac_noop_and_notifications(db_session: Session) -> None:
    try:
        ctx = _setup_trip(db_session, base_currency="VND")
        trip_id = ctx["trip_id"]
        leader_c = ctx["clients"]["leader"]
        co_c = ctx["clients"]["co"]
        bob_c = ctx["clients"]["bob"]
        carol_c = ctx["clients"]["carol"]
        leader_id = ctx["users"]["leader"]["user_id"]
        bob_id = ctx["users"]["bob"]["user_id"]
        carol_id = ctx["users"]["carol"]["user_id"]

        with patch(
            "app.services.notifications.discord_channel.DiscordChannel.send",
            new_callable=AsyncMock,
            return_value=True,
        ):
            # Bob creates an expense paid by Bob, split between Bob and Carol.
            create_res = bob_c.post(
                f"/api/v1/trips/{trip_id}/expenses",
                json={
                    "description": "Street BBQ",
                    "amount": 200000,
                    "currency": "VND",
                    "category": "Food & drinks",
                    "paid_by_user_id": bob_id,
                    "participant_user_ids": [bob_id, carol_id],
                    "split_mode": "equal",
                    "note": "Initial note",
                },
            )
            assert create_res.status_code == 201, create_res.text
            expense_id = create_res.json()["expenses"][0]["expense_id"]
            version_after_create = leader_c.get(f"/api/v1/trips/{trip_id}").json()["version"]

            # Carol (not creator, not payer, not manager) cannot edit -> 403.
            forbidden_res = carol_c.patch(
                f"/api/v1/trips/{trip_id}/expenses/{expense_id}",
                json={"description": "Hacked description"},
            )
            assert forbidden_res.status_code == 403

            # No-op PATCH should NOT increment trip.version or emit EXPENSE_UPDATED.
            noop_res = bob_c.patch(
                f"/api/v1/trips/{trip_id}/expenses/{expense_id}",
                json={
                    "description": "Street BBQ",
                    "amount": 200000,
                    "currency": "VND",
                    "category": "Food & drinks",
                    "paid_by_user_id": bob_id,
                    "participant_user_ids": [bob_id, carol_id],
                    "split_mode": "equal",
                    "note": "Initial note",
                },
            )
            assert noop_res.status_code == 200, noop_res.text
            assert (
                leader_c.get(f"/api/v1/trips/{trip_id}").json()["version"]
                == version_after_create
            )
            assert not any(
                n.event_type == "EXPENSE_UPDATED" for n in _notifications(db_session)
            )

            # Bob updates description, amount, clears note, and switches to exact split.
            patch_res = bob_c.patch(
                f"/api/v1/trips/{trip_id}/expenses/{expense_id}",
                json={
                    "description": "Korean BBQ Dinner",
                    "amount": 300000,
                    "split_mode": "exact",
                    "custom_splits": [
                        {"user_id": bob_id, "value": 100000},
                        {"user_id": carol_id, "value": 200000},
                    ],
                    "note": "",
                },
            )
            assert patch_res.status_code == 200, patch_res.text
            updated = patch_res.json()["expenses"][0]
            assert updated["description"] == "Korean BBQ Dinner"
            assert Decimal(str(updated["amount"])) == Decimal("300000.00")
            assert updated["split_mode"] == "exact"
            assert updated["note"] is None
            shares = {sp["user_id"]: Decimal(str(sp["share_amount"])) for sp in updated["splits"]}
            assert shares == {bob_id: Decimal("100000.00"), carol_id: Decimal("200000.00")}

            # EXPENSE_UPDATED dispatched to other members (actor Bob excluded).
            updated_notifs = [
                n for n in _notifications(db_session) if n.event_type == "EXPENSE_UPDATED"
            ]
            assert len(updated_notifs) == 3  # leader, co_leader, carol
            assert all(str(n.user_id) != bob_id for n in updated_notifs)

            # Co-leader can also edit to percentage split and change payer to Leader.
            co_patch = co_c.patch(
                f"/api/v1/trips/{trip_id}/expenses/{expense_id}",
                json={
                    "paid_by_user_id": leader_id,
                    "split_mode": "percentage",
                    "custom_splits": [
                        {"user_id": leader_id, "value": 50},
                        {"user_id": bob_id, "value": 25},
                        {"user_id": carol_id, "value": 25},
                    ],
                },
            )
            assert co_patch.status_code == 200, co_patch.text
            co_exp = co_patch.json()["expenses"][0]
            assert co_exp["paid_by_user_id"] == leader_id
            assert co_exp["split_mode"] == "percentage"
            co_shares = {sp["user_id"]: Decimal(str(sp["share_amount"])) for sp in co_exp["splits"]}
            assert co_shares == {
                leader_id: Decimal("150000.00"),
                bob_id: Decimal("75000.00"),
                carol_id: Decimal("75000.00"),
            }
    finally:
        app.dependency_overrides.clear()


@pytest.mark.bva
@pytest.mark.error
def test_expense_validation_duplicates_fx_and_precision(db_session: Session) -> None:
    try:
        ctx = _setup_trip(db_session, base_currency="VND")
        trip_id = ctx["trip_id"]
        leader_c = ctx["clients"]["leader"]
        leader_id = ctx["users"]["leader"]["user_id"]
        bob_id = ctx["users"]["bob"]["user_id"]

        # Duplicate user_id in custom_splits -> 422.
        dup_res = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "Duplicate split",
                "amount": 100000,
                "split_mode": "exact",
                "custom_splits": [
                    {"user_id": leader_id, "value": 50000},
                    {"user_id": leader_id, "value": 50000},
                ],
            },
        )
        assert dup_res.status_code == 422

        # Fractional amount for zero-decimal VND -> 422.
        frac_vnd = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "Fractional VND",
                "amount": 100.5,
                "currency": "VND",
                "participant_user_ids": [leader_id, bob_id],
            },
        )
        assert frac_vnd.status_code == 422

        # KRW automatic conversion succeeds without explicit exchange_rate.
        krw_res = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "Seoul Metro Card",
                "amount": 10000,
                "currency": "KRW",
                "participant_user_ids": [leader_id, bob_id],
            },
        )
        assert krw_res.status_code == 201, krw_res.text
        krw_exp = krw_res.json()["expenses"][0]
        assert krw_exp["currency"] == "KRW"
        assert Decimal(str(krw_exp["original_amount"])) == Decimal("10000.00")
        assert Decimal(str(krw_exp["amount"])) > Decimal("0")

        # Unlisted currency without exchange_rate -> 422; with explicit exchange_rate -> 201.
        no_rate = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "KL Express",
                "amount": 50,
                "currency": "MYR",
                "participant_user_ids": [leader_id, bob_id],
            },
        )
        assert no_rate.status_code == 422

        with_rate = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "KL Express",
                "amount": 50,
                "currency": "MYR",
                "exchange_rate": 5500,
                "participant_user_ids": [leader_id, bob_id],
            },
        )
        assert with_rate.status_code == 201, with_rate.text
        myr_exp = next(e for e in with_rate.json()["expenses"] if e["currency"] == "MYR")
        assert Decimal(str(myr_exp["amount"])) == Decimal("275000.00")

        # Editing only description on custom-rate MYR expense preserves converted amount without re-entering rate.
        myr_patch = leader_c.patch(
            f"/api/v1/trips/{trip_id}/expenses/{myr_exp['expense_id']}",
            json={
                "description": "KLIA Express Train",
                "amount": 50,
                "currency": "MYR",
                "participant_user_ids": [leader_id, bob_id],
            },
        )
        assert myr_patch.status_code == 200, myr_patch.text
        myr_updated = next(
            e for e in myr_patch.json()["expenses"] if e["expense_id"] == myr_exp["expense_id"]
        )
        assert myr_updated["description"] == "KLIA Express Train"
        assert Decimal(str(myr_updated["amount"])) == Decimal("275000.00")

        # Sub-cent USD amount (0.001) on USD trip -> 422.
        usd_trip = leader_c.post(
            "/api/v1/trips",
            json={
                "title": "NYC Weekend",
                "destination": "New York",
                "start_date": "2026-12-26",
                "end_date": "2026-12-28",
                "total_budget": 500,
                "base_currency": "USD",
            },
        ).json()
        tiny_usd = leader_c.post(
            f"/api/v1/trips/{usd_trip['trip_id']}/expenses",
            json={"description": "Tiny dust", "amount": 0.001, "currency": "USD"},
        )
        assert tiny_usd.status_code == 422

        # Valid $0.50 expense on USD trip -> 201.
        half_dollar = leader_c.post(
            f"/api/v1/trips/{usd_trip['trip_id']}/expenses",
            json={"description": "Parking meter", "amount": 0.5, "currency": "USD"},
        )
        assert half_dollar.status_code == 201, half_dollar.text
        assert Decimal(str(half_dollar.json()["expenses"][0]["amount"])) == Decimal("0.50")
    finally:
        app.dependency_overrides.clear()


@pytest.mark.normal
@pytest.mark.bva
@pytest.mark.error
def test_settlement_guards_partial_overpayment_former_member_and_undo(
    db_session: Session,
) -> None:
    try:
        ctx = _setup_trip(db_session, base_currency="VND")
        trip_id = ctx["trip_id"]
        leader_c = ctx["clients"]["leader"]
        co_c = ctx["clients"]["co"]
        bob_c = ctx["clients"]["bob"]
        carol_c = ctx["clients"]["carol"]
        leader_id = ctx["users"]["leader"]["user_id"]
        bob_id = ctx["users"]["bob"]["user_id"]
        carol_id = ctx["users"]["carol"]["user_id"]

        # Leader pays 200,000 VND split between Leader and Bob -> Bob owes Leader 100,000 VND.
        exp_res = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses",
            json={
                "description": "Hotel Deposit",
                "amount": 200000,
                "paid_by_user_id": leader_id,
                "participant_user_ids": [leader_id, bob_id],
            },
        )
        assert exp_res.status_code == 201
        exp_id = exp_res.json()["expenses"][0]["expense_id"]

        # Blank payment_method -> 422.
        blank_method = bob_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": bob_id,
                "to_user_id": leader_id,
                "amount": 50000,
                "payment_method": "   ",
            },
        )
        assert blank_method.status_code == 422

        # Fractional VND settlement -> 422.
        frac_settle = bob_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": bob_id,
                "to_user_id": leader_id,
                "amount": 50000.55,
                "payment_method": "Cash",
            },
        )
        assert frac_settle.status_code == 422

        # Tiny sub-unit settlement (0.001) -> 422.
        tiny_settle = bob_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": bob_id,
                "to_user_id": leader_id,
                "amount": 0.001,
                "payment_method": "Cash",
            },
        )
        assert tiny_settle.status_code == 422

        # Unrelated member Carol cannot record Bob -> Leader settlement -> 403.
        unauth_settle = carol_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": bob_id,
                "to_user_id": leader_id,
                "amount": 50000,
                "payment_method": "Cash",
            },
        )
        assert unauth_settle.status_code == 403

        # Wrong direction (Leader has credit, not debt) -> 409 Conflict.
        wrong_dir = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": leader_id,
                "to_user_id": bob_id,
                "amount": 50000,
                "payment_method": "Cash",
            },
        )
        assert wrong_dir.status_code == 409

        # Overpayment (150,000 > 100,000 owed) -> 409 Conflict.
        overpay = bob_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": bob_id,
                "to_user_id": leader_id,
                "amount": 150000,
                "payment_method": "Bank Transfer",
            },
        )
        assert overpay.status_code == 409

        # Valid partial settlement (40,000 of 100,000) recorded by Co-leader -> 201.
        partial = co_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": bob_id,
                "to_user_id": leader_id,
                "amount": 40000,
                "payment_method": "Bank Transfer",
                "payment_date": "2026-12-27",
                "reference": "Part 1",
            },
        )
        assert partial.status_code == 201, partial.text
        assert len(partial.json()["suggested_transfers"]) == 1
        assert Decimal(str(partial.json()["suggested_transfers"][0]["amount"])) == Decimal("60000.00")
        s1_id = partial.json()["settlements"][0]["settlement_id"]

        # Bob now leaves the trip with 60,000 VND still owed to Leader.
        leave_res = bob_c.post(f"/api/v1/trips/{trip_id}/leave")
        assert leave_res.status_code == 200, leave_res.text

        # Editing expense metadata still works even though Bob is now a former member!
        meta_patch = leader_c.patch(
            f"/api/v1/trips/{trip_id}/expenses/{exp_id}",
            json={"description": "Hotel Deposit (Updated)"},
        )
        assert meta_patch.status_code == 200, meta_patch.text

        # Leader settles the remaining 60,000 VND with former member Bob -> 201!
        final_settle = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": bob_id,
                "to_user_id": leader_id,
                "amount": 60000,
                "payment_method": "Bank Transfer",
            },
        )
        assert final_settle.status_code == 201, final_settle.text
        assert final_settle.json()["suggested_transfers"] == []

        # Duplicate / stale click after already settled -> 409 Conflict!
        dup_settle = leader_c.post(
            f"/api/v1/trips/{trip_id}/expenses/settlements",
            json={
                "from_user_id": bob_id,
                "to_user_id": leader_id,
                "amount": 60000,
                "payment_method": "Bank Transfer",
            },
        )
        assert dup_settle.status_code == 409

        # Undo the first settlement by Co-leader -> 200 and SETTLEMENT_REVERSED emitted.
        undo_res = co_c.delete(f"/api/v1/trips/{trip_id}/expenses/settlements/{s1_id}")
        assert undo_res.status_code == 200, undo_res.text
        assert len(undo_res.json()["suggested_transfers"]) == 1
        assert Decimal(str(undo_res.json()["suggested_transfers"][0]["amount"])) == Decimal("40000.00")

        notifs = _notifications(db_session)
        assert any(
            n.event_type == "SETTLEMENT_RECORDED"
            and "Bob Member" in n.message
            and "All balances are settled!" in n.message
            for n in notifs
        )
        assert any(n.event_type == "SETTLEMENT_REVERSED" for n in notifs)
    finally:
        app.dependency_overrides.clear()
