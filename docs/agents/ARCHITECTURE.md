# Trip Fellow — System Architecture

This document describes the current architecture of Trip Fellow, including authentication (with server-tracked session revocation, profile & account deletion), collaborative trips & itineraries (with manual draft save & animations), Gemini AI-assisted itinerary generation, shared expenses, interactive embedded maps, the dual-channel Notification & Open-Meteo Weather Alert System, and the PA5 automated testing/coverage harness.

## 1. Overall System Architecture

Trip Fellow runs as a three-container Docker Compose stack (`db`, `backend`, `frontend`) with Nginx serving the built Vite SPA and reverse-proxying `/api/` requests to FastAPI. External integrations (Google OAuth, Gemini AI, Discord webhooks, Open-Meteo) are optional and fail safely or fall back cleanly when unconfigured.

```mermaid
flowchart LR
    Browser["User Browser\n(http://localhost:5173)"]
    Nginx["frontend container\nNginx (:80 -> :5173)\nStatic Vite SPA + /api proxy"]
    FastAPI["backend container\nFastAPI + Uvicorn (:8000)\n+ APScheduler (15-min tick)"]
    Postgres["db container\nPostgreSQL 16 (:5432)"]
    Google["Google OAuth 2.0\n(Optional external IdP)"]
    Gemini["Gemini API\n(AI Itinerary Planner)"]
    Discord["Discord Incoming Webhook\n(Optional per trip)"]
    OpenMeteo["Open-Meteo APIs\n(Forecast + Geocoding)"]

    Browser -->|"HTTP + HTTP-only JWT Cookie (jti)"| Nginx
    Nginx -->|"Static assets / index.html"| Browser
    Nginx -->|"/api/* proxy_pass"| FastAPI
    FastAPI -->|"SQLAlchemy 2 + Psycopg 3"| Postgres
    FastAPI -.->|"Authlib OIDC (if configured)"| Google
    FastAPI -.->|"HTTPS JSON"| Gemini
    FastAPI -.->|"HTTPS POST Embeds (5s timeout)"| Discord
    FastAPI -.->|"HTTPS GET Forecast / Geocode (5s)"| OpenMeteo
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
    - `/login` -> `LoginPage.tsx` (deleted notice, optional Google OAuth button; redirects to `/dashboard` if already authenticated)
    - `/register` -> `RegisterPage.tsx` (direct email/password registration that activates the account and navigates straight to `/dashboard`)
    - `/dashboard` -> `DashboardPage.tsx` -> `WorkspaceScreen.tsx` (Overview KPIs, pending invitations, & upcoming schedules)
    - `/join/:inviteToken` -> `JoinTripPage.tsx` (direct/email invitation preview & join request flow)
    - `/trip` -> `WorkspaceScreen.tsx` (My Trips list, pagination, search, filters, Create Trip; `/trips` redirects here)
    - `/trip/:tripCode` -> `WorkspaceScreen.tsx` (Trip Workspace: **Planner** tab using 8-digit `trip_code`)
    - `/trip/:tripCode/expenses` -> `WorkspaceScreen.tsx` (trip-scoped **Expenses** tab)
    - `/trip/:tripCode/buddies` -> `WorkspaceScreen.tsx` (Trip Workspace: **Travel Buddies** tab)
    - `/trip/:tripCode/notifications` -> `WorkspaceScreen.tsx` (Trip Workspace: **Notifications** tab)
    - `/profile` -> `WorkspaceScreen.tsx` (Profile editing + avatar upload, travel & notification preferences, change password, server-backed session revocation, and account deletion with inline manual or random Trip Leader handoff)
    - `*` -> redirects to `/dashboard` or `/login`
  - **Navigation Hierarchy**:
    - Global top navbar: **Dashboard** (`/dashboard`), **My Trips** (`/trip`), **Profile** (`/profile`), and global **`NotificationBell.tsx`** (20-second polling, unread count badge, quick mark-read dropdown).
    - Trip-scoped sub-navigation (inside `/trip/:tripCode/*`): **Planner**, **Expenses**, **Travel Buddies**, **Notifications** (4th tab), plus the trip's 8-digit `trip_code` badge.
- **API Client (`lib/api.ts`)**:
  - Typed `apiFetch<T>()` wrapper using `fetch` with `credentials: "include"` so the browser automatically sends and receives HTTP-only session cookies.
  - Exposes `authApi`, `aiApi`, `locationsApi`, `tripsApi`, `activitiesApi`, `expensesApi`, and `notificationsApi`.
- **State & Forms**:
  - **Zustand (`stores/authStore.ts`)**: Holds `user`, `isInitialized`, and `loginRedirect`.
  - **TanStack Query**: Manages `/auth/providers`, `/auth/me`, `/auth/sessions`, `/auth/me/deletion-check`, `/locations/destinations`, `/locations`, `/trips`, `/trips/{id}`, `/trips/{id}/expenses`, activity comments, notifications, and mutations.
  - **React Hook Form + Zod**: Client-side validation on `LoginPage.tsx` and `RegisterPage.tsx`.
- **UI Layer**:
  - `AuthLayout.tsx` + `index.css` preserve the Figma *Nordic Cobalt & Sunlit Amber* authentication shell, with pending `/join/:inviteToken` links.
  - `WorkspaceScreen.tsx` renders real database-backed `My Trips` and `Overview` screens (displaying live per-user `my_spent / total_budget` progress), opens `CreateTripChoiceModal.tsx` (`Create with AI`, `Create Manually`, and `Import Trip` via `ImportTripModal.tsx`) / `CreateTripModal.tsx` / `AiCreateTripModal.tsx`, handles persisted Profile/Preferences/Password/Session Revocation/Delete Account flows, and mounts:
    - `PlannerView.tsx` + `TripEmbeddedMap.tsx` + `lib/routeMetrics.ts` (dynamic multi-day Kanban board with FLIP drag-and-drop animations and manual draft Save/Discard bar, interactive Web-Mercator OpenStreetMap embedded map plotting `latitude`/`longitude` pins by `All Days` or `Day 1, 2, 3...` with keyless OSRM OpenStreetMap road routing, street-following polylines, per-leg badges, automatic Haversine fallback, and multi-stop Google Maps directions links, `ActivityModal.tsx`, `EditTripModal.tsx`, persisted activity comments, and JSON export/import).
    - `TripExpensesPanel.tsx` (PostgreSQL-backed shared expenses with Add/Edit modal, `Equal | Exact | Percentage` split modes, multi-currency conversion & exchange rate support, search/payer/category/sort filtering, formula-safe CSV export, destructive confirmation dialogs, personal trip budget tracking, optimal debt settlements with `payment_date`, and Leader/Co-leader **"Send Balance Summary to Discord"** shortcut).
    - `TripBuddiesView.tsx` + `JoinTripPage.tsx` (`/join/:inviteToken` invitation links, QR code sharing, invite rotation, server-enforced `403` non-member guard, Leader/Co-leader role delegation, and leave/handoff flow).
    - `TripNotificationsView.tsx` + `DiscordSetupGuideModal.tsx` + `NotificationBell.tsx` (`components/notifications/`): global header bell with 20s polling; dedicated 4th trip tab showing category-filterable In-App feed, **Leader** Discord webhook, optional server invite link, and accessible Setup Guide modal, **Leader/Co-leader** category toggles, weather settings, and manual demo controls (`Test Discord` leader-only, `Send Balance Summary`, `Check Weather Now`) + Open-Meteo attribution, and **Member/Co-leader** one-click **"Join Discord Server"** link when configured.
    - `AiCreateTripModal.tsx`, `AiPlannerView.tsx`, and `AdvancedPreferencesModal.tsx` (`components/ai/`): Gemini AI-assisted itinerary generation and confirmation flow.
  - Destination cover SVGs live in `src/frontend/public/images/` (`dalat.svg`, `hanoi.svg`, `hue.svg`, `nhatrang.svg`, `vungtau.svg`, `default-trip.svg`).

## 4. Backend Architecture (`src/backend/app/`)

- **Application Factory (`main.py`)**:
  - Uses an async `lifespan` context manager that starts and stops the in-process `APScheduler` (`AsyncIOScheduler`, 15-minute weather tick) when `settings.ENABLE_SCHEDULER` is `True`.
  - Registers Starlette `SessionMiddleware` (required by Authlib for OAuth state/nonce), `CORSMiddleware` (`allow_credentials=True`), `/api/v1/auth`, `/api/v1/ai`, `/api/v1/locations`, `/api/v1/trips`, `/api/v1/trips/{trip_id}/activities`, `/api/v1/trips/{trip_id}/expenses`, and `/api/v1` notification routers, plus `GET /api/v1/health`.
- **Configuration (`core/config.py`)**:
  - Loads env vars via `pydantic-settings` (Google OAuth, Gemini AI, and `ENABLE_SCHEDULER`).
- **Seed Data Loader (`core/seed.py` & `app/data/*.json`)**:
  - Loads and normalizes the 5 destination JSON files (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json` — 147 curated places) into the `locations` table idempotently.
  - Prefer complete, valid JSON coordinate pairs. Then check Google Maps URL point coordinates, query coordinates and lastly the viewport center. Only unresolved items are hashed (anchored via `coordinate_hint`).
- **Security (`core/security.py`) & Auth Dependency (`api/deps.py`)**:
  - Argon2 password hashing (`argon2-cffi`) and `PyJWT` (`HS256`) tokens embedding `jti` mapped to `auth_sessions` rows for server-side revocation.
  - `get_current_user` reads `tripfellow_session` cookie, decodes JWT `sub`/`jti`, verifies active `auth_sessions` row, and loads non-deleted `User` from PostgreSQL.
- **Routers (`api/v1/`)**:
  - **`auth.py`** (`/api/v1/auth`): `/providers`, `/register`, `/login`, `/logout` (`current` | `all`), `/sessions`, `/me` (`GET`, `PATCH`, `DELETE`), `/me/deletion-check`, `/change-password`, `/google/login`, `/google/callback`.
  - **`locations.py`** (`/api/v1/locations`): `/destinations`, `GET ""`, `GET /{location_id}`, `POST ""`.
  - **`trips.py`** (`/api/v1/trips`): full CRUD, `POST /import-new` (create new trip workspace directly from exported Trip Fellow JSON), planner export/import, shareable & email invitations, approval policy, join/promotion requests, RBAC role delegation (1 Leader, up to 2 Co-leaders), member removal, and leadership transfer.
  - **`activities.py`** (`/api/v1/trips/{trip_id}/activities`): itinerary CRUD, atomic reorder, optimistic `version` check, and activity comments.
  - **`expenses.py`** (`/api/v1/trips/{trip_id}/expenses`): shared expenses (`GET`, `POST`, `PATCH /{expense_id}` with `EXPENSE_UPDATED` change-only notifications, `DELETE /{expense_id}`), multi-currency conversion (`VND`, `USD`, `EUR`, `GBP`, `JPY`, `KRW`, `SGD`, `THB`, `AUD` + custom rates), `equal`/`exact`/`percentage` splits, settlement recording/undo with overpayment & stale-conflict (`409`) guards and former-member balance settlement, and personal budget tracking.
  - **`ai.py`** (`/api/v1/ai`): Gemini AI trip analysis, itinerary generation, and trip confirmation (single `AI_ITINERARY_IMPORTED` notification).
  - **`notifications.py`** (`/api/v1`, **9 endpoints**): global & trip feeds, read/read-all, role-gated notification settings (`discord_webhook_url` leader-only, `discord_invite_url` editable by leader only via `validate_discord_invite_url` and visible to all trip members, toggles/weather schedule editable by Leader & Co-leaders), leader-only Discord webhook test, balance summary broadcast, and manual Open-Meteo weather check.
- **Backend Services (`app/services/`)**:
  - **AI Planner**: `gemini_client.py`, `trip_analyzer.py`, `location_filter.py`, `itinerary_generator.py`.
  - **Notifications (`app/services/notifications/`)**: `types.py`, `dispatcher.py`, `in_app_channel.py`, `discord_channel.py`, `formatters.py`.
  - **Weather (`app/services/weather/`)**: `open_meteo.py`, `wmo_codes.py`, `weather_service.py`, `scheduler.py`.

## 5. Expense Sharing & External Integrations

- **Expenses (`app/expenses/` + `app/api/v1/expenses.py` + `TripExpensesPanel.tsx`)**: Fixed-point `Decimal` FX & split math, optimal minimal-transfer debt solver, persisted ledger and settlements, plus Discord balance summary broadcast.
- **External Integrations**: Google OAuth 2.0 (optional), Gemini AI API (optional), Discord Incoming Webhooks (optional per trip, SSRF-validated), and Open-Meteo Forecast & Geocoding APIs (free, keyless, scheduled via `APScheduler`).

## 6. Automated Testing & Coverage Architecture (`scripts/`)

- **Unit Testing Agents (`./scripts/run_unit_tests.sh`)**:
  - `scripts/testing_agents/components_manifest.json`: Central component registry (9 backend components and 12 frontend components with source files, UCs, test file, and mock requirement).
  - `scripts/testing_agents/backend_unit_agent.py`: Runs `coverage.py` (`--branch`) + `pytest` (`ENABLE_SCHEDULER=false`), enforces `normal`/`bva`/`error` markers, computes AST-based Python method coverage via `py_coverage_metrics.py`, and enforces `>= 80%` statement coverage.
  - `scripts/testing_agents/frontend_unit_agent.mjs`: Runs Vitest + `@vitest/coverage-v8`, enforces `[normal]`/`[bva]`/`[error]` tags, enforces `>= 80%` statement coverage, and merges combined reports into `reports/unit_testing_agent_report.{json,md}`.
- **System & UI Testing Harness (`./scripts/run_system_tests.sh`)**:
  - Starts FastAPI under `coverage run --branch --source=app -m uvicorn app.main:app` against an isolated seeded database (147 places, 63 REST endpoints across 7 routers), starts Vite with `VITE_COVERAGE=true` (`vite-plugin-istanbul`), runs Playwright (`src/frontend/e2e/*.spec.ts` covering `UC 2.1` to `UC 2.25`), and outputs `reports/system_testing_report.{json,md}` and HTML coverage reports.
