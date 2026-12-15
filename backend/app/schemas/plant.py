import uuid
from datetime import datetime

from pydantic import BaseModel

from app.models.plant import PlantStatus


class PlantOut(BaseModel):
    id: uuid.UUID
    name: str
    country: str
    city: str
    timezone: str
    code: str
    status: PlantStatus
    latitude: float | None = None
    longitude: float | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class PlantSummaryOut(PlantOut):
    total_boilers: int = 0
    running_boilers: int = 0
    fault_boilers: int = 0
    maintenance_boilers: int = 0
