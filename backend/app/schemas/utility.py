import uuid
from datetime import date

from pydantic import BaseModel, Field, model_validator


class UtilityRecordInput(BaseModel):
    plant_code: str
    day: date
    metric_key: str
    plan: float | None = None
    actual: float | None = None
    reason: str = Field(default="", max_length=2000)


class UtilityRecordBatch(BaseModel):
    records: list[UtilityRecordInput] = Field(min_length=1, max_length=2000)


class UtilityProductionInput(BaseModel):
    plant_code: str
    day: date
    production_mt: float = Field(ge=0)


class UtilityProductionBatch(BaseModel):
    records: list[UtilityProductionInput] = Field(min_length=1, max_length=500)


class UtilityConfigInput(BaseModel):
    metric_key: str
    amber_limit_pct: float = Field(ge=0, le=1000)
    red_limit_pct: float = Field(ge=0, le=1000)
    owner_user_id: uuid.UUID | None = None
    email_recipients: list[str] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def validate_limit_order(self):
        if self.red_limit_pct < self.amber_limit_pct:
            raise ValueError("Red limit must be greater than or equal to the amber limit")
        return self


class UtilityAlertUpdate(BaseModel):
    reason: str | None = Field(default=None, max_length=2000)
    action: str | None = Field(default=None, max_length=2000)
    due_date: date | None = None
    status: str | None = None
