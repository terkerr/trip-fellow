"""Fixed-point conversion and split allocation for shared expenses."""

from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP, localcontext
from fractions import Fraction
from typing import Literal
from uuid import UUID

SplitMode = Literal["equal", "exact", "percentage"]

ZERO_DECIMAL_CURRENCIES: frozenset[str] = frozenset({"VND", "JPY", "KRW"})

# Fallback conversion rates relative to USD for convenience when logging multi-currency items
USD_RATES: dict[str, Decimal] = {
    "USD": Decimal("1"),
    "VND": Decimal("0.000040"),
    "EUR": Decimal("1.08"),
    "GBP": Decimal("1.27"),
    "JPY": Decimal("0.00659"),
    "KRW": Decimal("0.00073"),
    "SGD": Decimal("0.74"),
    "THB": Decimal("0.029"),
    "AUD": Decimal("0.65"),
}


class ExchangeRateUnavailable(ValueError):
    """Automatic conversion has no usable rate."""


class SplitTotalMismatch(ValueError):
    """The signed difference between the required and allocated totals."""

    def __init__(self, remaining: Decimal, unit: str) -> None:
        self.remaining = remaining
        self.unit = unit
        super().__init__(f"Remaining allocation: {remaining:f} {unit}.")


def currency_decimal_places(currency: str) -> int:
    """Return the minor-unit precision for a currency code (0 for VND/JPY/KRW, else 2)."""
    return 0 if currency.strip().upper() in ZERO_DECIMAL_CURRENCIES else 2


def quantize_amount(amount: Decimal, decimal_places: int) -> Decimal:
    """Round an amount half-up to the requested decimal places."""
    quant = Decimal("1") if decimal_places == 0 else Decimal(f"1e-{decimal_places}")
    return Decimal(amount).quantize(quant, rounding=ROUND_HALF_UP)


def resolve_exchange_rate(
    original_currency: str,
    base_currency: str,
    explicit_rate: Decimal | None = None,
) -> Decimal:
    """Resolve an exchange rate from original_currency to base_currency."""
    orig_code = original_currency.strip().upper()
    base_code = base_currency.strip().upper()
    if orig_code == base_code:
        return Decimal("1")
    if explicit_rate is not None:
        if not explicit_rate.is_finite() or explicit_rate <= 0:
            raise ExchangeRateUnavailable("Exchange rate must be a positive finite number.")
        return explicit_rate
    if orig_code in USD_RATES and base_code in USD_RATES:
        return USD_RATES[orig_code] / USD_RATES[base_code]
    raise ExchangeRateUnavailable(
        f"Exchange rate required to convert {orig_code} to {base_code}."
    )


def to_exact_minor(amount: Decimal, decimal_places: int) -> int:
    """Convert an exact non-negative Decimal into integer minor units at the given scale."""
    return _minor_units(amount, decimal_places)


@dataclass(frozen=True)
class ExpenseConversion:
    """The stored quote and rounded trip-currency value of an expense."""

    original_amount: Decimal
    exchange_rate: Decimal
    converted_minor: int


def _minor_units(amount: Decimal, decimal_places: int) -> int:
    """Require a non-negative finite value exactly representable at this scale."""
    if not amount.is_finite() or amount < 0:
        raise ValueError("Amounts and shares must be finite and non-negative.")
    minor = Fraction(amount) * 10**decimal_places
    if minor.denominator != 1:
        raise ValueError(f"Amount exceeds currency precision of {decimal_places} decimal places.")
    return minor.numerator


def convert_expense(
    amount: Decimal,
    *,
    same_currency: bool,
    original_decimal_places: int,
    base_decimal_places: int,
    exchange_rate: Decimal | None = None,
) -> ExpenseConversion:
    """Apply a server-supplied rate and round the positive result half up once."""
    if original_decimal_places < 0 or base_decimal_places < 0:
        raise ValueError("Currency precision cannot be negative.")
    if _minor_units(amount, original_decimal_places) == 0:
        raise ValueError("Expense amount must be greater than zero.")

    rate = Decimal(1) if same_currency else exchange_rate
    if rate is None or not rate.is_finite() or rate <= 0:
        raise ExchangeRateUnavailable("Automatic currency conversion is unavailable.")

    converted = Fraction(amount) * Fraction(rate) * 10**base_decimal_places
    whole, remainder = divmod(converted.numerator, converted.denominator)
    converted_minor = whole + (2 * remainder >= converted.denominator)
    if converted_minor == 0:
        raise ValueError("Expense rounds to zero in the trip currency.")

    return ExpenseConversion(amount, rate, converted_minor)


def allocate_expense(
    total_minor: int,
    *,
    base_decimal_places: int,
    member_ids: set[UUID],
    mode: SplitMode,
    shares: Mapping[UUID, Decimal | None],
) -> dict[UUID, int]:
    """Allocate the converted total across selected trip members in minor units."""
    if total_minor <= 0 or base_decimal_places < 0:
        raise ValueError("The converted total must be positive and use a valid currency scale.")
    if not shares:
        raise ValueError("Select at least one participant to split this expense.")
    if not shares.keys() <= member_ids:
        raise ValueError("All split participants must belong to the trip.")
    if mode not in ("equal", "exact", "percentage"):
        raise ValueError("Unknown split mode.")

    if mode == "equal":
        if any(value is not None for value in shares.values()):
            raise ValueError("Equal splits do not accept individual share amounts.")
        weights = dict.fromkeys(shares, Fraction(1, len(shares)))
        return _allocate_by_weight(total_minor, weights)

    amounts: dict[UUID, Decimal] = {}
    for member_id, value in shares.items():
        if value is None or not value.is_finite() or value < 0:
            raise ValueError("All selected participants must have a finite, non-negative share.")
        amounts[member_id] = value

    if mode == "exact":
        allocations = {
            member_id: _minor_units(value, base_decimal_places)
            for member_id, value in amounts.items()
        }
        remaining = total_minor - sum(allocations.values())
        if remaining:
            # Construct from a decimal string to keep the discrepancy exact.
            difference = Decimal(f"{remaining}e-{base_decimal_places}")
            raise SplitTotalMismatch(difference, "in trip currency")
        return allocations

    percentages = {member_id: Fraction(value) for member_id, value in amounts.items()}
    remaining_percent = 100 - sum(percentages.values())
    if remaining_percent:
        # The rational value came from finite decimals, so its expansion terminates.
        with localcontext() as context:
            context.prec = (
                len(str(abs(remaining_percent.numerator)))
                + remaining_percent.denominator.bit_length()
            )
            difference = Decimal(remaining_percent.numerator) / remaining_percent.denominator
        raise SplitTotalMismatch(difference, "percentage points")
    return _allocate_by_weight(
        total_minor, {member_id: percent / 100 for member_id, percent in percentages.items()}
    )


def _allocate_by_weight(total_minor: int, weights: Mapping[UUID, Fraction]) -> dict[UUID, int]:
    """Distribute remaining units by largest fractional share, breaking ties by UUID."""
    quotas = {member_id: total_minor * weight for member_id, weight in weights.items()}
    allocations = {member_id: int(quota) for member_id, quota in quotas.items()}
    remainder = total_minor - sum(allocations.values())
    ranked = sorted(quotas, key=lambda member_id: (
        -(quotas[member_id] - allocations[member_id]),
        member_id,
    ))
    for member_id in ranked[:remainder]:
        allocations[member_id] += 1
    return allocations
