import math
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_allowed_plant_ids, get_current_user, require_roles, verify_plant_access
from app.core.audit import record_audit
from app.db.session import get_db
from app.models.alerts import (
    Alert,
    AlertSeverity,
    AlertStatus,
    EscalationPolicy,
    MaintenanceTicket,
    TicketStatus,
)
from app.models.boiler import Boiler, BoilerStatus
from app.models.user import User, UserRole
from app.schemas.common import PaginatedResponse

router = APIRouter(prefix="/alerts", tags=["Alerts & Escalation"])


class NoteRequest(BaseModel):
    comment: str = Field(..., min_length=1, max_length=1000)


class ResolveRequest(BaseModel):
    comment: str = Field(..., min_length=3, max_length=1000)


class SnoozeRequest(BaseModel):
    minutes: int = Field(..., ge=5, le=120)
    reason: str = Field(..., min_length=2, max_length=500)


class BulkAckRequest(BaseModel):
    alert_ids: list[uuid.UUID]


class PolicyUpdate(BaseModel):
    levels: list[dict]


class TicketCreate(BaseModel):
    boiler_id: uuid.UUID
    alert_id: uuid.UUID | None = None
    title: str
    description: str
    assignee_id: uuid.UUID | None = None


class TicketUpdate(BaseModel):
    status: TicketStatus | None = None
    note: str | None = None


async def _get_scoped_alert(alert_id: uuid.UUID, user: User, db: AsyncSession) -> Alert:
    alert = (await db.execute(select(Alert).where(Alert.id == alert_id))).scalar_one_or_none()
    if alert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found")
    await verify_plant_access(alert.plant_id, user, db)
    return alert


def _serialize_alert(a: Alert, boiler_tag: str | None = None) -> dict:
    return {
        "id": str(a.id),
        "boiler_id": str(a.boiler_id),
        "boiler_tag": boiler_tag or "",
        "plant_id": str(a.plant_id),
        "alert_type": a.alert_type.value,
        "severity": a.severity.value,
        "status": a.status.value,
        "title": a.title,
        "description": a.description,
        "opened_at": a.opened_at.isoformat(),
        "acknowledged_at": a.acknowledged_at.isoformat() if a.acknowledged_at else None,
        "resolved_at": a.resolved_at.isoformat() if a.resolved_at else None,
        "resolution_note": a.resolution_note,
        "current_level": a.current_level,
        "occurrence_count": a.occurrence_count,
        "next_escalation_at": a.next_escalation_at.isoformat() if a.next_escalation_at else None,
        "snoozed_until": a.snoozed_until.isoformat() if a.snoozed_until else None,
        "snapshot": a.snapshot,
        "timeline": a.timeline,
    }


@router.get("")
async def list_alerts(
    plant_id: uuid.UUID | None = None,
    boiler_id: uuid.UUID | None = None,
    status_filter: AlertStatus | None = Query(None, alias="status"),
    severity: AlertSeverity | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed = await get_allowed_plant_ids(current_user, db)
    if plant_id is not None:
        await verify_plant_access(plant_id, current_user, db)

    filters = []
    if plant_id is not None:
        filters.append(Alert.plant_id == plant_id)
    elif allowed is not None:
        if not allowed:
            return PaginatedResponse(items=[], total=0, page=page, page_size=page_size, pages=0)
        filters.append(Alert.plant_id.in_(allowed))

    if boiler_id is not None:
        filters.append(Alert.boiler_id == boiler_id)
    if status_filter is not None:
        filters.append(Alert.status == status_filter)
    if severity is not None:
        filters.append(Alert.severity == severity)

    total = (await db.execute(select(func.count(Alert.id)).where(*filters))).scalar_one()
    stmt = (
        select(Alert, Boiler.tag)
        .join(Boiler, Boiler.id == Alert.boiler_id)
        .where(*filters)
        .order_by(Alert.opened_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = (await db.execute(stmt)).all()
    items = [_serialize_alert(a, tag) for a, tag in rows]
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": math.ceil(total / page_size) if total else 0,
    }


@router.post("/{alert_id}/acknowledge")
async def acknowledge_alert(
    alert_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    alert = await _get_scoped_alert(alert_id, current_user, db)
    now = datetime.now(UTC)
    alert.status = AlertStatus.acknowledged
    alert.acknowledged_by = current_user.id
    alert.acknowledged_at = now
    timeline = list(alert.timeline or [])
    timeline.append(
        {
            "at": now.isoformat(),
            "event": "acknowledged",
            "detail": f"Acknowledged by {current_user.name}",
            "actor": current_user.email,
        }
    )
    alert.timeline = timeline
    await record_audit(
        db,
        user=current_user,
        action="alert.acknowledge",
        resource_type="alert",
        resource_id=str(alert.id),
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return _serialize_alert(alert)


@router.post("/bulk-acknowledge")
async def bulk_acknowledge(
    payload: BulkAckRequest,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(UTC)
    updated = 0
    for aid in payload.alert_ids:
        alert = await _get_scoped_alert(aid, current_user, db)
        if alert.status in (AlertStatus.open, AlertStatus.escalated):
            alert.status = AlertStatus.acknowledged
            alert.acknowledged_by = current_user.id
            alert.acknowledged_at = now
            updated += 1
    await db.commit()
    return {"acknowledged": updated}


@router.post("/{alert_id}/wip")
async def mark_wip(
    alert_id: uuid.UUID,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    alert = await _get_scoped_alert(alert_id, current_user, db)
    now = datetime.now(UTC)
    alert.status = AlertStatus.in_progress
    timeline = list(alert.timeline or [])
    timeline.append(
        {"at": now.isoformat(), "event": "wip", "detail": f"Work started by {current_user.name}", "actor": current_user.email}
    )
    alert.timeline = timeline
    await db.commit()
    return _serialize_alert(alert)


@router.post("/{alert_id}/note")
async def add_alert_note(
    alert_id: uuid.UUID,
    payload: NoteRequest,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager, UserRole.supervisor, UserRole.operator)),
    db: AsyncSession = Depends(get_db),
):
    alert = await _get_scoped_alert(alert_id, current_user, db)
    timeline = list(alert.timeline or [])
    timeline.append(
        {
            "at": datetime.now(UTC).isoformat(),
            "event": "note",
            "detail": payload.comment,
            "actor": current_user.email,
        }
    )
    alert.timeline = timeline
    await db.commit()
    return _serialize_alert(alert)


@router.post("/{alert_id}/resolve")
async def resolve_alert(
    alert_id: uuid.UUID,
    payload: ResolveRequest,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    alert = await _get_scoped_alert(alert_id, current_user, db)
    now = datetime.now(UTC)
    alert.status = AlertStatus.resolved
    alert.resolved_by = current_user.id
    alert.resolved_at = now
    alert.resolution_note = payload.comment
    alert.next_escalation_at = None
    timeline = list(alert.timeline or [])
    timeline.append(
        {
            "at": now.isoformat(),
            "event": "fixed",
            "detail": payload.comment,
            "actor": current_user.email,
        }
    )
    alert.timeline = timeline

    # Restore boiler status if no other active alerts
    other_open = (
        await db.execute(
            select(func.count(Alert.id)).where(
                Alert.boiler_id == alert.boiler_id,
                Alert.id != alert.id,
                Alert.status.in_([AlertStatus.open, AlertStatus.acknowledged, AlertStatus.in_progress, AlertStatus.escalated]),
            )
        )
    ).scalar_one()
    if other_open == 0:
        boiler = (await db.execute(select(Boiler).where(Boiler.id == alert.boiler_id))).scalar_one_or_none()
        if boiler and boiler.status == BoilerStatus.fault:
            boiler.status = BoilerStatus.running

    await record_audit(
        db,
        user=current_user,
        action="alert.resolve",
        resource_type="alert",
        resource_id=str(alert.id),
        after_state={"note": payload.comment},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return _serialize_alert(alert)


@router.post("/{alert_id}/snooze")
async def snooze_alert(
    alert_id: uuid.UUID,
    payload: SnoozeRequest,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    alert = await _get_scoped_alert(alert_id, current_user, db)
    now = datetime.now(UTC)
    alert.snoozed_until = now + timedelta(minutes=payload.minutes)
    timeline = list(alert.timeline or [])
    timeline.append(
        {
            "at": now.isoformat(),
            "event": "snoozed",
            "detail": f"Snoozed {payload.minutes}m: {payload.reason}",
            "actor": current_user.email,
        }
    )
    alert.timeline = timeline
    await db.commit()
    return _serialize_alert(alert)


@router.get("/policies")
async def list_policies(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (await db.execute(select(EscalationPolicy).order_by(EscalationPolicy.severity))).scalars().all()
    return [
        {
            "id": str(p.id),
            "scope": p.scope,
            "plant_id": str(p.plant_id) if p.plant_id else None,
            "severity": p.severity.value,
            "levels": p.levels,
            "updated_at": p.updated_at.isoformat(),
        }
        for p in rows
    ]


@router.put("/policies/{policy_id}")
async def update_policy(
    policy_id: uuid.UUID,
    payload: PolicyUpdate,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.owner)),
    db: AsyncSession = Depends(get_db),
):
    policy = (await db.execute(select(EscalationPolicy).where(EscalationPolicy.id == policy_id))).scalar_one_or_none()
    if policy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Policy not found")
    before = {"levels": policy.levels}
    policy.levels = payload.levels
    await record_audit(
        db,
        user=current_user,
        action="escalation_policy.update",
        resource_type="escalation_policy",
        resource_id=str(policy.id),
        before_state=before,
        after_state={"levels": payload.levels},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return {"id": str(policy.id), "levels": policy.levels}


@router.get("/tickets")
async def list_tickets(
    boiler_id: uuid.UUID | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed = await get_allowed_plant_ids(current_user, db)
    stmt = select(MaintenanceTicket, Boiler.tag, Boiler.plant_id).join(Boiler, Boiler.id == MaintenanceTicket.boiler_id)
    if boiler_id:
        stmt = stmt.where(MaintenanceTicket.boiler_id == boiler_id)
    if allowed is not None:
        stmt = stmt.where(Boiler.plant_id.in_(allowed))
    rows = (await db.execute(stmt.order_by(MaintenanceTicket.created_at.desc()))).all()
    return [
        {
            "id": str(t.id),
            "boiler_id": str(t.boiler_id),
            "boiler_tag": tag,
            "alert_id": str(t.alert_id) if t.alert_id else None,
            "title": t.title,
            "description": t.description,
            "status": t.status.value,
            "notes": t.notes,
            "created_at": t.created_at.isoformat(),
        }
        for t, tag, _ in rows
    ]


@router.post("/tickets", status_code=status.HTTP_201_CREATED)
async def create_ticket(
    payload: TicketCreate,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager, UserRole.supervisor)),
    db: AsyncSession = Depends(get_db),
):
    boiler = (await db.execute(select(Boiler).where(Boiler.id == payload.boiler_id))).scalar_one_or_none()
    if boiler is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Boiler not found")
    await verify_plant_access(boiler.plant_id, current_user, db)

    ticket = MaintenanceTicket(
        id=uuid.uuid4(),
        boiler_id=payload.boiler_id,
        alert_id=payload.alert_id,
        title=payload.title,
        description=payload.description,
        assignee_id=payload.assignee_id or current_user.id,
        status=TicketStatus.open,
    )
    db.add(ticket)
    await db.commit()
    return {"id": str(ticket.id), "status": ticket.status.value}
