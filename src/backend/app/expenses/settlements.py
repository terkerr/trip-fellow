"""Calculate trip balances and prepare repayment audit events."""

from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime
from functools import cache
from uuid import UUID, uuid4


class InvalidLedger(ValueError):
    """Expense or repayment history is incomplete or inconsistent."""


class SettlementConflict(ValueError):
    """The requested settlement action no longer matches the current ledger."""


@dataclass(frozen=True)
class ExpenseAllocation:
    """One recorded expense and its trip-currency split, in minor units."""

    payer_id: UUID
    total_minor: int
    shares: Mapping[UUID, int]


@dataclass(frozen=True)
class MemberBalance:
    """A member's ledger totals and outstanding balance in trip currency."""

    paid_minor: int = 0
    share_minor: int = 0
    repayments_minor: int = 0

    @property
    def net_minor(self) -> int:
        """Return positive credit or negative debt, including repayments."""
        return self.paid_minor - self.share_minor + self.repayments_minor


@dataclass(frozen=True)
class Transfer:
    """A proposed payment between a debtor and a creditor."""

    debtor_id: UUID
    creditor_id: UUID
    amount_minor: int


@dataclass(frozen=True)
class SettlementConfirmation:
    """Audit event recording a confirmed payment."""

    event_id: UUID
    transfer: Transfer
    actor_id: UUID
    recorded_at: datetime
    payment_method: str
    payment_date: date
    reference: str | None


@dataclass(frozen=True)
class SettlementReversal:
    """Compensating audit event referencing a payment confirmation."""

    event_id: UUID
    reverses_event_id: UUID
    actor_id: UUID
    recorded_at: datetime


def calculate_balances(
    member_ids: Iterable[UUID],
    expenses: Iterable[ExpenseAllocation],
    confirmations: Iterable[SettlementConfirmation] = (),
    reversals: Iterable[SettlementReversal] = (),
) -> dict[UUID, MemberBalance]:
    """Calculate balances for one trip, preserving former members' ledger history."""
    paid = dict.fromkeys(member_ids, 0)
    shares: dict[UUID, int] = {}
    repayments: dict[UUID, int] = {}

    for expense in expenses:
        if (
            expense.total_minor <= 0
            or not expense.shares
            or any(share < 0 for share in expense.shares.values())
            or sum(expense.shares.values()) != expense.total_minor
        ):
            raise InvalidLedger("An expense has an invalid total or incomplete split.")
        paid[expense.payer_id] = paid.get(expense.payer_id, 0) + expense.total_minor
        for member_id, share in expense.shares.items():
            shares[member_id] = shares.get(member_id, 0) + share

    transfers: dict[UUID, Transfer] = {}
    event_ids: set[UUID] = set()
    for confirmation in confirmations:
        transfer = confirmation.transfer
        if (
            confirmation.event_id in event_ids
            or transfer.debtor_id == transfer.creditor_id
            or transfer.amount_minor <= 0
        ):
            raise InvalidLedger("An invalid or duplicate payment was recorded.")
        event_ids.add(confirmation.event_id)
        transfers[confirmation.event_id] = transfer

    for reversal in reversals:
        if reversal.event_id in event_ids or reversal.reverses_event_id not in transfers:
            raise InvalidLedger("A repayment reversal has an invalid confirmation reference.")
        event_ids.add(reversal.event_id)
        del transfers[reversal.reverses_event_id]

    for transfer in transfers.values():
        debtor, creditor = transfer.debtor_id, transfer.creditor_id
        repayments[debtor] = repayments.get(debtor, 0) + transfer.amount_minor
        repayments[creditor] = repayments.get(creditor, 0) - transfer.amount_minor

    return {
        member_id: MemberBalance(
            paid.get(member_id, 0), shares.get(member_id, 0), repayments.get(member_id, 0)
        )
        for member_id in sorted(paid.keys() | shares.keys() | repayments.keys())
    }


MANAGERS: frozenset[str] = frozenset({"leader", "co_leader"})
EXACT_SOLVER_MAX_UNSETTLED = 12


def _greedy_transfers(remaining: dict[UUID, int]) -> list[Transfer]:
    """Deterministically settle balances for large trips by matching largest debtor & creditor."""
    balances = dict(remaining)
    result: list[Transfer] = []
    while balances:
        debtor = min(balances, key=lambda member_id: (balances[member_id], member_id))
        creditor = min(balances, key=lambda member_id: (-balances[member_id], member_id))
        amount = min(-balances[debtor], balances[creditor])
        result.append(Transfer(debtor, creditor, amount))
        balances[debtor] += amount
        balances[creditor] -= amount
        if not balances[debtor]:
            del balances[debtor]
        if not balances[creditor]:
            del balances[creditor]
    return result


def optimal_transfers(
    balances: Mapping[UUID, MemberBalance],
    *,
    exact_threshold: int = EXACT_SOLVER_MAX_UNSETTLED,
) -> list[Transfer]:
    """Find a minimum-count settlement consisting of debtor-to-creditor transfers.

    Falls back to deterministic greedy matching when more than `exact_threshold`
    members have non-zero balances to avoid exponential DFS blowup on large trips.
    """
    remaining = {
        member_id: balance.net_minor
        for member_id, balance in balances.items()
        if balance.net_minor
    }
    state = tuple(sorted(remaining.values()))
    if sum(state) != 0:
        raise InvalidLedger("Outstanding balances do not sum to zero.")
    if len(remaining) > exact_threshold:
        return _greedy_transfers(remaining)

    @cache
    def minimum_count(state: tuple[int, ...]) -> int:
        if not state:
            return 0

        debt = -state[0]
        others = state[1:]
        if debt in others:
            # Equal opposites can form their own group in an optimal solution.
            match = others.index(debt)
            return 1 + minimum_count(others[:match] + others[match + 1:])

        creditors = [amount for amount in others if amount > 0]
        lower_bound = max(len(creditors), len(state) - len(creditors))
        best = len(state) - 1
        for credit in sorted(set(creditors), reverse=True):
            best = min(best, 1 + minimum_count(_after_payment(state, credit)))
            if best == lower_bound:
                break
        return best

    # A minimum plan can use a forest of zero-sum groups. Within each group,
    # matching the chosen debtor to a creditor and exhausting one of them keeps
    # the group balanced. Branching over creditors covers every possible group.
    result = []
    while state:
        target = minimum_count(state) - 1
        debtor = min(remaining, key=lambda member_id: (remaining[member_id], member_id))
        creditor = next(
            member_id
            for member_id in sorted(remaining, key=lambda key: (-remaining[key], key))
            if remaining[member_id] > 0
            and minimum_count(_after_payment(state, remaining[member_id])) == target
        )
        credit = remaining[creditor]
        amount = min(-remaining[debtor], credit)
        result.append(Transfer(debtor, creditor, amount))
        remaining[debtor] += amount
        remaining[creditor] -= amount
        if not remaining[debtor]:
            del remaining[debtor]
        if not remaining[creditor]:
            del remaining[creditor]
        state = _after_payment(state, credit)

    minimum_count.cache_clear()
    return result


def _after_payment(state: tuple[int, ...], credit: int) -> tuple[int, ...]:
    """Return the sorted, nonzero amounts after paying the chosen creditor."""
    debt = state[0]
    rest = list(state[1:])
    rest.remove(credit)
    remainder = debt + credit
    if remainder:
        rest.append(remainder)
    return tuple(sorted(rest))


def _authorize_settlement(
    transfer: Transfer,
    actor_id: UUID,
    member_roles: Mapping[UUID, str],
    *,
    recorded_by: UUID | None = None,
) -> None:
    """Require current membership and either manager role, payment party, or recorder."""
    role = member_roles.get(actor_id)
    if role is None or (
        role not in MANAGERS
        and actor_id not in (transfer.debtor_id, transfer.creditor_id)
        and (recorded_by is None or actor_id != recorded_by)
    ):
        raise PermissionError(
            "Only the debtor, creditor, Leader, or Co-leader can act on this payment."
        )


def confirm_transfer(
    transfer: Transfer,
    *,
    pending_transfers: Collection[Transfer],
    actor_id: UUID,
    member_roles: Mapping[UUID, str],
    payment_method: str,
    payment_date: date,
    reference: str | None = None,
    ledger_member_ids: Collection[UUID] | None = None,
) -> SettlementConfirmation:
    """Validate a current transfer and prepare its confirmation audit event."""
    _authorize_settlement(transfer, actor_id, member_roles)
    allowed_parties = member_roles if ledger_member_ids is None else ledger_member_ids
    if transfer.debtor_id not in allowed_parties or transfer.creditor_id not in allowed_parties:
        raise SettlementConflict("Both payment parties must belong to the trip.")
    if transfer not in pending_transfers:
        raise SettlementConflict("This transfer is no longer pending.")
    if transfer.debtor_id == transfer.creditor_id or transfer.amount_minor <= 0:
        raise InvalidLedger("A payment must have a positive amount and two distinct parties.")
    method = payment_method.strip()
    if not method:
        raise ValueError("Payment method is required.")
    if not isinstance(payment_date, date) or isinstance(payment_date, datetime):
        raise ValueError("Payment date is required.")
    return SettlementConfirmation(
        event_id=uuid4(),
        transfer=transfer,
        actor_id=actor_id,
        recorded_at=datetime.now(UTC),
        payment_method=method,
        payment_date=payment_date,
        reference=(reference or "").strip() or None,
    )


def reverse_settlement(
    confirmation: SettlementConfirmation,
    *,
    reversed_event_ids: Collection[UUID],
    actor_id: UUID,
    member_roles: Mapping[UUID, str],
) -> SettlementReversal:
    """Prepare a single compensating event for a confirmed payment."""
    _authorize_settlement(
        confirmation.transfer,
        actor_id,
        member_roles,
        recorded_by=confirmation.actor_id,
    )
    if confirmation.event_id in reversed_event_ids:
        raise SettlementConflict("This payment has already been reversed.")
    return SettlementReversal(uuid4(), confirmation.event_id, actor_id, datetime.now(UTC))
