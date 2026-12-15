import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_allowed_plant_ids, require_roles
from app.core.audit import record_audit
from app.core.security import hash_password
from app.db.session import get_db
from app.models.user import User, UserPlant, UserRole
from app.schemas.user import UserCreate, UserOut

router = APIRouter(prefix="/users", tags=["Users"])


@router.get("", response_model=list[UserOut])
async def list_users(
    current_user: User = Depends(require_roles(UserRole.owner, UserRole.plant_manager)),
    db: AsyncSession = Depends(get_db),
):
    allowed = await get_allowed_plant_ids(current_user, db)
    if allowed is None:
        stmt = select(User).order_by(User.role, User.name)
    else:
        if not allowed:
            return []
        stmt = (
            select(User)
            .join(UserPlant, UserPlant.user_id == User.id)
            .where(UserPlant.plant_id.in_(allowed))
            .distinct()
            .order_by(User.role, User.name)
        )
    users = (await db.execute(stmt)).scalars().all()
    return [UserOut.model_validate(u) for u in users]


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: UserCreate,
    request: Request,
    current_user: User = Depends(require_roles(UserRole.owner)),
    db: AsyncSession = Depends(get_db),
):
    existing = await db.execute(select(User).where(User.email == payload.email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists")

    user = User(
        id=uuid.uuid4(),
        name=payload.name,
        email=payload.email,
        phone=payload.phone,
        whatsapp=payload.whatsapp,
        role=payload.role,
        password_hash=hash_password(payload.password),
        language=payload.language,
    )
    db.add(user)
    await db.flush()

    for pid in payload.plant_ids:
        db.add(UserPlant(id=uuid.uuid4(), user_id=user.id, plant_id=pid))

    await record_audit(
        db,
        user=current_user,
        action="user.create",
        resource_type="user",
        resource_id=str(user.id),
        after_state={"email": user.email, "role": user.role.value},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    await db.refresh(user)
    return UserOut.model_validate(user)
