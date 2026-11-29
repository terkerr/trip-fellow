"""Validate expense details and custom categories against trip data."""

from collections.abc import Collection, Mapping
from uuid import UUID

MAX_CUSTOM_CATEGORIES = 20


def validate_expense_details(
    description: str,
    *,
    actor_id: UUID,
    payer_id: UUID,
    member_ids: Collection[UUID],
    category_id: UUID,
    available_category_ids: Collection[UUID],
) -> str:
    """Return a normalized description after checking membership, payer, and category."""
    if actor_id not in member_ids:
        raise PermissionError("Only trip members can log a shared expense.")
    if payer_id not in member_ids:
        raise ValueError("Select a payer who belongs to the trip.")
    if category_id not in available_category_ids:
        raise ValueError("Select an available expense category.")
    cleaned = description.strip()
    if not cleaned:
        raise ValueError("Expense description is required.")
    return cleaned


def validate_custom_category(
    name: str,
    icon: str,
    *,
    active_custom_names: Mapping[UUID, str],
    default_names: Collection[str],
    category_id: UUID | None = None,
) -> tuple[str, str]:
    """Normalize inputs and validate against active categories in the allowed scope."""
    cleaned_name, cleaned_icon = name.strip(), icon.strip()
    if not cleaned_name or not cleaned_icon:
        raise ValueError("Category name and icon are required.")
    if category_id is not None and category_id not in active_custom_names:
        raise ValueError("Select an active custom category to edit.")
    other_names = [
        other_name for other_id, other_name in active_custom_names.items()
        if other_id != category_id
    ]
    if any(
        cleaned_name.casefold() == other_name.strip().casefold()
        for other_name in (*default_names, *other_names)
    ):
        raise ValueError("A category with this name already exists.")
    if category_id is None and len(active_custom_names) >= MAX_CUSTOM_CATEGORIES:
        raise ValueError("A workspace can have up to 20 custom expense categories.")
    return cleaned_name, cleaned_icon
