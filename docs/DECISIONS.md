# Architectural & Engineering Decisions

This document records key technical decisions made during the implementation of the **Goodyear Asia-Pacific BoilerWatch** platform.

## 1. Repository Layout
- `backend/`: Python 3.12 + FastAPI application, SQLAlchemy 2 models, Alembic migrations, Celery workers, rule/escalation engines, and pytest suite.
- `simulator/`: Standalone Python IoT fleet simulator (MQTT/HTTP) with fault injection CLI/API.
- `src/` & root Vite config: React + TypeScript + Vite + Tailwind + shadcn/ui frontend (retaining the existing Lovable UI shell/components and completing all screens).
- `infra/`: Mosquitto MQTT configuration, Prometheus/Grafana configs.
- `docs/`: Architecture, Rules, Escalation, and Decisions documentation.

## 2. Database & TimescaleDB
- **PostgreSQL 16 + TimescaleDB** (`timescale/timescaledb:latest-pg16`):
  - `telemetry` is a TimescaleDB hypertable partitioned by `ts` (1-day chunks) with `compress_segmentby = 'boiler_id'`, compression policy after 7 days, and raw retention policy of 90 days.
  - Continuous aggregates `telemetry_hourly` and `telemetry_daily` provide fast rollups for 7d/30d/3y charts and reports.
  - Note on PK/Unique constraints in TimescaleDB: hypertables require the partitioning column (`ts`) in any primary key/unique index, so `telemetry` uses composite primary key `(ts, boiler_id)`.

## 3. Authentication & Password Hashing
- **Argon2id** via `pwdlib[argon2]` (modern, maintained successor to passlib) for password hashing.
- **JWT** (`PyJWT`) with short-lived access tokens (30 min default) and refresh tokens (7 days default).
- **Optional TOTP 2FA** (`pyotp`) for the `owner` role.

## 4. Plant Scoping & RBAC
- Roles: `owner`, `plant_manager`, `supervisor`, `operator`, `viewer`.
- Server-side plant scoping is enforced at the FastAPI dependency & SQLAlchemy query layer:
  - `owner`: unrestricted across all 7 plants.
  - `plant_manager` / `viewer`: restricted to `user_plants` memberships; requesting another plant's ID returns `403 Forbidden`.
  - `supervisor` / `operator`: restricted to their `user_plants` and boilers where `supervisor_id == user.id` (or plant-scoped if explicitly assigned).

## 5. Seed Data Strategy
- 7 Goodyear AP plants with exact IANA timezones (`Asia/Kolkata`, `Asia/Shanghai`, `Asia/Jakarta`, `Asia/Bangkok`).
- 100–120 boilers per plant (deterministic RNG seed `42` so counts are reproducible and always `>= 100`).
- 30 days of historical telemetry seeded at 1-hour intervals per boiler (~540,000 rows) using PostgreSQL `COPY` / `asyncpg.copy_records_to_table` so seeding completes in a few seconds while keeping 30-day charts rich and realistic.
