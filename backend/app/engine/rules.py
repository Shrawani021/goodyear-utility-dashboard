import json
import uuid
from datetime import UTC, datetime
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.alerts import Alert, AlertSeverity, AlertStatus, AlertType
from app.models.boiler import Boiler, BoilerStatus
from app.models.rules import RuleScope, ThresholdProfile
from app.schemas.telemetry import TelemetryReadingIn
from app.services.redis_client import publish_ws_event, redis_client

logger = structlog.get_logger()

SCOPE_PRIORITY = {
    RuleScope.boiler: 4,
    RuleScope.boiler_type: 3,
    RuleScope.plant: 2,
    RuleScope.global_scope: 1,
}


def resolve_effective_thresholds(
    profiles: list[ThresholdProfile],
    boiler: Boiler,
) -> dict[str, ThresholdProfile]:
    """Resolve most-specific enabled threshold profile per metric for a boiler."""
    best: dict[str, tuple[int, ThresholdProfile]] = {}
    for p in profiles:
        if not p.is_enabled:
            continue
        applies = (
            p.scope == RuleScope.global_scope
            or (p.scope == RuleScope.plant and p.scope_id == str(boiler.plant_id))
            or (p.scope == RuleScope.boiler_type and p.scope_id == boiler.boiler_type.value)
            or (p.scope == RuleScope.boiler and p.scope_id == str(boiler.id))
        )
        if not applies:
            continue
        prio = SCOPE_PRIORITY[p.scope]
        current = best.get(p.metric_key)
        if current is None or prio > current[0]:
            best[p.metric_key] = (prio, p)
    return {k: v[1] for k, v in best.items()}


def evaluate_static_metric(
    value: float | None,
    profile: ThresholdProfile,
) -> AlertSeverity | None:
    if value is None:
        return None
    if (profile.critical_max is not None and value >= profile.critical_max) or (
        profile.critical_min is not None and value <= profile.critical_min
    ):
        return AlertSeverity.critical
    if (profile.warning_max is not None and value >= profile.warning_max) or (
        profile.warning_min is not None and value <= profile.warning_min
    ):
        return AlertSeverity.warning
    return None


def evaluate_mass_balance_leak(r: TelemetryReadingIn, max_dev_pct: float = 8.0) -> tuple[bool, float]:
    """Check feedwater - steam - blowdown deviation %."""
    if not r.is_running or r.feedwater_flow_tph is None or r.steam_flow_tph is None:
        return False, 0.0
    if r.feedwater_flow_tph < 1.0:
        return False, 0.0
    blowdown = r.blowdown_flow or 0.0
    loss = r.feedwater_flow_tph - r.steam_flow_tph - blowdown
    dev_pct = (loss / r.feedwater_flow_tph) * 100.0
    return dev_pct > max_dev_pct, round(dev_pct, 2)


def evaluate_flue_gas_anomaly(r: TelemetryReadingIn) -> bool:
    if not r.is_running:
        return False
    if r.flue_gas_temp_c is not None and r.flue_gas_temp_c > 250.0 and r.co_ppm is not None and r.co_ppm > 200.0:
        return True
    return False


async def _check_debounce(boiler_id: uuid.UUID, rule_key: str, breached: bool, duration_seconds: int, ts: datetime) -> bool:
    """Return True if breach has persisted for >= duration_seconds."""
    redis_key = f"rule:breach:{boiler_id}:{rule_key}"
    if not breached:
        await redis_client.delete(redis_key)
        return False
    if duration_seconds <= 0:
        return True
    existing = await redis_client.get(redis_key)
    if existing is None:
        await redis_client.set(redis_key, ts.isoformat(), ex=3600)
        return False
    first_ts = datetime.fromisoformat(existing)
    return (ts - first_ts).total_seconds() >= duration_seconds


async def _open_or_update_alert(
    db: AsyncSession,
    *,
    boiler: Boiler,
    alert_type: AlertType,
    severity: AlertSeverity,
    title: str,
    description: str,
    snapshot: dict[str, Any],
    ts: datetime,
) -> Alert | None:
    existing = (
        await db.execute(
            select(Alert).where(
                Alert.boiler_id == boiler.id,
                Alert.alert_type == alert_type,
                Alert.status.in_([AlertStatus.open, AlertStatus.acknowledged, AlertStatus.in_progress, AlertStatus.escalated]),
            )
        )
    ).scalar_one_or_none()

    if existing is not None:
        existing.occurrence_count += 1
        existing.snapshot = snapshot
        if severity == AlertSeverity.critical and existing.severity != AlertSeverity.critical:
            existing.severity = AlertSeverity.critical
        return None

    alert = Alert(
        id=uuid.uuid4(),
        boiler_id=boiler.id,
        plant_id=boiler.plant_id,
        alert_type=alert_type,
        severity=severity,
        status=AlertStatus.open,
        title=title,
        description=description,
        opened_at=ts,
        current_level=1,
        occurrence_count=1,
        snapshot=snapshot,
        timeline=[
            {
                "at": ts.isoformat(),
                "event": "opened",
                "detail": f"{title} ({severity.value})",
                "actor": "rule-engine",
            }
        ],
    )
    db.add(alert)
    boiler.status = BoilerStatus.fault
    await db.flush()

    from app.engine.escalation import initialize_alert_escalation

    await initialize_alert_escalation(db, alert, boiler)
    await publish_ws_event(
        f"ws:plant:{boiler.plant_id}",
        {
            "type": "alert_opened",
            "data": {
                "id": str(alert.id),
                "boiler_id": str(boiler.id),
                "boiler_tag": boiler.tag,
                "plant_id": str(boiler.plant_id),
                "alert_type": alert.alert_type.value,
                "severity": alert.severity.value,
                "title": alert.title,
                "current_level": alert.current_level,
                "opened_at": alert.opened_at.isoformat(),
            },
        },
    )
    return alert


async def _maybe_auto_resolve(db: AsyncSession, boiler: Boiler, alert_type: AlertType, ts: datetime) -> None:
    existing = (
        await db.execute(
            select(Alert).where(
                Alert.boiler_id == boiler.id,
                Alert.alert_type == alert_type,
                Alert.status.in_([AlertStatus.open, AlertStatus.acknowledged]),
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        return
    if existing.severity == AlertSeverity.critical:
        # Critical alerts require human "Mark fixed" note
        return
    existing.status = AlertStatus.auto_resolved
    existing.resolved_at = ts
    existing.next_escalation_at = None
    timeline = list(existing.timeline or [])
    timeline.append(
        {
            "at": ts.isoformat(),
            "event": "auto_resolved",
            "detail": "Readings returned to normal within hysteresis band",
            "actor": "rule-engine",
        }
    )
    existing.timeline = timeline


async def evaluate_telemetry_batch(
    db: AsyncSession,
    items: list[tuple[Boiler, TelemetryReadingIn]],
) -> list[Alert]:
    """Evaluate all configured rules for a batch of boiler telemetry readings."""
    if not items:
        return []

    profiles = list((await db.execute(select(ThresholdProfile).where(ThresholdProfile.is_enabled.is_(True)))).scalars().all())
    opened_alerts: list[Alert] = []

    for boiler, r in items:
        eff_profiles = resolve_effective_thresholds(profiles, boiler)
        snapshot = r.model_dump(mode="json")

        # 1. Static threshold checks
        metric_map = [
            ("steam_pressure_bar", r.steam_pressure_bar, AlertType.overpressure, "Abnormal Steam Pressure"),
            ("drum_level_pct", r.drum_level_pct, AlertType.low_water, "Abnormal Drum Water Level"),
            ("flue_gas_temp_c", r.flue_gas_temp_c, AlertType.high_flue_temp, "High Flue Gas Temperature"),
            ("efficiency_pct", r.efficiency_pct if r.is_running else None, AlertType.efficiency_drop, "Boiler Efficiency Drop"),
            ("acoustic_db", r.acoustic_db, AlertType.leak, "High Acoustic Leak Index"),
        ]
        for metric_key, val, a_type, label in metric_map:
            prof = eff_profiles.get(metric_key)
            if prof is None:
                continue
            sev = evaluate_static_metric(val, prof)
            ready = await _check_debounce(boiler.id, f"static:{metric_key}", sev is not None, prof.duration_seconds, r.ts)
            if sev is not None and ready:
                created = await _open_or_update_alert(
                    db,
                    boiler=boiler,
                    alert_type=a_type,
                    severity=sev,
                    title=f"{boiler.tag}: {label} ({val})",
                    description=f"{metric_key}={val} breached threshold profile.",
                    snapshot=snapshot,
                    ts=r.ts,
                )
                if created:
                    opened_alerts.append(created)
            elif sev is None:
                await _maybe_auto_resolve(db, boiler, a_type, r.ts)

        # 2. Mass-balance steam/water leak rule
        is_leak, dev_pct = evaluate_mass_balance_leak(r, max_dev_pct=8.0)
        leak_ready = await _check_debounce(boiler.id, "mass_balance_leak", is_leak, 10, r.ts)
        if is_leak and leak_ready:
            created = await _open_or_update_alert(
                db,
                boiler=boiler,
                alert_type=AlertType.leak,
                severity=AlertSeverity.critical,
                title=f"{boiler.tag}: Mass-Balance Steam/Water Leak ({dev_pct}% loss)",
                description=f"Feedwater ({r.feedwater_flow_tph} tph) exceeds steam ({r.steam_flow_tph} tph) by {dev_pct}%.",
                snapshot=snapshot,
                ts=r.ts,
            )
            if created:
                opened_alerts.append(created)

        # 3. Rate-of-change pressure drop while firing
        prev_key = f"boiler:prev:{boiler.id}"
        prev_raw = await redis_client.get(prev_key)
        if r.steam_pressure_bar is not None:
            await redis_client.set(
                prev_key,
                json.dumps({"ts": r.ts.isoformat(), "pressure": r.steam_pressure_bar}),
                ex=600,
            )
        if prev_raw and r.is_running and r.steam_pressure_bar is not None:
            prev = json.loads(prev_raw)
            dt_min = max((r.ts - datetime.fromisoformat(prev["ts"])).total_seconds() / 60.0, 0.05)
            drop_rate = (prev["pressure"] - r.steam_pressure_bar) / dt_min
            roc_limit = (eff_profiles.get("steam_pressure_bar").rate_of_change_limit if eff_profiles.get("steam_pressure_bar") else None) or 1.5
            if drop_rate > roc_limit:
                created = await _open_or_update_alert(
                    db,
                    boiler=boiler,
                    alert_type=AlertType.leak,
                    severity=AlertSeverity.critical,
                    title=f"{boiler.tag}: Rapid Pressure Drop ({drop_rate:.2f} bar/min)",
                    description=f"Pressure dropped at {drop_rate:.2f} bar/min while firing (limit {roc_limit}).",
                    snapshot=snapshot,
                    ts=r.ts,
                )
                if created:
                    opened_alerts.append(created)

        # 4. Flue gas anomaly
        if evaluate_flue_gas_anomaly(r):
            created = await _open_or_update_alert(
                db,
                boiler=boiler,
                alert_type=AlertType.high_flue_temp,
                severity=AlertSeverity.warning,
                title=f"{boiler.tag}: Flue Gas Combustion Anomaly",
                description=f"High flue temp ({r.flue_gas_temp_c}°C) with elevated CO ({r.co_ppm} ppm).",
                snapshot=snapshot,
                ts=r.ts,
            )
            if created:
                opened_alerts.append(created)

    return opened_alerts
