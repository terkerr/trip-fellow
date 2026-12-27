import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.api.v1.trips import MANAGERS, get_trip_and_membership
from app.core.database import get_db
from app.expenses.money import (
    ExchangeRateUnavailable,
    SplitTotalMismatch,
    allocate_expense,
    convert_expense,
    currency_decimal_places,
    quantize_amount,
    resolve_exchange_rate,
    to_exact_minor,
)
from app.expenses.settlements import (
    ExpenseAllocation,
    MemberBalance,
    SettlementConfirmation,
    Transfer,
    _authorize_settlement,
    calculate_balances,
    optimal_transfers,
)
from app.models.expense import Expense, ExpenseSettlement, ExpenseSplit
from app.models.trip import Trip, TripMember
from app.models.user import User
from app.schemas.expense import (
    ExpenseCreateRequest,
    ExpenseResponse,
    ExpenseSplitResponse,
    ExpenseUpdateRequest,
    MemberExpenseBalanceResponse,
    SettlementCreateRequest,
    SettlementResponse,
    SuggestedTransferResponse,
    TripExpensesOverviewResponse,
)
from app.services.notifications.dispatcher import (
    build_session_factory,
    dispatch_trip_event,
    is_category_enabled,
)
from app.services.notifications.types import (
    NotificationCategory,
    NotificationEvent,
    NotificationEventType,
)

router = APIRouter(prefix="/trips/{trip_id}/expenses", tags=["Expenses"])

def _currency_decimals(currency: str) -> int:
    return currency_decimal_places(currency)


def format_money(amount: Decimal, currency: str) -> str:
    """Format a monetary value concisely using currency precision."""
    code = currency.upper()
    dec = _currency_decimals(code)
    quant = Decimal(amount)
    if dec == 0:
        return f"{quant:,.0f} {code}"
    return f"{quant:,.2f} {code}"


def summarize_transfers(
    transfers: list[SuggestedTransferResponse],
    currency: str,
    *,
    limit: int = 10,
) -> str:
    """Format suggested settlement transfers as a multi-line Discord summary."""
    if not transfers:
        return "All balances are settled!"
    lines = [
        f"• {tr.from_name} → {tr.to_name}: {format_money(tr.amount, currency)}"
        for tr in transfers[:limit]
    ]
    overflow = len(transfers) - limit
    if overflow > 0:
        lines.append(f"• ... and {overflow} more")
    return "\n".join(lines)


def _remaining_transfers_sentence(
    transfers: list[SuggestedTransferResponse],
    currency: str,
    *,
    limit: int = 3,
) -> str:
    if not transfers:
        return "All balances are settled!"
    count = len(transfers)
    noun = "transfer" if count == 1 else "transfers"
    inline_items = [
        f"{tr.from_name} → {tr.to_name}: {format_money(tr.amount, currency)}"
        for tr in transfers[:limit]
    ]
    suffix = f" (+{count - limit} more)" if count > limit else ""
    return f"{count} remaining unsettled {noun}: {'; '.join(inline_items)}{suffix}."


def _to_minor(amount: Decimal, decimal_places: int) -> int:
    scale = Decimal(10) ** decimal_places
    return int((Decimal(amount) * scale).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _from_minor(minor: int, decimal_places: int) -> Decimal:
    scale = Decimal(10) ** decimal_places
    return (Decimal(minor) / scale).quantize(Decimal("0.01"))


def _convert_expense_amount(
    original_amount: Decimal,
    original_currency: str,
    base_currency: str,
    explicit_rate: Decimal | None,
) -> tuple[Decimal, Decimal, int, int]:
    """Validate and convert an expense amount into the trip's base currency.

    Returns (stored_base_amount, stored_original_amount, converted_minor, base_decimal_places).
    """
    orig_code = original_currency.strip().upper()
    base_code = base_currency.strip().upper()
    orig_dec = _currency_decimals(orig_code)
    base_dec = _currency_decimals(base_code)
    same_currency = orig_code == base_code

    try:
        rate = resolve_exchange_rate(orig_code, base_code, explicit_rate)
        conversion = convert_expense(
            Decimal(original_amount),
            same_currency=same_currency,
            original_decimal_places=orig_dec,
            base_decimal_places=base_dec,
            exchange_rate=rate,
        )
    except (ExchangeRateUnavailable, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    stored_amount = _from_minor(conversion.converted_minor, base_dec)
    stored_orig_amount = quantize_amount(conversion.original_amount, orig_dec).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return stored_amount, stored_orig_amount, conversion.converted_minor, base_dec


def _load_trip_with_expenses(
    db: Session,
    trip_ref: str,
    current_user: User,
    *,
    lock: bool = False,
) -> tuple[Trip, TripMember]:
    """Serialize expense writes with role changes and member removals."""
    trip, membership = get_trip_and_membership(db, trip_ref, current_user, lock=lock)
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


def _compute_trip_ledger(
    trip: Trip,
    current_user_id: uuid.UUID,
) -> tuple[
    dict[uuid.UUID, tuple[str, str]],
    list[Expense],
    Decimal,
    Decimal,
    list[SettlementResponse],
    dict[uuid.UUID, MemberBalance],
]:
    """Compute cent-precision ledger balances and user directory (including former members)."""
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
            if sp.user_id == current_user_id:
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
    return (
        users_by_id,
        ordered_expenses,
        total_spent,
        my_spent,
        settlement_items,
        raw_balances,
    )


def _build_overview(trip: Trip, current_user: User) -> TripExpensesOverviewResponse:
    ledger_decimals = 2
    (
        users_by_id,
        ordered_expenses,
        total_spent,
        my_spent,
        settlement_items,
        raw_balances,
    ) = _compute_trip_ledger(trip, current_user.user_id)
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
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Record a shared expense (defaulting to equal split across selected trip members)."""
    trip, _ = _load_trip_with_expenses(db, trip_id, current_user, lock=True)
    member_ids = {m.user_id for m in trip.members}
    member_names = {
        m.user_id: (m.user.full_name if m.user else "Traveler")
        for m in trip.members
    }

    payer_id = payload.paid_by_user_id or current_user.user_id
    if payer_id not in member_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Selected payer does not belong to this trip.",
        )

    orig_currency = (payload.currency or trip.base_currency).upper()
    stored_amount, stored_orig_amount, total_minor, base_dec = _convert_expense_amount(
        payload.amount,
        orig_currency,
        trip.base_currency,
        payload.exchange_rate,
    )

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

    expense_date_val = payload.expense_date or date.today()

    expense = Expense(
        trip_id=trip.trip_id,
        paid_by=payer_id,
        created_by=current_user.user_id,
        description=payload.description,
        category=payload.category,
        amount=stored_amount,
        currency=orig_currency,
        original_amount=stored_orig_amount,
        split_mode=payload.split_mode,
        expense_date=expense_date_val,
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

    trip_uuid = trip.trip_id
    trip_title = trip.title
    base_currency = trip.base_currency
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.EXPENSES)
    member_user_ids = [m.user_id for m in trip.members]
    payer_name = member_names.get(payer_id, "Traveler")
    participant_count = len(allocated_minor)
    expense_id_str = str(expense.expense_id)

    trip.version += 1
    db.commit()
    db.expire_all()

    amount_text = format_money(stored_amount, base_currency)
    conversion_suffix = (
        f" (converted from {format_money(stored_orig_amount, orig_currency)})"
        if orig_currency != base_currency.upper()
        else ""
    )
    participant_noun = "member" if participant_count == 1 else "members"
    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip_uuid,
            trip_title=trip_title,
            category=NotificationCategory.EXPENSES,
            event_type=NotificationEventType.EXPENSE_CREATED,
            title="New Expense Added",
            message=(
                f"{current_user.full_name} logged \"{payload.description}\" "
                f"({amount_text}{conversion_suffix}, paid by {payer_name}, "
                f"split among {participant_count} {participant_noun})."
            ),
            actor_id=current_user.user_id,
            metadata={
                "expense_id": expense_id_str,
                "discord_fields": [
                    {"name": "Amount", "value": f"{amount_text}{conversion_suffix}", "inline": True},
                    {"name": "Paid By", "value": payer_name, "inline": True},
                    {
                        "name": "Split",
                        "value": f"{participant_count} {participant_noun} ({payload.split_mode})",
                        "inline": True,
                    },
                    {"name": "Category", "value": payload.category, "inline": True},
                    {"name": "Date", "value": str(expense_date_val), "inline": True},
                ],
            },
        ),
        webhook_url=webhook_url,
        category_enabled=category_enabled,
        member_user_ids=member_user_ids,
        session_factory=build_session_factory(db),
    )

    refreshed, _ = _load_trip_with_expenses(db, str(trip_uuid), current_user)
    return _build_overview(refreshed, current_user)


@router.patch("/{expense_id}", response_model=TripExpensesOverviewResponse)
def update_trip_expense(
    trip_id: str,
    expense_id: uuid.UUID,
    payload: ExpenseUpdateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Update a recorded expense (allowed for managers, the payer, or the creator)."""
    trip, membership = _load_trip_with_expenses(db, trip_id, current_user, lock=True)
    target = next((e for e in trip.expenses if e.expense_id == expense_id), None)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense not found in this trip.",
        )

    if (
        membership.role not in MANAGERS
        and current_user.user_id not in {target.paid_by, target.created_by}
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a Leader, Co-leader or the member who logged/paid this expense can edit it.",
        )

    fields = payload.model_fields_set
    member_ids = {m.user_id for m in trip.members}
    member_names = {
        m.user_id: (m.user.full_name if m.user else "Traveler")
        for m in trip.members
    }
    if target.payer:
        member_names.setdefault(target.paid_by, target.payer.full_name)

    existing_split_map = {sp.user_id: Decimal(sp.share_amount) for sp in target.splits}
    existing_participant_ids = list(existing_split_map.keys())

    if "paid_by_user_id" in fields and payload.paid_by_user_id is not None:
        if (
            payload.paid_by_user_id != target.paid_by
            and payload.paid_by_user_id not in member_ids
        ):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Selected payer does not belong to this trip.",
            )
        new_payer_id = payload.paid_by_user_id
    else:
        new_payer_id = target.paid_by

    new_description = (
        payload.description
        if ("description" in fields and payload.description is not None)
        else target.description
    )
    new_category = (
        payload.category
        if ("category" in fields and payload.category is not None)
        else target.category
    )
    new_expense_date = (
        payload.expense_date
        if ("expense_date" in fields and payload.expense_date is not None)
        else target.expense_date
    )
    new_note = payload.note if "note" in fields else target.note
    new_currency = (
        payload.currency.upper()
        if ("currency" in fields and payload.currency is not None)
        else target.currency.upper()
    )
    new_split_mode = (
        payload.split_mode
        if ("split_mode" in fields and payload.split_mode is not None)
        else target.split_mode
    )

    orig_amount_input = (
        payload.amount
        if ("amount" in fields and payload.amount is not None)
        else Decimal(target.original_amount)
    )
    base_dec = _currency_decimals(trip.base_currency)
    same_financial_inputs = (
        new_currency == target.currency.upper()
        and orig_amount_input == Decimal(target.original_amount)
        and payload.exchange_rate is None
    )
    if same_financial_inputs:
        stored_amount = Decimal(target.amount)
        stored_orig_amount = Decimal(target.original_amount)
        total_minor = _to_minor(stored_amount, base_dec)
    else:
        stored_amount, stored_orig_amount, total_minor, base_dec = (
            _convert_expense_amount(
                orig_amount_input,
                new_currency,
                trip.base_currency,
                payload.exchange_rate,
            )
        )

    needs_reallocate = bool(
        fields
        & {
            "amount",
            "currency",
            "exchange_rate",
            "split_mode",
            "participant_user_ids",
            "custom_splits",
        }
    )
    if needs_reallocate:
        allowed_participants = member_ids | set(existing_participant_ids)
        if new_split_mode == "equal":
            if (
                "participant_user_ids" in fields
                and payload.participant_user_ids is not None
            ):
                participant_ids = list(dict.fromkeys(payload.participant_user_ids))
                if not participant_ids:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="Select at least one trip member to split this expense.",
                    )
            else:
                participant_ids = existing_participant_ids or [
                    m.user_id for m in trip.members
                ]
            newly_added = set(participant_ids) - set(existing_participant_ids)
            if not newly_added <= member_ids:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="All split participants must be members of this trip.",
                )
            shares_input: dict[uuid.UUID, Decimal | None] = {
                uid: None for uid in participant_ids
            }
        else:
            if "custom_splits" in fields and payload.custom_splits is not None:
                if not payload.custom_splits:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="Provide custom_splits for exact or percentage split modes.",
                    )
                shares_input = {
                    item.user_id: item.value for item in payload.custom_splits
                }
            elif (
                new_split_mode == "exact"
                and target.split_mode == "exact"
                and stored_amount == Decimal(target.amount)
            ):
                shares_input = dict(existing_split_map)
            else:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Provide custom_splits when updating amount or switching to exact/percentage split mode.",
                )
            newly_added = set(shares_input.keys()) - set(existing_participant_ids)
            if not newly_added <= member_ids:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="All split participants must be members of this trip.",
                )

        try:
            allocated_minor = allocate_expense(
                total_minor,
                base_decimal_places=base_dec,
                member_ids=allowed_participants,
                mode=new_split_mode,
                shares=shares_input,
            )
        except (ValueError, SplitTotalMismatch) as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc

        new_split_map = {
            uid: _from_minor(share_minor, base_dec)
            for uid, share_minor in allocated_minor.items()
        }
    else:
        new_split_map = dict(existing_split_map)

    changed_fields: list[str] = []
    if new_description != target.description:
        changed_fields.append("description")
    if new_category != target.category:
        changed_fields.append("category")
    if new_payer_id != target.paid_by:
        changed_fields.append("payer")
    if new_expense_date != target.expense_date:
        changed_fields.append("date")
    if new_note != target.note:
        changed_fields.append("note")
    if (
        stored_amount != Decimal(target.amount)
        or new_currency != target.currency.upper()
        or stored_orig_amount != Decimal(target.original_amount)
    ):
        changed_fields.append("amount")
    if new_split_mode != target.split_mode or new_split_map != existing_split_map:
        changed_fields.append("splits")

    if not changed_fields:
        return _build_overview(trip, current_user)

    target.description = new_description
    target.category = new_category
    target.paid_by = new_payer_id
    target.amount = stored_amount
    target.currency = new_currency
    target.original_amount = stored_orig_amount
    target.split_mode = new_split_mode
    target.expense_date = new_expense_date
    target.note = new_note

    if new_split_map != existing_split_map:
        target.splits.clear()
        db.flush()
        for uid, share_amount in new_split_map.items():
            db.add(
                ExpenseSplit(
                    expense_id=target.expense_id,
                    user_id=uid,
                    share_amount=share_amount,
                )
            )

    trip_uuid = trip.trip_id
    trip_title = trip.title
    base_currency = trip.base_currency
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.EXPENSES)
    member_user_ids = [m.user_id for m in trip.members]
    payer_name = member_names.get(new_payer_id, "Traveler")
    participant_count = len(new_split_map)
    expense_id_str = str(target.expense_id)

    trip.version += 1
    db.commit()
    db.expire_all()

    amount_text = format_money(stored_amount, base_currency)
    conversion_suffix = (
        f" (converted from {format_money(stored_orig_amount, new_currency)})"
        if new_currency != base_currency.upper()
        else ""
    )
    participant_noun = "member" if participant_count == 1 else "members"
    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip_uuid,
            trip_title=trip_title,
            category=NotificationCategory.EXPENSES,
            event_type=NotificationEventType.EXPENSE_UPDATED,
            title="Expense Updated",
            message=(
                f"{current_user.full_name} updated \"{new_description}\" "
                f"({amount_text}{conversion_suffix}, paid by {payer_name}, "
                f"split among {participant_count} {participant_noun})."
            ),
            actor_id=current_user.user_id,
            metadata={
                "expense_id": expense_id_str,
                "changed_fields": changed_fields,
                "discord_fields": [
                    {
                        "name": "Amount",
                        "value": f"{amount_text}{conversion_suffix}",
                        "inline": True,
                    },
                    {"name": "Paid By", "value": payer_name, "inline": True},
                    {
                        "name": "Split",
                        "value": f"{participant_count} {participant_noun} ({new_split_mode})",
                        "inline": True,
                    },
                    {"name": "Category", "value": new_category, "inline": True},
                    {"name": "Date", "value": str(new_expense_date), "inline": True},
                    {
                        "name": "Updated Fields",
                        "value": ", ".join(changed_fields),
                        "inline": True,
                    },
                ],
            },
        ),
        webhook_url=webhook_url,
        category_enabled=category_enabled,
        member_user_ids=member_user_ids,
        session_factory=build_session_factory(db),
    )

    refreshed, _ = _load_trip_with_expenses(db, str(trip_uuid), current_user)
    return _build_overview(refreshed, current_user)


@router.delete("/{expense_id}", response_model=TripExpensesOverviewResponse)
def delete_trip_expense(
    trip_id: str,
    expense_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Remove a recorded expense (allowed for managers, the payer or the expense creator)."""
    trip, membership = _load_trip_with_expenses(db, trip_id, current_user, lock=True)
    target = next((e for e in trip.expenses if e.expense_id == expense_id), None)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense not found in this trip.",
        )

    if (
        membership.role not in MANAGERS
        and current_user.user_id not in {target.paid_by, target.created_by}
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a Leader, Co-leader or the member who logged/paid this expense can delete it.",
        )

    trip_uuid = trip.trip_id
    trip_title = trip.title
    base_currency = trip.base_currency
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.EXPENSES)
    member_user_ids = [m.user_id for m in trip.members]
    description = target.description
    amount_val = Decimal(target.amount)
    payer_name = target.payer.full_name if target.payer else "Traveler"

    db.delete(target)
    trip.version += 1
    db.commit()
    db.expire_all()

    amount_text = format_money(amount_val, base_currency)
    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip_uuid,
            trip_title=trip_title,
            category=NotificationCategory.EXPENSES,
            event_type=NotificationEventType.EXPENSE_DELETED,
            title="Expense Deleted",
            message=(
                f"{current_user.full_name} deleted expense \"{description}\" "
                f"({amount_text}, originally paid by {payer_name})."
            ),
            actor_id=current_user.user_id,
            metadata={
                "discord_fields": [
                    {"name": "Amount", "value": amount_text, "inline": True},
                    {"name": "Paid By", "value": payer_name, "inline": True},
                    {
                        "name": "Deleted By",
                        "value": current_user.full_name,
                        "inline": True,
                    },
                ]
            },
        ),
        webhook_url=webhook_url,
        category_enabled=category_enabled,
        member_user_ids=member_user_ids,
        session_factory=build_session_factory(db),
    )

    refreshed, _ = _load_trip_with_expenses(db, str(trip_uuid), current_user)
    return _build_overview(refreshed, current_user)


@router.post(
    "/settlements",
    response_model=TripExpensesOverviewResponse,
    status_code=status.HTTP_201_CREATED,
)
def record_trip_settlement(
    trip_id: str,
    payload: SettlementCreateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Record a debt settlement payment between two trip members."""
    trip, _membership = _load_trip_with_expenses(db, trip_id, current_user, lock=True)
    member_roles = {m.user_id: m.role for m in trip.members}
    users_by_id, _, _, _, _, raw_balances = _compute_trip_ledger(
        trip, current_user.user_id
    )
    ledger_member_ids = set(raw_balances.keys())

    if payload.from_user_id == payload.to_user_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Debtor and creditor must be two different members.",
        )
    if (
        payload.from_user_id not in ledger_member_ids
        or payload.to_user_id not in ledger_member_ids
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Both payment parties must belong to this trip.",
        )

    base_dec = _currency_decimals(trip.base_currency)
    try:
        amount_base_minor = to_exact_minor(Decimal(payload.amount), base_dec)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    if amount_base_minor <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Settlement amount must be greater than zero.",
        )

    payment_amount = _from_minor(amount_base_minor, base_dec)
    amount_ledger_minor = _to_minor(payment_amount, 2)

    try:
        _authorize_settlement(
            Transfer(
                debtor_id=payload.from_user_id,
                creditor_id=payload.to_user_id,
                amount_minor=amount_ledger_minor,
            ),
            current_user.user_id,
            member_roles,
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc

    debtor_net = raw_balances[payload.from_user_id].net_minor
    creditor_net = raw_balances[payload.to_user_id].net_minor
    if debtor_net >= 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Selected payer has no outstanding debt to settle.",
        )
    if creditor_net <= 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Selected recipient is not currently owed money.",
        )
    max_settle_minor = min(-debtor_net, creditor_net)
    if amount_ledger_minor > max_settle_minor:
        max_amt = _from_minor(max_settle_minor, 2)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Settlement amount exceeds the outstanding balance "
                f"({format_money(max_amt, trip.base_currency)})."
            ),
        )

    payment_method = payload.payment_method.strip()
    payment_date = payload.payment_date or date.today()
    reference = payload.reference

    trip_uuid = trip.trip_id
    trip_title = trip.title
    base_currency = trip.base_currency
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.EXPENSES)
    member_user_ids = [m.user_id for m in trip.members]
    debtor_name = users_by_id.get(payload.from_user_id, ("Traveler", ""))[0]
    creditor_name = users_by_id.get(payload.to_user_id, ("Traveler", ""))[0]

    settlement = ExpenseSettlement(
        trip_id=trip_uuid,
        from_user_id=payload.from_user_id,
        to_user_id=payload.to_user_id,
        amount=payment_amount,
        payment_method=payment_method,
        payment_date=payment_date,
        reference=reference,
        recorded_by=current_user.user_id,
    )
    db.add(settlement)
    db.flush()
    settlement_id_str = str(settlement.settlement_id)
    trip.version += 1
    db.commit()
    db.expire_all()

    refreshed, _ = _load_trip_with_expenses(db, str(trip_uuid), current_user)
    overview = _build_overview(refreshed, current_user)

    amount_text = format_money(payment_amount, base_currency)
    remaining_line = _remaining_transfers_sentence(
        overview.suggested_transfers, base_currency
    )
    discord_fields: list[dict[str, object]] = [
        {
            "name": "Payment",
            "value": f"{debtor_name} → {creditor_name}: {amount_text}",
            "inline": False,
        },
        {"name": "Method", "value": payment_method, "inline": True},
        {"name": "Date", "value": str(payment_date), "inline": True},
    ]
    if reference:
        discord_fields.append(
            {"name": "Reference", "value": reference, "inline": True}
        )
    discord_fields.append(
        {
            "name": "Remaining Balances",
            "value": summarize_transfers(overview.suggested_transfers, base_currency),
            "inline": False,
        }
    )

    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip_uuid,
            trip_title=trip_title,
            category=NotificationCategory.EXPENSES,
            event_type=NotificationEventType.SETTLEMENT_RECORDED,
            title="Payment Recorded",
            message=(
                f"{debtor_name} paid {creditor_name} {amount_text} "
                f"via {payment_method}. {remaining_line}"
            ),
            actor_id=current_user.user_id,
            metadata={
                "settlement_id": settlement_id_str,
                "all_settled": len(overview.suggested_transfers) == 0,
                "unsettled_count": len(overview.suggested_transfers),
                "discord_fields": discord_fields,
            },
        ),
        webhook_url=webhook_url,
        category_enabled=category_enabled,
        member_user_ids=member_user_ids,
        session_factory=build_session_factory(db),
    )
    return overview


@router.delete(
    "/settlements/{settlement_id}",
    response_model=TripExpensesOverviewResponse,
)
def undo_trip_settlement(
    trip_id: str,
    settlement_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TripExpensesOverviewResponse:
    """Undo a previously recorded settlement entry."""
    trip, _membership = _load_trip_with_expenses(db, trip_id, current_user, lock=True)
    member_roles = {m.user_id: m.role for m in trip.members}
    member_names = {
        m.user_id: (m.user.full_name if m.user else "Traveler")
        for m in trip.members
    }
    target = next(
        (s for s in trip.settlements if s.settlement_id == settlement_id),
        None,
    )
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Settlement record not found.",
        )
    try:
        _authorize_settlement(
            Transfer(
                debtor_id=target.from_user_id,
                creditor_id=target.to_user_id,
                amount_minor=_to_minor(Decimal(target.amount), 2),
            ),
            current_user.user_id,
            member_roles,
            recorded_by=target.recorded_by,
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc

    trip_uuid = trip.trip_id
    trip_title = trip.title
    base_currency = trip.base_currency
    webhook_url = trip.discord_webhook_url
    category_enabled = is_category_enabled(trip, NotificationCategory.EXPENSES)
    member_user_ids = [m.user_id for m in trip.members]
    payment_amount = Decimal(target.amount)
    debtor_name = (
        target.debtor.full_name
        if target.debtor
        else member_names.get(target.from_user_id, "Traveler")
    )
    creditor_name = (
        target.creditor.full_name
        if target.creditor
        else member_names.get(target.to_user_id, "Traveler")
    )

    db.delete(target)
    trip.version += 1
    db.commit()
    db.expire_all()

    refreshed, _ = _load_trip_with_expenses(db, str(trip_uuid), current_user)
    overview = _build_overview(refreshed, current_user)

    amount_text = format_money(payment_amount, base_currency)
    remaining_line = _remaining_transfers_sentence(
        overview.suggested_transfers, base_currency
    )
    background_tasks.add_task(
        dispatch_trip_event,
        NotificationEvent(
            trip_id=trip_uuid,
            trip_title=trip_title,
            category=NotificationCategory.EXPENSES,
            event_type=NotificationEventType.SETTLEMENT_REVERSED,
            title="Payment Reversed",
            message=(
                f"{current_user.full_name} reversed the payment of {amount_text} "
                f"from {debtor_name} to {creditor_name}. {remaining_line}"
            ),
            actor_id=current_user.user_id,
            metadata={
                "all_settled": len(overview.suggested_transfers) == 0,
                "unsettled_count": len(overview.suggested_transfers),
                "discord_fields": [
                    {
                        "name": "Reversed Payment",
                        "value": f"{debtor_name} → {creditor_name}: {amount_text}",
                        "inline": False,
                    },
                    {
                        "name": "Reversed By",
                        "value": current_user.full_name,
                        "inline": True,
                    },
                    {
                        "name": "Remaining Balances",
                        "value": summarize_transfers(
                            overview.suggested_transfers, base_currency
                        ),
                        "inline": False,
                    },
                ],
            },
        ),
        webhook_url=webhook_url,
        category_enabled=category_enabled,
        member_user_ids=member_user_ids,
        session_factory=build_session_factory(db),
    )
    return overview
