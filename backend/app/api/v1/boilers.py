import math
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_allowed_plant_ids,
    get_current_user,
    require_roles,
    verify_plant_access,
)
from app.core.audit import record_audit
from app.db.session import get_db
from app.models.boiler import Boiler, BoilerStatus, BoilerType, FuelType
from app.models.user import User, UserRole
from app.schemas.boiler import BoilerCreate, BoilerOut, BoilerUpdate
from app.schemas.common import PaginatedResponse

router = APIRouter(prefix="/boilers", tags=["Boilers"])


@router.get("", response_model=PaginatedResponse[BoilerOut])
async def list_boilers(
    plant_id: uuid.UUID | None = None,
    status_filter: BoilerStatus | None = Query(None, alias="status"),
    boiler_type: BoilerType | None = None,
    fuel: FuelType | None = None,
    zone: str | None = None,
    search: str | None = None,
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
        filters.append(Boiler.plant_id == plant_id)
    elif allowed is not None:
        if not allowed:
            return PaginatedResponse(items=[], total=0, page=page, page_size=page_size, pages=0)
        filters.append(Boiler.plant_id.in_(allowed))

    if current_user.role in (UserRole.supervisor, UserRole.operator):
        filters.append(Boiler.supervisor_id == current_user.id)

    if status_filter is not None:
        filters.append(Boiler.status == status_filter)
    if boiler_type is not None:
        filters.append(Boiler.boiler_type == boiler_type)
    if fuel is not None:
        filters.append(Boiler.fuel == fuel)
    if zone:
        filters.append(Boiler.zone == zone)
    if search:
        pattern = f"%{search.strip()}%"
        filters.append(or_(Boiler.tag.ilike(pattern), Boiler.name.ilike(pattern)))

    count_stmt = select(func.count(Boiler.id)).where(*filters)
    total = (await db.execute(count_stmt)).scalar_one()

    stmt = (
        select(Boiler)
        .where(*filters)
        .order_by(Boiler.tag)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    items = list((await db.execute(stmt)).scalars().all())
    pages = math.ceil(total / page_size) if total else 0

    return PaginatedResponse(
        items=[BoilerOut.model_validate(b) for b in items],
        total=total,
        page=page,
        page_size=page_size,
        pages=pages,
    )


@router.get("/{boiler_id}", response_model=BoilerOut)
async def get_boiler(
    boiler_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Boiler).where(Boiler.id == boiler_id))
    boiler = result.scalar_one_or_none()
    if boiler is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Boiler not found")

    await verify_plant_access(boiler.plant_id, current_user, db)
    if current_user.role in (UserRole.supervisor, UserRole.operator):
        if boiler.supervisor_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Boiler not assigned to you")
    return BoilerOut.model_validate(boiler)


@router.post("", response_model=BoilerOut, status_code=status.HTTP_201_CREATED)
async def create_boiler(
    payload: BoilerCreate,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    await verify_plant_access(payload.plant_id, current_user, db)
    existing = await db.execute(select(Boiler).where(Boiler.tag == payload.tag))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Boiler tag already exists")

    boiler = Boiler(id=uuid.uuid4(), **payload.model_dump())
    db.add(boiler)
    await record_audit(
        db,
        user=current_user,
        action="boiler.create",
        resource_type="boiler",
        resource_id=str(boiler.id),
        after_state={"tag": boiler.tag, "plant_id": str(boiler.plant_id)},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    await db.refresh(boiler)
    return BoilerOut.model_validate(boiler)


@router.patch("/{boiler_id}", response_model=BoilerOut)
async def update_boiler(
    boiler_id: uuid.UUID,
    payload: BoilerUpdate,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Boiler).where(Boiler.id == boiler_id))
    boiler = result.scalar_one_or_none()
    if boiler is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Boiler not found")

    await verify_plant_access(boiler.plant_id, current_user, db)
    updates = payload.model_dump(exclude_unset=True)
    before = {k: str(getattr(boiler, k)) for k in updates}
    for k, v in updates.items():
        setattr(boiler, k, v)

    await record_audit(
        db,
        user=current_user,
        action="boiler.update",
        resource_type="boiler",
        resource_id=str(boiler.id),
        before_state=before,
        after_state={k: str(v) for k, v in updates.items()},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    await db.refresh(boiler)
    return BoilerOut.model_validate(boiler)
