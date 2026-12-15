import math
import uuid
from calendar import monthrange
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_allowed_plant_ids, get_current_user, require_roles, verify_plant_access
from app.db.session import get_db
from app.models.plant import Plant
from app.models.utility import UtilityAlert, UtilityDailyKpi, UtilityKpiConfig, UtilityProduction
from app.models.user import User, UserRole
from app.schemas.utility import (
    UtilityAlertUpdate,
    UtilityConfigInput,
    UtilityRecordBatch,
    UtilityRecordInput,
    UtilityProductionBatch,
    UtilityProductionInput,
)

router = APIRouter(prefix="/utility", tags=["Utility KPIs"])

METRICS = [
    {
        "key": "energy_btu_lb",
        "name": "Energy",
        "unit": "BTU/lb",
        "direction": "lower",
        "kind": "ratio",
    },
    {"key": "water_kl_mt", "name": "Water", "unit": "KL/MT", "direction": "lower", "kind": "ratio"},
    {
        "key": "absolute_cost_m",
        "name": "Absolute cost",
        "unit": "$M",
        "direction": "lower",
        "kind": "sum",
    },
    {
        "key": "specific_cost_usd_mt",
        "name": "Specific cost",
        "unit": "$/MT",
        "direction": "lower",
        "kind": "ratio",
    },
    {
        "key": "energy_price_usd_mmbtu",
        "name": "Energy price",
        "unit": "$/MMBTU",
        "direction": "lower",
        "kind": "ratio",
    },
    {
        "key": "renewable_energy_pct",
        "name": "Renewable energy",
        "unit": "%",
        "direction": "higher",
        "kind": "ratio",
    },
    {
        "key": "carbon_emission_tco2e",
        "name": "Carbon emission",
        "unit": "tCO2e",
        "direction": "lower",
        "kind": "sum",
    },
    {
        "key": "electricity_kwh",
        "name": "Electricity",
        "unit": "kWh",
        "direction": "lower",
        "kind": "sum",
    },
    {"key": "steam_mt", "name": "Steam", "unit": "MT", "direction": "lower", "kind": "sum"},
    {"key": "n2_nm3", "name": "N2", "unit": "Nm3", "direction": "lower", "kind": "sum"},
    {
        "key": "compressed_air_nm3",
        "name": "Compressed air",
        "unit": "Nm3",
        "direction": "lower",
        "kind": "sum",
    },
    {"key": "leaks_count", "name": "Leaks", "unit": "number", "direction": "lower", "kind": "sum"},
    {
        "key": "utility_downtime_min",
        "name": "Utility downtime",
        "unit": "min",
        "direction": "lower",
        "kind": "sum",
    },
]

PLANT_ALIASES = {
    "AUR": ("AUR", "Aurangabad"),
    "BALL": ("BAL", "Ballabgarh"),
    "GRT": ("QIN", "Qingdao"),
    "CKT": ("KUN", "Kunshan"),
    "PUL": ("PUL", "Pulandian"),
    "THAI": ("THA", "Thailand"),
    "INDO": ("IDN", "Indonesia"),
}
CODE_BY_DB_CODE = {database_code: code for code, (database_code, _) in PLANT_ALIASES.items()}
METRIC_BY_KEY = {metric["key"]: metric for metric in METRICS}
RATIO_METRICS = {metric["key"] for metric in METRICS if metric["kind"] == "ratio"}


def _month_bounds(month: str) -> tuple[date, date]:
    try:
        year, month_number = (int(part) for part in month.split("-"))
        start = date(year, month_number, 1)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="Month must use YYYY-MM format") from exc
    return start, date(year, month_number, monthrange(year, month_number)[1])


def _plant_code(plant: Plant) -> str:
    return CODE_BY_DB_CODE.get(plant.code, plant.code)


def _status(
    metric_key: str, plan: float | None, actual: float | None, limit_pct: float
) -> tuple[str, float | None, float | None]:
    if plan is None or actual is None:
        return "no_data", None, None
    direction = METRIC_BY_KEY[metric_key]["direction"]
    variance = (actual - plan) if direction == "lower" else (plan - actual)
    variance_pct = variance / abs(plan) * 100 if plan else None
    if variance <= 0:
        return "met", variance, variance_pct
    if variance_pct is None or variance_pct > limit_pct:
        return "red", variance, variance_pct
    return "amber", variance, variance_pct


def _aggregate(
    values: list[tuple[float | None, float | None]],
    weighted: bool,
    expected_count: int | None = None,
) -> float | None:
    present = [(value, production) for value, production in values if value is not None]
    if not present or (expected_count is not None and len(present) != expected_count):
        return None
    if weighted:
        weighted_values = [
            (value, production) for value, production in present if production and production > 0
        ]
        if expected_count is not None and len(weighted_values) != expected_count:
            return None
        denominator = sum(production for _, production in weighted_values)
        if not denominator:
            return None
        return sum(value * production for value, production in weighted_values) / denominator
    return sum(value for value, _ in present)


def _record_dict(record: UtilityDailyKpi, limit_pct: float, plant_code: str) -> dict:
    metric = METRIC_BY_KEY[record.metric_key]
    status_value, variance, variance_pct = _status(
        record.metric_key, record.plan, record.actual, limit_pct
    )
    unusual = bool(
        record.plan is not None
        and record.actual is not None
        and record.plan > 0
        and (record.actual > record.plan * 10 or record.actual < 0)
    )
    return {
        "id": str(record.id),
        "plant_code": plant_code,
        "day": record.day.isoformat(),
        "metric_key": record.metric_key,
        "name": metric["name"],
        "unit": metric["unit"],
        "direction": metric["direction"],
        "plan": record.plan,
        "actual": record.actual,
        "variance": variance,
        "variance_pct": variance_pct,
        "status": status_value,
        "reason": record.reason,
        "is_demo": record.is_demo,
        "approved": record.approved_at is not None,
        "unusual": unusual,
    }


@router.get("/dashboard")
async def utility_dashboard(
    month: str = Query(default="2026-12", pattern=r"^\d{4}-\d{2}$"),
    plant_code: str = Query(default="AP"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    month_start, month_end = _month_bounds(month)
    allowed_ids = await get_allowed_plant_ids(current_user, db)
    all_plants = (await db.execute(select(Plant).order_by(Plant.code))).scalars().all()
    if allowed_ids is not None:
        visible_plants = [plant for plant in all_plants if plant.id in allowed_ids]
    else:
        visible_plants = all_plants
    plant_by_code = {_plant_code(plant): plant for plant in all_plants}
    selected_code = plant_code.upper()

    if selected_code != "AP":
        selected_plant = plant_by_code.get(selected_code)
        if selected_plant is None:
            raise HTTPException(status_code=404, detail="Plant not found")
        await verify_plant_access(selected_plant.id, current_user, db)
        selected_ids = [selected_plant.id]
    else:
        if current_user.role not in (UserRole.owner, UserRole.plant_manager):
            raise HTTPException(
                status_code=403,
                detail="Only a Plant Manager or Owner can view the AP summary",
            )
        selected_plant = None
        selected_ids = [plant.id for plant in all_plants]

    entries = (
        (
            await db.execute(
                select(UtilityDailyKpi)
                .where(
                    UtilityDailyKpi.plant_id.in_(selected_ids),
                    UtilityDailyKpi.day >= month_start,
                    UtilityDailyKpi.day <= month_end,
                )
                .order_by(UtilityDailyKpi.day, UtilityDailyKpi.metric_key)
            )
        )
        .scalars()
        .all()
    )
    production_ids = list({*selected_ids, *(plant.id for plant in visible_plants)})
    production_rows = (
        (
            await db.execute(
                select(UtilityProduction).where(
                    UtilityProduction.plant_id.in_(production_ids),
                    UtilityProduction.day >= month_start,
                    UtilityProduction.day <= month_end,
                )
            )
        )
        .scalars()
        .all()
    )
    production = {(row.plant_id, row.day): row.production_mt for row in production_rows}
    plant_by_id = {plant.id: plant for plant in all_plants}
    configs = (await db.execute(select(UtilityKpiConfig))).scalars().all()
    config_by_key = {config.metric_key: config for config in configs}

    if selected_code == "AP":
        grouped: dict[tuple[date, str], list[tuple[UtilityDailyKpi, float | None]]] = {}
        for record in entries:
            grouped.setdefault((record.day, record.metric_key), []).append(
                (record, production.get((record.plant_id, record.day)))
            )
        normalized_records = []
        for (day, metric_key), records in sorted(grouped.items()):
            weighted = metric_key in RATIO_METRICS
            plan = _aggregate(
                [(record.plan, weight) for record, weight in records],
                weighted,
                len(selected_ids),
            )
            actual = _aggregate(
                [(record.actual, weight) for record, weight in records],
                weighted,
                len(selected_ids),
            )
            day_production = sum(weight for _, weight in records if weight is not None)
            limit = config_by_key.get(metric_key)
            status_value, variance, variance_pct = _status(
                metric_key, plan, actual, limit.red_limit_pct if limit else 5.0
            )
            normalized_records.append(
                {
                    "id": f"AP-{metric_key}-{day.isoformat()}",
                    "plant_code": "AP",
                    "day": day.isoformat(),
                    "metric_key": metric_key,
                    "name": METRIC_BY_KEY[metric_key]["name"],
                    "unit": METRIC_BY_KEY[metric_key]["unit"],
                    "direction": METRIC_BY_KEY[metric_key]["direction"],
                    "plan": plan,
                    "actual": actual,
                    "production_mt": day_production,
                    "variance": variance,
                    "variance_pct": variance_pct,
                    "status": status_value,
                    "reason": "",
                    "is_demo": all(record.is_demo for record, _ in records),
                    "approved": all(record.approved_at is not None for record, _ in records),
                    "unusual": any(
                        record.plan
                        and record.actual is not None
                        and record.actual > record.plan * 10
                        for record, _ in records
                    ),
                }
            )
        normalized_entries = normalized_records
    else:
        normalized_entries = [
            _record_dict(
                record,
                config_by_key.get(record.metric_key).red_limit_pct
                if config_by_key.get(record.metric_key)
                else 5.0,
                selected_code,
            )
            for record in entries
        ]
        for normalized, record in zip(normalized_entries, entries, strict=True):
            normalized["production_mt"] = production.get((record.plant_id, record.day))

    visible_plant_ids = {plant.id for plant in visible_plants}
    if selected_code == "AP":
        visible_record_rows = [record for record in entries if record.plant_id in visible_plant_ids]
    else:
        visible_record_rows = (
            (
                await db.execute(
                    select(UtilityDailyKpi)
                    .where(
                        UtilityDailyKpi.plant_id.in_(visible_plant_ids),
                        UtilityDailyKpi.day >= month_start,
                        UtilityDailyKpi.day <= month_end,
                    )
                    .order_by(UtilityDailyKpi.day, UtilityDailyKpi.metric_key)
                )
            )
            .scalars()
            .all()
        )
    plant_records = [
        _record_dict(
            record,
            config_by_key.get(record.metric_key).red_limit_pct
            if config_by_key.get(record.metric_key)
            else 5.0,
            _plant_code(plant_by_id[record.plant_id]),
        )
        | {"production_mt": production.get((record.plant_id, record.day))}
        for record in visible_record_rows
    ]
    visible_production = [
        {
            "plant_code": _plant_code(plant_by_id[row.plant_id]),
            "day": row.day.isoformat(),
            "production_mt": row.production_mt,
        }
        for row in production_rows
        if row.plant_id in visible_plant_ids
    ]

    visible_codes = {_plant_code(plant) for plant in visible_plants}
    plant_summaries = []
    summary_entries = entries
    if selected_code != "AP" and visible_plants:
        summary_entries = (
            (
                await db.execute(
                    select(UtilityDailyKpi).where(
                        UtilityDailyKpi.plant_id.in_([plant.id for plant in visible_plants]),
                        UtilityDailyKpi.day >= month_start,
                        UtilityDailyKpi.day <= month_end,
                    )
                )
            )
            .scalars()
            .all()
        )
    summary_plants = visible_plants
    for plant in summary_plants:
        plant_entries = [record for record in summary_entries if record.plant_id == plant.id]
        today = max((record.day for record in plant_entries), default=None)
        todays_records = [record for record in plant_entries if record.day == today]
        met = missed = no_data = 0
        for record in todays_records:
            item_status, _, _ = _status(
                record.metric_key,
                record.plan,
                record.actual,
                config_by_key.get(record.metric_key).red_limit_pct
                if config_by_key.get(record.metric_key)
                else 5.0,
            )
            met += item_status == "met"
            missed += item_status in ("amber", "red")
            no_data += item_status == "no_data"
        plant_summaries.append(
            {
                "code": _plant_code(plant),
                "name": PLANT_ALIASES.get(plant.code, (plant.code, plant.name))[1],
                "today": today.isoformat() if today else None,
                "met": met,
                "missed": missed,
                "no_data": max(0, len(METRICS) - len(todays_records)) + no_data,
            }
        )

    config_response = []
    for metric in METRICS:
        config = config_by_key.get(metric["key"])
        config_response.append(
            {
                **metric,
                "amber_limit_pct": config.amber_limit_pct if config else 5.0,
                "red_limit_pct": config.red_limit_pct if config else 5.0,
                "owner_user_id": str(config.owner_user_id)
                if config and config.owner_user_id
                else None,
                "email_recipients": config.email_recipients
                if current_user.role == UserRole.owner and config
                else [],
            }
        )

    return {
        "month": month,
        "selected_code": selected_code,
        "review_date": min(date.today(), month_end).isoformat(),
        "metrics": METRICS,
        "records": normalized_entries,
        "plant_records": plant_records,
        "production": visible_production,
        "plants": [
            {
                "id": str(plant.id),
                "code": _plant_code(plant),
                "name": PLANT_ALIASES.get(plant.code, (plant.code, plant.name))[1],
            }
            for plant in visible_plants
        ],
        "plant_summaries": plant_summaries,
        "configs": config_response,
        "role": current_user.role.value,
        "user": {
            "id": str(current_user.id),
            "name": current_user.name,
            "email": current_user.email,
        },
        "days_in_month": monthrange(month_start.year, month_start.month)[1],
        "visible_codes": sorted(visible_codes),
    }


def _validate_record(payload: UtilityRecordInput) -> None:
    if payload.metric_key not in METRIC_BY_KEY:
        raise HTTPException(status_code=422, detail=f"Unknown KPI: {payload.metric_key}")
    if payload.plan is not None and (not math.isfinite(payload.plan) or payload.plan < 0):
        raise HTTPException(status_code=422, detail="Plan must be a finite non-negative number")
    if payload.actual is not None and (not math.isfinite(payload.actual) or payload.actual < 0):
        raise HTTPException(status_code=422, detail="Actual must be a finite non-negative number")
    if payload.metric_key == "renewable_energy_pct":
        if any(value is not None and value > 100 for value in (payload.plan, payload.actual)):
            raise HTTPException(
                status_code=422, detail="Renewable energy values cannot exceed 100%"
            )


async def _upsert_record(
    payload: UtilityRecordInput, user: User, db: AsyncSession
) -> UtilityDailyKpi:
    _validate_record(payload)
    if payload.day < date(2026, 12, 1):
        raise HTTPException(status_code=422, detail="Utility data is enabled from December 2026")
    db_code = PLANT_ALIASES.get(payload.plant_code.upper(), (None,))[0]
    if db_code is None:
        raise HTTPException(status_code=404, detail="Plant not found")
    plant = (await db.execute(select(Plant).where(Plant.code == db_code))).scalar_one_or_none()
    if plant is None:
        raise HTTPException(status_code=404, detail="Plant not found")
    await verify_plant_access(plant.id, user, db)
    record = (
        await db.execute(
            select(UtilityDailyKpi).where(
                UtilityDailyKpi.plant_id == plant.id,
                UtilityDailyKpi.day == payload.day,
                UtilityDailyKpi.metric_key == payload.metric_key,
            )
        )
    ).scalar_one_or_none()
    if record is None:
        record = UtilityDailyKpi(
            plant_id=plant.id,
            day=payload.day,
            metric_key=payload.metric_key,
            is_demo=False,
        )
        db.add(record)
    elif record.approved_at and user.role != UserRole.owner:
        raise HTTPException(status_code=409, detail="Approved data cannot be edited")
    record.plan = payload.plan
    record.actual = payload.actual
    record.reason = payload.reason
    record.updated_by = user.id
    record.is_demo = False
    record.approved_by = None
    record.approved_at = None
    return record


@router.put("/records")
async def update_utility_record(
    payload: UtilityRecordInput,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    record = await _upsert_record(payload, current_user, db)
    await db.commit()
    return {"id": str(record.id), "saved": True}


@router.post("/records/bulk")
async def bulk_update_utility_records(
    payload: UtilityRecordBatch,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    saved = []
    for item in payload.records:
        record = await _upsert_record(item, current_user, db)
        saved.append(str(record.id))
    await db.commit()
    return {"saved_count": len(saved), "ids": saved}


@router.put("/production")
async def update_utility_production(
    payload: UtilityProductionInput,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    await _upsert_production(payload, current_user, db)
    await db.commit()
    return {"saved": True}


async def _upsert_production(
    payload: UtilityProductionInput, current_user: User, db: AsyncSession
) -> UtilityProduction:
    if not math.isfinite(payload.production_mt):
        raise HTTPException(
            status_code=422, detail="Production must be a finite non-negative number"
        )
    if payload.day < date(2026, 12, 1):
        raise HTTPException(status_code=422, detail="Utility data is enabled from December 2026")
    db_code = PLANT_ALIASES.get(payload.plant_code.upper(), (None,))[0]
    if db_code is None:
        raise HTTPException(status_code=404, detail="Plant not found")
    plant = (await db.execute(select(Plant).where(Plant.code == db_code))).scalar_one_or_none()
    if plant is None:
        raise HTTPException(status_code=404, detail="Plant not found")
    await verify_plant_access(plant.id, current_user, db)
    record = (
        await db.execute(
            select(UtilityProduction).where(
                UtilityProduction.plant_id == plant.id,
                UtilityProduction.day == payload.day,
            )
        )
    ).scalar_one_or_none()
    if record is None:
        record = UtilityProduction(
            plant_id=plant.id, day=payload.day, production_mt=payload.production_mt
        )
        db.add(record)
    else:
        record.production_mt = payload.production_mt
        record.is_demo = False
    return record


@router.post("/production/bulk")
async def bulk_update_utility_production(
    payload: UtilityProductionBatch,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    for item in payload.records:
        await _upsert_production(item, current_user, db)
    await db.commit()
    return {"saved_count": len(payload.records)}


@router.post("/records/{record_id}/approve")
async def approve_utility_record(
    record_id: uuid.UUID,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    record = (
        await db.execute(select(UtilityDailyKpi).where(UtilityDailyKpi.id == record_id))
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=404, detail="KPI record not found")
    await verify_plant_access(record.plant_id, current_user, db)
    record.approved_by = current_user.id
    record.approved_at = datetime.now(timezone.utc)
    await db.commit()
    return {"id": str(record.id), "approved": True}


@router.put("/config")
async def update_utility_config(
    payload: UtilityConfigInput,
    current_user: User = Depends(require_roles(UserRole.owner)),
    db: AsyncSession = Depends(get_db),
):
    if payload.metric_key not in METRIC_BY_KEY:
        raise HTTPException(status_code=422, detail="Unknown KPI")
    config = (
        await db.execute(
            select(UtilityKpiConfig).where(UtilityKpiConfig.metric_key == payload.metric_key)
        )
    ).scalar_one_or_none()
    if config is None:
        config = UtilityKpiConfig(metric_key=payload.metric_key)
        db.add(config)
    if payload.owner_user_id is not None:
        owner = (
            await db.execute(
                select(User).where(User.id == payload.owner_user_id, User.is_active.is_(True))
            )
        ).scalar_one_or_none()
        if owner is None:
            raise HTTPException(status_code=404, detail="KPI owner not found")
    recipients = [email.strip().lower() for email in payload.email_recipients if email.strip()]
    if any("@" not in email for email in recipients):
        raise HTTPException(
            status_code=422, detail="Every email recipient must be a valid email address"
        )
    config.amber_limit_pct = payload.amber_limit_pct
    config.red_limit_pct = payload.red_limit_pct
    config.owner_user_id = payload.owner_user_id
    config.email_recipients = recipients
    await db.commit()
    return {"metric_key": payload.metric_key, "saved": True}


@router.get("/alerts")
async def list_utility_alerts(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed_ids = await get_allowed_plant_ids(current_user, db)
    stmt = (
        select(UtilityAlert, Plant, User)
        .join(Plant, Plant.id == UtilityAlert.plant_id)
        .outerjoin(User, User.id == UtilityAlert.owner_user_id)
        .where(UtilityAlert.status != "resolved")
        .order_by(UtilityAlert.created_at.desc())
    )
    if allowed_ids is not None:
        if not allowed_ids:
            return []
        stmt = stmt.where(UtilityAlert.plant_id.in_(allowed_ids))
    rows = (await db.execute(stmt)).all()
    return [
        {
            "id": str(alert.id),
            "plant_code": _plant_code(plant),
            "plant_name": PLANT_ALIASES.get(plant.code, (plant.code, plant.name))[1],
            "metric_key": alert.metric_key,
            "metric_name": METRIC_BY_KEY.get(alert.metric_key, {}).get("name", "Missing data"),
            "start_date": alert.start_date.isoformat(),
            "last_red_date": alert.last_red_date.isoformat(),
            "severity": alert.severity,
            "owner": owner.name if owner else "Unassigned",
            "owner_user_id": str(alert.owner_user_id) if alert.owner_user_id else None,
            "reason": alert.reason,
            "action": alert.action,
            "due_date": alert.due_date.isoformat() if alert.due_date else None,
            "status": alert.status,
            "notification_stage": alert.notification_stage,
            "email_status": alert.email_status,
            "created_at": alert.created_at.isoformat(),
        }
        for alert, plant, owner in rows
    ]


@router.patch("/alerts/{alert_id}")
async def update_utility_alert(
    alert_id: uuid.UUID,
    payload: UtilityAlertUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    alert = (
        await db.execute(select(UtilityAlert).where(UtilityAlert.id == alert_id))
    ).scalar_one_or_none()
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    await verify_plant_access(alert.plant_id, current_user, db)
    if current_user.role not in (UserRole.owner, UserRole.supervisor, UserRole.plant_manager):
        raise HTTPException(status_code=403, detail="Your role cannot update utility alerts")
    if payload.status is not None:
        if payload.status not in {"open", "in_progress", "resolved"}:
            raise HTTPException(status_code=422, detail="Invalid alert status")
        if payload.status == "resolved" and current_user.role not in (
            UserRole.owner,
            UserRole.plant_manager,
        ):
            raise HTTPException(
                status_code=403, detail="Only a Plant Manager or Owner can close an alert"
            )
        alert.status = payload.status
        alert.resolved_at = datetime.now(timezone.utc) if payload.status == "resolved" else None
    for field in ("reason", "action", "due_date"):
        value = getattr(payload, field)
        if value is not None:
            setattr(alert, field, value)
    await db.commit()
    return {"id": str(alert.id), "updated": True}
