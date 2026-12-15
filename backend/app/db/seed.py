import argparse
import asyncio
import math
import random
import uuid
from datetime import UTC, date, datetime, time, timedelta

import asyncpg
from sqlalchemy import func, select

from app.core.config import settings
from app.core.security import hash_password
from app.db.session import AsyncSessionLocal
from app.models.alerts import Alert, AlertSeverity, AlertStatus, AlertType, EscalationPolicy
from app.models.boiler import Boiler, BoilerStatus, BoilerType, FuelType, Sensor
from app.models.plant import Plant, PlantStatus
from app.models.rules import LeakRule, RuleScope, RuleType, ThresholdProfile
from app.models.schedule import BoilerSchedule, RecurrenceType
from app.models.utility import UtilityDailyKpi, UtilityKpiConfig, UtilityProduction
from app.models.user import User, UserPlant, UserRole

PLANTS_DATA = [
    {
        "code": "AUR",
        "name": "Goodyear Aurangabad",
        "country": "India",
        "city": "Aurangabad",
        "timezone": "Asia/Kolkata",
        "lat": 19.8762,
        "lon": 75.3433,
        "boiler_count": 4,
    },
    {
        "code": "BAL",
        "name": "Goodyear Ballabgarh",
        "country": "India",
        "city": "Ballabgarh",
        "timezone": "Asia/Kolkata",
        "lat": 28.3388,
        "lon": 77.3206,
        "boiler_count": 3,
    },
    {
        "code": "PUL",
        "name": "Goodyear Pulandian",
        "country": "China",
        "city": "Pulandian",
        "timezone": "Asia/Shanghai",
        "lat": 39.3953,
        "lon": 121.9631,
        "boiler_count": 3,
    },
    {
        "code": "KUN",
        "name": "Goodyear Kunshan",
        "country": "China",
        "city": "Kunshan",
        "timezone": "Asia/Shanghai",
        "lat": 31.3856,
        "lon": 120.9807,
        "boiler_count": 4,
    },
    {
        "code": "QIN",
        "name": "Goodyear Qingdao City",
        "country": "China",
        "city": "Qingdao City",
        "timezone": "Asia/Shanghai",
        "lat": 36.0671,
        "lon": 120.3826,
        "boiler_count": 2,
    },
    {
        "code": "IDN",
        "name": "Goodyear Indonesia",
        "country": "Indonesia",
        "city": "Bogor",
        "timezone": "Asia/Jakarta",
        "lat": -6.5971,
        "lon": 106.8060,
        "boiler_count": 2,
    },
    {
        "code": "THA",
        "name": "Goodyear Thailand",
        "country": "Thailand",
        "city": "Pathum Thani",
        "timezone": "Asia/Bangkok",
        "lat": 14.0208,
        "lon": 100.5250,
        "boiler_count": 3,
    },
]

ZONES = [
    "Curing Press North",
    "Curing Press South",
    "Mixing & Banbury",
    "Utility Main",
    "Powerhouse East",
]

MANUFACTURERS = [
    "Thermax",
    "Forbes Marshall",
    "Babcock & Wilcox",
    "Bosch Industrial",
    "Cleaver-Brooks",
]

SENSOR_SPECS = [
    ("steam_pressure_bar", "bar", 0.0, 28.0),
    ("steam_temp_c", "°C", 20.0, 420.0),
    ("steam_flow_tph", "tph", 0.0, 45.0),
    ("feedwater_flow_tph", "tph", 0.0, 48.0),
    ("drum_level_pct", "%", 0.0, 100.0),
    ("flue_gas_temp_c", "°C", 40.0, 380.0),
    ("o2_pct", "%", 0.0, 21.0),
    ("co_ppm", "ppm", 0.0, 1000.0),
    ("efficiency_pct", "%", 0.0, 100.0),
]


async def seed_database(force: bool = False) -> None:
    rng = random.Random(42)
    default_pw_hash = hash_password("BoilerWatch#2026")

    async with AsyncSessionLocal() as db:
        existing_count = (await db.execute(select(func.count(Plant.id)))).scalar_one()
        if existing_count > 0 and not force:
            await seed_utility_sample_data(db)
            await db.commit()
            print(f"Database already seeded ({existing_count} plants found). Skipping.")
            return
        if existing_count > 0 and force:
            from sqlalchemy import text

            await db.execute(
                text(
                    "TRUNCATE TABLE telemetry, alert_notifications, maintenance_tickets, alerts, "
                    "schedule_exceptions, boiler_schedules, boiler_state_events, sensors, boilers, "
                    "threshold_proposals, threshold_profile_versions, threshold_profiles, leak_rules, "
                    "utility_alerts, utility_kpi_config, utility_daily_production, utility_daily_kpis, "
                    "escalation_policies, audit_log, user_plants, plants, users CASCADE"
                )
            )
            await db.commit()

        # 1. Owner (super admin)
        owner = User(
            id=uuid.uuid4(),
            name="AP Regional Utility Owner",
            email="owner@goodyear-ap.com",
            phone="+65-9100-0001",
            whatsapp="+65-9100-0001",
            role=UserRole.owner,
            password_hash=default_pw_hash,
            notification_prefs={
                "in_app": True,
                "email": True,
                "sms": True,
                "whatsapp": True,
                "push": True,
            },
        )
        db.add(owner)
        await db.flush()

        all_boilers: list[Boiler] = []

        # 2. Plants, plant users, boilers, sensors, schedules
        for pdata in PLANTS_DATA:
            plant = Plant(
                id=uuid.uuid4(),
                name=pdata["name"],
                country=pdata["country"],
                city=pdata["city"],
                timezone=pdata["timezone"],
                code=pdata["code"],
                status=PlantStatus.active,
                latitude=pdata["lat"],
                longitude=pdata["lon"],
            )
            db.add(plant)
            await db.flush()

            code_lower = pdata["code"].lower()
            manager = User(
                id=uuid.uuid4(),
                name=f"{pdata['city']} Plant Manager",
                email=f"manager.{code_lower}@goodyear-ap.com",
                phone=f"+91-9800-{rng.randint(1000, 9999)}",
                whatsapp=f"+91-9800-{rng.randint(1000, 9999)}",
                role=UserRole.plant_manager,
                password_hash=default_pw_hash,
            )
            db.add(manager)
            await db.flush()
            db.add(UserPlant(id=uuid.uuid4(), user_id=manager.id, plant_id=plant.id))

            supervisors: list[User] = []
            for idx in range(1, 4):
                sup = User(
                    id=uuid.uuid4(),
                    name=f"{pdata['city']} Supervisor {idx}",
                    email=f"sup{idx}.{code_lower}@goodyear-ap.com",
                    phone=f"+91-9700-{rng.randint(1000, 9999)}",
                    whatsapp=f"+91-9700-{rng.randint(1000, 9999)}",
                    role=UserRole.supervisor,
                    password_hash=default_pw_hash,
                )
                db.add(sup)
                await db.flush()
                db.add(UserPlant(id=uuid.uuid4(), user_id=sup.id, plant_id=plant.id))
                supervisors.append(sup)

            for idx in range(1, 3):
                op = User(
                    id=uuid.uuid4(),
                    name=f"{pdata['city']} Operator {idx}",
                    email=f"op{idx}.{code_lower}@goodyear-ap.com",
                    role=UserRole.operator,
                    password_hash=default_pw_hash,
                )
                db.add(op)
                await db.flush()
                db.add(UserPlant(id=uuid.uuid4(), user_id=op.id, plant_id=plant.id))

            viewer = User(
                id=uuid.uuid4(),
                name=f"{pdata['city']} Auditor",
                email=f"viewer.{code_lower}@goodyear-ap.com",
                role=UserRole.viewer,
                password_hash=default_pw_hash,
            )
            db.add(viewer)
            await db.flush()
            db.add(UserPlant(id=uuid.uuid4(), user_id=viewer.id, plant_id=plant.id))

            num_boilers = pdata["boiler_count"]
            now = datetime.now(UTC)
            for b_idx in range(1, num_boilers + 1):
                b_type = rng.choice(list(BoilerType))
                fuel = (
                    FuelType.electric
                    if b_type == BoilerType.electric
                    else rng.choice([FuelType.gas, FuelType.coal, FuelType.biomass, FuelType.oil])
                )
                status_choice = rng.choices(
                    [
                        BoilerStatus.running,
                        BoilerStatus.standby,
                        BoilerStatus.stopped,
                        BoilerStatus.maintenance,
                        BoilerStatus.fault,
                    ],
                    weights=[0.70, 0.12, 0.10, 0.05, 0.03],
                )[0]
                sup = supervisors[(b_idx - 1) % len(supervisors)]
                boiler = Boiler(
                    id=uuid.uuid4(),
                    plant_id=plant.id,
                    tag=f"{pdata['code']}-B-{b_idx:03d}",
                    name=f"{pdata['city']} Boiler {b_idx:03d}",
                    boiler_type=b_type,
                    fuel=fuel,
                    capacity_tph=float(rng.choice([10, 15, 20, 25, 30])),
                    design_pressure_bar=float(rng.choice([16.0, 18.0, 20.0, 22.0])),
                    design_temp_c=float(rng.choice([220.0, 240.0, 280.0])),
                    manufacturer=rng.choice(MANUFACTURERS),
                    commissioned_on=date(
                        rng.randint(2015, 2024), rng.randint(1, 12), rng.randint(1, 28)
                    ),
                    zone=ZONES[(b_idx - 1) % len(ZONES)],
                    status=status_choice,
                    supervisor_id=sup.id,
                    manager_id=manager.id,
                    is_active=True,
                    last_seen_at=now,
                )
                db.add(boiler)
                all_boilers.append(boiler)
                await db.flush()

                for metric_key, unit, min_v, max_v in SENSOR_SPECS:
                    db.add(
                        Sensor(
                            id=uuid.uuid4(),
                            boiler_id=boiler.id,
                            metric_key=metric_key,
                            unit=unit,
                            min_valid=min_v,
                            max_valid=max_v,
                        )
                    )

                db.add(
                    BoilerSchedule(
                        id=uuid.uuid4(),
                        boiler_id=boiler.id,
                        recurrence_type=RecurrenceType.daily,
                        recurrence_config={"days": [0, 1, 2, 3, 4, 5, 6]},
                        start_time=time(6, 0),
                        end_time=time(22, 0),
                        effective_from=date.today() - timedelta(days=30),
                        created_by=manager.id,
                        notes="Standard 2-shift curing steam schedule",
                    )
                )

        # 3. Default Global Threshold Profiles
        default_thresholds = [
            ("steam_pressure_bar", 8.0, 18.5, 6.0, 20.5, 1.5, 30, 0.3),
            ("drum_level_pct", 35.0, 75.0, 25.0, 85.0, None, 20, 2.0),
            ("flue_gas_temp_c", None, 230.0, None, 260.0, None, 60, 5.0),
            ("o2_pct", 2.0, 6.5, 1.2, 9.0, None, 60, 0.3),
            ("co_ppm", None, 150.0, None, 300.0, None, 45, 10.0),
            ("efficiency_pct", 78.0, None, 72.0, None, None, 300, 1.5),
            ("acoustic_db", None, 78.0, None, 88.0, None, 30, 2.0),
        ]
        for metric_key, w_min, w_max, c_min, c_max, roc, dur, hyst in default_thresholds:
            db.add(
                ThresholdProfile(
                    id=uuid.uuid4(),
                    scope=RuleScope.global_scope,
                    metric_key=metric_key,
                    warning_min=w_min,
                    warning_max=w_max,
                    critical_min=c_min,
                    critical_max=c_max,
                    rate_of_change_limit=roc,
                    duration_seconds=dur,
                    hysteresis=hyst,
                    set_by_owner_id=owner.id,
                )
            )

        # 4. Default Leak Rules
        db.add_all(
            [
                LeakRule(
                    id=uuid.uuid4(),
                    name="Mass-Balance Steam/Water Leak",
                    rule_type=RuleType.mass_balance_leak,
                    scope=RuleScope.global_scope,
                    metrics=["feedwater_flow_tph", "steam_flow_tph", "makeup_water_flow"],
                    condition={"max_deviation_pct": 8.0},
                    severity="critical",
                    duration_seconds=120,
                    hysteresis=1.5,
                    description="Detects water/steam loss when feedwater exceeds steam + blowdown by >8%.",
                ),
                LeakRule(
                    id=uuid.uuid4(),
                    name="Rapid Pressure Drop (Tube Rupture)",
                    rule_type=RuleType.rate_of_change,
                    scope=RuleScope.global_scope,
                    metrics=["steam_pressure_bar"],
                    condition={"max_drop_bar_per_min": 1.5},
                    severity="critical",
                    duration_seconds=30,
                    hysteresis=0.2,
                    description="Detects sudden steam pressure drop while boiler is firing.",
                ),
                LeakRule(
                    id=uuid.uuid4(),
                    name="Acoustic Steam Leak Index",
                    rule_type=RuleType.acoustic_leak,
                    scope=RuleScope.global_scope,
                    metrics=["acoustic_db"],
                    condition={"warning_db": 78.0, "critical_db": 88.0},
                    severity="warning",
                    duration_seconds=30,
                    hysteresis=2.0,
                    description="High-frequency acoustic emission indicative of steam or tube leak.",
                ),
            ]
        )

        # 5. Default Escalation Policies
        db.add_all(
            [
                EscalationPolicy(
                    id=uuid.uuid4(),
                    scope="global",
                    severity=AlertSeverity.warning,
                    levels=[
                        {
                            "level": 1,
                            "role": "supervisor",
                            "notify_channels": ["in_app", "push", "sms"],
                            "ack_timeout_min": 10,
                            "fix_timeout_min": 30,
                            "repeat_every_min": 10,
                        },
                        {
                            "level": 2,
                            "role": "plant_manager",
                            "notify_channels": ["in_app", "email", "whatsapp"],
                            "ack_timeout_min": 15,
                            "fix_timeout_min": 45,
                            "repeat_every_min": 15,
                        },
                        {
                            "level": 3,
                            "role": "owner",
                            "notify_channels": ["in_app", "email", "sms", "whatsapp"],
                            "ack_timeout_min": 15,
                            "fix_timeout_min": 60,
                            "repeat_every_min": 15,
                        },
                    ],
                ),
                EscalationPolicy(
                    id=uuid.uuid4(),
                    scope="global",
                    severity=AlertSeverity.critical,
                    levels=[
                        {
                            "level": 1,
                            "role": "supervisor",
                            "notify_channels": ["in_app", "push", "sms", "whatsapp"],
                            "ack_timeout_min": 5,
                            "fix_timeout_min": 15,
                            "repeat_every_min": 5,
                        },
                        {
                            "level": 2,
                            "role": "plant_manager",
                            "notify_channels": ["in_app", "email", "sms", "whatsapp"],
                            "ack_timeout_min": 10,
                            "fix_timeout_min": 20,
                            "repeat_every_min": 5,
                        },
                        {
                            "level": 3,
                            "role": "owner",
                            "notify_channels": ["in_app", "email", "sms", "whatsapp", "push"],
                            "ack_timeout_min": 10,
                            "fix_timeout_min": 30,
                            "repeat_every_min": 10,
                        },
                    ],
                ),
            ]
        )

        # 6. Seed initial realistic alerts on faulted boilers so Alert Centre & graphs are populated on day 1
        faulted = [b for b in all_boilers if b.status == BoilerStatus.fault][:12]
        now_utc = datetime.now(UTC)
        for idx, fb in enumerate(faulted):
            sev = AlertSeverity.critical if idx % 2 == 0 else AlertSeverity.warning
            atype = (
                AlertType.leak
                if idx % 3 == 0
                else (AlertType.low_water if idx % 3 == 1 else AlertType.overpressure)
            )
            lvl = 3 if idx == 0 else (2 if idx in (1, 2) else 1)
            db.add(
                Alert(
                    id=uuid.uuid4(),
                    boiler_id=fb.id,
                    plant_id=fb.plant_id,
                    alert_type=atype,
                    severity=sev,
                    status=AlertStatus.escalated if lvl > 1 else AlertStatus.open,
                    title=f"{fb.tag}: {'Mass-Balance Steam Leak' if atype == AlertType.leak else atype.value.replace('_', ' ').title()}",
                    description="Seeded active fault for immediate fleet visibility.",
                    opened_at=now_utc - timedelta(minutes=12 + idx * 5),
                    current_level=lvl,
                    next_escalation_at=now_utc + timedelta(minutes=3 + idx),
                    snapshot={
                        "steam_pressure_bar": 19.4,
                        "drum_level_pct": 24.5,
                        "acoustic_db": 91.2,
                    },
                    timeline=[
                        {
                            "at": (now_utc - timedelta(minutes=12 + idx * 5)).isoformat(),
                            "event": "opened",
                            "detail": f"Opened ({sev.value})",
                            "actor": "rule-engine",
                        },
                        {
                            "at": (now_utc - timedelta(minutes=11 + idx * 5)).isoformat(),
                            "event": "notified",
                            "detail": f"Level {lvl} notification dispatched",
                            "actor": "escalation-engine",
                        },
                    ],
                )
            )

        await seed_utility_sample_data(db)
        await db.commit()
        print(f"Seeded {len(PLANTS_DATA)} plants and {len(all_boilers)} boilers.")

    # 6. Fast bulk insert 30 days of hourly historical telemetry via asyncpg COPY
    await seed_historical_telemetry(all_boilers, rng)


async def seed_utility_sample_data(db) -> None:
    """Create clearly marked December 2026 utility demo data without overwriting user entries."""
    plants = (await db.execute(select(Plant).order_by(Plant.code))).scalars().all()
    if not plants:
        return

    existing = (await db.execute(select(func.count(UtilityDailyKpi.id)))).scalar_one()
    if existing:
        return

    metric_plans = {
        "energy_btu_lb": 9200.0,
        "water_kl_mt": 0.42,
        "absolute_cost_m": 1.18,
        "specific_cost_usd_mt": 26.5,
        "energy_price_usd_mmbtu": 8.6,
        "renewable_energy_pct": 24.0,
        "carbon_emission_tco2e": 310.0,
        "electricity_kwh": 182000.0,
        "steam_mt": 860.0,
        "n2_nm3": 11800.0,
        "compressed_air_nm3": 26800.0,
        "leaks_count": 2.0,
        "utility_downtime_min": 18.0,
    }
    metric_keys = list(metric_plans)
    sample_start = date(2026, 12, 1)
    today = date(2026, 12, 13)
    records = []
    production_rows = []
    for plant_index, plant in enumerate(plants):
        plant_factor = 1 + plant_index * 0.035
        for day_number in range(1, today.day + 1):
            sample_day = sample_start.replace(day=day_number)
            production = 112.0 + plant_index * 8 + (day_number % 5) * 2.5
            production_rows.append(
                UtilityProduction(
                    plant_id=plant.id,
                    day=sample_day,
                    production_mt=production,
                    is_demo=True,
                )
            )
            for metric_index, metric_key in enumerate(metric_keys):
                plan = metric_plans[metric_key] * plant_factor
                # Keep the sample realistic while making a few misses visible in the demo.
                deviation = ((day_number + plant_index + metric_index) % 9 - 4) * 0.008
                if metric_key == "renewable_energy_pct":
                    deviation *= -1
                if metric_key == "utility_downtime_min" and day_number in (5, 11, 12, 13):
                    deviation = 0.08
                actual = round(plan * (1 + deviation), 3)
                records.append(
                    UtilityDailyKpi(
                        plant_id=plant.id,
                        day=sample_day,
                        metric_key=metric_key,
                        plan=round(plan, 3),
                        actual=actual,
                        reason="Sample demo variance" if abs(deviation) > 0.05 else "",
                        is_demo=True,
                    )
                )
    db.add_all(records)
    db.add_all(production_rows)
    db.add_all([UtilityKpiConfig(metric_key=key) for key in metric_keys])
    await db.flush()


async def seed_historical_telemetry(boilers: list[Boiler], rng: random.Random) -> None:
    dsn = settings.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://")
    conn = await asyncpg.connect(dsn)
    try:
        now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        hours = 30 * 24
        columns = [
            "ts",
            "boiler_id",
            "steam_pressure_bar",
            "steam_temp_c",
            "steam_flow_tph",
            "feedwater_flow_tph",
            "feedwater_temp_c",
            "drum_level_pct",
            "flue_gas_temp_c",
            "o2_pct",
            "co_ppm",
            "fuel_flow",
            "makeup_water_flow",
            "water_conductivity",
            "acoustic_db",
            "efficiency_pct",
            "is_running",
        ]

        batch: list[tuple] = []
        for boiler in boilers:
            base_p = boiler.design_pressure_bar * 0.72
            base_t = boiler.design_temp_c * 0.88
            base_flow = boiler.capacity_tph * 0.75
            for h in range(hours, 0, -1):
                ts = now - timedelta(hours=h)
                # Simulate daily 06:00-22:00 shift pattern
                is_run = (6 <= ts.hour < 22) and (boiler.status != BoilerStatus.maintenance)
                if is_run:
                    wave = math.sin(h * 0.2) * 0.4
                    p = round(base_p + wave + rng.uniform(-0.3, 0.3), 2)
                    t = round(base_t + rng.uniform(-3.0, 3.0), 2)
                    sf = round(base_flow + rng.uniform(-1.5, 1.5), 2)
                    fw = round(sf * 1.02 + rng.uniform(0.0, 0.2), 2)
                    drum = round(52.0 + rng.uniform(-4.0, 4.0), 2)
                    flue = round(185.0 + rng.uniform(-10.0, 12.0), 2)
                    eff = round(85.5 + rng.uniform(-2.0, 2.0), 2)
                    acoustic = round(64.0 + rng.uniform(-3.0, 4.0), 2)
                else:
                    p = round(rng.uniform(0.5, 2.0), 2)
                    t = round(rng.uniform(40.0, 65.0), 2)
                    sf = 0.0
                    fw = 0.0
                    drum = round(50.0 + rng.uniform(-1.0, 1.0), 2)
                    flue = round(rng.uniform(35.0, 55.0), 2)
                    eff = 0.0
                    acoustic = round(42.0 + rng.uniform(-2.0, 2.0), 2)

                batch.append(
                    (
                        ts,
                        boiler.id,
                        p,
                        t,
                        sf,
                        fw,
                        95.0 if is_run else 35.0,
                        drum,
                        flue,
                        round(3.6 + rng.uniform(-0.4, 0.4), 2) if is_run else 20.9,
                        round(45.0 + rng.uniform(-10.0, 15.0), 1) if is_run else 0.0,
                        round(sf * 0.08, 2),
                        round(sf * 0.02, 2),
                        round(120.0 + rng.uniform(-10.0, 15.0), 1),
                        acoustic,
                        eff,
                        is_run,
                    )
                )
                if len(batch) >= 50000:
                    await conn.copy_records_to_table("telemetry", records=batch, columns=columns)
                    batch.clear()

        if batch:
            await conn.copy_records_to_table("telemetry", records=batch, columns=columns)
        print(f"Seeded 30 days of hourly telemetry for {len(boilers)} boilers.")
    finally:
        await conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed Goodyear AP BoilerWatch database")
    parser.add_argument("--force", action="store_true", help="Force re-seed")
    args = parser.parse_args()
    asyncio.run(seed_database(force=args.force))
