import uuid
from datetime import date, datetime

from pydantic import BaseModel

from app.models.boiler import BoilerStatus, BoilerType, FuelType


class BoilerCreate(BaseModel):
    plant_id: uuid.UUID
    tag: str
    name: str
    boiler_type: BoilerType
    fuel: FuelType
    capacity_tph: float
    design_pressure_bar: float
    design_temp_c: float
    manufacturer: str = "Thermax"
    commissioned_on: date | None = None
    zone: str
    supervisor_id: uuid.UUID | None = None
    manager_id: uuid.UUID | None = None


class BoilerUpdate(BaseModel):
    name: str | None = None
    zone: str | None = None
    status: BoilerStatus | None = None
    supervisor_id: uuid.UUID | None = None
    manager_id: uuid.UUID | None = None
    is_active: bool | None = None


class BoilerOut(BaseModel):
    id: uuid.UUID
    plant_id: uuid.UUID
    tag: str
    name: str
    boiler_type: BoilerType
    fuel: FuelType
    capacity_tph: float
    design_pressure_bar: float
    design_temp_c: float
    manufacturer: str
    commissioned_on: date | None = None
    zone: str
    status: BoilerStatus
    supervisor_id: uuid.UUID | None = None
    manager_id: uuid.UUID | None = None
    is_active: bool
    last_seen_at: datetime | None = None
    created_at: datetime

    model_config = {"from_attributes": True}
