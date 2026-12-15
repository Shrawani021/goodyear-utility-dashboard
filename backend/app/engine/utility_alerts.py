import os
import smtplib
import uuid
from datetime import UTC, date, datetime, time, timedelta
from email.message import EmailMessage
from zoneinfo import ZoneInfo

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.utility import METRICS, _status
from app.models.plant import Plant, PlantStatus
from app.models.utility import UtilityAlert, UtilityDailyKpi, UtilityKpiConfig
from app.models.user import User, UserPlant, UserRole

logger = structlog.get_logger()
METRIC_KEYS = [metric["key"] for metric in METRICS]


def _send_email(recipients: list[str], subject: str, body: str) -> bool:
    host = os.getenv("SMTP_HOST")
    if not host or not recipients:
        return False
    try:
        message = EmailMessage()
        message["From"] = os.getenv("SMTP_FROM", "utility-alerts@goodyear-ap.local")
        message["To"] = ", ".join(sorted(set(recipients)))
        message["Subject"] = subject
        message.set_content(body)
        with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "1025")), timeout=5) as smtp:
            smtp.send_message(message)
        return True
    except (OSError, smtplib.SMTPException, ValueError) as exc:
        logger.error("utility_alert_email_failed", recipients=recipients, error=str(exc))
        return False


async def _user_emails(
    db: AsyncSession, plant_id: uuid.UUID, roles: tuple[UserRole, ...]
) -> list[str]:
    result = await db.execute(
        select(User.email)
        .join(UserPlant, UserPlant.user_id == User.id)
        .where(
            UserPlant.plant_id == plant_id,
            User.role.in_(roles),
            User.is_active.is_(True),
            User.notification_prefs["email"].as_boolean().is_not(False),
        )
    )
    return list(result.scalars().all())


async def _global_owner_emails(db: AsyncSession) -> list[str]:
    result = await db.execute(
        select(User.email).where(
            User.role == UserRole.owner,
            User.is_active.is_(True),
            User.notification_prefs["email"].as_boolean().is_not(False),
        )
    )
    return list(result.scalars().all())


async def _global_owner_id(db: AsyncSession) -> uuid.UUID | None:
    return (
        await db.execute(
            select(User.id).where(User.role == UserRole.owner, User.is_active.is_(True)).limit(1)
        )
    ).scalar_one_or_none()


async def _first_plant_user_id(
    db: AsyncSession, plant_id: uuid.UUID, role: UserRole
) -> uuid.UUID | None:
    return (
        await db.execute(
            select(User.id)
            .join(UserPlant, UserPlant.user_id == User.id)
            .where(
                UserPlant.plant_id == plant_id,
                User.role == role,
                User.is_active.is_(True),
            )
            .limit(1)
        )
    ).scalar_one_or_none()


async def _notify(
    alert: UtilityAlert,
    plant: Plant,
    metric_name: str,
    recipients: list[str],
    stage: int,
    now: datetime,
) -> None:
    subject = f"Utility KPI alert · {plant.name} · {metric_name} (Day {stage})"
    body = (
        f"{metric_name} is out of control at {plant.name}.\n"
        f"Consecutive red days: {stage}\n"
        f"Started: {alert.start_date.isoformat()}\n"
        f"Latest miss: {alert.last_red_date.isoformat()}\n"
        f"Reason: {alert.reason or 'Not provided'}\n"
        f"Action: {alert.action or 'Investigate and correct the KPI miss.'}\n"
    )
    if not os.getenv("SMTP_HOST"):
        alert.email_status = "not_configured"
    elif not recipients:
        alert.email_status = "no_recipients"
    else:
        alert.email_status = "sent" if _send_email(recipients, subject, body) else "failed"
    alert.last_notified_at = now


async def _process_red_streak(
    db: AsyncSession,
    plant: Plant,
    metric_key: str,
    metric_records: dict[date, UtilityDailyKpi],
    config: UtilityKpiConfig | None,
    now: datetime,
) -> int:
    local_today = now.astimezone(ZoneInfo(plant.timezone)).date()
    latest = metric_records.get(local_today)
    if latest is None or latest.is_demo or latest.plan is None or latest.actual is None:
        return 0
    latest_status, _, _ = _status(
        metric_key,
        latest.plan,
        latest.actual,
        config.red_limit_pct if config else 5.0,
    )
    if latest_status != "red":
        return 0

    consecutive = 1
    while consecutive < 3:
        prior_day = local_today - timedelta(days=consecutive)
        prior = metric_records.get(prior_day)
        if prior is None or prior.is_demo or prior.plan is None or prior.actual is None:
            break
        prior_status, _, _ = _status(
            metric_key,
            prior.plan,
            prior.actual,
            config.red_limit_pct if config else 5.0,
        )
        if prior_status != "red":
            break
        consecutive += 1

    start_date = local_today - timedelta(days=consecutive - 1)
    alert = (
        await db.execute(
            select(UtilityAlert).where(
                UtilityAlert.plant_id == plant.id,
                UtilityAlert.metric_key == metric_key,
                UtilityAlert.start_date == start_date,
                UtilityAlert.status != "resolved",
            )
        )
    ).scalar_one_or_none()
    if alert is None:
        alert = UtilityAlert(
            plant_id=plant.id,
            metric_key=metric_key,
            start_date=start_date,
            last_red_date=local_today,
            owner_user_id=(
                config.owner_user_id
                if config and config.owner_user_id
                else await _global_owner_id(db)
            ),
            reason=latest.reason,
            action="Investigate and correct the KPI miss.",
            due_date=local_today + timedelta(days=1),
            status="open",
        )
        db.add(alert)
        await db.flush()
    alert.last_red_date = local_today
    stage_changed = consecutive > alert.notification_stage
    alert.notification_stage = max(alert.notification_stage, consecutive)
    if stage_changed or (
        alert.email_status not in {"sent", "no_recipients"}
        and (
            alert.last_notified_at is None or now - alert.last_notified_at >= timedelta(minutes=15)
        )
    ):
        recipients = list(config.email_recipients) if config else []
        if config and config.owner_user_id:
            owner_email = (
                await db.execute(
                    select(User.email).where(
                        User.id == config.owner_user_id, User.is_active.is_(True)
                    )
                )
            ).scalar_one_or_none()
            if owner_email:
                recipients.append(owner_email)
        if not (config and config.owner_user_id):
            recipients.extend(await _global_owner_emails(db))
        if consecutive >= 3:
            recipients.extend(await _user_emails(db, plant.id, (UserRole.plant_manager,)))
        elif consecutive == 2:
            recipients.extend(await _user_emails(db, plant.id, (UserRole.supervisor,)))
        metric_name = next(metric["name"] for metric in METRICS if metric["key"] == metric_key)
        await _notify(alert, plant, metric_name, recipients, consecutive, now)
    return 1


async def process_utility_alerts(db: AsyncSession, now: datetime | None = None) -> int:
    now = now or datetime.now(UTC)
    plants = (
        (await db.execute(select(Plant).where(Plant.status == PlantStatus.active))).scalars().all()
    )
    configs = (await db.execute(select(UtilityKpiConfig))).scalars().all()
    config_by_key = {config.metric_key: config for config in configs}
    alerts_created_or_updated = 0

    for plant in plants:
        local_now = now.astimezone(ZoneInfo(plant.timezone))
        local_today = local_now.date()
        period_start = local_today - timedelta(days=2)
        rows = (
            (
                await db.execute(
                    select(UtilityDailyKpi).where(
                        UtilityDailyKpi.plant_id == plant.id,
                        UtilityDailyKpi.day >= period_start,
                        UtilityDailyKpi.day <= local_today,
                    )
                )
            )
            .scalars()
            .all()
        )
        by_metric: dict[str, dict[date, UtilityDailyKpi]] = {}
        for row in rows:
            by_metric.setdefault(row.metric_key, {})[row.day] = row
        for metric_key in METRIC_KEYS:
            alerts_created_or_updated += await _process_red_streak(
                db,
                plant,
                metric_key,
                by_metric.get(metric_key, {}),
                config_by_key.get(metric_key),
                now,
            )

        if local_now.time() >= time(10, 0):
            current_records = [row for row in rows if row.day == local_today]
            complete = {
                row.metric_key
                for row in current_records
                if row.metric_key in METRIC_KEYS and row.plan is not None and row.actual is not None
            }
            if len(complete) < len(METRIC_KEYS):
                missing = (
                    await db.execute(
                        select(UtilityAlert).where(
                            UtilityAlert.plant_id == plant.id,
                            UtilityAlert.metric_key == "data_missing",
                            UtilityAlert.start_date == local_today,
                            UtilityAlert.status != "resolved",
                        )
                    )
                ).scalar_one_or_none()
                if missing is None:
                    missing = UtilityAlert(
                        plant_id=plant.id,
                        metric_key="data_missing",
                        start_date=local_today,
                        last_red_date=local_today,
                        severity="amber",
                        owner_user_id=await _first_plant_user_id(db, plant.id, UserRole.supervisor),
                        reason=f"Daily KPI data is missing for {len(METRIC_KEYS) - len(complete)} parameters.",
                        action="Enter the missing daily plan and actual values.",
                        due_date=local_today,
                        status="open",
                    )
                    db.add(missing)
                    await db.flush()
                if missing.email_status != "sent" and (
                    missing.last_notified_at is None
                    or now - missing.last_notified_at >= timedelta(minutes=15)
                ):
                    recipients = await _user_emails(db, plant.id, (UserRole.supervisor,))
                    await _notify(missing, plant, "Missing daily data", recipients, 1, now)
                alerts_created_or_updated += 1

    await db.commit()
    return alerts_created_or_updated
