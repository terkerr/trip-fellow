# Trip Fellow — Development Status

**Current Milestone**: Notification & Weather Alert System + Discord Setup Guide & Server Invite Link (`0007_add_discord_invite_url`) (**Implemented & Verified**)  
**Last Updated**: 2026-12-27

---

## 1. Completed Features (Implemented & Verified)

- **Docker & Environment Setup**
  - `src/compose.yaml` orchestrating `db` (PostgreSQL 16), `backend` (FastAPI), and `frontend` (Nginx + built Vite SPA).
  - `src/.env.example` with local defaults so `docker compose up --build` runs without manual setup.
  - Automatic Alembic migration execution and location catalog seeding on backend startup (`src/backend/entrypoint.sh`).
- **Database Schema & Seeding**
  - `users` table (`0001_create_users_table.py`).
  - `locations`, `trips`, `trip_members`, `activities`, `activity_comments` tables (`0002_create_schedule_tables.py`).
  - Idempotent JSON catalog seeding (`0003_seed_locations_from_json.py` & `src/backend/app/core/seed.py`) loading all 98 curated Vietnamese places across 5 cities (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json`).
- **Backend Authentication API (`src/backend/app/api/v1/auth.py`)**
  - `GET /api/v1/health`
  - `GET /api/v1/auth/providers`, `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, and optional Google OAuth `/google/login` & `/google/callback`.
- **Backend Locations, Trips & Schedule API (`locations.py`, `trips.py`, `activities.py`)**
  - `GET /api/v1/locations/destinations`, `GET /api/v1/locations` (city/label/accent-insensitive search), `GET /api/v1/locations/{location_id}`, `POST /api/v1/locations`.
  - `GET /api/v1/trips`, `POST /api/v1/trips` (empty workspace or pre-populated from selected catalog locations; assigns random 8-digit numeric `trip_code` via `0004_add_trip_code`), `GET /api/v1/trips/{trip_id}`, `PATCH /api/v1/trips/{trip_id}`, `DELETE /api/v1/trips/{trip_id}` (endpoints accept either UUID or `trip_code`).
  - `GET /api/v1/trips/{trip_id}/export` and `POST /api/v1/trips/{trip_id}/import` for JSON itinerary portability.
  - `GET /api/v1/trips/{trip_id}/activities`, `POST`, `PATCH`, `POST /reorder`, `DELETE`, plus `GET`/`POST .../comments`.
  - Role-based checks (`leader` required for schedule/trip edits; `member` allowed to view & comment) and optimistic `version` conflict checks (`409`).
- **Trip Buddies, Shareable Invite Links & Role Delegation (`trips.py`, `TripBuddiesView.tsx`, `JoinTripPage.tsx`)**
  - Shareable `/join/:inviteToken` URLs and QR codes (`GET /api/v1/trips/invite/{token}`, `POST /api/v1/trips/join/{token}`, `POST .../invite/regenerate`), uninvited user `403` guard across all tabs, Leader role delegation/revocation (`PATCH .../members/{user_id}/role`), member removal, and leadership handoff on leave.
- **Shared Expenses & Personal Trip Budget Sync (`0005_expenses_and_coords`, `expenses.py`, `TripExpensesPanel.tsx`)**
  - PostgreSQL `expenses`, `expense_splits`, and `expense_settlements` tables; default equal split across selected trip members; live `my_spent / total_budget` progress across `My Trips`, `Dashboard`, `Planner`, and `Expenses`, plus optimal debt settlement transfers.
- **Day-by-Day Embedded Map with Coordinates (`seed.py`, `TripEmbeddedMap.tsx`, `PlannerView.tsx`)**
  - All 98 catalog places seeded with realistic inland `(latitude, longitude)` coordinates; interactive Web-Mercator OpenStreetMap embedded map in `PlannerView.tsx` with `All Days` and `Day 1, Day 2, Day 3...` stop filtering, numbered pins, route polylines, and Google Maps deep links.
- **AI-Assisted Itinerary Generation (`app/api/v1/ai.py`, `app/services/gemini_client.py`, `itinerary_generator.py`, `components/ai/*`)**
  - `GET /api/v1/ai/status`, `GET /api/v1/ai/cities`, `POST /api/v1/ai/analyze-trip`, `POST /api/v1/ai/generate-itinerary`, `POST /api/v1/ai/confirm-trip` (emits 1 single `AI_ITINERARY_IMPORTED` notification summary instead of N activity notifications).
- **Dual-Channel Notification & Weather Alert System (`0006_notifications_and_weather`, `0007_add_discord_invite_url`, `app/services/notifications/`, `app/services/weather/`, `app/api/v1/notifications.py`)**
  - **Database**: 11 notification/weather columns (including `discord_invite_url` via `0007_add_discord_invite_url`) + `weather_briefing_hour` check constraint on `trips`, `notifications` table (`notification_id` PK, `trip_id ON DELETE SET NULL`), and `weather_alert_states` table (`state_id` PK).
  - **Notification Engine**: `Dispatcher` (`build_session_factory(db)` for isolated background sessions), `InAppChannel` (deduplicated recipients, excludes `actor_id`), `DiscordChannel` (SSRF-validated HTTPS webhook check, `5s` `httpx` timeout, masked tokens in logs, category mute toggles), English color-coded Embed formatters.
  - **Weather Service & Scheduler**: Open-Meteo Forecast + Geocoding async clients (`5s` timeout), English WMO code table, 3-tier coordinate resolution (`activity` -> `trip_cache` -> `geocoding`), evening briefings (`end_date - 1` cutoff, idempotent), day-of severe alerts (6h lookahead, `>= 70%` rain or severe WMO code, `06:00–20:59` local waking hours, `3h` cooldown), `APScheduler` 15-min interval job in `main.py` lifespan gated by `ENABLE_SCHEDULER`.
  - **REST API (9 endpoints)**: `GET /notifications`, `PATCH /notifications/{notification_id}/read`, `POST /notifications/read-all`, `GET /trips/{trip_id}/notifications`, `GET /trips/{trip_id}/notification-settings`, `PATCH /trips/{trip_id}/notification-settings` (generic non-leaking duplicate active webhook warning), `POST /trips/{trip_id}/notifications/test-discord`, `POST /trips/{trip_id}/notifications/balance-summary` (Option A), `POST /trips/{trip_id}/notifications/weather-check`.
  - **Domain Event Hooks**: `trips.py` (join, role change, remove, leave, update, delete), `activities.py` (create, update, reorder, delete), `ai.py` (`confirm-trip` single summary), `expenses.py` (create/delete expense, Option A settlement record/undo with remaining debt summary or `"All balances are settled!"`).
  - **Frontend UI**: `notificationsApi` in `src/frontend/src/lib/api.ts`, global `NotificationBell.tsx` (top header, 20s polling), `TripNotificationsView.tsx` + `DiscordSetupGuideModal.tsx` (4th `/trip/:tripCode/notifications` tab, Leader Discord setup guide modal, webhook + optional server invite link, Open-Meteo attribution vs Member read-only card with one-click **"Join Discord Server"** button), and leader-only **"Send Balance Summary to Discord"** shortcut in `TripExpensesPanel.tsx`.
- **Backend Automated Tests (`src/backend/tests/`)**
  - `test_expenses.py`, `test_buddies_expenses_map.py`, `test_schedule_api.py`, `test_notifications.py` (RBAC, SSRF, masking, duplicate warning, dispatcher isolation, In-App read/unread, `ON DELETE SET NULL`, Phase 3 hooks, Option A settlements & balance summary), and `test_weather_notifications.py` (3-tier coord caching, evening briefing timezone/idempotency/cutoff, severe alerts/quiet hours/cooldown, manual check, error isolation) — all external `httpx` calls mocked.
- **Frontend Auth, Multi-Page Routing & Schedule UI (`src/frontend/src/`)**
  - Preserved Figma *Nordic Cobalt & Sunlit Amber* auth UI (`LoginPage.tsx`, `RegisterPage.tsx`, `AuthLayout.tsx`, `ProtectedRoute.tsx`).
  - Top navbar with **Dashboard** (`/dashboard`), **My Trips** (`/trip`), and **Profile** (`/profile`); **Expenses** and **Travel Buddies** moved into trip-scoped sub-navigation under `/trip/:tripCode` (`/trip/:tripCode`, `/trip/:tripCode/expenses`, `/trip/:tripCode/buddies`).
  - `WorkspaceScreen.tsx` wired to real `tripsApi` and `locationsApi` for `Dashboard` & `My Trips` KPIs, search, filters, and live `user.created_at` join date (`Profile`).
  - `CreateTripModal.tsx`: create empty multi-day schedules or pick attractions/restaurants/cafés directly from the seeded database place catalog; newly created trips open directly in the Planner.
  - `PlannerView.tsx`, `ActivityModal.tsx`, and `EditTripModal.tsx` provide day-by-day schedule editing, ordering, overlap warnings, place details, commenting controls, print, and JSON import/export with Append or Replace. Activity creation by trip code and the comments API have known failures documented in §4.

## 2. Partially Implemented Features

### Expense Sharing

| Use case | Available now | Remaining integration |
| --- | --- | --- |
| UC 2.4 Manage Custom Expense Categories | Backend rules check required fields, duplicates, and the 20-category test limit. The workspace has local category controls. | Agree on category ownership and archival behavior, then persist and authorize category operations. |
| UC 2.6 Calculate Optimal Debt Settlement | The backend calculates member balances and exact minimum-count transfers. The workspace still displays suggestions from its prototype calculation. | Load saved expense and payment data and connect the backend calculation to the settlement view. |
| UC 2.11 Manage Shared Expenses | Backend rules validate expense details and apply a supplied exchange rate. `ExpenseLedgerView` implements the TC-UC2.11-06 category filter, exact subtotal, and filtered CSV. | Publish the workspace integration, replace sample records with API data, and implement expense writes, receipt handling, live FX, and budget updates. |
| UC 2.24 Mark Debt as Settled | The backend checks actor and proposal data and prepares confirmation or compensating reversal events. | Persist events and transfer state atomically, reject duplicate requests, and connect the existing settlement UI to the API. |
| UC 2.25 Split Shared Expense Unequally | The backend supports exact and percentage splits alongside equal splitting and preserves the converted total. | Submit participant allocations through the API and store them with the expense in one transaction. |

**Branch handoff.** Commit `f6bd36a` on `feature/expenses` contains the backend rules, tests, and frontend components. It has no workspace integration in `src/frontend/src/WorkspaceScreen.tsx`. The verified local edit imports and mounts `ExpenseLedgerView` in the Expenses branch, sets Shared Ledger as the default, and passes the existing demo records. A clean checkout at that commit still opens the old workspace prototype. Publish or recover the expense-only workspace change separately from any unrelated edits in the same file.

The local integration keeps **Shared Ledger**, **Optimal Settlement**, and **Custom Categories**. Only category filtering is exposed. Payer and original currency are fields displayed by the ledger where applicable. The ledger filter leaves trip totals and settlement calculations based on the full demo ledger. Edits to the demo records are lost on reload.

Travel Buddies, profile editing, account deletion, leaving a trip, and Sync Center remain prototype workflows.

## 3. Pending Features (Not Yet Implemented)

- Email OTP verification and Password Recovery (`otp_tokens` table & SMTP integration).
- User profile update & password change endpoints (`PATCH /api/v1/auth/me`).
- Configured FX rate provider and authenticated receipt storage for expenses.
- Mapbox live route metrics.
- Additional notification channels (Email/Telegram — adapter interface ready in `types.py`).
- Repository-managed frontend automated test suite and a full Docker Compose regression run.

## 4. Known Issues & Limitations

- **Pre-existing catalog count test baseline.** Six pre-existing tests in `test_schedule_api.py` and `test_buddies_expenses_map.py` assert 98 seeded catalog places while the current JSON dataset contains 147 places (`dalat`: 30, `hanoi`: 29, `hue`: 30, `nhatrang`: 28, `vungtau`: 30); left intentionally untouched in Phase 6.
- **Live schedule errors.** The PostgreSQL smoke test reproduced HTTP 500 when creating an activity by numeric trip code. The order-index query uses the route value as the UUID comparison. Loading or saving activity comments also returned HTTP 500 because the comment handlers reference `trip` without assigning the resolved trip. These are schedule-module issues in `app/api/v1/activities.py`.
- **Expense integration coverage.** The exact transfer optimizer can take exponential time as the number of members with nonzero balances grows. Benchmark representative trip sizes before exposing it in a request handler. Persistent expense writes and concurrent settlement are awaiting API and schema integration tests.
- **Live Google OAuth Callback**: Implemented with Authlib, unconfigured fallback (`503` + disabled UI button) verified, live OAuth server login untested without Google credentials.
- **UI Primitives**: `shadcn/ui` and Radix UI are in the target stack but not yet installed in `src/frontend/package.json`.

## 5. Suggested Next Development Tasks

1. Include the focused Expenses changes to `WorkspaceScreen.tsx` on the feature branch. Verify a clean checkout opens the Shared Ledger from the authenticated trip's Expenses tab and exposes the category filter and CSV button.
2. Agree on the remaining expense data decisions in [DATABASE.md](./DATABASE.md#planned-expense-sharing-schema), then add SQLAlchemy models and a reviewed Alembic revision after the team's current head.
3. Add authenticated trip-scoped expense APIs and reuse the existing rule functions. Make expense and split writes atomic, preserve member attribution, and verify duplicate and stale settlement behavior against PostgreSQL.
4. Replace the workspace's sample expenses, members, and payments with server data. Wire expense mutations, settlement, receipts, FX, and budget totals into the existing UI. Verify the use-case flows with multiple members and a non-member.

Workspace collaboration, profile and OTP extensions, map and weather providers, and AI itinerary generation remain separate workstreams.

## 6. Verification

| Check | Latest observed result |
| --- | --- |
| `ENABLE_SCHEDULER=false python -m pytest -v` inside `tripfellow-backend` | **62 passed, 6 failed** (17/17 `test_notifications.py`, 4/4 `test_weather_notifications.py`, 37/37 `test_expenses.py`, 4/10 schedule/buddies). The 6 failures are strictly the pre-existing 98-vs-147 catalog count assertions described in §4. Zero live HTTP calls. |
| `pnpm build` from `src/frontend` | **Passed** (`vite build` succeeded cleanly in 452ms). |
| Chrome smoke test with the local workspace integration | Category filtering, filtered CSV, reset, empty results, switching views, and mobile controls passed. Food & drinks matched two demo expenses totaling USD 280.00 and exported those two rows. |
| PostgreSQL 16 application smoke test | Local PostgreSQL, FastAPI, and Vite were run together. Alembic reached `0004_add_trip_code`. Authentication, trip creation, catalog seeding, itinerary import/export, and non-member access checks passed. See §4 for failures. |

The browser smoke tests used temporary local test data. Full Compose deployment and end-to-end expense persistence remain unverified.
