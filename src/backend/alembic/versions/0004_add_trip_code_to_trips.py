"""add trip_code to trips

Revision ID: 0004_add_trip_code
Revises: 0003_seed_locations
Create Date: 2026-11-29 00:00:00.000000

"""
import secrets
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0004_add_trip_code"
down_revision: Union[str, None] = "0003_seed_locations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _generate_unique_code(used: set[str]) -> str:
    while True:
        code = str(secrets.randbelow(90_000_000) + 10_000_000)
        if code not in used:
            used.add(code)
            return code


def upgrade() -> None:
    op.add_column(
        "trips",
        sa.Column("trip_code", sa.String(length=12), nullable=True),
    )

    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT trip_id FROM trips")).fetchall()
    used_codes: set[str] = set()
    for (trip_id,) in rows:
        code = _generate_unique_code(used_codes)
        bind.execute(
            sa.text("UPDATE trips SET trip_code = :code WHERE trip_id = :trip_id"),
            {"code": code, "trip_id": trip_id},
        )

    op.alter_column("trips", "trip_code", nullable=False)
    op.create_index(op.f("ix_trips_trip_code"), "trips", ["trip_code"], unique=True)


def downgrade() -> None:
    op.drop_index(op.f("ix_trips_trip_code"), table_name="trips")
    op.drop_column("trips", "trip_code")
