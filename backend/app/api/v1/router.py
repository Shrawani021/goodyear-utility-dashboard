from fastapi import APIRouter

from app.api.v1 import alerts, audit, auth, boilers, ingest, plants, reports, schedules, simulator, telemetry, thresholds, users, utility

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(plants.router)
api_router.include_router(boilers.router)
api_router.include_router(users.router)
api_router.include_router(audit.router)
api_router.include_router(ingest.router)
api_router.include_router(telemetry.router)
api_router.include_router(thresholds.router)
api_router.include_router(alerts.router)
api_router.include_router(schedules.router)
api_router.include_router(reports.router)
api_router.include_router(simulator.router)
api_router.include_router(utility.router)
