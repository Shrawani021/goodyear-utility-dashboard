"""Initial schema with TimescaleDB hypertable and continuous aggregates.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-01
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE;")

    op.create_table(
        "plants",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("country", sa.String(80), nullable=False),
        sa.Column("city", sa.String(80), nullable=False, server_default=""),
        sa.Column("timezone", sa.String(64), nullable=False),
        sa.Column("code", sa.String(16), nullable=False, unique=True),
        sa.Column(
            "status",
            sa.Enum("active", "inactive", name="plant_status"),
            nullable=False,
            server_default="active",
        ),
        sa.Column("latitude", sa.Float(), nullable=True),
        sa.Column("longitude", sa.Float(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_plants_code", "plants", ["code"])

    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("phone", sa.String(32), nullable=True),
        sa.Column("whatsapp", sa.String(32), nullable=True),
        sa.Column(
            "role",
            sa.Enum("owner", "plant_manager", "supervisor", "operator", "viewer", name="user_role"),
            nullable=False,
        ),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("totp_secret", sa.String(64), nullable=True),
        sa.Column("totp_enabled", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("notification_prefs", postgresql.JSONB(), nullable=False),
        sa.Column("language", sa.String(16), nullable=False, server_default="en"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_users_email", "users", ["email"])

    op.create_table(
        "user_plants",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "plant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.UniqueConstraint("user_id", "plant_id", name="uq_user_plant"),
    )
    op.create_index("ix_user_plants_user_id", "user_plants", ["user_id"])
    op.create_index("ix_user_plants_plant_id", "user_plants", ["plant_id"])

    op.create_table(
        "boilers",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("tag", sa.String(32), nullable=False, unique=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column(
            "boiler_type",
            sa.Enum("fire-tube", "water-tube", "waste-heat", "electric", name="boiler_type"),
            nullable=False,
        ),
        sa.Column(
            "fuel",
            sa.Enum("coal", "gas", "biomass", "oil", "electric", name="fuel_type"),
            nullable=False,
        ),
        sa.Column("capacity_tph", sa.Float(), nullable=False),
        sa.Column("design_pressure_bar", sa.Float(), nullable=False),
        sa.Column("design_temp_c", sa.Float(), nullable=False),
        sa.Column("manufacturer", sa.String(120), nullable=False, server_default="Thermax"),
        sa.Column("commissioned_on", sa.Date(), nullable=True),
        sa.Column("zone", sa.String(64), nullable=False),
        sa.Column(
            "status",
            sa.Enum("running", "standby", "stopped", "maintenance", "fault", name="boiler_status"),
            nullable=False,
            server_default="stopped",
        ),
        sa.Column(
            "supervisor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "manager_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_boilers_plant_id", "boilers", ["plant_id"])
    op.create_index("ix_boilers_tag", "boilers", ["tag"])
    op.create_index("ix_boilers_zone", "boilers", ["zone"])
    op.create_index("ix_boilers_status", "boilers", ["status"])
    op.create_index("ix_boilers_supervisor_id", "boilers", ["supervisor_id"])
    op.create_index("ix_boilers_manager_id", "boilers", ["manager_id"])

    op.create_table(
        "sensors",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "boiler_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("boilers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("metric_key", sa.String(64), nullable=False),
        sa.Column("unit", sa.String(32), nullable=False),
        sa.Column("min_valid", sa.Float(), nullable=False),
        sa.Column("max_valid", sa.Float(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.UniqueConstraint("boiler_id", "metric_key", name="uq_boiler_metric"),
    )
    op.create_index("ix_sensors_boiler_id", "sensors", ["boiler_id"])

    op.create_table(
        "telemetry",
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "boiler_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("boilers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("steam_pressure_bar", sa.Float(), nullable=True),
        sa.Column("steam_temp_c", sa.Float(), nullable=True),
        sa.Column("steam_flow_tph", sa.Float(), nullable=True),
        sa.Column("feedwater_flow_tph", sa.Float(), nullable=True),
        sa.Column("feedwater_temp_c", sa.Float(), nullable=True),
        sa.Column("drum_level_pct", sa.Float(), nullable=True),
        sa.Column("flue_gas_temp_c", sa.Float(), nullable=True),
        sa.Column("o2_pct", sa.Float(), nullable=True),
        sa.Column("co_ppm", sa.Float(), nullable=True),
        sa.Column("fuel_flow", sa.Float(), nullable=True),
        sa.Column("makeup_water_flow", sa.Float(), nullable=True),
        sa.Column("water_conductivity", sa.Float(), nullable=True),
        sa.Column("acoustic_db", sa.Float(), nullable=True),
        sa.Column("efficiency_pct", sa.Float(), nullable=True),
        sa.Column("is_running", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.PrimaryKeyConstraint("ts", "boiler_id"),
    )
    op.create_index("ix_telemetry_boiler_ts", "telemetry", ["boiler_id", "ts"])

    # Convert telemetry to TimescaleDB hypertable + compression + retention
    op.execute(
        "SELECT create_hypertable('telemetry', 'ts', chunk_time_interval => INTERVAL '1 day', if_not_exists => TRUE);"
    )
    op.execute(
        "ALTER TABLE telemetry SET (timescaledb.compress, timescaledb.compress_segmentby = 'boiler_id');"
    )
    op.execute("SELECT add_compression_policy('telemetry', INTERVAL '7 days', if_not_exists => TRUE);")
    op.execute("SELECT add_retention_policy('telemetry', INTERVAL '90 days', if_not_exists => TRUE);")

    # Continuous aggregates (must run outside transaction or via autocommit block? In Alembic, CREATE MATERIALIZED VIEW WITH (timescaledb.continuous) cannot run inside a transaction block in older PG/Timescale, so we use autocommit_block!)
    with op.get_context().autocommit_block():
        op.execute(
            """
            CREATE MATERIALIZED VIEW IF NOT EXISTS telemetry_hourly
            WITH (timescaledb.continuous) AS
            SELECT
                time_bucket('1 hour', ts) AS bucket,
                boiler_id,
                AVG(steam_pressure_bar) AS avg_pressure,
                MIN(steam_pressure_bar) AS min_pressure,
                MAX(steam_pressure_bar) AS max_pressure,
                AVG(steam_temp_c) AS avg_temp,
                AVG(steam_flow_tph) AS avg_steam_flow,
                SUM(steam_flow_tph) AS steam_produced_sum,
                SUM(fuel_flow) AS fuel_used_sum,
                AVG(efficiency_pct) AS avg_efficiency,
                AVG(drum_level_pct) AS avg_drum_level,
                AVG(flue_gas_temp_c) AS avg_flue_gas_temp,
                SUM(CASE WHEN is_running THEN 1 ELSE 0 END) AS running_samples,
                COUNT(*) AS total_samples
            FROM telemetry
            GROUP BY bucket, boiler_id
            WITH NO DATA;
            """
        )
        op.execute(
            """
            SELECT add_continuous_aggregate_policy('telemetry_hourly',
                start_offset => INTERVAL '7 days',
                end_offset => INTERVAL '1 hour',
                schedule_interval => INTERVAL '1 hour',
                if_not_exists => TRUE);
            """
        )
        op.execute(
            """
            CREATE MATERIALIZED VIEW IF NOT EXISTS telemetry_daily
            WITH (timescaledb.continuous) AS
            SELECT
                time_bucket('1 day', ts) AS bucket,
                boiler_id,
                AVG(steam_pressure_bar) AS avg_pressure,
                MIN(steam_pressure_bar) AS min_pressure,
                MAX(steam_pressure_bar) AS max_pressure,
                AVG(steam_temp_c) AS avg_temp,
                AVG(steam_flow_tph) AS avg_steam_flow,
                SUM(steam_flow_tph) AS steam_produced_sum,
                SUM(fuel_flow) AS fuel_used_sum,
                AVG(efficiency_pct) AS avg_efficiency,
                SUM(CASE WHEN is_running THEN 1 ELSE 0 END) AS running_samples,
                COUNT(*) AS total_samples
            FROM telemetry
            GROUP BY bucket, boiler_id
            WITH NO DATA;
            """
        )
        op.execute(
            """
            SELECT add_continuous_aggregate_policy('telemetry_daily',
                start_offset => INTERVAL '35 days',
                end_offset => INTERVAL '1 day',
                schedule_interval => INTERVAL '1 day',
                if_not_exists => TRUE);
            """
        )

    op.create_table(
        "boiler_schedules",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "boiler_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("boilers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "recurrence_type",
            sa.Enum("daily", "weekly", "monthly", "one_off", "rrule", name="recurrence_type"),
            nullable=False,
            server_default="daily",
        ),
        sa.Column("recurrence_config", postgresql.JSONB(), nullable=False),
        sa.Column("rrule", sa.String(255), nullable=True),
        sa.Column("start_time", sa.Time(), nullable=False),
        sa.Column("end_time", sa.Time(), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("effective_to", sa.Date(), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_boiler_schedules_boiler_id", "boiler_schedules", ["boiler_id"])

    op.create_table(
        "schedule_exceptions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "boiler_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("boilers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "exception_type",
            sa.Enum("holiday", "planned_shutdown", "extra_run", name="schedule_exception_type"),
            nullable=False,
        ),
        sa.Column("start_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_schedule_exceptions_boiler_id", "schedule_exceptions", ["boiler_id"])

    op.create_table(
        "boiler_state_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "boiler_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("boilers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "event",
            sa.Enum(
                "ON",
                "OFF",
                "TRIP",
                "STANDBY",
                "MAINTENANCE_START",
                "MAINTENANCE_END",
                name="boiler_event_type",
            ),
            nullable=False,
        ),
        sa.Column(
            "source",
            sa.Enum("scheduled", "manual", "sensor", "system", name="event_source"),
            nullable=False,
        ),
        sa.Column("planned", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "ts",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reason", sa.Text(), nullable=True),
    )
    op.create_index("ix_boiler_state_events_boiler_id", "boiler_state_events", ["boiler_id"])
    op.create_index("ix_boiler_state_events_ts", "boiler_state_events", ["ts"])

    rule_scope_enum = sa.Enum("global", "plant", "boiler_type", "boiler", name="rule_scope")
    op.create_table(
        "threshold_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("scope", rule_scope_enum, nullable=False),
        sa.Column("scope_id", sa.String(64), nullable=True),
        sa.Column("metric_key", sa.String(64), nullable=False),
        sa.Column("warning_min", sa.Float(), nullable=True),
        sa.Column("warning_max", sa.Float(), nullable=True),
        sa.Column("critical_min", sa.Float(), nullable=True),
        sa.Column("critical_max", sa.Float(), nullable=True),
        sa.Column("rate_of_change_limit", sa.Float(), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("hysteresis", sa.Float(), nullable=False, server_default="0"),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "set_by_owner_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_threshold_profiles_scope_id", "threshold_profiles", ["scope_id"])
    op.create_index("ix_threshold_profiles_metric_key", "threshold_profiles", ["metric_key"])

    op.create_table(
        "threshold_profile_versions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "profile_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("threshold_profiles.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("snapshot", postgresql.JSONB(), nullable=False),
        sa.Column(
            "changed_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("change_reason", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_threshold_profile_versions_profile_id",
        "threshold_profile_versions",
        ["profile_id"],
    )

    op.create_table(
        "leak_rules",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column(
            "rule_type",
            sa.Enum(
                "static_threshold",
                "rate_of_change",
                "mass_balance_leak",
                "acoustic_leak",
                "efficiency_drop",
                "flue_gas_anomaly",
                "unplanned_trip",
                "sensor_offline",
                "statistical_anomaly",
                name="rule_type",
            ),
            nullable=False,
        ),
        sa.Column(
            "scope",
            postgresql.ENUM("global", "plant", "boiler_type", "boiler", name="rule_scope", create_type=False),
            nullable=False,
            server_default="global",
        ),
        sa.Column("scope_id", sa.String(64), nullable=True),
        sa.Column("metrics", postgresql.JSONB(), nullable=False),
        sa.Column("condition", postgresql.JSONB(), nullable=False),
        sa.Column("severity", sa.String(16), nullable=False, server_default="warning"),
        sa.Column("duration_seconds", sa.Integer(), nullable=False, server_default="60"),
        sa.Column("hysteresis", sa.Float(), nullable=False, server_default="0"),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )

    alert_severity_enum = sa.Enum("info", "warning", "critical", name="alert_severity")
    op.create_table(
        "alerts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "boiler_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("boilers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "plant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "rule_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("leak_rules.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "alert_type",
            sa.Enum(
                "leak",
                "overpressure",
                "low_water",
                "high_flue_temp",
                "sensor_offline",
                "unplanned_trip",
                "schedule_deviation",
                "efficiency_drop",
                "custom",
                name="alert_type",
            ),
            nullable=False,
        ),
        sa.Column("severity", alert_severity_enum, nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "open",
                "acknowledged",
                "in_progress",
                "resolved",
                "auto_resolved",
                "escalated",
                name="alert_status",
            ),
            nullable=False,
            server_default="open",
        ),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "opened_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "acknowledged_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "resolved_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolution_note", sa.Text(), nullable=True),
        sa.Column("current_level", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("occurrence_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("next_escalation_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("snoozed_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("snapshot", postgresql.JSONB(), nullable=False),
        sa.Column("timeline", postgresql.JSONB(), nullable=False),
    )
    op.create_index("ix_alerts_boiler_id", "alerts", ["boiler_id"])
    op.create_index("ix_alerts_plant_id", "alerts", ["plant_id"])
    op.create_index("ix_alerts_severity", "alerts", ["severity"])
    op.create_index("ix_alerts_status", "alerts", ["status"])
    op.create_index("ix_alerts_opened_at", "alerts", ["opened_at"])

    op.create_table(
        "alert_notifications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "alert_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("alerts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("level", sa.Integer(), nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("channel", sa.String(32), nullable=False),
        sa.Column(
            "sent_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("delivered", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("read", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.create_index("ix_alert_notifications_alert_id", "alert_notifications", ["alert_id"])
    op.create_index("ix_alert_notifications_user_id", "alert_notifications", ["user_id"])

    op.create_table(
        "escalation_policies",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("scope", sa.String(16), nullable=False, server_default="global"),
        sa.Column(
            "plant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "severity",
            postgresql.ENUM("info", "warning", "critical", name="alert_severity", create_type=False),
            nullable=False,
        ),
        sa.Column("levels", postgresql.JSONB(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )

    op.create_table(
        "maintenance_tickets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "boiler_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("boilers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "alert_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("alerts.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column(
            "assignee_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "status",
            sa.Enum("open", "in_progress", "resolved", "closed", name="ticket_status"),
            nullable=False,
            server_default="open",
        ),
        sa.Column("notes", postgresql.JSONB(), nullable=False),
        sa.Column("attachments", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_maintenance_tickets_boiler_id", "maintenance_tickets", ["boiler_id"])

    op.create_table(
        "audit_log",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("user_email", sa.String(255), nullable=True),
        sa.Column("action", sa.String(120), nullable=False),
        sa.Column("resource_type", sa.String(64), nullable=False),
        sa.Column("resource_id", sa.String(64), nullable=True),
        sa.Column("before_state", postgresql.JSONB(), nullable=True),
        sa.Column("after_state", postgresql.JSONB(), nullable=True),
        sa.Column("ip_address", sa.String(64), nullable=True),
        sa.Column(
            "ts",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_audit_log_user_id", "audit_log", ["user_id"])
    op.create_index("ix_audit_log_action", "audit_log", ["action"])
    op.create_index("ix_audit_log_ts", "audit_log", ["ts"])


def downgrade() -> None:
    op.drop_table("audit_log")
    op.drop_table("maintenance_tickets")
    op.drop_table("escalation_policies")
    op.drop_table("alert_notifications")
    op.drop_table("alerts")
    op.drop_table("leak_rules")
    op.drop_table("threshold_profile_versions")
    op.drop_table("threshold_profiles")
    op.drop_table("boiler_state_events")
    op.drop_table("schedule_exceptions")
    op.drop_table("boiler_schedules")
    op.execute("DROP MATERIALIZED VIEW IF EXISTS telemetry_daily;")
    op.execute("DROP MATERIALIZED VIEW IF EXISTS telemetry_hourly;")
    op.drop_table("telemetry")
    op.drop_table("sensors")
    op.drop_table("boilers")
    op.drop_table("user_plants")
    op.drop_table("users")
    op.drop_table("plants")
