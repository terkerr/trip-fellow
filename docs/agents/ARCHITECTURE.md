# Trip Fellow — System Architecture

This document describes the current architecture of Trip Fellow, including authentication, collaborative trips & itineraries, AI-assisted itinerary generation, shared expenses, interactive embedded maps, and the dual-channel Notification & Weather Alert System.

## 1. Overall System Architecture

Trip Fellow runs as a three-container Docker Compose stack (`db`, `backend`, `frontend`) with Nginx acting as both the static SPA server and reverse proxy for `/api/` requests.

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

    Browser -->|"HTTP + HTTP-only Cookie"| Nginx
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
    - `/trip/:tripCode/notifications` -> `WorkspaceScreen.tsx` (Trip Workspace: **Notifications** tab)
    - `/profile` -> `WorkspaceScreen.tsx` (User profile, preferences, account management)
    - `*` -> redirects to `/dashboard` or `/login`
  - **Navigation Hierarchy**:
    - Global top navbar: **Dashboard** (`/dashboard`), **My Trips** (`/trip`), **Profile** (`/profile`), and global **`NotificationBell.tsx`** (20-second polling, unread count badge, quick mark-read dropdown).
    - Trip-scoped sub-navigation (inside `/trip/:tripCode/*`): **Planner**, **Expenses**, **Travel Buddies**, **Notifications** (4th tab), plus the trip's 8-digit `trip_code` badge.
- **API Client (`lib/api.ts`)**:
  - Typed `apiFetch<T>()` wrapper using `fetch` with `credentials: "include"` so the browser automatically sends and receives HTTP-only session cookies.
  - Exposes `authApi`, `aiApi`, `locationsApi`, `tripsApi`, `activitiesApi`, `expensesApi`, and `notificationsApi`.
- **State & Forms**:
  - **Zustand (`stores/authStore.ts`)**: Holds `user` and `isInitialized`.
  - **TanStack Query**: Manages `/auth/providers`, `/auth/me`, `/locations/destinations`, `/locations`, `/trips`, `/trips/{id}`, `/trips/{id}/expenses`, activity comments, and mutations.
  - **React Hook Form + Zod**: Client-side validation on `LoginPage.tsx` and `RegisterPage.tsx`.
- **UI Layer**:
  - `AuthLayout.tsx` + `index.css` preserve the Figma *Nordic Cobalt & Sunlit Amber* authentication shell, with pending `/join/:inviteToken` links. A signed-out visitor reaches the Dashboard after login or registration. The tab retains the invitation path in session storage until its Dashboard preview mounts. The visitor can dismiss, request access or join. An already signed-in visitor sees the same preview at the link. Session credentials stay in HTTP-only cookies.
  - `WorkspaceScreen.tsx` renders real database-backed `My Trips` and `Overview` screens (displaying live per-user `my_spent / total_budget` progress), opens `CreateTripModal.tsx`, and mounts:
    - `PlannerView.tsx` + `TripEmbeddedMap.tsx` (dynamic multi-day Kanban board, interactive Web-Mercator OpenStreetMap embedded map plotting `latitude`/`longitude` pins by `All Days` or `Day 1, 2, 3...`, `ActivityModal.tsx`, `EditTripModal.tsx`, persisted activity comments, and JSON export/import).
    - `TripExpensesPanel.tsx` (PostgreSQL-backed shared expenses with default equal split across selected buddies, personal trip budget tracking, optimal debt settlements, and Leader and Co-leader **"Send Balance Summary to Discord"** shortcut).
    - `TripBuddiesView.tsx` + `JoinTripPage.tsx` (`/join/:inviteToken` invitation links, QR code sharing, invite rotation, server-enforced `403` non-member guard, Leader role delegation, and leave/handoff flow).
    - `TripNotificationsView.tsx` + `NotificationBell.tsx` (`components/notifications/`): global header bell with 20s polling; dedicated 4th trip tab showing category-filterable In-App feed, **Leader** Discord webhook/toggle/weather settings + manual demo controls (`Test Discord`, `Send Balance Summary`, `Check Weather Now`) + Open-Meteo attribution vs **Member** read-only connection status card.
    - `AiCreateTripModal.tsx`, `AiPlannerView.tsx`, and `AdvancedPreferencesModal.tsx` (`components/ai/`): AI-assisted itinerary generation and confirmation flow.
  - Destination cover SVGs live in `src/frontend/public/images/` (`dalat.svg`, `hanoi.svg`, `hue.svg`, `nhatrang.svg`, `vungtau.svg`, `default-trip.svg`).

## 4. Backend Architecture (`src/backend/app/`)

- **Application Factory (`main.py`)**:
  - Uses an async `lifespan` context manager that starts and stops the in-process `APScheduler` (`AsyncIOScheduler`, 15-minute weather tick) when `settings.ENABLE_SCHEDULER` is `True`.
  - Registers Starlette `SessionMiddleware` (required by Authlib for OAuth state/nonce), `CORSMiddleware` (`allow_credentials=True`), `/api/v1/auth`, `/api/v1/ai`, `/api/v1/locations`, `/api/v1/trips`, `/api/v1/trips/{trip_id}/activities`, `/api/v1/trips/{trip_id}/expenses`, and `/api/v1` notification routers, plus `GET /api/v1/health`.
- **Configuration (`core/config.py`)**:
  - Loads env vars via `pydantic-settings`.
  - `google_oauth_enabled` returns `True` only when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` are all non-empty.
- **Seed Data Loader (`core/seed.py` & `app/data/*.json`)**:
  - Loads and normalizes the 5 destination JSON files (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json` — 147 curated places) into the `locations` table idempotently.
  - Prefer complete, valid JSON coordinate pairs. Then check Google Maps URL point coordinates, query coordinates and lastly the viewport center. Only unresolved items are hashed. The current 29 unresolved items all carry `coordinate_hint` anchors near the address. The deterministic displacement is up to 12 m per axis from that anchor. A city fallback is available for future entries without an anchor.
  - `LocationResponse.coordinates_estimated` is derived from a cached set of unresolved catalog keys. The map marks estimated pins. Restart the API and re-run the seed after changing a source file. Address and POI references come from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the ODbL or from Plus Codes in the source addresses.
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
    - `PATCH /{trip_id}` — updates trip details/dates (Leader or Co-leader, optimistic `version` check, date bounds validation).
    - `DELETE /{trip_id}` — deletes trip (leader only).
    - `GET /{trip_id}/export` & `POST /{trip_id}/import` — exports and imports trip itinerary JSON.
    - `GET /invite/{invite_token}`, `POST /join/{invite_token}`, `POST /{trip_id}/invite/regenerate`, `PATCH /{trip_id}/members/{member_user_id}/role`, `DELETE /{trip_id}/members/{member_user_id}`, `POST /{trip_id}/leave` — shareable buddy invitations, RBAC role delegation, member removal, and leadership handoff.
    - `POST /{trip_id}/invitations`, `DELETE /{trip_id}/invitations/{invitation_id}`, `GET /my-invitations` and `POST /my-invitations/{invitation_id}/decline` support targeted invitations. The bell and Dashboard share the pending list and refresh it every 15 seconds. Acceptance uses the personal token with the matching signed-in email. No SMTP service is required.
    - `PATCH /{trip_id}/invite/policy` sets `requires_approval` for the shared link. Approval is on by default. An applicant receives `{"status":"pending"}` without trip access. Targeted email invitations are preapproved. Rotating the shared link cancels pending link applications and preserves personal invitations.
    - `POST /{trip_id}/requests/{request_id}/decision` takes `{"approve":true}` or `{"approve":false}`. Either manager can decide a join request. Only the Leader can decide a Co-leader nomination. Reviewer and applicant alerts are in-app only. The server checks the current role on each operation. Open trip views refresh roles on window focus and every 15 seconds. Notification settings are keyed by role and discarded when unused.
    - A Co-leader selecting another Member for promotion creates a nomination. The Leader can appoint or demote directly. Leadership transfer needs explicit `confirm_transfer` and makes the old Leader a Member. Only the Leader can remove a Co-leader, transfer leadership or delete a trip. Members can comment, log expenses and see trip totals. Responses hide link secrets, invitations and requests from Members. Only the Leader may designate a successor on exit. A non-Leader submitting a successor receives HTTP 403 and stays in the trip.
  - **`activities.py`** (`/api/v1/trips/{trip_id}/activities`):
    - `GET ""`, `POST ""`, `POST /reorder`, `PATCH /{activity_id}`, `DELETE /{activity_id}` (Leader or Co-leader itinerary mutations, optimistic `version` check on updates, cross-day drag/drop reordering).
    - `GET /{activity_id}/comments`, `POST /{activity_id}/comments` (trip member/leader comments).
  - **`expenses.py`** (`/api/v1/trips/{trip_id}/expenses`):
    - `GET ""`, `POST ""`, `DELETE /{expense_id}` (shared expenses defaulting to equal split across selected trip members, updating each member's `my_spent` against `total_budget`; emits `EXPENSE_CREATED` / `EXPENSE_DELETED`).
    - `POST /settlements`, `DELETE /settlements/{settlement_id}` (debt settlement confirmation and undo; emits Option A `SETTLEMENT_RECORDED` / `SETTLEMENT_REVERSED` notifications with remaining debt summary or `"All balances are settled!"`).
  - **`ai.py`** (`/api/v1/ai`):
    - `GET /status`, `GET /cities`, `POST /analyze-trip`, `POST /generate-itinerary`, `POST /confirm-trip` (persists AI-generated trip + activities and emits 1 single `AI_ITINERARY_IMPORTED` summary notification).
  - **`notifications.py`** (`/api/v1`, **9 endpoints**):
    - `GET /notifications` — global user notification feed (`unread_only`, `limit`, `offset`, `unread_count`).
    - `PATCH /notifications/{notification_id}/read` — mark a single owned notification read (`404` if missing or owned by another user).
    - `POST /notifications/read-all` — mark all unread notifications for the current user as read.
    - `GET /trips/{trip_id}/notifications` — trip-scoped notification feed with optional `category` filter.
    - `GET /trips/{trip_id}/notification-settings` — returns trip settings (`discord_webhook_url` masked to `null` for non-leaders; `discord_connected` exposed to all members).
    - `PATCH /trips/{trip_id}/notification-settings` — Leader-only webhook changes (SSRF-validated). Only the Leader can view, replace, disconnect or test the webhook. Both managers can update category toggles, `weather_briefing_hour`, and IANA `timezone`; emits non-leaking generic `warning` if another active trip shares the same webhook URL.
    - `POST /trips/{trip_id}/notifications/test-discord` — Leader-only sample Discord Embed check (`400` if unconfigured, `502` on delivery error).
    - `POST /trips/{trip_id}/notifications/balance-summary` — Leader or Co-leader Option A full net balance & suggested transfers broadcast (`category_enabled=True`).
    - `POST /trips/{trip_id}/notifications/weather-check` — Leader or Co-leader immediate Open-Meteo check (`mode`: `"briefing"` | `"alert"`, bypasses mute toggle, does not mutate scheduler state).
- **Backend Services (`app/services/`)**:
  - **AI Planner**: `gemini_client.py`, `trip_analyzer.py`, `location_filter.py`, `itinerary_generator.py`.
  - **Notifications (`app/services/notifications/`)**:
    - `types.py` — `NotificationCategory`, `NotificationEventType`, `NotificationEvent`, `NotificationChannel` protocol.
    - `dispatcher.py` — `dispatch_trip_event` using independent DB sessions via `build_session_factory(db)`, `is_category_enabled`, isolated In-App vs Discord error handling.
    - `in_app_channel.py` — persists rows in `notifications`, deduplicates recipients, excludes `actor_id`.
    - `discord_channel.py` — SSRF-validated async `httpx` POST (`5s` timeout), token masking via `mask_webhook_url`, category mute respect (bypassed by `TEST_DISCORD` / explicit overrides).
    - `formatters.py` — English color-coded Discord Embed payloads prefixed with `[Trip Name]`.
  - **Weather (`app/services/weather/`)**:
    - `open_meteo.py` — async `httpx` (`5s` timeout) clients for Open-Meteo Forecast & Geocoding APIs (`WeatherFetchError`).
    - `wmo_codes.py` — English WMO code descriptions, emojis, severity ranks, and severe hazard set.
    - `weather_service.py` — 3-tier coordinate resolution (`activity` -> `trip_cache` -> `geocoding`), evening daily briefings (`end_date - 1` cutoff, idempotent via `last_briefing_for_date`), day-of severe alerts (6h lookahead, `>= 70%` rain or severe WMO code, waking hours `06:00–20:59`, `3h` cooldown), and `trigger_manual_weather_check`.
    - `scheduler.py` — `AsyncIOScheduler` 15-minute interval job (`tripfellow_weather_tick`), gated by `ENABLE_SCHEDULER`.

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

The rule functions accept input data and return calculations or proposed events. FastAPI registers the auth, ai, location, trip, activity, expense, and notification routers. The PostgreSQL-backed expense routes (`app/api/v1/expenses.py`) and `TripExpensesPanel.tsx` are implemented and integrated, including the Leader and Co-leader "Send Balance Summary to Discord" shortcut.

### Integration path

Once the schema and API contract are agreed, reuse `get_current_user` and `get_trip_and_membership` for an authenticated, trip-scoped API. Resolve roles, category IDs, payer IDs, and participant UUIDs from server data. Load a consistent ledger before computing balances or accepting a transfer. Persist expenses and splits together, and serialize settlement changes so stale or concurrent requests can be rejected. Wire the API into the existing credentialed client and TanStack Query, then pass saved ledger records to the mounted expense components. See [DATABASE.md](./DATABASE.md) for the remaining schema decisions.

## 6. External Service Integration Strategy

- **Current**:
  - **Google OAuth 2.0** (via Authlib, strictly optional).
  - **Gemini AI API** (`app/services/gemini_client.py`, `app/api/v1/ai.py`) for trip requirement analysis and itinerary generation over the seeded catalog.
  - **Discord Incoming Webhooks** (optional per trip, zero global `.env` credentials) for rich color-coded group notifications via async `httpx` (`5s` timeout, SSRF-validated, masked logs).
  - **Open-Meteo Forecast & Geocoding APIs** (free, keyless) polled via in-process `APScheduler` (`ENABLE_SCHEDULER`) for evening daily weather briefings and severe weather alerts.
- Planned integrations include live FX rates and authenticated receipt storage for expenses, Mapbox for live routing, and SMTP delivery for OTP and password recovery.
