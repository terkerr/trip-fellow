# Trip Fellow — Development Status

**Current milestone** — Trip roles, invitations and address-based map estimates (`0007_trip_roles_and_requests`)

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
  - Idempotent JSON catalog seeding (`0003_seed_locations_from_json.py` & `src/backend/app/core/seed.py`) loading all 147 curated Vietnamese places across 5 cities (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json`).
- **Backend Authentication API (`src/backend/app/api/v1/auth.py`)**
  - `GET /api/v1/health`
  - `GET /api/v1/auth/providers`, `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, and optional Google OAuth `/google/login` & `/google/callback`.
- **Backend Locations, Trips & Schedule API (`locations.py`, `trips.py`, `activities.py`)**
  - `GET /api/v1/locations/destinations`, `GET /api/v1/locations` (city/label/accent-insensitive search), `GET /api/v1/locations/{location_id}`, `POST /api/v1/locations`.
  - `GET /api/v1/trips`, `POST /api/v1/trips` (empty workspace or pre-populated from selected catalog locations; assigns random 8-digit numeric `trip_code` via `0004_add_trip_code`), `GET /api/v1/trips/{trip_id}`, `PATCH /api/v1/trips/{trip_id}`, `DELETE /api/v1/trips/{trip_id}` (endpoints accept either UUID or `trip_code`).
  - `GET /api/v1/trips/{trip_id}/export` and `POST /api/v1/trips/{trip_id}/import` for JSON itinerary portability.
  - `GET /api/v1/trips/{trip_id}/activities`, `POST`, `PATCH`, `POST /reorder`, `DELETE`, plus `GET`/`POST .../comments`.
  - Role-based checks (`leader` or `co_leader` for schedule/trip edits, all Members can view and comment) and optimistic `version` conflict checks (`409`).
- **Trip Buddies, Shareable Invite Links & Role Delegation (`trips.py`, `TripBuddiesView.tsx`, `JoinTripPage.tsx`)**
  - The role dropdown enforces one Leader and up to two Co-leaders. A Leader can transfer leadership with confirmation or hand off when leaving. Co-leaders can remove Members, manage invitations and propose promotions. The Leader must approve each nomination. Changes to the proposer’s eligibility cancel outstanding nominations.
  - Personal invitations use a normalized email address. Accept or decline from the bell or Dashboard. Link invitations support QR sharing and optional approval by a Leader or Co-leader. Approval defaults to on. A signed-out visitor sees a Dashboard preview after authentication and must choose whether to proceed. Applicants have no workspace access until admitted.
  - Each role sees the trip expense total. Member responses omit management data. Only the Leader can delete the trip, name a successor or view, change and test its Discord webhook. Co-leaders can manage alert categories, weather briefings and balance summaries.
- **Shared Expenses & Personal Trip Budget Sync (`0005_expenses_and_coords`, `expenses.py`, `TripExpensesPanel.tsx`)**
  - PostgreSQL `expenses`, `expense_splits`, and `expense_settlements` tables; default equal split across selected trip members; live `my_spent / total_budget` progress across `My Trips`, `Dashboard`, `Planner`, and `Expenses`, plus optimal debt settlement transfers.
- **Day-by-Day Embedded Map with Coordinates (`seed.py`, `TripEmbeddedMap.tsx`, `PlannerView.tsx`)**
  - All 147 catalog places have a pin after seeding. The 94 original coordinate pairs are unchanged. Another 20 pairs come from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) and four from Plus Codes. Map and print views mark the remaining 29 as estimates. See [coordinate precedence](ARCHITECTURE.md).
  - Counts by city (direct / estimated) are Đà Lạt 21 / 9, Hà Nội 24 / 5, Huế 27 / 3, Nha Trang 21 / 7 and Vũng Tàu 25 / 5.
- **AI-Assisted Itinerary Generation (`app/api/v1/ai.py`, `app/services/gemini_client.py`, `itinerary_generator.py`, `components/ai/*`)**
  - `GET /api/v1/ai/status`, `GET /api/v1/ai/cities`, `POST /api/v1/ai/analyze-trip`, `POST /api/v1/ai/generate-itinerary`, `POST /api/v1/ai/confirm-trip` (emits 1 single `AI_ITINERARY_IMPORTED` notification summary instead of N activity notifications).
- **Dual-Channel Notification & Weather Alert System (`0006_notifications_and_weather`, `app/services/notifications/`, `app/services/weather/`, `app/api/v1/notifications.py`)**
  - **Database**: 10 notification/weather columns + `weather_briefing_hour` check constraint on `trips`, `notifications` table (`notification_id` PK, `trip_id ON DELETE SET NULL`), and `weather_alert_states` table (`state_id` PK).
  - **Notification Engine**: `Dispatcher` (`build_session_factory(db)` for isolated background sessions), `InAppChannel` (deduplicated recipients, excludes `actor_id`), `DiscordChannel` (SSRF-validated HTTPS webhook check, `5s` `httpx` timeout, masked tokens in logs, category mute toggles), English color-coded Embed formatters.
  - **Weather Service & Scheduler**: Open-Meteo Forecast + Geocoding async clients (`5s` timeout), English WMO code table, 3-tier coordinate resolution (`activity` -> `trip_cache` -> `geocoding`), evening briefings (`end_date - 1` cutoff, idempotent), day-of severe alerts (6h lookahead, `>= 70%` rain or severe WMO code, `06:00–20:59` local waking hours, `3h` cooldown), `APScheduler` 15-min interval job in `main.py` lifespan gated by `ENABLE_SCHEDULER`.
  - **REST API (9 endpoints)**: `GET /notifications`, `PATCH /notifications/{notification_id}/read`, `POST /notifications/read-all`, `GET /trips/{trip_id}/notifications`, `GET /trips/{trip_id}/notification-settings`, `PATCH /trips/{trip_id}/notification-settings` (generic non-leaking duplicate active webhook warning), `POST /trips/{trip_id}/notifications/test-discord`, `POST /trips/{trip_id}/notifications/balance-summary` (Option A), `POST /trips/{trip_id}/notifications/weather-check`.
  - **Domain Event Hooks**: `trips.py` (join, role change, remove, leave, update, delete), `activities.py` (create, update, reorder, delete), `ai.py` (`confirm-trip` single summary), `expenses.py` (create/delete expense, Option A settlement record/undo with remaining debt summary or `"All balances are settled!"`).
  - **Frontend UI**: `notificationsApi` in `src/frontend/src/lib/api.ts`, global `NotificationBell.tsx` (top header, 20s polling), `TripNotificationsView.tsx` (4th `/trip/:tripCode/notifications` tab, role-based settings and Open-Meteo attribution), and Leader and Co-leader **"Send Balance Summary to Discord"** shortcut in `TripExpensesPanel.tsx`.
- **Backend Automated Tests (`src/backend/tests/`)**
  - `test_catalog_coordinates.py`, `test_expenses.py`, `test_buddies_expenses_map.py`, `test_schedule_api.py`, `test_notifications.py` (RBAC, SSRF, masking, duplicate warning, dispatcher isolation, In-App read/unread, `ON DELETE SET NULL`, Phase 3 hooks, Option A settlements & balance summary), and `test_weather_notifications.py` (3-tier coord caching, evening briefing timezone/idempotency/cutoff, severe alerts/quiet hours/cooldown, manual check, error isolation) — all external `httpx` calls mocked.
- **Frontend Auth, Multi-Page Routing & Schedule UI (`src/frontend/src/`)**
  - Preserved Figma *Nordic Cobalt & Sunlit Amber* auth UI (`LoginPage.tsx`, `RegisterPage.tsx`, `AuthLayout.tsx`, `ProtectedRoute.tsx`).
  - Top navbar with **Dashboard** (`/dashboard`), **My Trips** (`/trip`), and **Profile** (`/profile`); **Expenses** and **Travel Buddies** moved into trip-scoped sub-navigation under `/trip/:tripCode` (`/trip/:tripCode`, `/trip/:tripCode/expenses`, `/trip/:tripCode/buddies`).
  - `WorkspaceScreen.tsx` wired to real `tripsApi` and `locationsApi` for `Dashboard` & `My Trips` KPIs, search, filters, and live `user.created_at` join date (`Profile`).
  - `CreateTripModal.tsx`: create empty multi-day schedules or pick attractions/restaurants/cafés directly from the seeded database place catalog; newly created trips open directly in the Planner.
  - `PlannerView.tsx`, `ActivityModal.tsx`, and `EditTripModal.tsx` provide day-by-day schedule editing, ordering, overlap warnings, place details, commenting controls, print, and JSON import/export with Append or Replace. Activity creation by trip code and the comments API have known failures documented in §4.

## 2. Partially Implemented Features

### Expense Sharing

The trip Expenses tab uses `TripExpensesPanel` and the persisted ledger. The separate `ExpenseLedgerView` prototype has a category filter and filtered CSV export. Integrating those controls into the active ledger and persisting custom categories remain follow-up work. See the [database notes](DATABASE.md) for the expense model.

Profile editing, account deletion and Sync Center still have prototype flows.

## 3. Pending Features (Not Yet Implemented)

- Email OTP verification and Password Recovery (`otp_tokens` table & SMTP integration).
- User profile update & password change endpoints (`PATCH /api/v1/auth/me`).
- Configured FX rate provider and authenticated receipt storage for expenses.
- Mapbox live route metrics.
- Additional notification channels (Email/Telegram — adapter interface ready in `types.py`).
- Repository-managed frontend automated test suite and a full Docker Compose regression run.

## 4. Known Issues & Limitations

- **Map accuracy** — The 29 estimated pins use a small deterministic offset from an address or street reference. The offset bounds do not measure the distance to the real entrance. A direct pair can also represent a building or area. None of these addresses has been field surveyed as part of this change.
- **Expenses** — The exact transfer optimizer can take exponential time as the number of members with nonzero balances grows. Concurrent settlement still needs dedicated integration coverage.
- **Live Google OAuth Callback**: Implemented with Authlib, unconfigured fallback (`503` + disabled UI button) verified, live OAuth server login untested without Google credentials.
- **UI Primitives**: `shadcn/ui` and Radix UI are in the target stack but not yet installed in `src/frontend/package.json`.

## 5. Suggested Next Development Tasks

1. Verify estimated locations against reliable venue coordinates and update their JSON pairs.
2. Integrate the category filter and CSV export with persisted ledger data.
3. Test concurrent settlements with a large roster and extend frontend regression coverage.

## 6. Verification

| Check | Latest observed result |
| --- | --- |
| `ENABLE_SCHEDULER=false python -m pytest` in an isolated container | 75 passed, 4 warnings. Includes catalog precedence, role limits, invitation scope, private request notifications and stale nominations. |
| `pnpm exec tsc --noEmit` and `pnpm build` from `src/frontend` | Passed. Vite reported a bundle above 500 kB. |
| PostgreSQL 16 fresh install and upgrade from 0005 | A clean install reached 0007 with 147 coordinate pairs. An upgrade fixture using the earlier 98-place catalog retained all 98 location IDs, inserted 49 rows and made zero changes on a second seed. |
| PostgreSQL 16 migration and seed | A disposable database upgraded from revision 0006 to 0007. A five-Leader fixture became one Leader, two Co-leaders and two Members. The seed updated 53 of 147 places and updated zero on the next run. |
| Concurrent PostgreSQL appointments | Three requests for the last Co-leader seat returned one HTTP 200 and two HTTP 409 responses. |
| Local browser smoke test with Edge and Playwright | Checked email acceptance and decline, login and registration to the Dashboard, join requests, direct links, nominations, mobile Member controls, leadership transfer and immediate loss of manager privileges, Co-leader settings without webhook access, two open settings tabs becoming read-only after transfer and demotion, an estimated map pin and spending by another traveler. |

The smoke test used synthetic accounts and isolated services. The existing Compose deployment and external service credentials were not used.
