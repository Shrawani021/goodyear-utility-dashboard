"""Add daily utility KPI records, production, configuration, and alerts.

Revision ID: 0003_utility_daily_kpis
Revises: 0002_complete_schema
Create Date: 2026-12-13
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003_utility_daily_kpis"
down_revision = "0002_complete_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "utility_daily_kpis",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("metric_key", sa.String(length=48), nullable=False),
        sa.Column("plan", sa.Float(), nullable=True),
        sa.Column("actual", sa.Float(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "updated_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "approved_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("plant_id", "day", "metric_key", name="uq_utility_kpi_plant_day_metric"),
    )
    op.create_index("ix_utility_daily_kpis_plant_id", "utility_daily_kpis", ["plant_id"])
    op.create_index("ix_utility_daily_kpis_day", "utility_daily_kpis", ["day"])
    op.create_index("ix_utility_daily_kpis_metric_key", "utility_daily_kpis", ["metric_key"])

    op.create_table(
        "utility_daily_production",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("production_mt", sa.Float(), nullable=False),
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.UniqueConstraint("plant_id", "day", name="uq_utility_production_plant_day"),
    )
    op.create_index("ix_utility_daily_production_plant_id", "utility_daily_production", ["plant_id"])
    op.create_index("ix_utility_daily_production_day", "utility_daily_production", ["day"])

    op.create_table(
        "utility_kpi_config",
        sa.Column("metric_key", sa.String(length=48), primary_key=True),
        sa.Column("amber_limit_pct", sa.Float(), nullable=False, server_default="5"),
        sa.Column("red_limit_pct", sa.Float(), nullable=False, server_default="5"),
        sa.Column(
            "owner_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("email_recipients", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    op.create_table(
        "utility_alerts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("metric_key", sa.String(length=48), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("last_red_date", sa.Date(), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False, server_default="red"),
        sa.Column(
            "owner_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("action", sa.Text(), nullable=False, server_default=""),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="open"),
        sa.Column("notification_stage", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("email_status", sa.String(length=24), nullable=False, server_default="pending"),
        sa.Column("last_notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("plant_id", "metric_key", "start_date", name="uq_utility_alert_plant_metric_start"),
    )
    op.create_index("ix_utility_alerts_plant_id", "utility_alerts", ["plant_id"])
    op.create_index("ix_utility_alerts_metric_key", "utility_alerts", ["metric_key"])


def downgrade() -> None:
    op.drop_index("ix_utility_alerts_metric_key", table_name="utility_alerts")
    op.drop_index("ix_utility_alerts_plant_id", table_name="utility_alerts")
    op.drop_table("utility_alerts")
    op.drop_table("utility_kpi_config")
    op.drop_index("ix_utility_daily_production_day", table_name="utility_daily_production")
    op.drop_index("ix_utility_daily_production_plant_id", table_name="utility_daily_production")
    op.drop_table("utility_daily_production")
    op.drop_index("ix_utility_daily_kpis_metric_key", table_name="utility_daily_kpis")
    op.drop_index("ix_utility_daily_kpis_day", table_name="utility_daily_kpis")
    op.drop_index("ix_utility_daily_kpis_plant_id", table_name="utility_daily_kpis")
    op.drop_table("utility_daily_kpis")
