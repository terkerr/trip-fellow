import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.api.v1.trips import get_trip_and_membership
from app.core.database import get_db
from app.expenses.money import SplitTotalMismatch, allocate_expense
from app.expenses.settlements import (
    ExpenseAllocation,
    SettlementConfirmation,
    Transfer,
    calculate_balances,
    optimal_transfers,
)
from app.models.expense import Expense, ExpenseSettlement, ExpenseSplit
from app.models.trip import Trip, TripMember
from app.models.user import User
from app.schemas.auth import MessageResponse
from app.schemas.expense import (
    ExpenseCreateRequest,
    ExpenseResponse,
    ExpenseSplitResponse,
    MemberExpenseBalanceResponse,
    SettlementCreateRequest,
    SettlementResponse,
    SuggestedTransferResponse,
    TripExpensesOverviewResponse,
)

router = APIRouter(prefix="/trips/{trip_id}/expenses", tags=["Expenses"])

_ZERO_DECIMAL_CURRENCIES = {"VND", "JPY", "KRW"}

# Fallback conversion rates relative to USD for convenience when logging multi-currency items
_USD_RATES: dict[str, Decimal] = {
    "USD": Decimal("1"),
    "VND": Decimal("0.000040"),
    "EUR": Decimal("1.08"),
    "GBP": Decimal("1.27"),
    "JPY": Decimal("0.00659"),
}


def _currency_decimals(currency: str) -> int:
    return 0 if currency.upper() in _ZERO_DECIMAL_CURRENCIES else 2


def _to_minor(amount: Decimal, decimal_places: int) -> int:
    scale = Decimal(10) ** decimal_places
    return int((Decimal(amount) * scale).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _from_minor(minor: int, decimal_places: int) -> Decimal:
    scale = Decimal(10) ** decimal_places
    return (Decimal(minor) / scale).quantize(Decimal("0.01"))


def _convert_to_base_currency(
    original_amount: Decimal,
    original_currency: str,
    base_currency: str,
    explicit_rate: Decimal | None,
) -> Decimal:
    orig_code = original_currency.upper()
    base_code = base_currency.upper()
    base_dec = _currency_decimals(base_code)
    quant = Decimal("1") if base_dec == 0 else Decimal("0.01")

    if orig_code == base_code:
        return original_amount.quantize(quant, rounding=ROUND_HALF_UP)

    if explicit_rate is not None:
        rate = explicit_rate
    elif orig_code in _USD_RATES and base_code in _USD_RATES:
        rate = _USD_RATES[orig_code] / _USD_RATES[base_code]
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Exchange rate required to convert {orig_code} to {base_code}.",
        )

    converted = (original_amount * rate).quantize(quant, rounding=ROUND_HALF_UP)
    if converted <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Converted expense amount must be greater than zero.",
        )
    return converted


def _load_trip_with_expenses(
    db: Session,
    trip_ref: str,
    current_user: User,
) -> tuple[Trip, TripMember]:
    trip, membership = get_trip_and_membership(db, trip_ref, current_user)
    stmt = (
        select(Trip)
        .where(Trip.trip_id == trip.trip_id)
        .options(
            selectinload(Trip.members).selectinload(TripMember.user),
            selectinload(Trip.expenses).selectinload(Expense.payer),
            selectinload(Trip.expenses)
            .selectinload(Expense.splits)
            .selectinload(ExpenseSplit.user),
            selectinload(Trip.settlements).selectinload(ExpenseSettlement.debtor),
            selectinload(Trip.settlements).selectinload(ExpenseSettlement.creditor),
            selectinload(Trip.settlements).selectinload(ExpenseSettlement.recorder),
        )
    )
    loaded_trip = db.scalar(stmt)
    assert loaded_trip is not None
    return loaded_trip, membership


def _serialize_expense(expense: Expense, current_user_id: uuid.UUID) -> ExpenseResponse:
    my_share = Decimal("0.00")
    split_items: list[ExpenseSplitResponse] = []
    for sp in sorted(
        expense.splits,
        key=lambda s: (s.user.full_name.lower() if s.user else "", str(s.user_id)),
    ):
        if sp.user_id == current_user_id:
            my_share += Decimal(sp.share_amount)
        split_items.append(
            ExpenseSplitResponse(
                user_id=sp.user_id,
                full_name=sp.user.full_name if sp.user else "Traveler",
                email=sp.user.email if sp.user else "",
                share_amount=Decimal(sp.share_amount),
            )
        )
    return ExpenseResponse(
        expense_id=expense.expense_id,
        trip_id=expense.trip_id,
        description=expense.description,
        category=expense.category,
        amount=Decimal(expense.amount),
        currency=expense.currency,
        original_amount=Decimal(expense.original_amount),
        split_mode=expense.split_mode,
        expense_date=expense.expense_date,
        note=expense.note,
        paid_by_user_id=expense.paid_by,
        paid_by_name=expense.payer.full_name if expense.payer else "Traveler",
        created_by_user_id=expense.created_by,
        created_at=expense.created_at,
        my_share=my_share,
        splits=split_items,
    )


def _build_overview(trip: Trip, current_user: User) -> TripExpensesOverviewResponse:
    # Always compute ledger balances at cent precision (2 decimal places) so historical
    # entries and repayments stay exact across any currency.
    ledger_decimals = 2
    users_by_id: dict[uuid.UUID, tuple[str, str]] = {}
    for m in trip.members:
        if m.user:
            users_by_id[m.user_id] = (m.user.full_name, m.user.email)

    ordered_expenses = sorted(
        trip.expenses,
        key=lambda e: (e.expense_date, e.created_at),
        reverse=True,
    )
    allocations: list[ExpenseAllocation] = []
    total_spent = Decimal("0.00")
    my_spent = Decimal("0.00")

    for exp in ordered_expenses:
        total_spent += Decimal(exp.amount)
        if exp.payer:
            users_by_id.setdefault(exp.paid_by, (exp.payer.full_name, exp.payer.email))
        shares_minor: dict[uuid.UUID, int] = {}
        for sp in exp.splits:
            if sp.user:
                users_by_id.setdefault(sp.user_id, (sp.user.full_name, sp.user.email))
            if sp.user_id == current_user.user_id:
                my_spent += Decimal(sp.share_amount)
            shares_minor[sp.user_id] = _to_minor(Decimal(sp.share_amount), ledger_decimals)

        total_minor = sum(shares_minor.values())
        if total_minor > 0 and shares_minor:
            allocations.append(
                ExpenseAllocation(
                    payer_id=exp.paid_by,
                    total_minor=total_minor,
                    shares=shares_minor,
                )
            )

    confirmations: list[SettlementConfirmation] = []
    settlement_items: list[SettlementResponse] = []
    for st in sorted(trip.settlements, key=lambda s: s.created_at, reverse=True):
        if st.debtor:
            users_by_id.setdefault(
                st.from_user_id, (st.debtor.full_name, st.debtor.email)
            )
        if st.creditor:
            users_by_id.setdefault(
                st.to_user_id, (st.creditor.full_name, st.creditor.email)
            )
        amt_minor = _to_minor(Decimal(st.amount), ledger_decimals)
        if amt_minor > 0 and st.from_user_id != st.to_user_id:
            confirmations.append(
                SettlementConfirmation(
                    event_id=st.settlement_id,
                    transfer=Transfer(
                        debtor_id=st.from_user_id,
                        creditor_id=st.to_user_id,
                        amount_minor=amt_minor,
                    ),
                    actor_id=st.recorded_by,
                    recorded_at=st.created_at,
                    payment_method=st.payment_method,
                    payment_date=st.payment_date,
                    reference=st.reference,
                )
            )
        settlement_items.append(
            SettlementResponse(
                settlement_id=st.settlement_id,
                trip_id=st.trip_id,
                from_user_id=st.from_user_id,
                from_name=users_by_id.get(st.from_user_id, ("Traveler", ""))[0],
                to_user_id=st.to_user_id,
                to_name=users_by_id.get(st.to_user_id, ("Traveler", ""))[0],
                amount=Decimal(st.amount),
                payment_method=st.payment_method,
                payment_date=st.payment_date,
                reference=st.reference,
                recorded_by_user_id=st.recorded_by,
                recorded_by_name=(
                    st.recorder.full_name if st.recorder else "Traveler"
                ),
                created_at=st.created_at,
            )
        )

    member_ids = [m.user_id for m in trip.members]
    raw_balances = calculate_balances(member_ids, allocations, confirmations)
    raw_transfers = optimal_transfers(raw_balances)

    active_order = {
        m.user_id: idx
        for idx, m in enumerate(
            sorted(trip.members, key=lambda m: (m.role != "leader", m.joined_at))
        )
    }
    balance_items = [
        MemberExpenseBalanceResponse(
            user_id=uid,
            full_name=users_by_id.get(uid, ("Former Member", ""))[0],
            email=users_by_id.get(uid, ("Former Member", ""))[1],
            paid=_from_minor(bal.paid_minor, ledger_decimals),
            share=_from_minor(bal.share_minor, ledger_decimals),
            repayments_net=_from_minor(bal.repayments_minor, ledger_decimals),
            net=_from_minor(bal.net_minor, ledger_decimals),
        )
        for uid, bal in sorted(
            raw_balances.items(),
            key=lambda kv: (active_order.get(kv[0], 999), str(kv[0])),
        )
    ]

    transfer_items = [
        SuggestedTransferResponse(
            from_user_id=tr.debtor_id,
            from_name=users_by_id.get(tr.debtor_id, ("Traveler", ""))[0],
            to_user_id=tr.creditor_id,
            to_name=users_by_id.get(tr.creditor_id, ("Traveler", ""))[0],
            amount=_from_minor(tr.amount_minor, ledger_decimals),
        )
        for tr in raw_transfers
    ]

    return TripExpensesOverviewResponse(
        trip_id=trip.trip_id,
        trip_code=trip.trip_code,
        base_currency=trip.base_currency,
        total_budget=Decimal(trip.total_budget),
        total_spent=total_spent,
        my_spent=my_spent,
        member_count=len(trip.members),
        expenses=[_serialize_expense(e, current_user.user_id) for e in ordered_expenses],
        balances=balance_items,
        suggested_transfers=transfer_items,
        settlements=settlement_items,
    )


@router.get("", response_model=TripExpensesOverviewResponse)
def get_trip_expenses(
    trip_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Return all shared expenses, member balances, personal budget usage, and settlements."""
    trip, _ = _load_trip_with_expenses(db, trip_id, current_user)
    return _build_overview(trip, current_user)


@router.post(
    "",
    response_model=TripExpensesOverviewResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_trip_expense(
    trip_id: str,
    payload: ExpenseCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Record a shared expense (defaulting to equal split across selected trip members)."""
    trip, _ = _load_trip_with_expenses(db, trip_id, current_user)
    member_ids = {m.user_id for m in trip.members}

    payer_id = payload.paid_by_user_id or current_user.user_id
    if payer_id not in member_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Selected payer does not belong to this trip.",
        )

    orig_currency = (payload.currency or trip.base_currency).upper()
    converted_amount = _convert_to_base_currency(
        payload.amount,
        orig_currency,
        trip.base_currency,
        payload.exchange_rate,
    )

    base_dec = _currency_decimals(trip.base_currency)
    # If a zero-decimal currency receives fractional input, preserve 2-decimal precision
    if base_dec == 0 and converted_amount != converted_amount.to_integral_value():
        base_dec = 2
    total_minor = _to_minor(converted_amount, base_dec)

    if payload.split_mode == "equal":
        participant_ids = (
            list(dict.fromkeys(payload.participant_user_ids))
            if payload.participant_user_ids
            else [m.user_id for m in trip.members]
        )
        if not participant_ids:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Select at least one trip member to split this expense.",
            )
        shares_input: dict[uuid.UUID, Decimal | None] = {
            uid: None for uid in participant_ids
        }
    else:
        if not payload.custom_splits:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Provide custom_splits for exact or percentage split modes.",
            )
        shares_input = {
            item.user_id: item.value for item in payload.custom_splits
        }

    if not set(shares_input.keys()) <= member_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="All split participants must be members of this trip.",
        )

    try:
        allocated_minor = allocate_expense(
            total_minor,
            base_decimal_places=base_dec,
            member_ids=member_ids,
            mode=payload.split_mode,
            shares=shares_input,
        )
    except (ValueError, SplitTotalMismatch) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    expense = Expense(
        trip_id=trip.trip_id,
        paid_by=payer_id,
        created_by=current_user.user_id,
        description=payload.description,
        category=payload.category,
        amount=_from_minor(total_minor, base_dec),
        currency=orig_currency,
        original_amount=Decimal(payload.amount).quantize(Decimal("0.01")),
        split_mode=payload.split_mode,
        expense_date=payload.expense_date or date.today(),
        note=payload.note,
    )
    db.add(expense)
    db.flush()

    for uid, share_minor in allocated_minor.items():
        db.add(
            ExpenseSplit(
                expense_id=expense.expense_id,
                user_id=uid,
                share_amount=_from_minor(share_minor, base_dec),
            )
        )

    trip.version += 1
    db.commit()
    db.expire_all()

    refreshed, _ = _load_trip_with_expenses(db, str(trip.trip_id), current_user)
    return _build_overview(refreshed, current_user)


@router.delete("/{expense_id}", response_model=TripExpensesOverviewResponse)
def delete_trip_expense(
    trip_id: str,
    expense_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Remove a recorded expense (allowed for Trip Leader, payer, or expense creator)."""
    trip, membership = _load_trip_with_expenses(db, trip_id, current_user)
    target = next((e for e in trip.expenses if e.expense_id == expense_id), None)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense not found in this trip.",
        )

    if (
        membership.role != "leader"
        and current_user.user_id not in {target.paid_by, target.created_by}
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the Trip Leader or the member who logged/paid this expense can delete it.",
        )

    db.delete(target)
    trip.version += 1
    db.commit()
    db.expire_all()

    refreshed, _ = _load_trip_with_expenses(db, str(trip.trip_id), current_user)
    return _build_overview(refreshed, current_user)


@router.post(
    "/settlements",
    response_model=TripExpensesOverviewResponse,
    status_code=status.HTTP_201_CREATED,
)
def record_trip_settlement(
    trip_id: str,
    payload: SettlementCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Record a debt settlement payment between two trip members."""
    trip, membership = _load_trip_with_expenses(db, trip_id, current_user)
    member_ids = {m.user_id for m in trip.members}

    if payload.from_user_id == payload.to_user_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Debtor and creditor must be two different members.",
        )
    if payload.from_user_id not in member_ids or payload.to_user_id not in member_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Both payment parties must belong to this trip.",
        )
    if (
        membership.role != "leader"
        and current_user.user_id not in {payload.from_user_id, payload.to_user_id}
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the debtor, creditor, or Trip Leader can record this payment.",
        )

    settlement = ExpenseSettlement(
        trip_id=trip.trip_id,
        from_user_id=payload.from_user_id,
        to_user_id=payload.to_user_id,
        amount=Decimal(payload.amount).quantize(Decimal("0.01")),
        payment_method=payload.payment_method.strip(),
        payment_date=payload.payment_date or date.today(),
        reference=payload.reference.strip() if payload.reference and payload.reference.strip() else None,
        recorded_by=current_user.user_id,
    )
    db.add(settlement)
    trip.version += 1
    db.commit()
    db.expire_all()

    refreshed, _ = _load_trip_with_expenses(db, str(trip.trip_id), current_user)
    return _build_overview(refreshed, current_user)


@router.delete(
    "/settlements/{settlement_id}",
    response_model=TripExpensesOverviewResponse,
)
def undo_trip_settlement(
    trip_id: str,
    settlement_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Undo a previously recorded settlement entry."""
    trip, membership = _load_trip_with_expenses(db, trip_id, current_user)
    target = next(
        (s for s in trip.settlements if s.settlement_id == settlement_id),
        None,
    )
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Settlement record not found.",
        )
    if (
        membership.role != "leader"
        and current_user.user_id
        not in {target.from_user_id, target.to_user_id, target.recorded_by}
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to undo this settlement.",
        )

    db.delete(target)
    trip.version += 1
    db.commit()
    db.expire_all()

    refreshed, _ = _load_trip_with_expenses(db, str(trip.trip_id), current_user)
    return _build_overview(refreshed, current_user)
