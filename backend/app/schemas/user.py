import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr

from app.models.user import UserRole


class UserCreate(BaseModel):
    name: str
    email: EmailStr
    password: str
    role: UserRole
    phone: str | None = None
    whatsapp: str | None = None
    plant_ids: list[uuid.UUID] = []
    language: str = "en"


class UserOut(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    phone: str | None = None
    whatsapp: str | None = None
    role: UserRole
    is_active: bool
    language: str
    totp_enabled: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class AuditLogOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID | None = None
    user_email: str | None = None
    action: str
    resource_type: str
    resource_id: str | None = None
    before_state: dict | None = None
    after_state: dict | None = None
    ip_address: str | None = None
    ts: datetime

    model_config = {"from_attributes": True}
