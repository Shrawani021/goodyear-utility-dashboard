import uuid
from datetime import UTC, datetime, timedelta

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import record_audit
from app.models.alerts import Alert, AlertNotification, AlertSeverity, AlertStatus, EscalationPolicy
from app.models.boiler import Boiler
from app.models.user import User, UserRole
from app.notifications.providers import get_provider
from app.services.redis_client import publish_ws_event, redis_client

logger = structlog.get_logger()

DEFAULT_LEVELS = [
    {
        "level": 1,
        "role": "supervisor",
        "notify_channels": ["in_app", "push", "sms"],
        "ack_timeout_min": 5,
        "fix_timeout_min": 15,
        "repeat_every_min": 5,
    },
    {
        "level": 2,
        "role": "plant_manager",
        "notify_channels": ["in_app", "email", "whatsapp"],
        "ack_timeout_min": 10,
        "fix_timeout_min": 20,
        "repeat_every_min": 5,
    },
    {
        "level": 3,
        "role": "owner",
        "notify_channels": ["in_app", "email", "sms", "whatsapp"],
        "ack_timeout_min": 10,
        "fix_timeout_min": 30,
        "repeat_every_min": 10,
    },
]


async def get_time_scale() -> float:
    try:
        val = await redis_client.get("demo:time_scale")
        return max(float(val), 1.0) if val else 1.0
    except Exception:
        return 1.0


async def _get_policy_levels(db: AsyncSession, plant_id: uuid.UUID, severity: AlertSeverity) -> list[dict]:
    policy = (
        await db.execute(
            select(EscalationPolicy).where(
                EscalationPolicy.plant_id == plant_id,
                EscalationPolicy.severity == severity,
            )
        )
    ).scalar_one_or_none()
    if policy is None:
        policy = (
            await db.execute(
                select(EscalationPolicy).where(
                    EscalationPolicy.scope == "global",
                    EscalationPolicy.severity == severity,
                )
            )
        ).scalar_one_or_none()
    return list(policy.levels) if policy else DEFAULT_LEVELS


async def _resolve_recipients_for_level(
    db: AsyncSession, boiler: Boiler, level_role: str
) -> list[User]:
    recipients: list[User] = []
    if level_role == "supervisor" and boiler.supervisor_id:
        u = (await db.execute(select(User).where(User.id == boiler.supervisor_id))).scalar_one_or_none()
        if u and u.is_active:
            recipients.append(u)
    if (level_role == "plant_manager" or not recipients) and boiler.manager_id:
        u = (await db.execute(select(User).where(User.id == boiler.manager_id))).scalar_one_or_none()
        if u and u.is_active:
            recipients.append(u)
    if level_role == "owner" or not recipients:
        owners = (await db.execute(select(User).where(User.role == UserRole.owner, User.is_active.is_(True)))).scalars().all()
        recipients.extend(owners)
    # Deduplicate
    seen: set[uuid.UUID] = set()
    unique: list[User] = []
    for u in recipients:
        if u.id not in seen:
            seen.add(u.id)
            unique.append(u)
    return unique


async def _dispatch_for_level(db: AsyncSession, alert: Alert, boiler: Boiler, level_cfg: dict) -> None:
    level_num = level_cfg.get("level", alert.current_level)
    role_name = level_cfg.get("role", "supervisor")
    channels = level_cfg.get("notify_channels", ["in_app"])
    recipients = await _resolve_recipients_for_level(db, boiler, role_name)

    subject = f"[L{level_num} {alert.severity.value.upper()}] {alert.title}"
    body = (
        f"Boiler: {boiler.tag}\n"
        f"Alert: {alert.title}\n"
        f"Severity: {alert.severity.value}\n"
        f"Level: {level_num}\n"
        f"Opened at: {alert.opened_at.isoformat()}\n"
        f"Details: {alert.description}\n"
        f"Link: http://localhost:5173/alerts?id={alert.id}\n"
    )

    for user in recipients:
        for ch in channels:
            provider = get_provider(ch)
            target = user.email if ch == "email" else (user.phone or user.email)
            delivered = provider.send(to=target, subject=subject, body=body, channel=ch)
            db.add(
                AlertNotification(
                    id=uuid.uuid4(),
                    alert_id=alert.id,
                    level=level_num,
                    user_id=user.id,
                    channel=ch,
                    delivered=delivered,
                )
            )
            await publish_ws_event(
                f"ws:user:{user.id}",
                {
                    "type": "notification",
                    "data": {
                        "alert_id": str(alert.id),
                        "level": level_num,
                        "channel": ch,
                        "title": subject,
                        "boiler_tag": boiler.tag,
                        "severity": alert.severity.value,
                    },
                },
            )


async def initialize_alert_escalation(db: AsyncSession, alert: Alert, boiler: Boiler) -> None:
    levels = await _get_policy_levels(db, boiler.plant_id, alert.severity)
    lvl1 = next((l for l in levels if l["level"] == 1), levels[0])
    scale = await get_time_scale()
    ack_seconds = max((lvl1.get("ack_timeout_min", 5) * 60.0) / scale, 2.0)

    alert.current_level = 1
    alert.next_escalation_at = alert.opened_at + timedelta(seconds=ack_seconds)
    await _dispatch_for_level(db, alert, boiler, lvl1)

    timeline = list(alert.timeline or [])
    timeline.append(
        {
            "at": datetime.now(UTC).isoformat(),
            "event": "notified",
            "detail": f"Level 1 notification sent ({lvl1.get('role')})",
            "actor": "escalation-engine",
        }
    )
    alert.timeline = timeline


async def process_due_escalations(db: AsyncSession, now: datetime | None = None) -> int:
    """Durable, idempotent escalation processor safe across restarts."""
    now = now or datetime.now(UTC)
    stmt = (
        select(Alert)
        .where(
            Alert.status.in_([AlertStatus.open, AlertStatus.acknowledged, AlertStatus.escalated]),
            Alert.next_escalation_at.is_not(None),
            Alert.next_escalation_at <= now,
        )
        .with_for_update(skip_locked=True)
    )
    due_alerts = list((await db.execute(stmt)).scalars().all())
    if not due_alerts:
        return 0

    scale = await get_time_scale()
    escalated_count = 0

    for alert in due_alerts:
        if alert.snoozed_until and alert.snoozed_until > now:
            continue

        boiler = (await db.execute(select(Boiler).where(Boiler.id == alert.boiler_id))).scalar_one_or_none()
        if boiler is None:
            alert.next_escalation_at = None
            continue

        levels = await _get_policy_levels(db, boiler.plant_id, alert.severity)
        max_level = max(l["level"] for l in levels)
        next_level = min(alert.current_level + 1, max_level)
        cfg = next((l for l in levels if l["level"] == next_level), levels[-1])

        is_repeat = alert.current_level == max_level
        alert.current_level = next_level
        alert.status = AlertStatus.escalated

        timeout_min = cfg.get("repeat_every_min", 10) if is_repeat else cfg.get("ack_timeout_min", 10)
        delay_sec = max((timeout_min * 60.0) / scale, 2.0)
        alert.next_escalation_at = now + timedelta(seconds=delay_sec)

        await _dispatch_for_level(db, alert, boiler, cfg)

        timeline = list(alert.timeline or [])
        timeline.append(
            {
                "at": now.isoformat(),
                "event": "escalated" if not is_repeat else "repeat_notification",
                "detail": f"Escalated to Level {next_level} ({cfg.get('role')})",
                "actor": "escalation-engine",
            }
        )
        alert.timeline = timeline

        await record_audit(
            db,
            user=None,
            action=f"alert.escalate_l{next_level}",
            resource_type="alert",
            resource_id=str(alert.id),
            after_state={"level": next_level, "status": alert.status.value},
        )
        await publish_ws_event(
            f"ws:plant:{boiler.plant_id}",
            {
                "type": "alert_escalated",
                "data": {
                    "id": str(alert.id),
                    "boiler_tag": boiler.tag,
                    "level": next_level,
                    "severity": alert.severity.value,
                    "next_escalation_at": alert.next_escalation_at.isoformat(),
                },
            },
        )
        escalated_count += 1

    await db.commit()
    return escalated_count
