# Trip Fellow

Trip Fellow is a responsive web application for individual and group travel management. It brings trip workspaces, multi-day itinerary planning with embedded OpenStreetMap and OSRM road routing, collaborative roles and invitations, shared multi-currency expense tracking with optimal debt settlement, dual-channel In-App and Discord notifications with Open-Meteo weather alerts, Gemini AI-assisted itinerary generation, and session-tracked account security into one application.

The current PA5 release runs on PostgreSQL 16 with Alembic migrations `0001` to `0009_add_discord_invite_url` (14 active ORM tables plus 1 legacy unused `otp_tokens` table) and implements all 25 active Use Cases (`UC 2.1` to `UC 2.25`). See [docs/agents/DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md) for details.

## Key Features

### Authentication, Sessions, and Profile (`UC 2.1, 2.2, 2.3, 2.7, 2.8, 2.20, 2.21`)

- Direct email registration (`POST /api/v1/auth/register`) that activates accounts immediately with no OTP or SMTP step and starts an HTTP-only session cookie.
- Email/password login with Argon2 password hashing and optional Google OAuth 2.0 integration (`GET /api/v1/auth/providers` reports availability safely).
- Server-tracked JWT sessions (`jti` stored in `auth_sessions`) supporting current-device logout, logout from all active devices, and automatic peer session revocation on password change.
- Profile viewing and editing (display name, bio up to 500 characters, avatar upload/URL up to 5 MB, home currency, timezone, and notification preferences).
- Permanent account deletion with password verification, `DELETE` confirmation, automatic solo-trip cleanup, PII anonymization, and inline Option 1 Manual or Option 2 Random Trip Leader handoff for shared trips led by the user (Co-leaders and Members delete directly without handoff).

### Trip Workspaces, Interactive Planner, and Embedded Map (`UC 2.9, 2.10, 2.12, 2.17, 2.18, 2.19`)

- Curated catalog of 147 Vietnamese places seeded idempotently across 5 cities (Da Lat: 30, Ha Noi: 29, Hue: 30, Nha Trang: 28, Vung Tau: 30; 118 direct coordinate pairs and 29 address-anchored estimates).
- Trip creation manually from the catalog or as an empty schedule, via AI draft, or by importing an exported JSON schedule (`Create Trip -> Import Trip` using `POST /api/v1/trips/import-new`), each identified by a unique 8-digit `trip_code`.
- Multi-day Kanban itinerary board with FLIP drag-and-drop animations, Day Strip navigation, Today/Now indicators, time-overlap warnings, optimistic version locking (`HTTP 409`), and an explicit Save Changes / Discard draft bar.
- Embedded Web-Mercator OpenStreetMap canvas with All Days or per-day pin filtering, zoom/pan/fit controls, keyless OSRM road-network driving polylines, per-leg distance and duration badges, automatic Haversine fallback, and multi-stop Google Maps directions links.
- Activity comments with UTF-8 and emoji support, schema v1 JSON export, printable PDF view, and JSON import into existing trips (Append or Replace modes).

### Collaboration, Roles, and Invitations (`UC 2.5, 2.22, 2.24`)

- Three-tier workspace RBAC enforcing strictly 1 Leader, up to 2 Co-leaders, and Members, with Co-leader nomination and Leader approval workflows.
- Shareable invite links with QR codes, toggleable approval moderation (`requires_approval`), invite token rotation, and personal email invitations shown on the Dashboard and in the notification bell.
- Safe trip departure and direct leadership transfer (Leaders on multi-member trips select a successor before leaving).

### Shared Expenses and Debt Settlement (`UC 2.4, 2.6, 2.11, 2.23`)

- PostgreSQL-backed shared expense ledger supporting create, edit (`PATCH` emitting change-only `EXPENSE_UPDATED` alerts), and confirmed delete operations.
- Equal, Exact, and Percentage split modes across selected participants using exact `Decimal` minor-unit arithmetic.
- Multi-currency conversion across 9 currencies (`VND`, `USD`, `EUR`, `GBP`, `JPY`, `KRW`, `SGD`, `THB`, `AUD`) with optional custom exchange rate override.
- Custom trimmed expense category validation and dynamic category filter pills, plus search, payer filter, sort options, and formula-safe CSV export.
- Minimal-transfer debt settlement solver (exact DFS up to 12 unsettled members with greedy fallback above 12), live personal `my_spent / total_budget` progress, repayment recording and undo with overpayment/conflict guards (`HTTP 409`), and former-member debt settlement.

### AI Itinerary Generation (`UC 2.15, 2.16`)

- Optional Google Gemini integration for natural-language requirement parsing, Python constraint scoring over city catalogs, and multi-day itinerary previews with regeneration (`Create with AI` modal and `/ai-planner` AI Planner Sandbox).
- One-step confirmation (`POST /api/v1/ai/confirm-trip`) that persists catalog-linked places and generic meal breaks into a trip workspace while emitting a single `AI_ITINERARY_IMPORTED` summary notification.
- Degrades gracefully with `HTTP 503` and an informational notice when `GEMINI_API_KEY` is not set.

### Notifications, Discord Integration, and Weather Alerts (`UC 2.13, 2.14, 2.25`)

- Persistent In-App notifications with a global header bell (20-second polling, unread count badge, mark read, mark all read) and a category-filterable trip Notifications tab, enforcing actor exclusion and preserving history if a trip is deleted (`ON DELETE SET NULL`).
- Optional SSRF-validated per-trip Discord Incoming Webhooks (Leader-only visibility and management), optional Leader-managed Discord server invite link (`discord_invite_url`, visible to all trip members as a Join Discord Server button), accessible Setup Guide modal, category toggles, test embed trigger, and manual balance summary broadcast.
- Keyless Open-Meteo Forecast and Geocoding alerts scheduled via `APScheduler` every 15 minutes in each trip's IANA timezone (evening weather briefings, waking-hour severe weather alerts with 3-hour cooldown, and manual weather check controls with Open-Meteo attribution).

## Technology Stack

- Frontend: React 19, TypeScript 5.7, Vite 8, Tailwind CSS 4, React Router v7, TanStack Query v5, Zustand v5, React Hook Form + Zod, Lucide React, `qrcode.react`
- Backend: Python 3.12, FastAPI (63 REST endpoints across 7 routers), Uvicorn, SQLAlchemy 2, Pydantic 2, Alembic (`0001` to `0009_add_discord_invite_url`), Psycopg 3, Argon2 (`argon2-cffi`), Authlib, PyJWT, HTTPX, APScheduler
- Database: PostgreSQL 16 (with SQLite dialect compatibility for isolated local test runs)
- Automated Testing and Coverage: `pytest`, `coverage.py` (`--branch`), `Vitest`, `@vitest/coverage-v8`, `@testing-library/react`, `Playwright`, `vite-plugin-istanbul`, `nyc`, and custom testing agents under `scripts/testing_agents/`
- Infrastructure: Docker, Docker Compose, Nginx

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose (`docker compose` v2) to build and run the full stack.
- For running automated test suites locally: Python 3.12 (`src/backend/.venv`), Node.js 20+ (`src/frontend/node_modules`), and Chromium / Google Chrome for Playwright.

## Installation and Quick Start (Docker Compose)

1. Clone the repository and enter the `src` directory:
   ```bash
   git clone https://github.com/terkerr/trip-fellow.git
   cd trip-fellow/src
   ```
2. (Optional) Create a `.env` file from the template:
   ```bash
   cp .env.example .env
   ```
   On Windows PowerShell:
   ```powershell
   Copy-Item .env.example .env
   ```
   This step is optional. `src/compose.yaml` provides local defaults so the app starts cleanly without external API keys.
3. Build and start all services:
   ```bash
   docker compose up --build
   ```
   Docker Compose starts PostgreSQL, waits for its healthcheck, runs `alembic upgrade head` (revisions `0001` to `0009`) and idempotent location seeding (147 Vietnamese places), starts FastAPI, and serves the React SPA through Nginx with `/api/` reverse proxying.
4. Open the application:
   - Frontend: [http://localhost:5173](http://localhost:5173)
   - Backend Swagger Docs: [http://localhost:8000/docs](http://localhost:8000/docs)
   - Healthcheck: [http://localhost:5173/api/v1/health](http://localhost:5173/api/v1/health)
5. Create an account directly at [http://localhost:5173/register](http://localhost:5173/register). Registration activates the account immediately without OTP verification.

## Environment Variables

### Variables in `src/.env.example`

| Variable | Default | Description |
| --- | --- | --- |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `tripfellow` | PostgreSQL credentials and database name |
| `POSTGRES_PORT` / `BACKEND_PORT` / `FRONTEND_PORT` | `5432` / `8000` / `5173` | Exposed host ports |
| `SECRET_KEY` | `dev-secret-key-...` | JWT and session signing key (replace in production) |
| `COOKIE_SECURE` | `false` | Set to `true` when serving over HTTPS |
| `FRONTEND_URL` | `http://localhost:5173` | Frontend origin for OAuth redirects and CORS |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | (empty) | Optional Google OAuth 2.0 credentials |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | (empty) / `gemini-flash-lite-latest` | Optional Gemini API key and model for AI itinerary generation |

### Optional Backend Runtime Variables

These variables are supported by backend configuration (`src/backend/app/core/config.py`) and test scripts, and are not required in `src/.env.example`:

| Variable | Default | Description |
| --- | --- | --- |
| `APP_ENV` | `development` | Runtime mode (`development`, `test`, or `production`) |
| `ENABLE_SCHEDULER` | `true` | Enables the 15-minute Open-Meteo background weather scheduler (set to `false` in automated tests) |

## Automated Testing and Coverage (PA5 Standard)

Trip Fellow measures Unit Testing coverage and System Testing coverage separately (capturing Statement, Method, and Branch metrics):

```bash
# 1. Run Backend and Frontend Unit Testing Agents (Normal, BVA, and Error tags with mocks)
STRICT_UNIT_TAGS=true ./scripts/run_unit_tests.sh

# 2. Run Full Playwright System and UI Suite (FastAPI coverage.py and Vite Istanbul/NYC)
./scripts/run_system_tests.sh

# Optional: Run a single Playwright spec file
./scripts/run_system_tests.sh e2e/auth_account.spec.ts
```

Generated reports (stored in `reports/` and tracked in the current repository):

- `reports/unit_testing_agent_report.{md,json}`: combined Backend and Frontend Unit Testing Agent report
- `reports/system_testing_report.{md,json}`: Playwright E2E, functional coverage, and system coverage report
- `reports/coverage/{backend-unit,frontend-unit,backend-system,frontend-system}/index.html`: separate HTML coverage drill-downs

### Verified PA5 Automated Testing and Coverage Snapshot

| Suite | Passed / Total | Statement Coverage | Method Coverage | Branch Coverage |
| --- | :---: | :---: | :---: | :---: |
| Backend Unit Testing Agent | `120 / 120` | `93.36%` | `95.90%` | `76.96%` |
| Frontend Unit Testing Agent | `68 / 68` | `80.03%` | `72.26%` | `73.29%` |
| Backend System Testing (Playwright) | `130 / 130` | `79.76%` | `88.11%` | `52.93%` |
| Frontend System Testing (Playwright) | `130 / 130` | `71.36%` | `64.79%` | `67.69%` |
| Functional Coverage (`UC 2.1` to `UC 2.25`) | `25 / 25 UCs` (`>= 5` passing/UC) | `100.00%` | `5 to 6 scenarios/UC` | N/A |

## Stopping, Restarting, and Database Backup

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

## Developer Documentation

- [AGENTS.md](./docs/agents/AGENTS.md): repository rules, coding conventions, and PA5 Section 8 automated testing standard
- [ARCHITECTURE.md](./docs/agents/ARCHITECTURE.md): system, frontend, backend, notifications, and testing architecture
- [DATABASE.md](./docs/agents/DATABASE.md): PostgreSQL schema (14 active ORM tables plus legacy `otp_tokens`, Alembic `0001` to `0009`) and migration workflow
- [DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md): implemented features and remaining follow-ups
- [TripFellow-SAD-v3.0.pdf](./docs/analysis-and-design/TripFellow-SAD-v3.0.pdf): Software Architecture Document (v3.0)
- [TripFellow-Use-Case-Specs-v3.0.pdf](./docs/requirements/TripFellow-Use-Case-Specs-v3.0.pdf): consolidated Use-Case Specifications (`UC 2.1` to `UC 2.25`)
