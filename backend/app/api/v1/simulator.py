import json

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.api.deps import require_roles
from app.models.user import User, UserRole
from app.services.redis_client import redis_client

router = APIRouter(prefix="/simulator", tags=["Simulator Control"])

FAULT_TYPES = {
    "steam_leak",
    "tube_leak",
    "low_water",
    "overpressure",
    "high_flue_temp",
    "sensor_offline",
    "unplanned_trip",
}


class InjectFaultRequest(BaseModel):
    boiler_tag: str
    fault_type: str
    severity: str = "critical"


class TimeScaleRequest(BaseModel):
    scale: float = Field(..., ge=1.0, le=120.0)


@router.post("/inject")
async def inject_fault(
    payload: InjectFaultRequest,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
):
    if payload.fault_type not in FAULT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown fault_type. Choose from {sorted(FAULT_TYPES)}",
        )
    data = {"boiler_tag": payload.boiler_tag, "fault_type": payload.fault_type, "severity": payload.severity}
    await redis_client.set(f"sim:fault:{payload.boiler_tag}", json.dumps(data), ex=3600)
    return {"status": "injected", **data}


@router.post("/clear/{boiler_tag}")
async def clear_fault(
    boiler_tag: str,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
):
    await redis_client.delete(f"sim:fault:{boiler_tag}")
    return {"status": "cleared", "boiler_tag": boiler_tag}


@router.get("/faults")
async def list_injected_faults(
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
):
    keys = await redis_client.keys("sim:fault:*")
    faults = []
    for k in keys:
        raw = await redis_client.get(k)
        if raw:
            faults.append(json.loads(raw))
    return faults


@router.post("/time-scale")
async def set_time_scale(
    payload: TimeScaleRequest,
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
):
    await redis_client.set("demo:time_scale", str(payload.scale), ex=7200)
    return {"time_scale": payload.scale}
