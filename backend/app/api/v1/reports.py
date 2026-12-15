import csv
import io
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_allowed_plant_ids, get_current_user
from app.db.session import get_db
from app.models.user import User

router = APIRouter(prefix="/reports", tags=["Reports & Analytics"])


@router.get("/analytics")
async def get_fleet_analytics(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed = await get_allowed_plant_ids(current_user, db)
    plant_filter = ""
    params: dict = {"since": datetime.now(UTC) - timedelta(days=7)}
    if allowed is not None:
        if not allowed:
            return {"plants": [], "top_problem_boilers": [], "mtta_min": 0, "mttr_min": 0}
        plant_filter = "WHERE p.id = ANY(:allowed_ids)"
        params["allowed_ids"] = allowed

    plant_rows = (
        await db.execute(
            text(
                f"""
                SELECT p.id::text, p.code, p.name, p.timezone,
                       COUNT(DISTINCT b.id) AS total_boilers,
                       COUNT(DISTINCT b.id) FILTER (WHERE b.status = 'running') AS running_boilers,
                       COUNT(DISTINCT b.id) FILTER (WHERE b.status = 'fault') AS fault_boilers,
                       COUNT(DISTINCT b.id) FILTER (WHERE b.status = 'stopped') AS stopped_boilers,
                       COALESCE(AVG(t.steam_flow_tph), 0) * COUNT(DISTINCT b.id) FILTER (WHERE b.status = 'running') AS est_steam_tph,
                       COALESCE(AVG(t.efficiency_pct) FILTER (WHERE t.is_running), 0) AS avg_efficiency
                FROM plants p
                LEFT JOIN boilers b ON b.plant_id = p.id
                LEFT JOIN telemetry t ON t.boiler_id = b.id AND t.ts >= :since
                {plant_filter}
                GROUP BY p.id, p.code, p.name, p.timezone
                ORDER BY p.code
                """
            ),
            params,
        )
    ).mappings().all()

    alert_stats = (
        await db.execute(
            text(
                """
                SELECT
                    COUNT(*) FILTER (WHERE status IN ('open', 'acknowledged', 'in_progress', 'escalated')) AS open_alerts,
                    COUNT(*) FILTER (WHERE current_level = 3) AS escalated_to_owner,
                    COUNT(*) AS total_alerts,
                    COALESCE(AVG(EXTRACT(EPOCH FROM (acknowledged_at - opened_at)) / 60.0) FILTER (WHERE acknowledged_at IS NOT NULL), 0) AS mtta_min,
                    COALESCE(AVG(EXTRACT(EPOCH FROM (resolved_at - opened_at)) / 60.0) FILTER (WHERE resolved_at IS NOT NULL), 0) AS mttr_min
                FROM alerts
                """
            )
        )
    ).mappings().one()

    top_problem = (
        await db.execute(
            text(
                """
                SELECT b.id::text, b.tag, p.code AS plant_code, COUNT(a.id) AS alert_count
                FROM alerts a
                JOIN boilers b ON b.id = a.boiler_id
                JOIN plants p ON p.id = b.plant_id
                GROUP BY b.id, b.tag, p.code
                ORDER BY alert_count DESC
                LIMIT 10
                """
            )
        )
    ).mappings().all()

    return {
        "plants": [dict(r) for r in plant_rows],
        "top_problem_boilers": [dict(r) for r in top_problem],
        "open_alerts": alert_stats["open_alerts"],
        "escalated_to_owner": alert_stats["escalated_to_owner"],
        "total_alerts": alert_stats["total_alerts"],
        "mtta_min": round(float(alert_stats["mtta_min"]), 1),
        "mttr_min": round(float(alert_stats["mttr_min"]), 1),
    }


@router.get("/export/csv")
async def export_fleet_csv(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    allowed = await get_allowed_plant_ids(current_user, db)
    where_sql = ""
    params: dict = {}
    if allowed is not None:
        where_sql = "WHERE p.id = ANY(:allowed_ids)"
        params["allowed_ids"] = allowed

    rows = (
        await db.execute(
            text(
                f"""
                SELECT p.code AS plant_code, b.tag, b.boiler_type::text, b.fuel::text,
                       b.capacity_tph, b.zone, b.status::text, b.last_seen_at
                FROM boilers b
                JOIN plants p ON p.id = b.plant_id
                {where_sql}
                ORDER BY p.code, b.tag
                """
            ),
            params,
        )
    ).mappings().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Plant", "Boiler Tag", "Type", "Fuel", "Capacity (tph)", "Zone", "Status", "Last Seen"])
    for r in rows:
        writer.writerow([
            r["plant_code"],
            r["tag"],
            r["boiler_type"],
            r["fuel"],
            r["capacity_tph"],
            r["zone"],
            r["status"],
            r["last_seen_at"].isoformat() if r["last_seen_at"] else "",
        ])

    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=boilerwatch_fleet_report.csv"},
    )
