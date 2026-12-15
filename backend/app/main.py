import asyncio
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from sqlalchemy import text

from app.api.v1.router import api_router
from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.ingestion.adapter import MqttIngestAdapter
from app.services.ws_manager import redis_ws_bridge, ws_router

structlog.configure(
    processors=[
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.processors.add_log_level,
        structlog.processors.JSONRenderer(),
    ]
)
logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("boilerwatch_api_starting", env=settings.ENV)
    loop = asyncio.get_running_loop()
    mqtt_adapter = MqttIngestAdapter(loop)
    await mqtt_adapter.start()
    ws_task = asyncio.create_task(redis_ws_bridge())
    yield
    ws_task.cancel()
    await mqtt_adapter.stop()
    logger.info("boilerwatch_api_stopping")


app = FastAPI(
    title="Goodyear AP BoilerWatch API",
    version="0.1.0",
    description="Multi-plant Boiler Fleet Monitoring, Scheduling, and Escalation Platform",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": f"HTTP_{exc.status_code}",
                "message": exc.detail,
            }
        },
    )


@app.get("/health", tags=["System"])
async def health_check():
    db_ok = False
    try:
        async with AsyncSessionLocal() as session:
            await session.execute(text("SELECT 1"))
            db_ok = True
    except Exception as exc:
        logger.error("health_db_failed", error=str(exc))
    return {"status": "ok" if db_ok else "degraded", "database": db_ok}


@app.get("/metrics", tags=["System"])
async def prometheus_metrics():
    return PlainTextResponse(generate_latest(), media_type=CONTENT_TYPE_LATEST)


app.include_router(api_router)
app.include_router(ws_router)
