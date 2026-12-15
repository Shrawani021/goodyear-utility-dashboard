"""Add blowdown_flow, offline boiler status, grace_minutes, threshold_proposals.

Revision ID: 0002_complete_schema
Revises: 0001_initial_schema
Create Date: 2026-12-01
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002_complete_schema"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE boiler_status ADD VALUE IF NOT EXISTS 'offline';")

    op.add_column("telemetry", sa.Column("blowdown_flow", sa.Float(), nullable=True))
    op.add_column(
        "boiler_schedules",
        sa.Column("grace_minutes", sa.Integer(), nullable=False, server_default="15"),
    )

    op.create_table(
        "threshold_proposals",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "proposed_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "scope",
            postgresql.ENUM("global", "plant", "boiler_type", "boiler", name="rule_scope", create_type=False),
            nullable=False,
        ),
        sa.Column("scope_id", sa.String(64), nullable=True),
        sa.Column("metric_key", sa.String(64), nullable=False),
        sa.Column("warning_min", sa.Float(), nullable=True),
        sa.Column("warning_max", sa.Float(), nullable=True),
        sa.Column("critical_min", sa.Float(), nullable=True),
        sa.Column("critical_max", sa.Float(), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("hysteresis", sa.Float(), nullable=False, server_default="0"),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "status",
            sa.Enum("pending", "approved", "rejected", name="proposal_status"),
            nullable=False,
            server_default="pending",
        ),
        sa.Column(
            "reviewed_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_threshold_proposals_plant_id", "threshold_proposals", ["plant_id"])


def downgrade() -> None:
    op.drop_table("threshold_proposals")
    op.drop_column("boiler_schedules", "grace_minutes")
    op.drop_column("telemetry", "blowdown_flow")
