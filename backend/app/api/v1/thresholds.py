import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles, verify_plant_access
from app.core.audit import record_audit
from app.db.session import get_db
from app.engine.rules import resolve_effective_thresholds
from app.models.boiler import Boiler
from app.models.rules import (
    ProposalStatus,
    RuleScope,
    ThresholdProfile,
    ThresholdProfileVersion,
    ThresholdProposal,
)
from app.models.user import User, UserRole

router = APIRouter(prefix="/thresholds", tags=["Thresholds & Rules"])


class ThresholdUpsert(BaseModel):
    scope: RuleScope
    scope_id: str | None = None
    metric_key: str
    warning_min: float | None = None
    warning_max: float | None = None
    critical_min: float | None = None
    critical_max: float | None = None
    rate_of_change_limit: float | None = None
    duration_seconds: int = 30
    hysteresis: float = 0.0
    is_enabled: bool = True
    change_reason: str = "Owner threshold update"


class BacktestRequest(BaseModel):
    metric_key: str
    warning_min: float | None = None
    warning_max: float | None = None
    critical_min: float | None = None
    critical_max: float | None = None
    plant_id: uuid.UUID | None = None


class ProposalCreate(BaseModel):
    plant_id: uuid.UUID
    metric_key: str
    warning_min: float | None = None
    warning_max: float | None = None
    critical_min: float | None = None
    critical_max: float | None = None
    duration_seconds: int = 30
    hysteresis: float = 0.0
    reason: str


class ProposalReview(BaseModel):
    action: str  # "approve" or "reject"


@router.get("")
async def list_thresholds(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (await db.execute(select(ThresholdProfile).order_by(ThresholdProfile.metric_key, ThresholdProfile.scope))).scalars().all()
    return [
        {
            "id": str(r.id),
            "scope": r.scope.value,
            "scope_id": r.scope_id,
            "metric_key": r.metric_key,
            "warning_min": r.warning_min,
            "warning_max": r.warning_max,
            "critical_min": r.critical_min,
            "critical_max": r.critical_max,
            "rate_of_change_limit": r.rate_of_change_limit,
            "duration_seconds": r.duration_seconds,
            "hysteresis": r.hysteresis,
            "is_enabled": r.is_enabled,
            "version": r.version,
            "updated_at": r.updated_at.isoformat(),
        }
        for r in rows
    ]


@router.get("/effective/{boiler_id}")
async def get_effective_for_boiler(
    boiler_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    boiler = (await db.execute(select(Boiler).where(Boiler.id == boiler_id))).scalar_one_or_none()
    if boiler is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Boiler not found")
    await verify_plant_access(boiler.plant_id, current_user, db)

    profiles = list((await db.execute(select(ThresholdProfile))).scalars().all())
    eff = resolve_effective_thresholds(profiles, boiler)
    return {
        k: {
            "id": str(p.id),
            "inherited_from": p.scope.value,
            "scope_id": p.scope_id,
            "warning_min": p.warning_min,
            "warning_max": p.warning_max,
            "critical_min": p.critical_min,
            "critical_max": p.critical_max,
            "duration_seconds": p.duration_seconds,
            "hysteresis": p.hysteresis,
            "version": p.version,
        }
        for k, p in eff.items()
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_or_update_threshold(
    payload: ThresholdUpsert,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.owner)),
    db: AsyncSession = Depends(get_db),
):
    existing = (
        await db.execute(
            select(ThresholdProfile).where(
                ThresholdProfile.scope == payload.scope,
                ThresholdProfile.scope_id == payload.scope_id,
                ThresholdProfile.metric_key == payload.metric_key,
            )
        )
    ).scalar_one_or_none()

    if existing is None:
        prof = ThresholdProfile(
            id=uuid.uuid4(),
            scope=payload.scope,
            scope_id=payload.scope_id,
            metric_key=payload.metric_key,
            warning_min=payload.warning_min,
            warning_max=payload.warning_max,
            critical_min=payload.critical_min,
            critical_max=payload.critical_max,
            rate_of_change_limit=payload.rate_of_change_limit,
            duration_seconds=payload.duration_seconds,
            hysteresis=payload.hysteresis,
            is_enabled=payload.is_enabled,
            version=1,
            set_by_owner_id=current_user.id,
        )
        db.add(prof)
        await db.flush()
    else:
        prof = existing
        prof.warning_min = payload.warning_min
        prof.warning_max = payload.warning_max
        prof.critical_min = payload.critical_min
        prof.critical_max = payload.critical_max
        prof.rate_of_change_limit = payload.rate_of_change_limit
        prof.duration_seconds = payload.duration_seconds
        prof.hysteresis = payload.hysteresis
        prof.is_enabled = payload.is_enabled
        prof.version += 1
        prof.set_by_owner_id = current_user.id

    snapshot = {
        "warning_min": prof.warning_min,
        "warning_max": prof.warning_max,
        "critical_min": prof.critical_min,
        "critical_max": prof.critical_max,
        "duration_seconds": prof.duration_seconds,
        "hysteresis": prof.hysteresis,
    }
    db.add(
        ThresholdProfileVersion(
            id=uuid.uuid4(),
            profile_id=prof.id,
            version=prof.version,
            snapshot=snapshot,
            changed_by=current_user.id,
            change_reason=payload.change_reason,
        )
    )
    await record_audit(
        db,
        user=current_user,
        action="threshold.publish",
        resource_type="threshold_profile",
        resource_id=str(prof.id),
        after_state=snapshot,
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return {"id": str(prof.id), "version": prof.version, "metric_key": prof.metric_key}


@router.post("/backtest")
async def backtest_threshold(
    payload: BacktestRequest,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    """Preview how many breaches the proposed threshold would trigger over the last 24h."""
    allowed_metrics = {
        "steam_pressure_bar",
        "steam_temp_c",
        "drum_level_pct",
        "flue_gas_temp_c",
        "o2_pct",
        "co_ppm",
        "efficiency_pct",
        "acoustic_db",
    }
    if payload.metric_key not in allowed_metrics:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported metric_key")

    since = datetime.now(UTC) - timedelta(hours=24)
    col = payload.metric_key
    conditions = ["t.ts >= :since", f"t.{col} IS NOT NULL"]
    params: dict = {"since": since}
    if payload.plant_id:
        await verify_plant_access(payload.plant_id, current_user, db)
        conditions.append("b.plant_id = :plant_id")
        params["plant_id"] = payload.plant_id

    warn_clauses = []
    crit_clauses = []
    if payload.warning_max is not None:
        warn_clauses.append(f"t.{col} >= :w_max")
        params["w_max"] = payload.warning_max
    if payload.warning_min is not None:
        warn_clauses.append(f"t.{col} <= :w_min")
        params["w_min"] = payload.warning_min
    if payload.critical_max is not None:
        crit_clauses.append(f"t.{col} >= :c_max")
        params["c_max"] = payload.critical_max
    if payload.critical_min is not None:
        crit_clauses.append(f"t.{col} <= :c_min")
        params["c_min"] = payload.critical_min

    warn_expr = " OR ".join(warn_clauses) if warn_clauses else "FALSE"
    crit_expr = " OR ".join(crit_clauses) if crit_clauses else "FALSE"
    where_sql = " AND ".join(conditions)

    row = (
        await db.execute(
            text(
                f"""
                SELECT
                    COUNT(*) FILTER (WHERE {warn_expr}) AS warning_hits,
                    COUNT(*) FILTER (WHERE {crit_expr}) AS critical_hits,
                    COUNT(DISTINCT t.boiler_id) FILTER (WHERE ({warn_expr}) OR ({crit_expr})) AS affected_boilers,
                    COUNT(*) AS total_samples
                FROM telemetry t
                JOIN boilers b ON b.id = t.boiler_id
                WHERE {where_sql}
                """
            ),
            params,
        )
    ).mappings().one()

    return dict(row)


@router.get("/proposals")
async def list_proposals(
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(ThresholdProposal).order_by(ThresholdProposal.created_at.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": str(r.id),
            "plant_id": str(r.plant_id),
            "metric_key": r.metric_key,
            "warning_min": r.warning_min,
            "warning_max": r.warning_max,
            "critical_min": r.critical_min,
            "critical_max": r.critical_max,
            "reason": r.reason,
            "status": r.status.value,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/proposals", status_code=status.HTTP_201_CREATED)
async def create_proposal(
    payload: ProposalCreate,
    current_user: User = Depends(require_roles(UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    await verify_plant_access(payload.plant_id, current_user, db)
    prop = ThresholdProposal(
        id=uuid.uuid4(),
        plant_id=payload.plant_id,
        proposed_by=current_user.id,
        scope=RuleScope.plant,
        scope_id=str(payload.plant_id),
        metric_key=payload.metric_key,
        warning_min=payload.warning_min,
        warning_max=payload.warning_max,
        critical_min=payload.critical_min,
        critical_max=payload.critical_max,
        duration_seconds=payload.duration_seconds,
        hysteresis=payload.hysteresis,
        reason=payload.reason,
        status=ProposalStatus.pending,
    )
    db.add(prop)
    await db.commit()
    return {"id": str(prop.id), "status": prop.status.value}


@router.post("/proposals/{proposal_id}/review")
async def review_proposal(
    proposal_id: uuid.UUID,
    payload: ProposalReview,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.owner)),
    db: AsyncSession = Depends(get_db),
):
    prop = (await db.execute(select(ThresholdProposal).where(ThresholdProposal.id == proposal_id))).scalar_one_or_none()
    if prop is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proposal not found")
    if prop.status != ProposalStatus.pending:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Proposal already reviewed")

    if payload.action == "approve":
        prop.status = ProposalStatus.approved
        prof = ThresholdProfile(
            id=uuid.uuid4(),
            scope=prop.scope,
            scope_id=prop.scope_id,
            metric_key=prop.metric_key,
            warning_min=prop.warning_min,
            warning_max=prop.warning_max,
            critical_min=prop.critical_min,
            critical_max=prop.critical_max,
            duration_seconds=prop.duration_seconds,
            hysteresis=prop.hysteresis,
            set_by_owner_id=current_user.id,
        )
        db.add(prof)
    elif payload.action == "reject":
        prop.status = ProposalStatus.rejected
    else:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid action")

    prop.reviewed_by = current_user.id
    prop.reviewed_at = datetime.now(UTC)
    await record_audit(
        db,
        user=current_user,
        action=f"threshold_proposal.{payload.action}",
        resource_type="threshold_proposal",
        resource_id=str(prop.id),
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return {"id": str(prop.id), "status": prop.status.value}
