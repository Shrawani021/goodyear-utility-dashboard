import enum
import uuid
from datetime import date, datetime, time

from sqlalchemy import Boolean, Date, DateTime, Enum, ForeignKey, String, Text, Time, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class RecurrenceType(str, enum.Enum):
    daily = "daily"
    weekly = "weekly"
    monthly = "monthly"
    one_off = "one_off"
    rrule = "rrule"


class ExceptionType(str, enum.Enum):
    holiday = "holiday"
    planned_shutdown = "planned_shutdown"
    extra_run = "extra_run"


class BoilerEventType(str, enum.Enum):
    on = "ON"
    off = "OFF"
    trip = "TRIP"
    standby = "STANDBY"
    maintenance_start = "MAINTENANCE_START"
    maintenance_end = "MAINTENANCE_END"


class EventSource(str, enum.Enum):
    scheduled = "scheduled"
    manual = "manual"
    sensor = "sensor"
    system = "system"


class BoilerSchedule(Base):
    __tablename__ = "boiler_schedules"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    boiler_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("boilers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    recurrence_type: Mapped[RecurrenceType] = mapped_column(
        Enum(RecurrenceType, name="recurrence_type"), nullable=False, default=RecurrenceType.daily
    )
    recurrence_config: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    rrule: Mapped[str | None] = mapped_column(String(255), nullable=True)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    effective_to: Mapped[date | None] = mapped_column(Date, nullable=True)
    grace_minutes: Mapped[int] = mapped_column(default=15, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class ScheduleException(Base):
    __tablename__ = "schedule_exceptions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    boiler_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("boilers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    exception_type: Mapped[ExceptionType] = mapped_column(
        Enum(ExceptionType, name="schedule_exception_type"), nullable=False
    )
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class BoilerStateEvent(Base):
    __tablename__ = "boiler_state_events"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    boiler_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("boilers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event: Mapped[BoilerEventType] = mapped_column(
        Enum(BoilerEventType, name="boiler_event_type", values_callable=lambda obj: [e.value for e in obj]),
        nullable=False,
    )
    source: Mapped[EventSource] = mapped_column(
        Enum(EventSource, name="event_source"), nullable=False
    )
    planned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    ts: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
