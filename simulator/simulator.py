import argparse
import json
import math
import os
import random
import time
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import httpx
import paho.mqtt.client as mqtt
import psycopg
import redis

SYNC_DATABASE_URL = os.getenv(
    "SYNC_DATABASE_URL",
    "postgresql://boilerwatch:boilerwatch_dev_password@db:5432/boilerwatch",
).replace("postgresql+psycopg://", "postgresql://")
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")
API_BASE = os.getenv("API_BASE", "http://api:8000/api/v1")
INGEST_API_KEY = os.getenv("INGEST_API_KEY", "dev-ingest-key-change-me")
MQTT_HOST = os.getenv("MQTT_BROKER_HOST", "mqtt")
MQTT_PORT = int(os.getenv("MQTT_BROKER_PORT", "1883"))
MQTT_PREFIX = os.getenv("MQTT_TOPIC_PREFIX", "goodyear/ap/boilers")
INTERVAL = float(os.getenv("SIMULATOR_INTERVAL_SECONDS", "8"))
TRANSPORT = os.getenv("SIMULATOR_TRANSPORT", "mqtt")


def load_boilers() -> list[dict]:
    for _ in range(30):
        try:
            with psycopg.connect(SYNC_DATABASE_URL) as conn:
                rows = conn.execute(
                    """
                    SELECT b.id::text, b.tag, b.capacity_tph, b.design_pressure_bar,
                           b.design_temp_c, b.status::text, p.timezone,
                           s.start_time, s.end_time
                    FROM boilers b
                    JOIN plants p ON p.id = b.plant_id
                    LEFT JOIN boiler_schedules s ON s.boiler_id = b.id AND s.is_active = TRUE
                    WHERE b.is_active = TRUE
                    ORDER BY b.tag
                    """
                ).fetchall()
                if rows:
                    return [
                        {
                            "id": r[0],
                            "tag": r[1],
                            "capacity_tph": r[2],
                            "design_pressure_bar": r[3],
                            "design_temp_c": r[4],
                            "status": r[5],
                            "timezone": r[6],
                            "start_time": r[7],
                            "end_time": r[8],
                        }
                        for r in rows
                    ]
        except Exception as exc:
            print(f"[simulator] Waiting for DB/seed: {exc}")
        time.sleep(3)
    return []


def build_reading(b: dict, now: datetime, rng: random.Random, fault: dict | None, tick: int) -> dict | None:
    if fault and fault.get("fault_type") == "sensor_offline":
        return None

    local_now = now.astimezone(ZoneInfo(b["timezone"]))
    in_sched = True
    if b["start_time"] and b["end_time"]:
        in_sched = b["start_time"] <= local_now.time() <= b["end_time"]

    is_running = in_sched and b["status"] != "maintenance"
    if fault and fault.get("fault_type") == "unplanned_trip":
        is_running = False

    base_p = b["design_pressure_bar"] * 0.74
    base_t = b["design_temp_c"] * 0.89
    base_sf = b["capacity_tph"] * 0.76

    if is_running:
        p = round(base_p + math.sin(tick * 0.15) * 0.3 + rng.uniform(-0.2, 0.2), 2)
        t = round(base_t + rng.uniform(-2.0, 2.0), 2)
        sf = round(base_sf + rng.uniform(-1.0, 1.0), 2)
        fw = round(sf * 1.02 + rng.uniform(0.0, 0.15), 2)
        bd = round(sf * 0.02, 2)
        drum = round(52.0 + rng.uniform(-3.0, 3.0), 2)
        flue = round(185.0 + rng.uniform(-8.0, 10.0), 2)
        o2 = round(3.5 + rng.uniform(-0.3, 0.3), 2)
        co = round(42.0 + rng.uniform(-8.0, 12.0), 1)
        eff = round(85.5 + rng.uniform(-1.5, 1.5), 2)
        acoustic = round(63.0 + rng.uniform(-2.0, 3.0), 2)
    else:
        p = round(rng.uniform(0.6, 1.8), 2)
        t = round(rng.uniform(42.0, 60.0), 2)
        sf = 0.0
        fw = 0.0
        bd = 0.0
        drum = round(50.0 + rng.uniform(-1.0, 1.0), 2)
        flue = round(rng.uniform(35.0, 50.0), 2)
        o2 = 20.9
        co = 0.0
        eff = 0.0
        acoustic = round(41.0 + rng.uniform(-1.5, 1.5), 2)

    if fault:
        ft = fault.get("fault_type")
        if ft in ("steam_leak", "tube_leak"):
            is_running = True
            sf = max(sf, base_sf)
            fw = round(sf * 1.24, 2)  # >20% mass-balance discrepancy
            acoustic = 92.5
            p = round(max(p - 2.5, 4.0), 2)
        elif ft == "low_water":
            drum = 18.5
        elif ft == "overpressure":
            p = round(b["design_pressure_bar"] + 2.5, 2)
        elif ft == "high_flue_temp":
            flue = 285.0
            co = 340.0

    return {
        "ts": now.isoformat(),
        "boiler_id": b["id"],
        "boiler_tag": b["tag"],
        "steam_pressure_bar": p,
        "steam_temp_c": t,
        "steam_flow_tph": sf,
        "feedwater_flow_tph": fw,
        "feedwater_temp_c": 95.0 if is_running else 35.0,
        "drum_level_pct": drum,
        "flue_gas_temp_c": flue,
        "o2_pct": o2,
        "co_ppm": co,
        "fuel_flow": round(sf * 0.08, 2),
        "makeup_water_flow": round(max(fw - sf, 0.0), 2),
        "blowdown_flow": bd,
        "water_conductivity": 125.0,
        "acoustic_db": acoustic,
        "efficiency_pct": eff,
        "is_running": is_running,
    }


def run_loop() -> None:
    boilers = load_boilers()
    print(f"[simulator] Loaded {len(boilers)} boilers. Transport={TRANSPORT}, Interval={INTERVAL}s")
    rds = redis.from_url(REDIS_URL, decode_responses=True)
    rng = random.Random(101)

    mqtt_client = None
    if TRANSPORT == "mqtt":
        mqtt_client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="boilerwatch-simulator")
        mqtt_client.connect(MQTT_HOST, MQTT_PORT, keepalive=60)
        mqtt_client.loop_start()

    tick = 0
    while True:
        now = datetime.now(UTC)
        fault_keys = rds.keys("sim:fault:*")
        faults = {}
        for k in fault_keys:
            raw = rds.get(k)
            if raw:
                f = json.loads(raw)
                faults[f["boiler_tag"]] = f

        batch = []
        for b in boilers:
            reading = build_reading(b, now, rng, faults.get(b["tag"]), tick)
            if reading is not None:
                batch.append(reading)

        if TRANSPORT == "mqtt" and mqtt_client is not None:
            for i in range(0, len(batch), 50):
                chunk = batch[i : i + 50]
                mqtt_client.publish(f"{MQTT_PREFIX}/batch/telemetry", json.dumps(chunk), qos=0)
        else:
            for i in range(0, len(batch), 250):
                chunk = batch[i : i + 250]
                try:
                    httpx.post(
                        f"{API_BASE}/ingest/batch",
                        json={"readings": chunk},
                        headers={"X-API-Key": INGEST_API_KEY},
                        timeout=10.0,
                    )
                except Exception as exc:
                    print(f"[simulator] HTTP ingest error: {exc}")

        tick += 1
        time.sleep(INTERVAL)


def main() -> None:
    parser = argparse.ArgumentParser(description="BoilerWatch Fleet Simulator")
    sub = parser.add_subparsers(dest="cmd")
    inj = sub.add_parser("inject", help="Inject fault on a boiler")
    inj.add_argument("--boiler", required=True)
    inj.add_argument("--fault", required=True)
    inj.add_argument("--severity", default="critical")
    args = parser.parse_args()

    if args.cmd == "inject":
        rds = redis.from_url(REDIS_URL, decode_responses=True)
        rds.set(
            f"sim:fault:{args.boiler}",
            json.dumps({"boiler_tag": args.boiler, "fault_type": args.fault, "severity": args.severity}),
            ex=3600,
        )
        print(f"Injected {args.fault} ({args.severity}) on {args.boiler}")
    else:
        run_loop()


if __name__ == "__main__":
    main()
