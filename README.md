# Goodyear Asia-Pacific Utility Daily KPI Dashboard

Daily Plan vs Actual monitoring for the Utility department supporting Goodyear tyre curing operations across Asia Pacific. This dashboard is added to the existing BoilerWatch platform; its boiler monitoring pages and APIs remain available.

## Utility Dashboard

The home page provides plant and Asia Pacific views for December 2026, with daily data entry, KPI status cards, trends, comparisons, heatmaps, and alert actions. It tracks Energy, Water, Absolute Cost, Specific Cost, Energy Price, Renewable Energy, Carbon Emissions, Electricity, Steam, N2, Compressed Air, Leaks, and Utility Downtime.

Plant display codes map to the existing plant records: Aurangabad (AUR), Ballabgarh (Ball), Qingdao (GRT), Kunshan (CKT), Pulandian (PUL), Thailand (THAI), and Indonesia (INDO). Asia Pacific (AP) is a calculated roll-up. Ratio KPIs are weighted by daily production, and AP results show No Data when the required plant or production data is missing.

Roles are read from the signed-in account; the login screen does not allow users to choose their role:

| Role | Access |
|---|---|
| Viewer | View dashboards and reports |
| Supervisor | Enter and edit daily data for assigned plants, add miss reasons |
| Plant Manager | View assigned plant and AP summary, approve data, close alerts |
| Owner | View all plants, configure KPI limits and recipients, manage users |

Self-registration creates Viewer accounts only. Owners create elevated accounts and assign plant access from User management.

The seed creates clearly marked December 2026 demo data for days 1–13. Demo KPI records are excluded from alert processing. The utility alert worker runs every 60 seconds; in the Docker Compose development environment, notifications are captured by MailHog at http://localhost:8025. Configure `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM` for a real mail server in non-development deployments.

This is a separate copy of the project, with its own containers, database volume, and host ports. The API container applies database migrations and runs the idempotent seed at startup.

Open the `goodyear-utility-dashboard` folder in VS Code, then run this in its terminal:

```bash
docker compose up --build -d
```

- **Utility dashboard**: http://localhost:5174
- **Utility API & Swagger Docs**: http://localhost:8001/docs
- **Utility MailHog**: http://localhost:8026

### Vercel demo on this computer

The Vercel build uses the local API defaults (`http://localhost:8001/api/v1` and `ws://localhost:8001/ws/stream`) when no `VITE_API_URL` or `VITE_WS_URL` variables are configured. This lets the Vercel page opened on this same computer use the local Docker backend while the stack is running. It is only a same-computer demo: other people opening the Vercel link will try to connect to their own computer, not this one. For a shared/public demo, deploy the backend and use its HTTPS/WSS URLs instead.

The original `goodyear-main` app can stay running separately:

- **Original frontend**: http://localhost:5173
- **Original API**: http://localhost:8000/docs

To stop only the utility dashboard stack, run `docker compose down` from the `goodyear-utility-dashboard` folder. This does not stop or remove the original app's containers or database.

Demo sign-in (password for all: `BoilerWatch#2026`):

| Role | Email |
|---|---|
| Owner | `owner@goodyear-ap.com` |
| Supervisor | `sup1.aur@goodyear-ap.com` |
| Plant Manager | `manager.aur@goodyear-ap.com` |
| Viewer | `viewer.aur@goodyear-ap.com` |

## Architecture
```mermaid
flowchart LR
  Sim[751-Boiler Simulator] -->|MQTT / HTTP Batch| API[FastAPI + Rule Engine]
  API -->|Hypertable| DB[(PostgreSQL 16 + TimescaleDB)]
  API -->|Live Cache & PubSub| Redis[(Redis)]
  Beat[Celery Beat & Worker] -->|Durable Escalations| DB
  Beat -->|SMTP| MailHog[MailHog]
  API -->|WebSocket /ws/stream| UI[React + Vite + Recharts UI]
```

## Demo Credentials (Password: `BoilerWatch#2026`)
| Role | Email | Scope |
|---|---|---|
| **Owner** | `owner@goodyear-ap.com` | All 7 AP plants, threshold publishing, Level-3 escalations |
| **Plant Manager (Kunshan)** | `manager.kun@goodyear-ap.com` | Kunshan plant only (strictly isolated from AUR/others) |
| **Plant Manager (Aurangabad)** | `manager.aur@goodyear-ap.com` | Aurangabad plant only |
| **Supervisor** | `sup1.aur@goodyear-ap.com` | Assigned Aurangabad boilers, Level-1 alerts |
| **Operator** | `op1.aur@goodyear-ap.com` | Manual ON/OFF events & notes |
| **Viewer** | `viewer.aur@goodyear-ap.com` | Read-only dashboards & reports |

## Running Tests
```bash
docker compose exec -T api pytest -v
```
