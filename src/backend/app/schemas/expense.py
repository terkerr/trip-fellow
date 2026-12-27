import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class ExpenseSplitItemInput(BaseModel):
    """Optional custom share value for exact or percentage split modes."""

    user_id: uuid.UUID
    value: Decimal | None = Field(default=None, ge=0)


def _ensure_unique_custom_splits(
    items: list[ExpenseSplitItemInput],
) -> list[ExpenseSplitItemInput]:
    seen: set[uuid.UUID] = set()
    for item in items:
        if item.user_id in seen:
            raise ValueError("Duplicate participant in custom_splits is not allowed.")
        seen.add(item.user_id)
    return items


class ExpenseCreateRequest(BaseModel):
    """Payload to record a shared expense and split it among selected trip members."""

    description: str = Field(..., min_length=1, max_length=255)
    amount: Decimal = Field(..., gt=0)
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    exchange_rate: Decimal | None = Field(default=None, gt=0)
    category: str = Field(default="Food & drinks", min_length=1, max_length=100)
    paid_by_user_id: uuid.UUID | None = None
    participant_user_ids: list[uuid.UUID] = Field(default_factory=list)
    split_mode: Literal["equal", "exact", "percentage"] = "equal"
    custom_splits: list[ExpenseSplitItemInput] = Field(default_factory=list)
    expense_date: date | None = None
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("description", "category")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().upper()
        if not cleaned:
            raise ValueError("Currency cannot be empty.")
        return cleaned

    @field_validator("note")
    @classmethod
    def strip_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("custom_splits")
    @classmethod
    def check_unique_custom_splits(
        cls, value: list[ExpenseSplitItemInput]
    ) -> list[ExpenseSplitItemInput]:
        return _ensure_unique_custom_splits(value)


class ExpenseUpdateRequest(BaseModel):
    """Partial update payload for an existing shared trip expense."""

    description: str | None = Field(default=None, min_length=1, max_length=255)
    amount: Decimal | None = Field(default=None, gt=0)
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    exchange_rate: Decimal | None = Field(default=None, gt=0)
    category: str | None = Field(default=None, min_length=1, max_length=100)
    paid_by_user_id: uuid.UUID | None = None
    participant_user_ids: list[uuid.UUID] | None = None
    split_mode: Literal["equal", "exact", "percentage"] | None = None
    custom_splits: list[ExpenseSplitItemInput] | None = None
    expense_date: date | None = None
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("description", "category")
    @classmethod
    def strip_optional_non_empty(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().upper()
        if not cleaned:
            raise ValueError("Currency cannot be empty.")
        return cleaned

    @field_validator("note")
    @classmethod
    def strip_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("custom_splits")
    @classmethod
    def check_unique_custom_splits(
        cls, value: list[ExpenseSplitItemInput] | None
    ) -> list[ExpenseSplitItemInput] | None:
        if value is None:
            return None
        return _ensure_unique_custom_splits(value)


class ExpenseSplitResponse(BaseModel):
    """Individual member's share of a recorded expense."""

    user_id: uuid.UUID
    full_name: str
    email: str
    share_amount: Decimal


class ExpenseResponse(BaseModel):
    """Recorded shared expense with participant splits."""

    expense_id: uuid.UUID
    trip_id: uuid.UUID
    description: str
    category: str
    amount: Decimal
    currency: str
    original_amount: Decimal
    split_mode: str
    expense_date: date
    note: str | None = None
    paid_by_user_id: uuid.UUID
    paid_by_name: str
    created_by_user_id: uuid.UUID
    created_at: datetime
    my_share: Decimal
    splits: list[ExpenseSplitResponse]


class MemberExpenseBalanceResponse(BaseModel):
    """Per-member paid, share, and net balance summary in the trip's base currency."""

    user_id: uuid.UUID
    full_name: str
    email: str
    paid: Decimal
    share: Decimal
    repayments_net: Decimal
    net: Decimal


class SuggestedTransferResponse(BaseModel):
    """Optimal minimum-count repayment suggestion."""

    from_user_id: uuid.UUID
    from_name: str
    to_user_id: uuid.UUID
    to_name: str
    amount: Decimal


class SettlementCreateRequest(BaseModel):
    """Record a debt settlement transfer between two trip members."""

    from_user_id: uuid.UUID
    to_user_id: uuid.UUID
    amount: Decimal = Field(..., gt=0)
    payment_method: str = Field(default="Bank Transfer", min_length=1, max_length=64)
    payment_date: date | None = None
    reference: str | None = Field(default=None, max_length=255)

    @field_validator("payment_method")
    @classmethod
    def strip_payment_method(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Payment method cannot be empty.")
        return cleaned

    @field_validator("reference")
    @classmethod
    def strip_reference(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class SettlementResponse(BaseModel):
    """Recorded settlement repayment entry."""

    settlement_id: uuid.UUID
    trip_id: uuid.UUID
    from_user_id: uuid.UUID
    from_name: str
    to_user_id: uuid.UUID
    to_name: str
    amount: Decimal
    payment_method: str
    payment_date: date
    reference: str | None = None
    recorded_by_user_id: uuid.UUID
    recorded_by_name: str
    created_at: datetime


class TripExpensesOverviewResponse(BaseModel):
    """Full shared expense ledger, personal budget usage, and settlement overview."""

    trip_id: uuid.UUID
    trip_code: str
    base_currency: str
    total_budget: Decimal
    total_spent: Decimal
    my_spent: Decimal
    member_count: int
    expenses: list[ExpenseResponse]
    balances: list[MemberExpenseBalanceResponse]
    suggested_transfers: list[SuggestedTransferResponse]
    settlements: list[SettlementResponse]
