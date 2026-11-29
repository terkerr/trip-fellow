"""seed locations catalog from JSON files

Revision ID: 0003_seed_locations
Revises: 0002_create_schedule_tables
Create Date: 2026-11-28 00:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.core.seed import seed_locations

# revision identifiers, used by Alembic.
revision: str = "0003_seed_locations"
down_revision: Union[str, None] = "0002_create_schedule_tables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    seed_locations(session, commit=False)


def downgrade() -> None:
    op.execute(sa.text("DELETE FROM locations WHERE is_catalog IS TRUE"))
