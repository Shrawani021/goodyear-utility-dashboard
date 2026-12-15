import pyotp
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.db.session import AsyncSessionLocal
from app.main import app


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(client: AsyncClient, email: str, password: str = "BoilerWatch#2026", totp_code: str | None = None):
    payload = {"email": email, "password": password}
    if totp_code:
        payload["totp_code"] = totp_code
    return await client.post("/api/v1/auth/login", json=payload)


@pytest.mark.asyncio
async def test_health_endpoint(client: AsyncClient):
    resp = await client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["database"] is True


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["owner", "plant_manager", "supervisor", "operator"])
async def test_public_registration_rejects_elevated_roles(client: AsyncClient, role: str):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Unauthorized Role",
            "email": f"unauthorized-{role}@example.com",
            "password": "SecurePassword123",
            "role": role,
        },
    )

    assert response.status_code == 403
    assert "Ask an Owner" in response.json()["detail"]


@pytest.mark.asyncio
async def test_owner_login_and_seven_plants_seeded(client: AsyncClient):
    login_resp = await _login(client, "owner@goodyear-ap.com")
    assert login_resp.status_code == 200
    tokens = login_resp.json()
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    me_resp = await client.get("/api/v1/auth/me", headers=headers)
    assert me_resp.status_code == 200
    assert me_resp.json()["role"] == "owner"

    plants_resp = await client.get("/api/v1/plants", headers=headers)
    assert plants_resp.status_code == 200
    plants = plants_resp.json()
    assert len(plants) == 7
    codes = {p["code"] for p in plants}
    assert codes == {"AUR", "BAL", "PUL", "KUN", "QIN", "IDN", "THA"}
    for p in plants:
        assert 2 <= p["total_boilers"] <= 4


@pytest.mark.asyncio
async def test_plant_scoping_kunshan_manager_cannot_access_aurangabad(client: AsyncClient):
    owner_login = await _login(client, "owner@goodyear-ap.com")
    owner_headers = {"Authorization": f"Bearer {owner_login.json()['access_token']}"}
    plants = (await client.get("/api/v1/plants", headers=owner_headers)).json()
    aur_plant = next(p for p in plants if p["code"] == "AUR")
    kun_plant = next(p for p in plants if p["code"] == "KUN")

    kun_login = await _login(client, "manager.kun@goodyear-ap.com")
    assert kun_login.status_code == 200
    kun_headers = {"Authorization": f"Bearer {kun_login.json()['access_token']}"}

    # Kunshan manager sees only 1 plant (KUN)
    kun_plants = (await client.get("/api/v1/plants", headers=kun_headers)).json()
    assert len(kun_plants) == 1
    assert kun_plants[0]["code"] == "KUN"

    # Kunshan manager gets 403 on Aurangabad plant & boilers
    resp_aur = await client.get(f"/api/v1/plants/{aur_plant['id']}", headers=kun_headers)
    assert resp_aur.status_code == 403

    resp_aur_boilers = await client.get(f"/api/v1/boilers?plant_id={aur_plant['id']}", headers=kun_headers)
    assert resp_aur_boilers.status_code == 403

    # Kunshan manager can list Kunshan boilers
    resp_kun_boilers = await client.get(f"/api/v1/boilers?plant_id={kun_plant['id']}", headers=kun_headers)
    assert resp_kun_boilers.status_code == 200
    assert 2 <= resp_kun_boilers.json()["total"] <= 4


@pytest.mark.asyncio
async def test_supervisor_scoping_and_viewer_readonly(client: AsyncClient):
    sup_login = await _login(client, "sup1.aur@goodyear-ap.com")
    assert sup_login.status_code == 200
    sup_headers = {"Authorization": f"Bearer {sup_login.json()['access_token']}"}
    sup_me = (await client.get("/api/v1/auth/me", headers=sup_headers)).json()

    boilers_resp = await client.get("/api/v1/boilers?page_size=200", headers=sup_headers)
    assert boilers_resp.status_code == 200
    items = boilers_resp.json()["items"]
    assert len(items) > 0
    assert all(b["supervisor_id"] == sup_me["id"] for b in items)

    # Viewer cannot create boiler
    viewer_login = await _login(client, "viewer.aur@goodyear-ap.com")
    viewer_headers = {"Authorization": f"Bearer {viewer_login.json()['access_token']}"}
    plants = (await client.get("/api/v1/plants", headers=viewer_headers)).json()
    create_resp = await client.post(
        "/api/v1/boilers",
        headers=viewer_headers,
        json={
            "plant_id": plants[0]["id"],
            "tag": "AUR-B-999",
            "name": "Unauthorized Boiler",
            "boiler_type": "fire-tube",
            "fuel": "gas",
            "capacity_tph": 10.0,
            "design_pressure_bar": 16.0,
            "design_temp_c": 220.0,
            "zone": "Utility Main",
        },
    )
    assert create_resp.status_code == 403


@pytest.mark.asyncio
async def test_refresh_token_and_historical_telemetry(client: AsyncClient):
    login_resp = await _login(client, "owner@goodyear-ap.com")
    refresh_token = login_resp.json()["refresh_token"]
    ref_resp = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert ref_resp.status_code == 200
    assert "access_token" in ref_resp.json()

    # Verify 30 days of historical telemetry seeded
    async with AsyncSessionLocal() as db:
        count = (await db.execute(text("SELECT COUNT(*) FROM telemetry"))).scalar_one()
        assert count >= 15000
        # Verify hypertable exists
        ht = (
            await db.execute(
                text("SELECT hypertable_name FROM timescaledb_information.hypertables WHERE hypertable_name = 'telemetry'")
            )
        ).scalar_one_or_none()
        assert ht == "telemetry"


@pytest.mark.asyncio
async def test_totp_2fa_flow_for_owner(client: AsyncClient):
    login_resp = await _login(client, "owner@goodyear-ap.com")
    headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}

    setup_resp = await client.post("/api/v1/auth/2fa/setup", headers=headers)
    assert setup_resp.status_code == 200
    secret = setup_resp.json()["secret"]

    code = pyotp.TOTP(secret).now()
    verify_resp = await client.post("/api/v1/auth/2fa/verify", headers=headers, json={"code": code})
    assert verify_resp.status_code == 200

    # Login without TOTP should now fail
    fail_resp = await _login(client, "owner@goodyear-ap.com")
    assert fail_resp.status_code == 401

    # Login with valid TOTP succeeds
    ok_resp = await _login(client, "owner@goodyear-ap.com", totp_code=pyotp.TOTP(secret).now())
    assert ok_resp.status_code == 200

    # Reset totp_enabled so subsequent test runs remain clean
    async with AsyncSessionLocal() as db:
        await db.execute(text("UPDATE users SET totp_enabled = false, totp_secret = NULL WHERE email = 'owner@goodyear-ap.com'"))
        await db.commit()
