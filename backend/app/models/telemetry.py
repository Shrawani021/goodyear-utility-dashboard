import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Telemetry(Base):
    """TimescaleDB hypertable partitioned on ts."""

    __tablename__ = "telemetry"
    __table_args__ = (Index("ix_telemetry_boiler_ts", "boiler_id", "ts"),)

    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True, nullable=False)
    boiler_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("boilers.id", ondelete="CASCADE"),
        primary_key=True,
        nullable=False,
    )
    steam_pressure_bar: Mapped[float | None] = mapped_column(Float, nullable=True)
    steam_temp_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    steam_flow_tph: Mapped[float | None] = mapped_column(Float, nullable=True)
    feedwater_flow_tph: Mapped[float | None] = mapped_column(Float, nullable=True)
    feedwater_temp_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    drum_level_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    flue_gas_temp_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    o2_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    co_ppm: Mapped[float | None] = mapped_column(Float, nullable=True)
    fuel_flow: Mapped[float | None] = mapped_column(Float, nullable=True)
    makeup_water_flow: Mapped[float | None] = mapped_column(Float, nullable=True)
    blowdown_flow: Mapped[float | None] = mapped_column(Float, nullable=True)
    water_conductivity: Mapped[float | None] = mapped_column(Float, nullable=True)
    acoustic_db: Mapped[float | None] = mapped_column(Float, nullable=True)
    efficiency_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_running: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
