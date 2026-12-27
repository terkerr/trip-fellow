"""add discord_invite_url to trips

Revision ID: 0009_add_discord_invite_url
Revises: 0008_auth_otp_sessions_profile
Create Date: 2026-12-27 18:45:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0009_add_discord_invite_url"
down_revision: Union[str, None] = "0008_auth_otp_sessions_profile"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "trips",
        sa.Column("discord_invite_url", sa.String(length=255), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("trips", "discord_invite_url")
