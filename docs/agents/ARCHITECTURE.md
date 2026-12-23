# Trip Fellow — System Architecture

This document describes the **currently implemented** architecture of Trip Fellow (**PA5 Part 1 Complete**: 17/26 Use Cases implemented across Auth/Account Lifecycle, Trip & Interactive Schedule Planner, Weather Alerts & AI Itinerary, Offline Viewing & Sync Center, and Automated Testing/Coverage Harness; `UC 2.12` Route Metrics reserved for Workstream C).

## 1. Overall System Architecture

Trip Fellow runs as a three-container Docker Compose stack (`db`, `backend`, `frontend`) with Nginx serving the built Vite SPA and reverse-proxying `/api/` requests to FastAPI. External integrations (Google OAuth, SMTP, Mapbox, OpenWeather, LLM) are strictly optional and gracefully degrade to deterministic local providers when unconfigured.

```mermaid
flowchart LR
    Browser["User Browser\n(http://localhost:5173)\n+ localStorage Offline Cache & Queue"]
    Nginx["frontend container\nNginx (:80 -> :5173)\nStatic Vite SPA + /api proxy"]
    FastAPI["backend container\nFastAPI + Uvicorn (:8000)"]
    Postgres["db container\nPostgreSQL 16 (:5432)"]
    External["Optional External APIs\n(Google OAuth, SMTP,\nMapbox, OpenWeather, LLM)"]

    Browser -->|"HTTP + HTTP-only JWT Cookie (jti)"| Nginx
    Nginx -->|"Static assets / index.html"| Browser
    Nginx -->|"/api/* proxy_pass"| FastAPI
    FastAPI -->|"SQLAlchemy 2 + Psycopg 3"| Postgres
    FastAPI -.->|"Optional w/ deterministic fallbacks"| External
```

## 2. Docker Compose Services (`src/compose.yaml`)

| Service | Container Name | Image / Build | Ports | Purpose |
| --- | --- | --- | --- | --- |
| `db` | `tripfellow-db` | `postgres:16-alpine` | `5432:5432` | Persistent PostgreSQL database (`postgres_data` volume) with `pg_isready` healthcheck |
| `backend` | `tripfellow-backend` | `./backend/Dockerfile` (`python:3.12-slim`) | `8000:8000` | Runs `alembic upgrade head` and `python -m app.core.seed` via `entrypoint.sh`, then serves FastAPI with Uvicorn |
| `frontend` | `tripfellow-frontend` | `./frontend/Dockerfile` (`node:22-alpine` -> `nginx:alpine`) | `5173:80` | Builds Vite bundle with `pnpm build`, serves `dist/` via Nginx, proxies `/api/` to `backend:8000` |

## 3. Frontend Architecture (`src/frontend/src/`)

- **Entry & Routing (`App.tsx`)**:
  - Wraps the app in `QueryClientProvider` (TanStack Query) and `BrowserRouter` (React Router), hydrating session state on mount via `GET /api/v1/auth/me`.
  - Routes:
    - `/login` → `LoginPage.tsx` (includes `"Forgot password?"` link, reset/deleted notices, optional Google OAuth button)
    - `/register` → `RegisterPage.tsx` (registration form + 6-digit OTP verification step + resend + dev OTP banner when SMTP is unconfigured)
    - `/forgot-password` → `ForgotPasswordPage.tsx` (2-step recovery OTP + password reset)
    - `/dashboard` → `DashboardPage.tsx` → `WorkspaceScreen.tsx` (Overview KPIs & upcoming trips)
    - `/trip` → `WorkspaceScreen.tsx` (My Trips list, search, status filters, Create Trip; `/trips` redirects here)
    - `/trip/:tripCode` → `WorkspaceScreen.tsx` → `PlannerView.tsx` (Interactive Planner, Weather Alerts, AI Assistant, Comments, Export/Import, Offline Mode; Route Metrics `UC 2.12` reserved for Workstream C)
    - `/trip/:tripCode/expenses` & `/trip/:tripCode/buddies` → `DeferredWorkspaceTabs.tsx` (isolated prototype placeholders for Workstreams A & B)
    - `/profile` → `WorkspaceScreen.tsx` (Profile edit + avatar upload, Travel & Notification preferences, Change Password, Logout Current/All Devices with active sessions, Delete Account with leader guard, and Sync Center)
- **API Client (`lib/api.ts`)**:
  - Typed `apiFetch<T>()` wrapper using `credentials: "include"` and `ApiError`.
  - Exposes `authApi`, `locationsApi`, `tripsApi`, `activitiesApi`, and `plannerExtensionsApi`.
- **State Stores (`stores/`)**:
  - **`authStore.ts`**: Holds `user`, `isInitialized`, and `loginRedirect` (preserves `?deleted=1` redirect cleanly).
  - **`offlineStore.ts`**: Manages `isOffline`, `localStorage` persistence (`tripfellow_offline_cache_v1`) for trip summaries, trip details, and queued offline activity mutations (`create_activity`, `update_activity`, `delete_activity`), sequential replay (`replayQueue`), and `409` optimistic-lock conflict resolution (`keep_local` / `use_server`). Cleared automatically on sign-out.
- **Schedule & Smart Planner UI (`components/schedule/`)**:
  - `CreateTripModal.tsx`: Create empty or catalog-populated trips (optional auto-launch into AI Studio).
  - `PlannerView.tsx`: Multi-day Kanban board, drag-and-drop & up/down/move-day reordering, static schedule map preview (`UC 2.12` live route metrics reserved for Workstream C), Weather Forecast Banner & Outdoor Risk badges + Dismiss, activity spotlight & persisted comments, JSON/PDF export & previewed JSON import (Append/Replace), offline viewing banner & local mutation queueing.
  - `AiItineraryModal.tsx`: Structured AI itinerary draft preview, regeneration, item-level checkboxes, and Append/Replace selective import.
  - `ActivityModal.tsx`, `EditTripModal.tsx`, `ModalDialog.tsx`.

## 4. Backend Architecture (`src/backend/app/`)

- **Application Factory (`main.py`)**:
  - Registers `SessionMiddleware`, `CORSMiddleware` (`allow_credentials=True`), and routers: `/api/v1/auth`, `/api/v1/locations`, `/api/v1/trips`, `/api/v1/trips/{trip_id}/activities`, `/api/v1/trips/{trip_id}` (`planner_extensions`), plus `GET /api/v1/health`.
- **Security & Sessions (`core/security.py`, `api/deps.py`, `services/email.py`)**:
  - Argon2 password hashing (`argon2-cffi`), HMAC-SHA256 6-digit OTP generation/verification with 10-min expiry & 5-attempt lockout, and `PyJWT` (`HS256`) tokens embedding `jti` mapped to `auth_sessions` rows for server-side revocation.
  - `services/email.py` sends SMTP mail when `SMTP_HOST` is configured or delivers deterministic local dev/test OTPs when unconfigured in non-production environments.
- **Smart Planner Services (`services/`)**:
  - **`weather.py`** (`UC 2.13`): Calls OpenWeather 5-day forecast API when `OPENWEATHER_API_KEY` is configured; falls back deterministically by city/date, reports extended >7-day horizons, flags `is_outdoor=True` stops on rain/storm days into `weather_alerts`, supports dismissal, and respects `user.notification_preferences["weather_alerts"]`.
  - **`ai_planner.py`** (`UC 2.15`, `UC 2.16`): Validates inputs & prompt-injection guards, enforces daily per-user generation quota (`AI_DAILY_QUOTA_PER_USER`), logs requests/drafts in `ai_prompt_logs`, calls OpenAI-compatible LLM when `LLM_API_KEY` is configured or synthesizes structured multi-day itineraries from the 98 seeded locations, and imports selected stops via `append` or `replace` (leader-only).
  - *(Reserved for Workstream C — Diệp Minh Khánh Tuân)*: `services/routing.py` & `GET /api/v1/trips/{trip_id}/routes` (`UC 2.12`).
- **Pre-built Domain Modules (Workstream A)**:
  - `app/expenses/{money,settlements,validation}.py` — pure fixed-point FX conversion, equal/exact/percentage splits, optimal minimal-transfer debt solver, and custom category validation (ready for `api/v1/expenses.py` wiring by Workstream A).

## 5. Automated Testing & Coverage Architecture (`scripts/`)

- **Unit Testing Agents (`./scripts/run_unit_tests.sh`)**:
  - `scripts/testing_agents/components_manifest.json`: Central component registry (source files, UCs, test file, mock requirement).
  - `scripts/testing_agents/backend_unit_agent.py`: Runs `coverage.py` (`--branch`) + `pytest`, enforces `normal`/`bva`/`error` markers, computes AST-based Python method coverage via `py_coverage_metrics.py`, and enforces `>= 80%` statement coverage.
  - `scripts/testing_agents/frontend_unit_agent.mjs`: Runs Vitest + `@vitest/coverage-v8`, enforces `[normal]`/`[bva]`/`[error]` tags, enforces `>= 80%` statement coverage, and merges combined reports into `reports/unit_testing_agent_report.{json,md}`.
- **System & UI Testing Harness (`./scripts/run_system_tests.sh`)**:
  - Starts FastAPI under `coverage run --branch --source=app -m uvicorn app.main:app` against an isolated seeded database, starts Vite with `VITE_COVERAGE=true` (`vite-plugin-istanbul`), runs Playwright (`src/frontend/e2e/*.spec.ts` via `./fixtures/coverage` dumping `window.__coverage__` into `.nyc_output/`), shuts down cleanly to flush `.coverage`, merges NYC coverage, and runs `scripts/testing_agents/system_coverage_report.mjs` against `src/frontend/e2e/functional_coverage_map.json` to output `reports/system_testing_report.{json,md}` and separate HTML coverage reports.
