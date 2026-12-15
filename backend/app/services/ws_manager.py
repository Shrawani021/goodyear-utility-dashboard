import asyncio
import contextlib
import json
import uuid

import jwt
import structlog
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status
from sqlalchemy import select

from app.core.security import decode_token
from app.db.session import AsyncSessionLocal
from app.models.user import User, UserPlant, UserRole
from app.services.redis_client import redis_client

logger = structlog.get_logger()
ws_router = APIRouter()


class ConnectionManager:
    def __init__(self) -> None:
        self.connections: list[tuple[WebSocket, set[str]]] = []

    async def connect(self, websocket: WebSocket, channels: set[str]) -> None:
        await websocket.accept()
        self.connections.append((websocket, channels))

    def disconnect(self, websocket: WebSocket) -> None:
        self.connections = [(ws, ch) for ws, ch in self.connections if ws is not websocket]

    async def broadcast(self, channel: str, payload: dict) -> None:
        dead: list[WebSocket] = []
        message = json.dumps(payload)
        for ws, channels in self.connections:
            if channel in channels or "*" in channels:
                try:
                    await ws.send_text(message)
                except Exception:
                    dead.append(ws)
        for ws in dead:
            self.disconnect(ws)


manager = ConnectionManager()


async def redis_ws_bridge() -> None:
    """Forward Redis pub/sub messages to connected WebSocket clients."""
    pubsub = redis_client.pubsub()
    await pubsub.psubscribe("ws:*")
    try:
        async for message in pubsub.listen():
            if message["type"] != "pmessage":
                continue
            channel = str(message["channel"])
            try:
                payload = json.loads(message["data"])
            except Exception:
                continue
            await manager.broadcast(channel, payload)
    except asyncio.CancelledError:
        pass
    finally:
        with contextlib.suppress(Exception):
            await pubsub.punsubscribe("ws:*")
            await pubsub.close()


@ws_router.websocket("/ws/stream")
async def websocket_stream(websocket: WebSocket, token: str | None = None):
    if not token:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    try:
        decoded = decode_token(token)
        user_id = uuid.UUID(decoded["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    async with AsyncSessionLocal() as db:
        user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
        if user is None or not user.is_active:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

        if user.role == UserRole.owner:
            channels = {"*"}
        else:
            plant_ids = list(
                (await db.execute(select(UserPlant.plant_id).where(UserPlant.user_id == user.id)))
                .scalars()
                .all()
            )
            channels = {f"ws:plant:{pid}" for pid in plant_ids}
            channels.add(f"ws:user:{user.id}")

    await manager.connect(websocket, channels)
    try:
        while True:
            # Keepalive / ignore client pings
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)
