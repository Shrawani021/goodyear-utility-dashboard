import uuid

from pydantic import BaseModel, EmailStr, Field

from app.models.user import UserRole


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    totp_code: str | None = None


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    role: UserRole = UserRole.viewer
    plant_code: str | None = "AUR"


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class TotpSetupResponse(BaseModel):
    secret: str
    provisioning_uri: str


class TotpVerifyRequest(BaseModel):
    code: str


class UserMeResponse(BaseModel):
    id: uuid.UUID
    name: str
    email: str
    role: UserRole
    language: str
    totp_enabled: bool
    plant_ids: list[uuid.UUID]
    notification_prefs: dict

    model_config = {"from_attributes": True}
