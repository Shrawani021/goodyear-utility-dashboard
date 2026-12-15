import enum
import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Enum, Float, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class BoilerType(str, enum.Enum):
    fire_tube = "fire-tube"
    water_tube = "water-tube"
    waste_heat = "waste-heat"
    electric = "electric"


class FuelType(str, enum.Enum):
    coal = "coal"
    gas = "gas"
    biomass = "biomass"
    oil = "oil"
    electric = "electric"


class BoilerStatus(str, enum.Enum):
    running = "running"
    standby = "standby"
    stopped = "stopped"
    maintenance = "maintenance"
    fault = "fault"
    offline = "offline"


class Boiler(Base):
    __tablename__ = "boilers"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    plant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("plants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    tag: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    boiler_type: Mapped[BoilerType] = mapped_column(
        Enum(BoilerType, name="boiler_type", values_callable=lambda obj: [e.value for e in obj]),
        nullable=False,
    )
    fuel: Mapped[FuelType] = mapped_column(Enum(FuelType, name="fuel_type"), nullable=False)
    capacity_tph: Mapped[float] = mapped_column(Float, nullable=False)
    design_pressure_bar: Mapped[float] = mapped_column(Float, nullable=False)
    design_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    manufacturer: Mapped[str] = mapped_column(String(120), nullable=False, default="Thermax")
    commissioned_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    zone: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    status: Mapped[BoilerStatus] = mapped_column(
        Enum(BoilerStatus, name="boiler_status"), nullable=False, default=BoilerStatus.stopped, index=True
    )
    supervisor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    manager_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    plant = relationship("Plant", back_populates="boilers")
    sensors = relationship("Sensor", back_populates="boiler", cascade="all, delete-orphan")


class Sensor(Base):
    __tablename__ = "sensors"
    __table_args__ = (UniqueConstraint("boiler_id", "metric_key", name="uq_boiler_metric"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    boiler_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("boilers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    metric_key: Mapped[str] = mapped_column(String(64), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    min_valid: Mapped[float] = mapped_column(Float, nullable=False)
    max_valid: Mapped[float] = mapped_column(Float, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    boiler = relationship("Boiler", back_populates="sensors")
