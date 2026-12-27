"""Separate trip management roles and add moderated links and nominations."""
import sqlalchemy as sa
from alembic import op

revision = "0007_trip_roles_and_requests"
down_revision = "0006_notifications_and_weather"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Prefer the original creator among legacy leaders, then the earliest leader."""
    op.add_column("trips", sa.Column("link_requires_approval", sa.Boolean(),
                                   server_default=sa.true(), nullable=False))
    op.execute("""
        WITH ranked AS (
            SELECT m.trip_id, m.user_id, row_number() OVER (
                PARTITION BY m.trip_id ORDER BY
                (m.role = 'leader') DESC, (m.user_id = t.created_by) DESC,
                m.joined_at, m.user_id
            ) AS position
            FROM trip_members m JOIN trips t USING (trip_id)
        )
        UPDATE trip_members m SET role = CASE
            WHEN ranked.position = 1 THEN 'leader'
            WHEN ranked.position <= 3 AND m.role = 'leader' THEN 'co_leader'
            ELSE 'member' END
        FROM ranked WHERE m.trip_id = ranked.trip_id AND m.user_id = ranked.user_id
    """)
    op.create_check_constraint("ck_trip_member_role", "trip_members",
                               "role IN ('leader','co_leader','member')")
    op.create_index("uq_trip_leader", "trip_members", ["trip_id"], unique=True,
                    postgresql_where=sa.text("role = 'leader'"))
    op.create_table(
        "trip_requests",
        sa.Column("request_id", sa.UUID(), primary_key=True),
        sa.Column("trip_id", sa.UUID(), sa.ForeignKey("trips.trip_id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.UUID(), sa.ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False),
        sa.Column("requested_by", sa.UUID(), sa.ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("trip_id", "user_id", "kind", name="uq_trip_request"),
        sa.CheckConstraint("kind IN ('join','promotion')", name="ck_trip_request_kind"),
    )


def downgrade() -> None:
    """Return delegated managers to the previous member role."""
    op.drop_table("trip_requests")
    op.drop_index("uq_trip_leader", table_name="trip_members")
    op.drop_constraint("ck_trip_member_role", "trip_members", type_="check")
    op.execute("UPDATE trip_members SET role = 'member' WHERE role = 'co_leader'")
    op.drop_column("trips", "link_requires_approval")
