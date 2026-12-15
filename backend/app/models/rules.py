import enum
import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Enum, Float, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class RuleScope(str, enum.Enum):
    global_scope = "global"
    plant = "plant"
    boiler_type = "boiler_type"
    boiler = "boiler"


class RuleType(str, enum.Enum):
    static_threshold = "static_threshold"
    rate_of_change = "rate_of_change"
    mass_balance_leak = "mass_balance_leak"
    acoustic_leak = "acoustic_leak"
    efficiency_drop = "efficiency_drop"
    flue_gas_anomaly = "flue_gas_anomaly"
    unplanned_trip = "unplanned_trip"
    sensor_offline = "sensor_offline"
    statistical_anomaly = "statistical_anomaly"


class ThresholdProfile(Base):
    __tablename__ = "threshold_profiles"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    scope: Mapped[RuleScope] = mapped_column(
        Enum(RuleScope, name="rule_scope", values_callable=lambda obj: [e.value for e in obj]),
        nullable=False,
    )
    scope_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    metric_key: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    warning_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    warning_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    critical_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    critical_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    rate_of_change_limit: Mapped[float | None] = mapped_column(Float, nullable=True)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    hysteresis: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    set_by_owner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class ThresholdProfileVersion(Base):
    __tablename__ = "threshold_profile_versions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    profile_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("threshold_profiles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    changed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    change_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class LeakRule(Base):
    __tablename__ = "leak_rules"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    rule_type: Mapped[RuleType] = mapped_column(Enum(RuleType, name="rule_type"), nullable=False)
    scope: Mapped[RuleScope] = mapped_column(
        Enum(RuleScope, name="rule_scope", values_callable=lambda obj: [e.value for e in obj]),
        nullable=False,
        default=RuleScope.global_scope,
    )
    scope_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    metrics: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    condition: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    severity: Mapped[str] = mapped_column(String(16), nullable=False, default="warning")
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    hysteresis: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class ProposalStatus(str, enum.Enum):
    pending = "pending"
    approved = "approved"
    rejected = "rejected"


class ThresholdProposal(Base):
    __tablename__ = "threshold_proposals"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    plant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("plants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    proposed_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    scope: Mapped[RuleScope] = mapped_column(
        Enum(RuleScope, name="rule_scope", values_callable=lambda obj: [e.value for e in obj]),
        nullable=False,
    )
    scope_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    metric_key: Mapped[str] = mapped_column(String(64), nullable=False)
    warning_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    warning_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    critical_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    critical_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    hysteresis: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[ProposalStatus] = mapped_column(
        Enum(ProposalStatus, name="proposal_status", values_callable=lambda obj: [e.value for e in obj]),
        nullable=False,
        default=ProposalStatus.pending,
    )
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

