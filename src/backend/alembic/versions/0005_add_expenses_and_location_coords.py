"""add email invitations, shared expenses tables, and backfill catalog location coordinates

Revision ID: 0005_expenses_and_coords
Revises: 0004_add_trip_code
Create Date: 2026-12-26 13:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session

from app.core.seed import seed_locations

# revision identifiers, used by Alembic.
revision: str = "0005_expenses_and_coords"
down_revision: Union[str, None] = "0004_add_trip_code"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "trip_invitations",
        sa.Column("invitation_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("invited_email", sa.String(length=255), nullable=False),
        sa.Column("invite_token", sa.String(length=64), nullable=False),
        sa.Column("invited_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default="pending",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.trip_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["invited_by"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("invitation_id"),
        sa.UniqueConstraint("invite_token"),
        sa.UniqueConstraint(
            "trip_id", "invited_email", name="uq_trip_invitations_trip_email"
        ),
    )
    op.create_index(
        op.f("ix_trip_invitations_trip_id"),
        "trip_invitations",
        ["trip_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_trip_invitations_invited_email"),
        "trip_invitations",
        ["invited_email"],
        unique=False,
    )

    op.create_table(
        "expenses",
        sa.Column("expense_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("paid_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("description", sa.String(length=255), nullable=False),
        sa.Column(
            "category",
            sa.String(length=100),
            nullable=False,
            server_default="Food & drinks",
        ),
        sa.Column("amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column(
            "currency",
            sa.String(length=10),
            nullable=False,
            server_default="VND",
        ),
        sa.Column("original_amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column(
            "split_mode",
            sa.String(length=32),
            nullable=False,
            server_default="equal",
        ),
        sa.Column("expense_date", sa.Date(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.trip_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["paid_by"], ["users.user_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("expense_id"),
    )
    op.create_index(op.f("ix_expenses_trip_id"), "expenses", ["trip_id"], unique=False)
    op.create_index(op.f("ix_expenses_paid_by"), "expenses", ["paid_by"], unique=False)

    op.create_table(
        "expense_splits",
        sa.Column("expense_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("share_amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.ForeignKeyConstraint(
            ["expense_id"], ["expenses.expense_id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("expense_id", "user_id"),
    )
    op.create_index(
        op.f("ix_expense_splits_user_id"),
        "expense_splits",
        ["user_id"],
        unique=False,
    )

    op.create_table(
        "expense_settlements",
        sa.Column("settlement_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("from_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("to_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column(
            "payment_method",
            sa.String(length=64),
            nullable=False,
            server_default="Bank Transfer",
        ),
        sa.Column("payment_date", sa.Date(), nullable=False),
        sa.Column("reference", sa.String(length=255), nullable=True),
        sa.Column("recorded_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.trip_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["from_user_id"], ["users.user_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["to_user_id"], ["users.user_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recorded_by"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("settlement_id"),
    )
    op.create_index(
        op.f("ix_expense_settlements_trip_id"),
        "expense_settlements",
        ["trip_id"],
        unique=False,
    )

    # Backfill latitude/longitude on catalog locations idempotently
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        seed_locations(session, commit=False)
        session.flush()
    finally:
        session.close()


def downgrade() -> None:
    op.drop_index(
        op.f("ix_expense_settlements_trip_id"), table_name="expense_settlements"
    )
    op.drop_table("expense_settlements")
    op.drop_index(op.f("ix_expense_splits_user_id"), table_name="expense_splits")
    op.drop_table("expense_splits")
    op.drop_index(op.f("ix_expenses_paid_by"), table_name="expenses")
    op.drop_index(op.f("ix_expenses_trip_id"), table_name="expenses")
    op.drop_table("expenses")
    op.drop_index(
        op.f("ix_trip_invitations_invited_email"), table_name="trip_invitations"
    )
    op.drop_index(op.f("ix_trip_invitations_trip_id"), table_name="trip_invitations")
    op.drop_table("trip_invitations")
