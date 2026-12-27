"""Verify the documented expense rules independently of storage and routing."""

from datetime import UTC, date
from decimal import Decimal, localcontext
from functools import cache
from itertools import combinations_with_replacement
from uuid import UUID

import pytest

from app.expenses.money import (
    ExchangeRateUnavailable,
    SplitTotalMismatch,
    allocate_expense,
    convert_expense,
    currency_decimal_places,
    resolve_exchange_rate,
    to_exact_minor,
)
from app.expenses.settlements import (
    ExpenseAllocation,
    InvalidLedger,
    MemberBalance,
    SettlementConflict,
    Transfer,
    calculate_balances,
    confirm_transfer,
    optimal_transfers,
    reverse_settlement,
)
from app.expenses.validation import validate_custom_category, validate_expense_details

A, B, C, D, E, F, CATEGORY = (UUID(int=i) for i in range(1, 8))
MEMBERS = {A, B, C}
ROLES = {A: "member", B: "member", C: "member", D: "leader"}
PAYMENT_DATE = date(2026, 11, 29)


@pytest.mark.normal
def test_category_normalization_duplicates_quota_and_rename() -> None:
    active = {UUID(int=i): f"Category {i}" for i in range(10, 29)}
    assert validate_custom_category(
        "  Souvenirs ", " gift ", active_custom_names=active, default_names=["Dining"]
    ) == ("Souvenirs", "gift")
    active[CATEGORY] = "Food & Drink"
    with pytest.raises(ValueError, match="already exists"):
        validate_custom_category(
            " food & DRINK", "gift", active_custom_names=active, default_names=[]
        )
    with pytest.raises(ValueError, match="already exists"):
        validate_custom_category("dining", "gift", active_custom_names={}, default_names=["Dining"])
    with pytest.raises(ValueError, match="required"):
        validate_custom_category("New", " ", active_custom_names={}, default_names=[])
    with pytest.raises(ValueError, match="up to 20"):
        validate_custom_category("New", "gift", active_custom_names=active, default_names=[])
    assert validate_custom_category(
        "Food & Drink", "utensils", category_id=CATEGORY,
        active_custom_names=active, default_names=[],
    ) == ("Food & Drink", "utensils")


def test_expense_details_validate_trip_access_payer_and_category() -> None:
    def validate(description: str, actor: UUID, payer: UUID, category: UUID) -> str:
        return validate_expense_details(
            description, actor_id=actor, payer_id=payer, member_ids=MEMBERS,
            category_id=category, available_category_ids={CATEGORY},
        )

    assert validate("  Dinner  ", A, B, CATEGORY) == "Dinner"
    with pytest.raises(PermissionError):
        validate("Dinner", D, A, CATEGORY)
    with pytest.raises(ValueError, match="payer"):
        validate("Dinner", A, D, CATEGORY)
    with pytest.raises(ValueError, match="category"):
        validate("Dinner", A, B, D)
    with pytest.raises(ValueError, match="description"):
        validate(" ", A, A, CATEGORY)


def test_fx_uses_exact_rate_rounding_and_same_currency() -> None:
    quoted = convert_expense(
        Decimal("15000"), same_currency=False, original_decimal_places=0,
        base_decimal_places=2, exchange_rate=Decimal("0.00659"),
    )
    assert quoted.original_amount == 15000
    assert quoted.exchange_rate == Decimal("0.00659")
    assert quoted.converted_minor == 9885
    with localcontext() as context:
        context.prec = 2
        assert convert_expense(
            Decimal(1), same_currency=False, original_decimal_places=0,
            base_decimal_places=2, exchange_rate=Decimal("1.005"),
        ).converted_minor == 101
    assert convert_expense(
        Decimal("0.01"), same_currency=True, original_decimal_places=2, base_decimal_places=2,
    ).converted_minor == 1


@pytest.mark.bva
@pytest.mark.error
@pytest.mark.parametrize("amount", ["0", "-1", "NaN", "Infinity", "0.001"])
def test_fx_rejects_invalid_amounts(amount: str) -> None:
    with pytest.raises(ValueError):
        convert_expense(
            Decimal(amount), same_currency=True, original_decimal_places=2, base_decimal_places=2,
        )


@pytest.mark.parametrize("rate", [None, Decimal(0), Decimal(-1), Decimal("NaN")])
def test_fx_reports_unavailable_quote(rate: Decimal | None) -> None:
    with pytest.raises(ExchangeRateUnavailable, match="unavailable"):
        convert_expense(
            Decimal("12"), same_currency=False, original_decimal_places=0,
            base_decimal_places=2, exchange_rate=rate,
        )


def test_equal_split_conserves_odd_total_and_breaks_ties_by_member_id() -> None:
    assert allocate_expense(
        100_000, base_decimal_places=0, member_ids=MEMBERS, mode="equal",
        shares={C: None, B: None, A: None},
    ) == {A: 33_334, B: 33_333, C: 33_333}
    assert allocate_expense(
        1, base_decimal_places=2, member_ids=MEMBERS, mode="equal", shares={A: None},
    ) == {A: 1}


def test_exact_split_accepts_zero_share_and_uses_converted_total() -> None:
    assert allocate_expense(
        9885, base_decimal_places=2, member_ids=MEMBERS, mode="exact",
        shares={A: Decimal("68.85"), B: Decimal("30"), C: Decimal("0")},
    ) == {A: 6885, B: 3000, C: 0}


@pytest.mark.parametrize("share, remaining", [("99.99", "0.01"), ("100.01", "-0.01")])
def test_exact_split_reports_signed_discrepancy(share: str, remaining: str) -> None:
    with pytest.raises(SplitTotalMismatch) as error:
        allocate_expense(
            10_000, base_decimal_places=2, member_ids=MEMBERS, mode="exact",
            shares={A: Decimal(share)},
        )
    assert error.value.remaining == Decimal(remaining)


def test_percentage_split_uses_largest_remainder_and_keeps_zero_shares() -> None:
    assert allocate_expense(
        7, base_decimal_places=0, member_ids=MEMBERS, mode="percentage",
        shares={A: Decimal("31"), B: Decimal("69"), C: Decimal("0")},
    ) == {A: 2, B: 5, C: 0}
    assert allocate_expense(
        1_000_000, base_decimal_places=0, member_ids=MEMBERS, mode="percentage",
        shares={A: Decimal(50), B: Decimal(30), C: Decimal(20)},
    ) == {A: 500_000, B: 300_000, C: 200_000}


def test_percentage_split_rejects_even_a_small_mismatch_without_context_rounding() -> None:
    with localcontext() as context:
        context.prec = 5
        with pytest.raises(SplitTotalMismatch) as error:
            allocate_expense(
                7, base_decimal_places=0, member_ids=MEMBERS, mode="percentage",
                shares={A: Decimal("33.3333333333333"), B: Decimal("66.6666666666666")},
            )
    assert error.value.remaining == Decimal("0.0000000000001")
    assert error.value.unit == "percentage points"


@pytest.mark.parametrize(
    "mode, shares",
    [
        ("equal", {}),
        ("equal", {D: None}),
        ("exact", {A: Decimal(20), B: Decimal(-10)}),
        ("exact", {A: Decimal("10.001")}),
        ("percentage", {A: Decimal(120), B: Decimal(-20)}),
        ("percentage", {A: None}),
    ],
)
def test_split_rejects_invalid_participants_and_values(mode, shares) -> None:
    with pytest.raises(ValueError):
        allocate_expense(10, base_decimal_places=0, member_ids=MEMBERS, mode=mode, shares=shares)


def test_ledger_aggregates_actual_shares_and_preserves_historical_members() -> None:
    first = ExpenseAllocation(A, 300, {A: 100, B: 100, C: 100})
    second = ExpenseAllocation(B, 150, {B: 75, C: 75})
    balances = calculate_balances([A, B, D], [first, second])
    assert balances == {
        A: MemberBalance(300, 100),
        B: MemberBalance(150, 175),
        C: MemberBalance(0, 175),
        D: MemberBalance(),
    }
    assert set(optimal_transfers(balances)) == {Transfer(C, A, 175), Transfer(B, A, 25)}
    assert optimal_transfers(calculate_balances([A, B, D], [])) == []
    assert optimal_transfers(calculate_balances([A, B], [second])) == [Transfer(C, B, 75)]


@pytest.mark.parametrize("shares", [{}, {A: 6}, {A: 15, B: -5}])
def test_incomplete_expenses_fail_instead_of_displaying_misleading_transfers(shares) -> None:
    with pytest.raises(InvalidLedger, match="invalid total or incomplete split"):
        calculate_balances(MEMBERS, [ExpenseAllocation(A, 10, shares)])
    with pytest.raises(InvalidLedger, match="sum to zero"):
        optimal_transfers({A: MemberBalance(100, 0)})


def test_optimal_transfers_improves_on_largest_first_greedy() -> None:
    amounts = (-9, -8, -3, 8, 7, 5)
    balances = {
        member_id: MemberBalance(max(amount, 0), max(-amount, 0))
        for member_id, amount in zip((A, B, C, D, E, F), amounts, strict=True)
    }
    transfers = optimal_transfers(balances)
    assert len(transfers) == 4
    assert Transfer(B, D, 8) in transfers
    assert transfers == optimal_transfers(dict(reversed(list(balances.items()))))


def test_optimal_transfers_against_independent_zero_sum_partition_oracle() -> None:
    @cache
    def max_groups(amounts: tuple[int, ...]) -> int:
        if not amounts:
            return 0
        num_groups = 1
        # Enumerate independently of the settlement matching algorithm.
        for subset in range(1, 1 << (len(amounts) - 1)):
            group = [amounts[0]]
            complement = []
            for index, amount in enumerate(amounts[1:]):
                (group if subset & (1 << index) else complement).append(amount)
            if sum(group) == 0:
                num_groups = max(num_groups, 1 + max_groups(tuple(complement)))
        return num_groups

    for size in range(2, 8):
        for amounts in combinations_with_replacement((-4, -3, -2, -1, 1, 2, 3, 4), size):
            if sum(amounts) != 0:
                continue
            net = {UUID(int=index): amount for index, amount in enumerate(amounts)}
            balances = {
                member_id: MemberBalance(max(amount, 0), max(-amount, 0))
                for member_id, amount in net.items()
            }
            transfers = optimal_transfers(balances)
            assert len(transfers) == size - max_groups(amounts), amounts
            for transfer in transfers:
                debtor, creditor = transfer.debtor_id, transfer.creditor_id
                assert 0 < transfer.amount_minor <= min(-net[debtor], net[creditor])
                net[debtor] += transfer.amount_minor
                net[creditor] -= transfer.amount_minor
            assert not any(net.values())


def test_settlement_confirmation_history_reversal_and_new_expense() -> None:
    expense = ExpenseAllocation(A, 200, {A: 100, B: 100})
    transfer = Transfer(B, A, 100)
    pending = optimal_transfers(calculate_balances(ROLES, [expense]))
    confirmation = confirm_transfer(
        transfer, pending_transfers=pending, actor_id=B, member_roles=ROLES,
        payment_method="  Cash  ", payment_date=PAYMENT_DATE, reference=" Receipt ",
    )
    assert confirmation.transfer == transfer
    assert confirmation.actor_id == B
    assert confirmation.payment_method == "Cash"
    assert confirmation.payment_date == PAYMENT_DATE
    assert confirmation.recorded_at.tzinfo is UTC
    assert confirmation.reference == "Receipt"
    settled = calculate_balances(ROLES, [expense], [confirmation])
    assert optimal_transfers(settled) == []
    assert settled[A].paid_minor == 200
    with pytest.raises(SettlementConflict, match="no longer pending"):
        confirm_transfer(
            transfer, pending_transfers=optimal_transfers(settled), actor_id=B, member_roles=ROLES,
            payment_method="Cash", payment_date=PAYMENT_DATE,
        )
    new_expense = ExpenseAllocation(B, 50, {A: 50})
    assert optimal_transfers(
        calculate_balances(ROLES, [expense, new_expense], [confirmation])
    ) == [Transfer(A, B, 50)]

    reversal = reverse_settlement(
        confirmation, reversed_event_ids=[], actor_id=D, member_roles=ROLES,
    )
    assert reversal.actor_id == D
    assert reversal.reverses_event_id == confirmation.event_id
    assert optimal_transfers(
        calculate_balances(ROLES, [expense], [confirmation], [reversal])
    ) == [transfer]
    with pytest.raises(SettlementConflict, match="already been reversed"):
        reverse_settlement(
            confirmation, reversed_event_ids=[confirmation.event_id], actor_id=A, member_roles=ROLES,
        )
    with pytest.raises(InvalidLedger, match="duplicate payment"):
        calculate_balances(ROLES, [expense], [confirmation, confirmation])
    with pytest.raises(InvalidLedger, match="invalid confirmation reference"):
        calculate_balances(ROLES, [expense], [], [reversal])


@pytest.mark.parametrize("actor", [A, B, D])
def test_settlement_can_be_confirmed_by_either_party_or_leader(actor: UUID) -> None:
    transfer = Transfer(B, A, 100)
    assert confirm_transfer(
        transfer, pending_transfers=[transfer], actor_id=actor, member_roles=ROLES,
        payment_method="Cash", payment_date=PAYMENT_DATE,
    ).actor_id == actor


@pytest.mark.parametrize("actor", [C, E])
def test_settlement_denies_unrelated_members_and_non_members(actor: UUID) -> None:
    transfer = Transfer(B, A, 100)
    with pytest.raises(PermissionError):
        confirm_transfer(
            transfer, pending_transfers=[transfer], actor_id=actor, member_roles=ROLES,
            payment_method="Cash", payment_date=PAYMENT_DATE,
        )
    confirmation = confirm_transfer(
        transfer, pending_transfers=[transfer], actor_id=B, member_roles=ROLES,
        payment_method="Cash", payment_date=PAYMENT_DATE,
    )
    with pytest.raises(PermissionError):
        reverse_settlement(confirmation, reversed_event_ids=[], actor_id=actor, member_roles=ROLES)


def test_settlement_updates_only_the_selected_transfer_and_validates_payment_details() -> None:
    expense = ExpenseAllocation(A, 200, {B: 100, C: 100})
    pending = optimal_transfers(calculate_balances(ROLES, [expense]))
    selected = Transfer(B, A, 100)
    confirmation = confirm_transfer(
        selected, pending_transfers=pending, actor_id=A, member_roles=ROLES,
        payment_method="Cash", payment_date=PAYMENT_DATE,
    )
    assert optimal_transfers(calculate_balances(ROLES, [expense], [confirmation])) == [
        Transfer(C, A, 100)
    ]
    with pytest.raises(ValueError, match="method"):
        confirm_transfer(
            selected, pending_transfers=pending, actor_id=A, member_roles=ROLES,
            payment_method=" ", payment_date=PAYMENT_DATE,
        )
    with pytest.raises(SettlementConflict, match="no longer pending"):
        confirm_transfer(
            Transfer(B, A, 99), pending_transfers=pending, actor_id=A, member_roles=ROLES,
            payment_method="Cash", payment_date=PAYMENT_DATE,
        )


@pytest.mark.normal
def test_co_leader_and_recorder_settlement_authorization() -> None:
    co_leader_id = UUID(int=100)
    roles = {A: "member", B: "member", C: "member", D: "leader", co_leader_id: "co_leader"}
    transfer = Transfer(B, A, 100)

    confirmation = confirm_transfer(
        transfer,
        pending_transfers=[transfer],
        actor_id=co_leader_id,
        member_roles=roles,
        payment_method="Bank Transfer",
        payment_date=PAYMENT_DATE,
    )
    assert confirmation.actor_id == co_leader_id

    # Co-leader can also reverse a settlement.
    reversal = reverse_settlement(
        confirmation,
        reversed_event_ids=[],
        actor_id=co_leader_id,
        member_roles=roles,
    )
    assert reversal.actor_id == co_leader_id

    # Even if later demoted to member, the original recorder can reverse their own entry.
    demoted_roles = {**roles, co_leader_id: "member"}
    reversal_by_recorder = reverse_settlement(
        confirmation,
        reversed_event_ids=[],
        actor_id=co_leader_id,
        member_roles=demoted_roles,
    )
    assert reversal_by_recorder.actor_id == co_leader_id


@pytest.mark.bva
def test_optimal_transfers_greedy_fallback_for_more_than_12_unsettled_members() -> None:
    # 14 unsettled members (> exact_threshold=12) must settle cleanly and rapidly via greedy fallback.
    debtors = [UUID(int=200 + i) for i in range(7)]
    creditors = [UUID(int=300 + i) for i in range(7)]
    balances: dict[UUID, MemberBalance] = {}
    for idx, uid in enumerate(debtors, start=1):
        balances[uid] = MemberBalance(paid_minor=0, share_minor=idx * 100)
    for idx, uid in enumerate(creditors, start=1):
        balances[uid] = MemberBalance(paid_minor=idx * 100, share_minor=0)

    transfers = optimal_transfers(balances)
    assert len(transfers) > 0
    assert len(transfers) <= len(balances) - 1

    net = {uid: bal.net_minor for uid, bal in balances.items()}
    for tr in transfers:
        assert tr.amount_minor > 0
        assert tr.debtor_id != tr.creditor_id
        net[tr.debtor_id] += tr.amount_minor
        net[tr.creditor_id] -= tr.amount_minor
    assert all(val == 0 for val in net.values())


@pytest.mark.normal
@pytest.mark.error
def test_currency_precision_and_travel_fx_rates() -> None:
    assert currency_decimal_places("VND") == 0
    assert currency_decimal_places("jpy") == 0
    assert currency_decimal_places("KRW") == 0
    assert currency_decimal_places("USD") == 2
    assert currency_decimal_places("SGD") == 2

    for code in ("KRW", "SGD", "THB", "AUD", "USD", "VND", "EUR", "GBP", "JPY"):
        rate = resolve_exchange_rate(code, "VND")
        assert rate > 0

    with pytest.raises(ExchangeRateUnavailable):
        resolve_exchange_rate("MYR", "VND")

    assert to_exact_minor(Decimal("100000.00"), 0) == 100000
    with pytest.raises(ValueError, match="exceeds currency precision"):
        to_exact_minor(Decimal("100000.5"), 0)
