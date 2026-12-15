import uuid
from datetime import UTC, datetime

import structlog
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.db.session import AsyncSessionLocal
from app.models.boiler import Boiler, BoilerStatus
from app.models.telemetry import Telemetry
from app.schemas.telemetry import TelemetryReadingIn
from app.services.redis_client import publish_ws_event, set_live_reading

logger = structlog.get_logger()


async def process_telemetry_batch(readings: list[TelemetryReadingIn]) -> tuple[int, int]:
    """Validate, persist idempotently to TimescaleDB, update live cache & evaluate rules."""
    if not readings:
        return 0, 0

    tags = {r.boiler_tag for r in readings if r.boiler_tag}
    ids = {r.boiler_id for r in readings if r.boiler_id}

    async with AsyncSessionLocal() as db:
        boilers_by_tag: dict[str, Boiler] = {}
        boilers_by_id: dict[uuid.UUID, Boiler] = {}
        if tags:
            rows = (await db.execute(select(Boiler).where(Boiler.tag.in_(tags)))).scalars().all()
            for b in rows:
                boilers_by_tag[b.tag] = b
                boilers_by_id[b.id] = b
        if ids:
            rows = (await db.execute(select(Boiler).where(Boiler.id.in_(ids)))).scalars().all()
            for b in rows:
                boilers_by_tag[b.tag] = b
                boilers_by_id[b.id] = b

        insert_rows: list[dict] = []
        matched: list[tuple[Boiler, TelemetryReadingIn]] = []
        skipped = 0

        for r in readings:
            boiler = boilers_by_id.get(r.boiler_id) if r.boiler_id else boilers_by_tag.get(r.boiler_tag or "")
            if boiler is None:
                skipped += 1
                continue
            insert_rows.append(
                {
                    "ts": r.ts,
                    "boiler_id": boiler.id,
                    "steam_pressure_bar": r.steam_pressure_bar,
                    "steam_temp_c": r.steam_temp_c,
                    "steam_flow_tph": r.steam_flow_tph,
                    "feedwater_flow_tph": r.feedwater_flow_tph,
                    "feedwater_temp_c": r.feedwater_temp_c,
                    "drum_level_pct": r.drum_level_pct,
                    "flue_gas_temp_c": r.flue_gas_temp_c,
                    "o2_pct": r.o2_pct,
                    "co_ppm": r.co_ppm,
                    "fuel_flow": r.fuel_flow,
                    "makeup_water_flow": r.makeup_water_flow,
                    "blowdown_flow": r.blowdown_flow,
                    "water_conductivity": r.water_conductivity,
                    "acoustic_db": r.acoustic_db,
                    "efficiency_pct": r.efficiency_pct,
                    "is_running": r.is_running,
                }
            )
            matched.append((boiler, r))

        if insert_rows:
            stmt = pg_insert(Telemetry).values(insert_rows).on_conflict_do_nothing(
                index_elements=["ts", "boiler_id"]
            )
            await db.execute(stmt)

            now = datetime.now(UTC)
            seen_boilers: dict[uuid.UUID, tuple[Boiler, TelemetryReadingIn]] = {}
            for boiler, r in matched:
                seen_boilers[boiler.id] = (boiler, r)

            for boiler, r in seen_boilers.values():
                boiler.last_seen_at = max(r.ts, boiler.last_seen_at) if boiler.last_seen_at else r.ts
                if boiler.status not in (BoilerStatus.maintenance, BoilerStatus.fault):
                    boiler.status = BoilerStatus.running if r.is_running else BoilerStatus.stopped

            # Evaluate rule engine on incoming readings
            from app.engine.rules import evaluate_telemetry_batch

            await evaluate_telemetry_batch(db, list(seen_boilers.values()))
            await db.commit()

            # Update Redis live cache and emit WebSocket delta updates
            for boiler, r in seen_boilers.values():
                live_payload = {
                    "boiler_id": str(boiler.id),
                    "tag": boiler.tag,
                    "plant_id": str(boiler.plant_id),
                    "status": boiler.status.value,
                    "ts": r.ts.isoformat(),
                    "steam_pressure_bar": r.steam_pressure_bar,
                    "steam_temp_c": r.steam_temp_c,
                    "steam_flow_tph": r.steam_flow_tph,
                    "feedwater_flow_tph": r.feedwater_flow_tph,
                    "drum_level_pct": r.drum_level_pct,
                    "flue_gas_temp_c": r.flue_gas_temp_c,
                    "o2_pct": r.o2_pct,
                    "co_ppm": r.co_ppm,
                    "efficiency_pct": r.efficiency_pct,
                    "acoustic_db": r.acoustic_db,
                    "is_running": r.is_running,
                    "updated_at": now.isoformat(),
                }
                await set_live_reading(str(boiler.id), live_payload)
                await publish_ws_event(
                    f"ws:plant:{boiler.plant_id}",
                    {"type": "boiler_telemetry", "data": live_payload},
                )

        return len(insert_rows), skipped
