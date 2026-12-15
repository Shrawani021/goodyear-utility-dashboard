import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_allowed_plant_ids, get_current_user, verify_plant_access
from app.db.session import get_db
from app.models.boiler import Boiler, BoilerStatus
from app.models.plant import Plant
from app.models.user import User
from app.schemas.plant import PlantSummaryOut

router = APIRouter(prefix="/plants", tags=["Plants"])


@router.get("", response_model=list[PlantSummaryOut])
async def list_plants(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed = await get_allowed_plant_ids(current_user, db)

    stmt = (
        select(
            Plant,
            func.count(Boiler.id).label("total_boilers"),
            func.coalesce(
                func.sum(case((Boiler.status == BoilerStatus.running, 1), else_=0)), 0
            ).label("running_boilers"),
            func.coalesce(
                func.sum(case((Boiler.status == BoilerStatus.fault, 1), else_=0)), 0
            ).label("fault_boilers"),
            func.coalesce(
                func.sum(case((Boiler.status == BoilerStatus.maintenance, 1), else_=0)), 0
            ).label("maintenance_boilers"),
        )
        .outerjoin(Boiler, Boiler.plant_id == Plant.id)
        .group_by(Plant.id)
        .order_by(Plant.code)
    )
    if allowed is not None:
        if not allowed:
            return []
        stmt = stmt.where(Plant.id.in_(allowed))

    rows = (await db.execute(stmt)).all()
    return [
        PlantSummaryOut(
            id=plant.id,
            name=plant.name,
            country=plant.country,
            city=plant.city,
            timezone=plant.timezone,
            code=plant.code,
            status=plant.status,
            latitude=plant.latitude,
            longitude=plant.longitude,
            created_at=plant.created_at,
            total_boilers=total_boilers,
            running_boilers=running_boilers,
            fault_boilers=fault_boilers,
            maintenance_boilers=maintenance_boilers,
        )
        for plant, total_boilers, running_boilers, fault_boilers, maintenance_boilers in rows
    ]


@router.get("/{plant_id}", response_model=PlantSummaryOut)
async def get_plant(
    plant_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await verify_plant_access(plant_id, current_user, db)

    stmt = (
        select(
            Plant,
            func.count(Boiler.id).label("total_boilers"),
            func.coalesce(
                func.sum(case((Boiler.status == BoilerStatus.running, 1), else_=0)), 0
            ).label("running_boilers"),
            func.coalesce(
                func.sum(case((Boiler.status == BoilerStatus.fault, 1), else_=0)), 0
            ).label("fault_boilers"),
            func.coalesce(
                func.sum(case((Boiler.status == BoilerStatus.maintenance, 1), else_=0)), 0
            ).label("maintenance_boilers"),
        )
        .outerjoin(Boiler, Boiler.plant_id == Plant.id)
        .where(Plant.id == plant_id)
        .group_by(Plant.id)
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plant not found")

    plant, total_boilers, running_boilers, fault_boilers, maintenance_boilers = row
    return PlantSummaryOut(
        id=plant.id,
        name=plant.name,
        country=plant.country,
        city=plant.city,
        timezone=plant.timezone,
        code=plant.code,
        status=plant.status,
        latitude=plant.latitude,
        longitude=plant.longitude,
        created_at=plant.created_at,
        total_boilers=total_boilers,
        running_boilers=running_boilers,
        fault_boilers=fault_boilers,
        maintenance_boilers=maintenance_boilers,
    )
