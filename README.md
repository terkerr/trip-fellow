# Trip Fellow

Trip Fellow is a responsive web application for individual and group travel management, combining trip workspaces, daily itinerary planning with embedded OpenStreetMap views, collaborative roles and invitations, dual-channel In-App and Discord notifications with Open-Meteo weather alerts, Gemini AI-assisted itinerary generation, shared expense tracking with optimal debt settlement, and account security (Argon2id hashing, password change with peer session revocation, logout all devices, and authenticated account deletion).

> **Current Milestone (PA5)**: PostgreSQL 16 and Alembic through `0008_auth_otp_sessions_profile` covering all 25 active Use Cases (`UC 2.1` to `UC 2.25`), including Auth/Profile/Security (`UC 2.1, 2.2, 2.3, 2.7, 2.8, 2.20, 2.21`), Trips/147-Place Catalog/Interactive Planner/Embedded Map (`UC 2.9, 2.10, 2.12, 2.17, 2.18, 2.19`), Roles & Invitations (`UC 2.5, 2.22, 2.24`), Shared Expenses/Custom Categories/Debt Settlement (`UC 2.4, 2.6, 2.11, 2.23`), Gemini AI Itinerary Generation & Import (`UC 2.15, 2.16`), and Dual-Channel Notifications, Weather Alerts & Discord Webhooks (`UC 2.13, 2.14, 2.25`), verified by automated Unit and System testing harnesses. See [docs/agents/DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md) for details.

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router, TanStack Query, Zustand, React Hook Form + Zod, Lucide React
- **Backend**: Python 3.12, FastAPI, Uvicorn, SQLAlchemy 2, Pydantic 2, Alembic (`head = 0008_auth_otp_sessions_profile`), Psycopg 3, Argon2 (`argon2-cffi`), Authlib, PyJWT, HTTPX, APScheduler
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
   This step is optional — `compose.yaml` provides sensible local defaults and deterministic fallbacks when optional external APIs (Google OAuth, Gemini AI) are not configured.
3. Build and start all services:
   ```bash
   docker compose up --build
   ```
   Docker Compose starts PostgreSQL, waits for its healthcheck, automatically runs `alembic upgrade head` (revisions `0001`–`0008`) and idempotent location seeding (147 curated Vietnamese places with coordinates), starts FastAPI, and serves the React frontend via Nginx.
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
./scripts/run_system_tests.sh e2e/auth_account.spec.ts
```

Generated reports (under `reports/`, git-ignored):
- `reports/unit_testing_agent_report.{md,json}` — Combined Backend & Frontend Unit Testing Agent report
- `reports/system_testing_report.{md,json}` — Playwright E2E + Functional Coverage + System Coverage report
- `reports/coverage/{backend-unit,frontend-unit,backend-system,frontend-system}/index.html` — Separate HTML coverage drill-downs

### Verified PA5 Automated Testing & Coverage Snapshot

| Suite | Passed / Total | Statement Coverage | Method Coverage | Branch Coverage |
| --- | :---: | :---: | :---: | :---: |
| **Backend Unit Testing Agent** | `95 / 95` | `93.20%` | `94.57%` | `76.16%` |
| **Frontend Unit Testing Agent** | `54 / 54` | `80.05%` | `72.80%` | `73.48%` |
| **Backend System Testing (Playwright)** | `124 / 125` | `79.74%` | `86.43%` | `51.96%` |
| **Frontend System Testing (Playwright)** | `124 / 125` | `69.58%` | `63.62%` | `65.83%` |
| **Functional Coverage (`UC 2.1` to `UC 2.25`)** | `24 / 25 UCs` (`>= 5` passing/UC) | `96.00%` | `5 scenarios/UC` | — |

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
| `GEMINI_API_KEY` / `GEMINI_MODEL` | *(empty)* / `gemini-flash-lite-latest` | Optional Gemini API key for AI trip requirement analysis and itinerary generation |
| `ENABLE_SCHEDULER` | `true` | Enables the 15-minute Open-Meteo background weather scheduler (`false` in test runs) |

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
- [ARCHITECTURE.md](./docs/agents/ARCHITECTURE.md) — System, frontend, backend, notifications, and automated testing architecture
- [DATABASE.md](./docs/agents/DATABASE.md) — Current PostgreSQL schema (15 tables, Alembic `0001`–`0008`) and migration workflow
- [DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md) — Implemented vs. pending Use Cases and verified coverage metrics
- [TripFellow-SAD-v2.0.pdf](./docs/analysis-and-design/TripFellow-SAD-v2.0.pdf) — Software Architecture Document (v2.0)
- [TripFellow-Use-Case-Specs-v2.1.pdf](./docs/requirements/TripFellow-Use-Case-Specs-v2.1.pdf) — Consolidated Use-Case Specifications (`UC 2.1–2.26`)
