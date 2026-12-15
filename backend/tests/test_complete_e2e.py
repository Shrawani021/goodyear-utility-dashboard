from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.engine.escalation import process_due_escalations
from app.engine.rules import evaluate_flue_gas_anomaly, evaluate_mass_balance_leak
from app.main import app
from app.models.alerts import Alert, AlertStatus
from app.models.boiler import Boiler
from app.schemas.telemetry import TelemetryReadingIn


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(client: AsyncClient, email: str):
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": "BoilerWatch#2026"})
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_mass_balance_and_flue_gas_unit_rules():
    leak_reading = TelemetryReadingIn(
        ts=datetime.now(UTC),
        boiler_tag="AUR-B-002",
        steam_flow_tph=15.0,
        feedwater_flow_tph=19.0,
        blowdown_flow=0.3,
        is_running=True,
    )
    is_leak, dev = evaluate_mass_balance_leak(leak_reading, max_dev_pct=8.0)
    assert is_leak is True
    assert dev > 15.0

    flue_reading = TelemetryReadingIn(
        ts=datetime.now(UTC),
        boiler_tag="AUR-B-002",
        flue_gas_temp_c=280.0,
        co_ppm=320.0,
        is_running=True,
    )
    assert evaluate_flue_gas_anomaly(flue_reading) is True


@pytest.mark.asyncio
async def test_ingest_rule_and_durable_escalation_chain(client: AsyncClient):
    # 1. Ingest anomalous flue gas reading -> opens alert at Level 1 (Supervisor)
    now = datetime.now(UTC)
    resp = await client.post(
        "/api/v1/ingest/telemetry",
        headers={"X-API-Key": settings.INGEST_API_KEY},
        json={
            "ts": now.isoformat(),
            "boiler_tag": "AUR-B-001",
            "steam_pressure_bar": 14.2,
            "steam_temp_c": 210.0,
            "steam_flow_tph": 15.0,
            "feedwater_flow_tph": 15.3,
            "drum_level_pct": 52.0,
            "flue_gas_temp_c": 295.0,
            "co_ppm": 350.0,
            "o2_pct": 4.0,
            "efficiency_pct": 82.0,
            "acoustic_db": 65.0,
            "is_running": True,
        },
    )
    assert resp.status_code == 200
    assert resp.json()["accepted"] == 1

    # 2. Verify alert opened at Level 1 and simulate durable escalation L1 -> L2 -> L3
    async with AsyncSessionLocal() as db:
        boiler = (await db.execute(select(Boiler).where(Boiler.tag == "AUR-B-001"))).scalar_one()
        alert = (
            await db.execute(
                select(Alert)
                .where(Alert.boiler_id == boiler.id, Alert.status == AlertStatus.open)
                .order_by(Alert.opened_at.desc())
                .limit(1)
            )
        ).scalar_one()
        assert alert.current_level == 1

        # Simulate time passing beyond ack_timeout (L1 -> L2 Plant Manager)
        await process_due_escalations(db, now=alert.next_escalation_at + timedelta(seconds=1))
        await db.refresh(alert)
        assert alert.current_level == 2
        assert alert.status == AlertStatus.escalated

        # Simulate time passing again (L2 -> L3 Owner)
        await process_due_escalations(db, now=alert.next_escalation_at + timedelta(seconds=1))
        await db.refresh(alert)
        assert alert.current_level == 3

        alert_id = str(alert.id)

    # 3. Owner resolves the alert with mandatory comment
    owner_headers = await _login(client, "owner@goodyear-ap.com")
    res_resp = await client.post(
        f"/api/v1/alerts/{alert_id}/resolve",
        headers=owner_headers,
        json={"comment": "Damper adjusted and combustion stabilized"},
    )
    assert res_resp.status_code == 200
    assert res_resp.json()["status"] == "resolved"


@pytest.mark.asyncio
async def test_thresholds_backtest_and_analytics_and_simulator(client: AsyncClient):
    owner_headers = await _login(client, "owner@goodyear-ap.com")

    bt_resp = await client.post(
        "/api/v1/thresholds/backtest",
        headers=owner_headers,
        json={"metric_key": "steam_pressure_bar", "warning_max": 18.0, "critical_max": 20.0},
    )
    assert bt_resp.status_code == 200
    assert "total_samples" in bt_resp.json()

    an_resp = await client.get("/api/v1/reports/analytics", headers=owner_headers)
    assert an_resp.status_code == 200
    assert len(an_resp.json()["plants"]) == 7

    csv_resp = await client.get("/api/v1/reports/export/csv", headers=owner_headers)
    assert csv_resp.status_code == 200
    assert "AUR-B-001" in csv_resp.text

    sim_resp = await client.post(
        "/api/v1/simulator/inject",
        headers=owner_headers,
        json={"boiler_tag": "AUR-B-002", "fault_type": "steam_leak", "severity": "critical"},
    )
    assert sim_resp.status_code == 200
    await client.post("/api/v1/simulator/clear/AUR-B-002", headers=owner_headers)
