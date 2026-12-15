from fastapi import APIRouter, Header, HTTPException, status

from app.core.config import settings
from app.ingestion.pipeline import process_telemetry_batch
from app.schemas.telemetry import IngestResponse, TelemetryBatchIn, TelemetryReadingIn

router = APIRouter(prefix="/ingest", tags=["Ingestion"])


def _check_api_key(x_api_key: str | None) -> None:
    if x_api_key != settings.INGEST_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-API-Key",
        )


@router.post("/telemetry", response_model=IngestResponse)
async def ingest_single(
    payload: TelemetryReadingIn,
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
):
    _check_api_key(x_api_key)
    accepted, skipped = await process_telemetry_batch([payload])
    return IngestResponse(accepted=accepted, skipped=skipped)


@router.post("/batch", response_model=IngestResponse)
async def ingest_batch(
    payload: TelemetryBatchIn,
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
):
    _check_api_key(x_api_key)
    accepted, skipped = await process_telemetry_batch(payload.readings)
    return IngestResponse(accepted=accepted, skipped=skipped)
