import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import structlog
from sqlalchemy import select

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.engine.escalation import initialize_alert_escalation, process_due_escalations
from app.engine.utility_alerts import process_utility_alerts
from app.models.alerts import Alert, AlertSeverity, AlertStatus, AlertType
from app.models.boiler import Boiler, BoilerStatus
from app.models.plant import Plant
from app.models.schedule import BoilerSchedule
from app.worker.celery_app import celery_app

logger = structlog.get_logger()


def _run_async(coro):
    return asyncio.run(coro)


@celery_app.task(name="app.worker.tasks.run_due_escalations")
def run_due_escalations() -> int:
    async def _inner():
        async with AsyncSessionLocal() as db:
            return await process_due_escalations(db)

    count = _run_async(_inner())
    if count:
        logger.info("escalations_processed", count=count)
    return count


@celery_app.task(name="app.worker.tasks.run_utility_alerts")
def run_utility_alerts() -> int:
    async def _inner():
        async with AsyncSessionLocal() as db:
            return await process_utility_alerts(db)

    count = _run_async(_inner())
    if count:
        logger.info("utility_alerts_processed", count=count)
    return count


@celery_app.task(name="app.worker.tasks.check_stale_boilers")
def check_stale_boilers() -> int:
    async def _inner():
        now = datetime.now(UTC)
        cutoff = now - timedelta(seconds=settings.STALE_AFTER_SECONDS)
        count = 0
        async with AsyncSessionLocal() as db:
            stale_boilers = (
                (
                    await db.execute(
                        select(Boiler).where(
                            Boiler.is_active.is_(True),
                            Boiler.last_seen_at.is_not(None),
                            Boiler.last_seen_at < cutoff,
                            Boiler.status != BoilerStatus.offline,
                            Boiler.status != BoilerStatus.maintenance,
                        )
                    )
                )
                .scalars()
                .all()
            )
            for b in stale_boilers:
                b.status = BoilerStatus.offline
                existing = (
                    await db.execute(
                        select(Alert).where(
                            Alert.boiler_id == b.id,
                            Alert.alert_type == AlertType.sensor_offline,
                            Alert.status.in_(
                                [AlertStatus.open, AlertStatus.acknowledged, AlertStatus.escalated]
                            ),
                        )
                    )
                ).scalar_one_or_none()
                if existing is None:
                    alert = Alert(
                        id=uuid.uuid4(),
                        boiler_id=b.id,
                        plant_id=b.plant_id,
                        alert_type=AlertType.sensor_offline,
                        severity=AlertSeverity.warning,
                        status=AlertStatus.open,
                        title=f"{b.tag}: Sensor Offline / Stale Telemetry",
                        description=f"No telemetry received for >{settings.STALE_AFTER_SECONDS}s.",
                        opened_at=now,
                        snapshot={
                            "last_seen_at": b.last_seen_at.isoformat() if b.last_seen_at else None
                        },
                        timeline=[
                            {
                                "at": now.isoformat(),
                                "event": "opened",
                                "detail": "Sensor offline",
                                "actor": "beat",
                            }
                        ],
                    )
                    db.add(alert)
                    await db.flush()
                    await initialize_alert_escalation(db, alert, b)
                    count += 1
            await db.commit()
        return count

    return _run_async(_inner())


@celery_app.task(name="app.worker.tasks.check_schedule_deviations")
def check_schedule_deviations() -> int:
    async def _inner():
        from zoneinfo import ZoneInfo

        now = datetime.now(UTC)
        deviations = 0
        async with AsyncSessionLocal() as db:
            rows = (
                await db.execute(
                    select(BoilerSchedule, Boiler, Plant)
                    .join(Boiler, Boiler.id == BoilerSchedule.boiler_id)
                    .join(Plant, Plant.id == Boiler.plant_id)
                    .where(BoilerSchedule.is_active.is_(True), Boiler.is_active.is_(True))
                )
            ).all()
            for sched, boiler, plant in rows:
                local_now = now.astimezone(ZoneInfo(plant.timezone))
                local_t = local_now.time()
                grace = timedelta(minutes=sched.grace_minutes)
                start_dt = datetime.combine(
                    local_now.date(), sched.start_time, tzinfo=ZoneInfo(plant.timezone)
                )
                end_dt = datetime.combine(
                    local_now.date(), sched.end_time, tzinfo=ZoneInfo(plant.timezone)
                )
                should_run = (start_dt + grace) <= local_now <= (end_dt - grace)
                if should_run and boiler.status == BoilerStatus.stopped:
                    existing = (
                        await db.execute(
                            select(Alert).where(
                                Alert.boiler_id == boiler.id,
                                Alert.alert_type == AlertType.schedule_deviation,
                                Alert.status.in_(
                                    [
                                        AlertStatus.open,
                                        AlertStatus.acknowledged,
                                        AlertStatus.escalated,
                                    ]
                                ),
                            )
                        )
                    ).scalar_one_or_none()
                    if existing is None:
                        alert = Alert(
                            id=uuid.uuid4(),
                            boiler_id=boiler.id,
                            plant_id=boiler.plant_id,
                            alert_type=AlertType.schedule_deviation,
                            severity=AlertSeverity.warning,
                            status=AlertStatus.open,
                            title=f"{boiler.tag}: Schedule Deviation (Expected ON)",
                            description=f"Scheduled ON at {sched.start_time} {plant.timezone} but boiler is stopped.",
                            opened_at=now,
                            snapshot={"local_time": local_t.isoformat(), "expected": "ON"},
                            timeline=[
                                {
                                    "at": now.isoformat(),
                                    "event": "opened",
                                    "detail": "Schedule deviation",
                                    "actor": "beat",
                                }
                            ],
                        )
                        db.add(alert)
                        await db.flush()
                        await initialize_alert_escalation(db, alert, boiler)
                        deviations += 1
            await db.commit()
        return deviations

    return _run_async(_inner())
