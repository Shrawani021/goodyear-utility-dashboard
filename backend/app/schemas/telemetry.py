import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class TelemetryReadingIn(BaseModel):
    ts: datetime
    boiler_id: uuid.UUID | None = None
    boiler_tag: str | None = None
    steam_pressure_bar: float | None = Field(default=None, ge=0, le=100)
    steam_temp_c: float | None = Field(default=None, ge=0, le=700)
    steam_flow_tph: float | None = Field(default=None, ge=0, le=200)
    feedwater_flow_tph: float | None = Field(default=None, ge=0, le=200)
    feedwater_temp_c: float | None = Field(default=None, ge=0, le=300)
    drum_level_pct: float | None = Field(default=None, ge=0, le=100)
    flue_gas_temp_c: float | None = Field(default=None, ge=0, le=800)
    o2_pct: float | None = Field(default=None, ge=0, le=21)
    co_ppm: float | None = Field(default=None, ge=0, le=5000)
    fuel_flow: float | None = Field(default=None, ge=0, le=200)
    makeup_water_flow: float | None = Field(default=None, ge=0, le=100)
    blowdown_flow: float | None = Field(default=None, ge=0, le=50)
    water_conductivity: float | None = Field(default=None, ge=0, le=5000)
    acoustic_db: float | None = Field(default=None, ge=0, le=160)
    efficiency_pct: float | None = Field(default=None, ge=0, le=100)
    is_running: bool = False


class TelemetryBatchIn(BaseModel):
    readings: list[TelemetryReadingIn] = Field(..., min_length=1, max_length=1000)


class TelemetryPointOut(BaseModel):
    ts: datetime
    steam_pressure_bar: float | None = None
    steam_temp_c: float | None = None
    steam_flow_tph: float | None = None
    feedwater_flow_tph: float | None = None
    drum_level_pct: float | None = None
    flue_gas_temp_c: float | None = None
    o2_pct: float | None = None
    co_ppm: float | None = None
    efficiency_pct: float | None = None
    acoustic_db: float | None = None
    is_running: bool = False


class IngestResponse(BaseModel):
    accepted: int
    skipped: int
