import json
from typing import Any

import redis.asyncio as aioredis

from app.core.config import settings

redis_client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)


async def set_live_reading(boiler_id: str, reading: dict[str, Any], ttl_seconds: int = 300) -> None:
    await redis_client.set(f"boiler:live:{boiler_id}", json.dumps(reading), ex=ttl_seconds)


async def get_live_reading(boiler_id: str) -> dict[str, Any] | None:
    raw = await redis_client.get(f"boiler:live:{boiler_id}")
    return json.loads(raw) if raw else None


async def publish_ws_event(channel: str, event: dict[str, Any]) -> None:
    await redis_client.publish(channel, json.dumps(event))
