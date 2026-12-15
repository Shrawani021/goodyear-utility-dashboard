import uuid
from datetime import UTC, date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_allowed_plant_ids, get_current_user, require_roles, verify_plant_access
from app.db.session import get_db
from app.models.boiler import Boiler, BoilerStatus, BoilerType, FuelType
from app.models.schedule import (
    BoilerEventType,
    BoilerSchedule,
    BoilerStateEvent,
    EventSource,
    RecurrenceType,
)
from app.models.user import User, UserRole

router = APIRouter(prefix="/schedules", tags=["Scheduling"])


class ScheduleCreate(BaseModel):
    boiler_id: uuid.UUID
    recurrence_type: RecurrenceType = RecurrenceType.daily
    recurrence_config: dict = {"days": [0, 1, 2, 3, 4, 5, 6]}
    start_time: time
    end_time: time
    effective_from: date
    effective_to: date | None = None
    grace_minutes: int = 15
    notes: str | None = None


class BulkScheduleCreate(BaseModel):
    plant_id: uuid.UUID
    zone: str | None = None
    boiler_type: BoilerType | None = None
    fuel: FuelType | None = None
    start_time: time
    end_time: time
    recurrence_type: RecurrenceType = RecurrenceType.daily
    recurrence_config: dict = {"days": [0, 1, 2, 3, 4, 5, 6]}
    grace_minutes: int = 15


class StateEventCreate(BaseModel):
    boiler_id: uuid.UUID
    event: BoilerEventType
    reason: str | None = None


@router.get("")
async def list_schedules(
    plant_id: uuid.UUID | None = None,
    boiler_id: uuid.UUID | None = None,
    limit: int = Query(100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed = await get_allowed_plant_ids(current_user, db)
    if plant_id:
        await verify_plant_access(plant_id, current_user, db)

    stmt = select(BoilerSchedule, Boiler.tag, Boiler.plant_id, Boiler.zone, Boiler.status).join(
        Boiler, Boiler.id == BoilerSchedule.boiler_id
    )
    if plant_id:
        stmt = stmt.where(Boiler.plant_id == plant_id)
    elif allowed is not None:
        stmt = stmt.where(Boiler.plant_id.in_(allowed))
    if boiler_id:
        stmt = stmt.where(BoilerSchedule.boiler_id == boiler_id)

    rows = (await db.execute(stmt.order_by(Boiler.tag).limit(limit))).all()
    return [
        {
            "id": str(s.id),
            "boiler_id": str(s.boiler_id),
            "boiler_tag": tag,
            "plant_id": str(pid),
            "zone": zone,
            "boiler_status": b_status.value,
            "recurrence_type": s.recurrence_type.value,
            "recurrence_config": s.recurrence_config,
            "start_time": s.start_time.isoformat(),
            "end_time": s.end_time.isoformat(),
            "effective_from": s.effective_from.isoformat(),
            "grace_minutes": s.grace_minutes,
            "notes": s.notes,
        }
        for s, tag, pid, zone, b_status in rows
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_schedule(
    payload: ScheduleCreate,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    boiler = (await db.execute(select(Boiler).where(Boiler.id == payload.boiler_id))).scalar_one_or_none()
    if boiler is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Boiler not found")
    await verify_plant_access(boiler.plant_id, current_user, db)

    sched = BoilerSchedule(
        id=uuid.uuid4(),
        boiler_id=payload.boiler_id,
        recurrence_type=payload.recurrence_type,
        recurrence_config=payload.recurrence_config,
        start_time=payload.start_time,
        end_time=payload.end_time,
        effective_from=payload.effective_from,
        effective_to=payload.effective_to,
        grace_minutes=payload.grace_minutes,
        created_by=current_user.id,
        notes=payload.notes,
    )
    db.add(sched)
    await db.commit()
    return {"id": str(sched.id), "boiler_id": str(sched.boiler_id)}


@router.post("/bulk", status_code=status.HTTP_201_CREATED)
async def bulk_apply_schedule(
    payload: BulkScheduleCreate,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    await verify_plant_access(payload.plant_id, current_user, db)
    filters = [Boiler.plant_id == payload.plant_id]
    if payload.zone:
        filters.append(Boiler.zone == payload.zone)
    if payload.boiler_type:
        filters.append(Boiler.boiler_type == payload.boiler_type)
    if payload.fuel:
        filters.append(Boiler.fuel == payload.fuel)

    boilers = (await db.execute(select(Boiler).where(*filters))).scalars().all()
    for b in boilers:
        db.add(
            BoilerSchedule(
                id=uuid.uuid4(),
                boiler_id=b.id,
                recurrence_type=payload.recurrence_type,
                recurrence_config=payload.recurrence_config,
                start_time=payload.start_time,
                end_time=payload.end_time,
                effective_from=date.today(),
                grace_minutes=payload.grace_minutes,
                created_by=current_user.id,
                notes="Bulk applied schedule",
            )
        )
    await db.commit()
    return {"applied_count": len(boilers)}


@router.post("/events", status_code=status.HTTP_201_CREATED)
async def log_manual_state_event(
    payload: StateEventCreate,
    current_user: User = Depends(
        require_roles(UserRole.owner, UserRole.plant_manager, UserRole.supervisor, UserRole.operator)
    ),
    db: AsyncSession = Depends(get_db),
):
    boiler = (await db.execute(select(Boiler).where(Boiler.id == payload.boiler_id))).scalar_one_or_none()
    if boiler is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Boiler not found")
    await verify_plant_access(boiler.plant_id, current_user, db)

    ev = BoilerStateEvent(
        id=uuid.uuid4(),
        boiler_id=boiler.id,
        event=payload.event,
        source=EventSource.manual,
        planned=False,
        ts=datetime.now(UTC),
        user_id=current_user.id,
        reason=payload.reason,
    )
    db.add(ev)
    if payload.event == BoilerEventType.on:
        boiler.status = BoilerStatus.running
    elif payload.event == BoilerEventType.off:
        boiler.status = BoilerStatus.stopped
    elif payload.event == BoilerEventType.standby:
        boiler.status = BoilerStatus.standby
    elif payload.event == BoilerEventType.maintenance_start:
        boiler.status = BoilerStatus.maintenance
    elif payload.event == BoilerEventType.maintenance_end:
        boiler.status = BoilerStatus.stopped
    await db.commit()
    return {"id": str(ev.id), "status": boiler.status.value}


@router.get("/adherence/{boiler_id}")
async def get_boiler_adherence(
    boiler_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    boiler = (await db.execute(select(Boiler).where(Boiler.id == boiler_id))).scalar_one_or_none()
    if boiler is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Boiler not found")
    await verify_plant_access(boiler.plant_id, current_user, db)

    sched = (
        await db.execute(
            select(BoilerSchedule)
            .where(BoilerSchedule.boiler_id == boiler_id, BoilerSchedule.is_active.is_(True))
            .limit(1)
        )
    ).scalar_one_or_none()

    since = datetime.now(UTC) - timedelta(hours=24)
    rows = (
        await db.execute(
            text(
                """
                SELECT time_bucket('1 hour', ts) AS hour,
                       BOOL_OR(is_running) AS actual_running
                FROM telemetry
                WHERE boiler_id = :boiler_id AND ts >= :since
                GROUP BY 1
                ORDER BY 1 ASC
                """
            ),
            {"boiler_id": boiler_id, "since": since},
        )
    ).mappings().all()

    timeline = []
    matched = 0
    for r in rows:
        hr = r["hour"].hour
        planned = (sched.start_time.hour <= hr < sched.end_time.hour) if sched else False
        actual = bool(r["actual_running"])
        if planned == actual:
            matched += 1
        timeline.append({"hour": r["hour"].isoformat(), "planned": planned, "actual": actual})

    adherence_pct = round((matched / len(rows)) * 100.0, 1) if rows else 100.0
    return {
        "boiler_id": str(boiler.id),
        "boiler_tag": boiler.tag,
        "adherence_pct": adherence_pct,
        "timeline": timeline,
    }
