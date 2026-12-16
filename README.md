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

Without `VITE_API_URL` and `VITE_WS_URL`, normal sign-in and live API requests use `http://localhost:8001/api/v1` and `ws://localhost:8001/ws/stream`. These addresses refer to the device opening the page, so live data only works on your computer while its Docker backend is running; on a phone or another computer, `localhost` refers to that device.

The deployed site opens on the utility sign-in screen when its API URL is not configured or points to localhost. The email and password fields are displayed for the original sign-in layout but are disabled in the public demo because no backend is configured. Visitors can choose **Explore sample dashboard** to browse the overview, data table, insights, alerts, targets and users without starting the project or signing in. The demo user form can add a temporary account row in the current session; this row is cleared on sign out or reload and is not shared with other visitors. All other demo data is simulated and read-only. To use live data or persistent user management, configure a publicly reachable backend.

To make the app available from any device at any time:

1. Deploy the backend to an always-on host, along with its required PostgreSQL database and Redis service. Keep the database on persistent storage. Deploy the Celery worker and beat services too if you need background alerts and scheduled jobs.
2. Set the backend's `CORS_ORIGINS` to include the exact Vercel frontend origin, such as `https://goodyear-utility-dashboard.vercel.app` (and any custom domain).
3. In the Vercel project, open **Settings → Environment Variables** and set:
   - `VITE_API_URL` to `https://<your-backend-host>/api/v1`
   - `VITE_WS_URL` to `wss://<your-backend-host>/ws/stream`
4. Redeploy the frontend so the new `VITE_*` values are included in its build. Confirm the backend's `/health` endpoint is reachable over HTTPS.

The backend URL must be publicly reachable; do not use `localhost` or a private LAN address for a public deployment. The backend is not deployed by publishing the frontend to Vercel.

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
