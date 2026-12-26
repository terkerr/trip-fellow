# Trip Fellow — System Architecture

This document describes the current architecture of Trip Fellow, including the authenticated trip and schedule application and the partially implemented Expense Sharing module.

## 1. Overall System Architecture

Trip Fellow runs as a three-container Docker Compose stack (`db`, `backend`, `frontend`) with Nginx acting as both the static SPA server and reverse proxy for `/api/` requests.

```mermaid
flowchart LR
    Browser["User Browser\n(http://localhost:5173)"]
    Nginx["frontend container\nNginx (:80 -> :5173)\nStatic Vite SPA + /api proxy"]
    FastAPI["backend container\nFastAPI + Uvicorn (:8000)"]
    Postgres["db container\nPostgreSQL 16 (:5432)"]
    Google["Google OAuth 2.0\n(Optional external IdP)"]

    Browser -->|"HTTP + HTTP-only Cookie"| Nginx
    Nginx -->|"Static assets / index.html"| Browser
    Nginx -->|"/api/* proxy_pass"| FastAPI
    FastAPI -->|"SQLAlchemy 2 + Psycopg 3"| Postgres
    FastAPI -.->|"Authlib OIDC (if configured)"| Google
```

## 2. Docker Compose Services (`src/compose.yaml`)

| Service | Container Name | Image / Build | Ports | Purpose |
| --- | --- | --- | --- | --- |
| `db` | `tripfellow-db` | `postgres:16-alpine` | `5432:5432` | Persistent PostgreSQL database (`postgres_data` volume) with `pg_isready` healthcheck |
| `backend` | `tripfellow-backend` | `./backend/Dockerfile` (`python:3.12-slim`) | `8000:8000` | Runs `alembic upgrade head` and `python -m app.core.seed` via `entrypoint.sh`, then serves FastAPI with Uvicorn |
| `frontend` | `tripfellow-frontend` | `./frontend/Dockerfile` (`node:22-alpine` -> `nginx:alpine`) | `5173:80` | Builds Vite bundle with `pnpm build`, serves `dist/` via Nginx, proxies `/api/` to `backend:8000` |

`compose.yaml` uses `${VAR:-default}` fallbacks and `env_file` with `required: false`, so the stack starts with sensible local defaults even if `src/.env` has not been created.

## 3. Frontend Architecture (`src/frontend/src/`)

- **Entry & Routing (`App.tsx`)**:
  - Wraps the app in `QueryClientProvider` (TanStack Query) and `BrowserRouter` (React Router).
  - Hydrates session state on mount by calling `GET /api/v1/auth/me` and syncing the result into Zustand (`useAuthStore`).
  - Routes:
    - `/login` -> `LoginPage.tsx` (redirects to `/dashboard` if already authenticated)
    - `/register` -> `RegisterPage.tsx` (redirects to `/dashboard` if already authenticated)
    - `/dashboard` -> `DashboardPage.tsx` -> `WorkspaceScreen.tsx` (Overview KPIs & upcoming schedules)
    - `/trip` -> `WorkspaceScreen.tsx` (My Trips list, search, filters, Create Trip; `/trips` redirects here)
    - `/trip/:tripCode` -> `WorkspaceScreen.tsx` (Trip Workspace: **Planner** tab using 8-digit `trip_code`)
    - `/trip/:tripCode/expenses` -> `WorkspaceScreen.tsx` (trip-scoped **Expenses** tab)
    - `/trip/:tripCode/buddies` -> `WorkspaceScreen.tsx` (Trip Workspace: **Travel Buddies** tab)
    - `/profile` -> `WorkspaceScreen.tsx` (User profile, preferences, account management)
    - `*` -> redirects to `/dashboard` or `/login`
  - **Navigation Hierarchy**:
    - Global top navbar: **Dashboard** (`/dashboard`), **My Trips** (`/trip`), **Profile** (`/profile`).
    - Trip-scoped sub-navigation (inside `/trip/:tripCode/*`): **Planner**, **Expenses**, **Travel Buddies**, plus the trip's 8-digit `trip_code` badge.
- **API Client (`lib/api.ts`)**:
  - Typed `apiFetch<T>()` wrapper using `fetch` with `credentials: "include"` so the browser automatically sends and receives HTTP-only session cookies.
  - Exposes `authApi`, `locationsApi`, `tripsApi`, `activitiesApi`, and `expensesApi`.
- **State & Forms**:
  - **Zustand (`stores/authStore.ts`)**: Holds `user` and `isInitialized`.
  - **TanStack Query**: Manages `/auth/providers`, `/auth/me`, `/locations/destinations`, `/locations`, `/trips`, `/trips/{id}`, `/trips/{id}/expenses`, activity comments, and mutations.
  - **React Hook Form + Zod**: Client-side validation on `LoginPage.tsx` and `RegisterPage.tsx`.
- **UI Layer**:
  - `AuthLayout.tsx` + `index.css` preserve the Figma *Nordic Cobalt & Sunlit Amber* authentication shell, with pending `/join/:inviteToken` redirect preservation across login and registration.
  - `WorkspaceScreen.tsx` renders real database-backed `My Trips` and `Overview` screens (displaying live per-user `my_spent / total_budget` progress), opens `CreateTripModal.tsx`, and mounts:
    - `PlannerView.tsx` + `TripEmbeddedMap.tsx` (dynamic multi-day Kanban board, interactive Web-Mercator OpenStreetMap embedded map plotting `latitude`/`longitude` pins by `All Days` or `Day 1, 2, 3...`, `ActivityModal.tsx`, `EditTripModal.tsx`, persisted activity comments, and JSON export/import).
    - `TripExpensesPanel.tsx` (PostgreSQL-backed shared expenses with default equal split across selected buddies, personal trip budget tracking, and optimal debt settlements).
    - `TripBuddiesView.tsx` + `JoinTripPage.tsx` (`/join/:inviteToken` invitation links, QR code sharing, invite rotation, server-enforced `403` non-member guard, Leader role delegation, and leave/handoff flow).
  - Destination cover SVGs live in `src/frontend/public/images/` (`dalat.svg`, `hanoi.svg`, `hue.svg`, `nhatrang.svg`, `vungtau.svg`, `default-trip.svg`).
  - Travel Buddies, profile editing, account deletion, and leaving a trip remain prototype workflows. The Expenses data flow is described in §5.

## 4. Backend Architecture (`src/backend/app/`)

- **Application Factory (`main.py`)**:
  - Registers Starlette `SessionMiddleware` (required by Authlib for OAuth state/nonce), `CORSMiddleware` (`allow_credentials=True`), `/api/v1/auth`, `/api/v1/locations`, `/api/v1/trips`, and `/api/v1/trips/{trip_id}/activities` routers, plus `GET /api/v1/health`.
- **Configuration (`core/config.py`)**:
  - Loads env vars via `pydantic-settings`.
  - `google_oauth_enabled` returns `True` only when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` are all non-empty.
- **Seed Data Loader (`core/seed.py` & `app/data/*.json`)**:
  - Loads and normalizes the 5 destination JSON files (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json` — 98 curated places) into the `locations` table idempotently.
  - Provides `resolve_city_meta` and accent-folding `strip_accents` helpers for destination matching and search.
- **Security (`core/security.py`) & Auth Dependency (`api/deps.py`)**:
  - `hash_password` / `verify_password` using `argon2.PasswordHasher`, `PyJWT` (`HS256`, default 7-day expiry).
  - `get_current_user` reads `tripfellow_session` cookie, decodes JWT `sub` UUID, and loads `User` from PostgreSQL (`401` on invalid/missing/expired token).
- **Routers (`api/v1/`)**:
  - **`auth.py`** (`/api/v1/auth`): `/providers`, `/register`, `/login`, `/logout`, `/me`, `/google/login`, `/google/callback`.
  - **`locations.py`** (`/api/v1/locations`):
    - `GET /destinations` — returns seeded cities with place counts, cover image paths, and category labels.
    - `GET ""` — searches/filters locations by `city`, `label`, and accent-insensitive `q`.
    - `GET /{location_id}` — returns full location metadata.
    - `POST ""` — creates a custom non-catalog location.
  - **`trips.py`** (`/api/v1/trips`):
    - `GET ""` — lists authenticated user's trips (`status`, `q` filters).
    - `POST ""` — creates a trip workspace, assigns creator as `"leader"` in `trip_members`, and persists optional `initial_activities` linked to `locations`.
    - `GET /{trip_id}` — loads trip details, members, and ordered itinerary activities.
    - `PATCH /{trip_id}` — updates trip details/dates (leader only, optimistic `version` check, date bounds validation).
    - `DELETE /{trip_id}` — deletes trip (leader only).
    - `GET /{trip_id}/export` & `POST /{trip_id}/import` — exports and imports trip itinerary JSON.
    - `GET /invite/{invite_token}`, `POST /join/{invite_token}`, `POST /{trip_id}/invite/regenerate`, `PATCH /{trip_id}/members/{member_user_id}/role`, `DELETE /{trip_id}/members/{member_user_id}`, `POST /{trip_id}/leave` — shareable buddy invitations, RBAC role delegation, member removal, and leadership handoff.
  - **`activities.py`** (`/api/v1/trips/{trip_id}/activities`):
    - `GET ""`, `POST ""`, `POST /reorder`, `PATCH /{activity_id}`, `DELETE /{activity_id}` (leader-protected itinerary mutations, optimistic `version` check on updates, cross-day drag/drop reordering).
    - `GET /{activity_id}/comments`, `POST /{activity_id}/comments` (trip member/leader comments).
  - **`expenses.py`** (`/api/v1/trips/{trip_id}/expenses`):
    - `GET ""`, `POST ""`, `DELETE /{expense_id}` (shared expenses defaulting to equal split across selected trip members, updating each member's `my_spent` against `total_budget`).
    - `POST /settlements`, `DELETE /settlements/{settlement_id}` (debt settlement confirmation and undo).

## 5. Expense Sharing

### Route and data flow

React Router opens the authenticated workspace at `/trip/:tripCode/expenses`. `WorkspaceScreen.tsx` resolves the displayed trip using the trip API. Expense rows, members, payments, categories, and FX values come from local prototype state. Reloading the app restores the demo records. The workspace's Optimal Settlement and Custom Categories views retain their prototype actions and data.

- `components/expenses/ExpenseLedgerView.tsx` filters by category and exports the matching rows as CSV. `expenseViewData.ts` calculates the subtotal in integer minor units using `bigint`. The ledger displays payer, receipt indicator, notes, and currency where applicable. The filter affects only the ledger, its subtotal, and its CSV export.
- The verified local workspace integration opens Shared Ledger by default and passes the prototype's USD amounts and category names to the ledger component. The expense commit contains the component. Publishing the workspace integration is a separate handoff step recorded in [DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md).
- `components/expenses/ExpensesView.tsx` is a separate presentation component for supplied balances, transfers, history, and categories. The local workspace integration mounts `ExpenseLedgerView` directly and keeps the workspace's existing controls in the other two views.

### Backend rule functions

| File | Responsibility |
| --- | --- |
| `app/expenses/money.py` | Uses `Decimal` and exact fractions, applies a supplied exchange rate, rounds the converted total once, and allocates equal, exact, or percentage splits in minor units. Largest fractional remainder and UUID ordering make allocation deterministic. |
| `app/expenses/validation.py` | Validates expense details against supplied members and categories. Validates required category fields, duplicate names, and the PA4 test's 20-category limit against the supplied active set. |
| `app/expenses/settlements.py` | Computes balances from allocations and active repayments, produces a minimum-count transfer plan, and prepares confirmation and compensating reversal events. Validates the actor and current proposal against supplied trip data. |

The rule functions accept input data and return calculations or proposed events. FastAPI currently registers the auth, location, trip, and activity routers. Expense API handlers, ORM models, and database transactions remain to be implemented. The prototype's largest-balance-first suggestions are still the ones shown in the main UI.

### Integration path

Once the schema and API contract are agreed, reuse `get_current_user` and `get_trip_and_membership` for an authenticated, trip-scoped API. Resolve roles, category IDs, payer IDs, and participant UUIDs from server data. Load a consistent ledger before computing balances or accepting a transfer. Persist expenses and splits together, and serialize settlement changes so stale or concurrent requests can be rejected. Wire the API into the existing credentialed client and TanStack Query, then pass saved ledger records to the mounted expense components. See [DATABASE.md](./DATABASE.md) for the remaining schema decisions.

## 6. External Service Integration Strategy

- **Current**: Only Google OAuth 2.0 is integrated (via Authlib, strictly optional). Trip and itinerary creation operate completely offline of external AI APIs using the curated JSON location catalog seeded into PostgreSQL.
- Planned integrations include live FX rates and authenticated receipt storage for expenses, Mapbox for routing and geocoding, OpenWeather alerts, LLM itinerary generation, and SMTP delivery for OTP and recovery.
