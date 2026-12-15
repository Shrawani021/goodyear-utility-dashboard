import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, verify_plant_access
from app.db.session import get_db
from app.models.boiler import Boiler
from app.models.user import User, UserRole
from app.schemas.telemetry import TelemetryPointOut
from app.services.redis_client import get_live_reading

router = APIRouter(prefix="/telemetry", tags=["Telemetry"])

RANGE_CONFIG = {
    "1h": (timedelta(hours=1), "1 minute"),
    "24h": (timedelta(hours=24), "15 minutes"),
    "7d": (timedelta(days=7), "1 hour"),
    "30d": (timedelta(days=30), "6 hours"),
}


async def _get_scoped_boiler(boiler_id: uuid.UUID, user: User, db: AsyncSession) -> Boiler:
    boiler = (await db.execute(select(Boiler).where(Boiler.id == boiler_id))).scalar_one_or_none()
    if boiler is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Boiler not found")
    await verify_plant_access(boiler.plant_id, user, db)
    if user.role in (UserRole.supervisor, UserRole.operator) and boiler.supervisor_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Boiler not assigned to you")
    return boiler


@router.get("/{boiler_id}/latest")
async def get_latest_telemetry(
    boiler_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_scoped_boiler(boiler_id, current_user, db)
    cached = await get_live_reading(str(boiler_id))
    if cached:
        return cached
    row = (
        await db.execute(
            text(
                """
                SELECT ts, steam_pressure_bar, steam_temp_c, steam_flow_tph,
                       feedwater_flow_tph, drum_level_pct, flue_gas_temp_c,
                       o2_pct, co_ppm, efficiency_pct, acoustic_db, is_running
                FROM telemetry
                WHERE boiler_id = :boiler_id
                ORDER BY ts DESC
                LIMIT 1
                """
            ),
            {"boiler_id": boiler_id},
        )
    ).mappings().first()
    return dict(row) if row else {}


@router.get("/{boiler_id}", response_model=list[TelemetryPointOut])
async def get_telemetry_series(
    boiler_id: uuid.UUID,
    range_str: str = Query("24h", alias="range", pattern="^(1h|24h|7d|30d)$"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _get_scoped_boiler(boiler_id, current_user, db)
    delta, bucket = RANGE_CONFIG[range_str]
    since = datetime.now(UTC) - delta

    rows = (
        await db.execute(
            text(
                f"""
                SELECT time_bucket('{bucket}', ts) AS ts,
                       AVG(steam_pressure_bar) AS steam_pressure_bar,
                       AVG(steam_temp_c) AS steam_temp_c,
                       AVG(steam_flow_tph) AS steam_flow_tph,
                       AVG(feedwater_flow_tph) AS feedwater_flow_tph,
                       AVG(drum_level_pct) AS drum_level_pct,
                       AVG(flue_gas_temp_c) AS flue_gas_temp_c,
                       AVG(o2_pct) AS o2_pct,
                       AVG(co_ppm) AS co_ppm,
                       AVG(efficiency_pct) AS efficiency_pct,
                       AVG(acoustic_db) AS acoustic_db,
                       BOOL_OR(is_running) AS is_running
                FROM telemetry
                WHERE boiler_id = :boiler_id AND ts >= :since
                GROUP BY 1
                ORDER BY 1 ASC
                """
            ),
            {"boiler_id": boiler_id, "since": since},
        )
    ).mappings().all()

    return [TelemetryPointOut(**dict(r)) for r in rows]
