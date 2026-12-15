import asyncio
import json
from abc import ABC, abstractmethod
from typing import Any

import paho.mqtt.client as mqtt
import structlog

from app.core.config import settings
from app.ingestion.pipeline import process_telemetry_batch
from app.schemas.telemetry import TelemetryReadingIn

logger = structlog.get_logger()


class IngestAdapter(ABC):
    """Protocol-agnostic adapter interface (MQTT, HTTP, OPC-UA, Modbus)."""

    @abstractmethod
    async def start(self) -> None:
        ...

    @abstractmethod
    async def stop(self) -> None:
        ...


class MqttIngestAdapter(IngestAdapter):
    """Subscribes to MQTT telemetry topics and buffers into batched DB writes."""

    def __init__(self, loop: asyncio.AbstractEventLoop) -> None:
        self.loop = loop
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="boilerwatch-api-ingestor")
        self.buffer: list[TelemetryReadingIn] = []
        self._flush_task: asyncio.Task | None = None
        self._running = False

    def _on_connect(self, client: mqtt.Client, userdata: Any, flags: Any, rc: Any, properties: Any = None) -> None:
        topic = f"{settings.MQTT_TOPIC_PREFIX}/+/telemetry"
        client.subscribe(topic, qos=0)
        logger.info("mqtt_subscribed", topic=topic)

    def _on_message(self, client: mqtt.Client, userdata: Any, msg: mqtt.MQTTMessage) -> None:
        try:
            payload = json.loads(msg.payload.decode("utf-8"))
            if isinstance(payload, list):
                readings = [TelemetryReadingIn(**item) for item in payload]
            else:
                readings = [TelemetryReadingIn(**payload)]
            self.loop.call_soon_threadsafe(self.buffer.extend, readings)
        except Exception as exc:
            logger.warning("mqtt_invalid_payload", error=str(exc))

    async def _flush_loop(self) -> None:
        while self._running:
            await asyncio.sleep(1.0)
            if self.buffer:
                batch = self.buffer[:500]
                del self.buffer[:500]
                try:
                    await process_telemetry_batch(batch)
                except Exception as exc:
                    logger.error("mqtt_batch_flush_failed", error=str(exc))

    async def start(self) -> None:
        self._running = True
        self.client.on_connect = self._on_connect
        self.client.on_message = self._on_message
        try:
            self.client.connect_async(settings.MQTT_BROKER_HOST, settings.MQTT_BROKER_PORT, keepalive=60)
            self.client.loop_start()
            self._flush_task = asyncio.create_task(self._flush_loop())
        except Exception as exc:
            logger.warning("mqtt_connect_failed", error=str(exc))

    async def stop(self) -> None:
        self._running = False
        if self._flush_task:
            self._flush_task.cancel()
        try:
            self.client.loop_stop()
            self.client.disconnect()
        except Exception:
            pass
