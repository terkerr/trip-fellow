# Trip Fellow

Trip Fellow is a responsive web application for individual and group travel management — combining trip workspaces, daily itinerary planning, route metrics, weather alerts, AI-assisted itinerary generation, offline viewing & reconnection sync, shared expense tracking, and debt settlement.

> **Current Milestone**: **PA5 Part 1 Complete (`17 / 26` Use Cases Implemented & Automated-Test Verified)** — Full Auth/OTP/Password Recovery/Session Revocation/Profile/Account Deletion (`UC 2.1, 2.2, 2.3, 2.7, 2.8, 2.21, 2.22`), Trips/Catalog/Interactive Planner/Comments/Export-Import (`UC 2.9, 2.10, 2.17, 2.19, 2.20`), Weather Alerts, AI Itinerary & Offline Sync (`UC 2.13, 2.15, 2.16, 2.18, 2.26`), plus reusable automated Unit & System Testing harnesses (`>= 80%` statement coverage on both layers) and 5 pre-written skipped E2E scenarios for `UC 2.12` Route Metrics. See [docs/agents/DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md) and [docs/agents/TEAM_HANDOFF.md](./docs/agents/TEAM_HANDOFF.md) for the remaining 9 UCs.

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router, TanStack Query, Zustand, React Hook Form + Zod, Lucide React
- **Backend**: Python 3.12, FastAPI, Uvicorn, SQLAlchemy 2, Pydantic 2, Alembic (`head = 0006_planner_extensions_tables`), Psycopg 3, Argon2 (`argon2-cffi`), Authlib, PyJWT, HTTPX
- **Database**: PostgreSQL 16 (with automatic SQLite compatibility for isolated local test runs)
- **Automated Testing & Coverage**: `pytest` + `coverage.py` (`--branch`), `Vitest` + `@vitest/coverage-v8`, `@testing-library/react`, `Playwright` + `vite-plugin-istanbul` + `nyc`, custom unit & system testing agents under `scripts/testing_agents/`
- **Infrastructure**: Docker, Docker Compose, Nginx

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose (`docker compose` v2) to run the full PostgreSQL + FastAPI + Nginx stack.
- For running automated unit & system test suites locally: Python 3.12 (`src/backend/.venv`), Node.js 20+ (`src/frontend/node_modules`), and Chromium / Google Chrome for Playwright.

## Installation & Quick Start

1. Clone the repository and enter the `src` directory:
   ```bash
   git clone <repository-url>
   cd trip-fellow/src
   ```
2. *(Optional)* Create a `.env` file from the template:
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*  
   This step is optional — `compose.yaml` provides sensible local defaults and deterministic fallbacks when optional external APIs (Google OAuth, SMTP, Mapbox, OpenWeather, LLM) are not configured.
3. Build and start all services:
   ```bash
   docker compose up --build
   ```
   Docker Compose starts PostgreSQL, waits for its healthcheck, automatically runs `alembic upgrade head` (revisions `0001`–`0006`) and idempotent location seeding (98 curated Vietnamese places with coordinates), starts FastAPI, and serves the React frontend via Nginx.
4. Open the app:
   - **Frontend**: [http://localhost:5173](http://localhost:5173)
   - **Backend Swagger Docs**: [http://localhost:8000/docs](http://localhost:8000/docs)
   - **Healthcheck**: [http://localhost:5173/api/v1/health](http://localhost:5173/api/v1/health)

## Automated Testing & Coverage (PA5 Standard)

Trip Fellow enforces **separate Unit Testing and System/UI Testing coverage gates (`>= 80%` statements on both Backend and Frontend, plus Method and Branch metrics)**:

```bash
# 1. Run Backend & Frontend Unit Testing Agents (Normal + BVA + Error tags + Mocks)
STRICT_UNIT_TAGS=true ./scripts/run_unit_tests.sh

# 2. Run Full Playwright System & UI Suite (fastAPI coverage.py + Vite Istanbul/NYC)
./scripts/run_system_tests.sh

# Optional: Run a single Playwright spec file
./scripts/run_system_tests.sh e2e/planner_extensions_offline.spec.ts
```

Generated reports (under `reports/`, git-ignored):
- `reports/unit_testing_agent_report.{md,json}` — Combined Backend & Frontend Unit Testing Agent report
- `reports/system_testing_report.{md,json}` — Playwright E2E + Functional Coverage + System Coverage report
- `reports/coverage/{backend-unit,frontend-unit,backend-system,frontend-system}/index.html` — Separate HTML coverage drill-downs

### Verified PA5 Part 1 Coverage Snapshot

| Suite | Passed / Total | Statement Coverage (`>= 80%`) | Method Coverage | Branch Coverage |
| --- | :---: | :---: | :---: | :---: |
| **Backend Unit Testing Agent** | `62 / 62` | `94.00%` | `96.27%` | `78.54%` |
| **Frontend Unit Testing Agent** | `30 / 30` | `81.16%` | `74.25%` | `77.61%` |
| **Backend System Testing (Playwright)** | `85 / 85` *(+5 skipped `UC 2.12`)* | `84.63%` | `86.55%` | `57.11%` |
| **Frontend System Testing (Playwright)** | `85 / 85` *(+5 skipped `UC 2.12`)* | `81.78%` | `74.26%` | `80.49%` |
| **Functional Coverage (`UC 2.1–2.26`)** | `17 / 26 UCs` (`5/UC`) | `65.38%` *(reaches `100%` after Workstreams A, B & C)* | — | — |

## Environment Variables (`src/.env.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `tripfellow` | PostgreSQL credentials and database name |
| `POSTGRES_PORT` / `BACKEND_PORT` / `FRONTEND_PORT` | `5432` / `8000` / `5173` | Exposed host ports |
| `APP_ENV` | `development` | Set to `production` in deployment (hides local dev OTP preview) |
| `SECRET_KEY` | `dev-secret-key-...` | JWT & session signing key (replace in production) |
| `COOKIE_SECURE` | `false` | Set to `true` when serving over HTTPS |
| `FRONTEND_URL` | `http://localhost:5173` | Frontend origin for OAuth redirects & CORS |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | *(empty)* | Optional Google OAuth 2.0 credentials |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USERNAME` / `SMTP_PASSWORD` / `SMTP_FROM` | *(empty)* | Optional SMTP delivery for 6-digit OTP & password recovery (falls back to deterministic local dev mode when unconfigured) |
| `MAPBOX_ACCESS_TOKEN` | *(empty)* | Optional Mapbox Directions API token (falls back to deterministic Haversine routing) |
| `OPENWEATHER_API_KEY` | *(empty)* | Optional OpenWeather 5-day forecast API key (falls back to deterministic seasonal forecast) |
| `LLM_API_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | *(empty)* | Optional OpenAI-compatible LLM endpoint for AI Itinerary Studio (falls back to curated 98-location catalog planner) |
| `AI_DAILY_QUOTA_PER_USER` | `20` | Daily per-user AI generation rate limit |

## Stopping, Restarting & Database Backup

```bash
# Stop containers (preserves database volume)
cd src && docker compose down

# Start again without rebuilding
docker compose up -d

# Backup PostgreSQL
docker compose -f src/compose.yaml exec -T db pg_dump -U tripfellow tripfellow > backup.sql

# Restore PostgreSQL
cat backup.sql | docker compose -f src/compose.yaml exec -T db psql -U tripfellow -d tripfellow
```

## Developer & AI Agent Documentation

- [AGENTS.md](./docs/agents/AGENTS.md) — Repository rules, coding conventions, and **PA5 Section 8 Automated Testing Standard**
- [TEAM_HANDOFF.md](./docs/agents/TEAM_HANDOFF.md) — **Teammate AI Agent Handoff Guide** for the remaining 9 UCs (Workstream A: Expenses, Workstream B: Collaboration/Notifications, Workstream C: Route Metrics `UC 2.12`)
- [ARCHITECTURE.md](./docs/agents/ARCHITECTURE.md) — System, frontend, backend, offline sync, and automated testing architecture
- [DATABASE.md](./docs/agents/DATABASE.md) — Current PostgreSQL schema (10 tables, Alembic `0001`–`0006`) and migration workflow
- [DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md) — Implemented vs. pending Use Cases and verified coverage metrics
- [TripFellow-SAD-v2.0.pdf](./docs/analysis-and-design/TripFellow-SAD-v2.0.pdf) — Software Architecture Document (v2.0)
- [TripFellow-Use-Case-Specs-v2.1.pdf](./docs/requirements/TripFellow-Use-Case-Specs-v2.1.pdf) — Consolidated Use-Case Specifications (`UC 2.1–2.26`)
