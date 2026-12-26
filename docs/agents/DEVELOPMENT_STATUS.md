# Trip Fellow — Development Status

**Current Milestone**: Milestone 3 — Trip Buddies Collaboration, Shared Expenses & Personal Budget Sync, and Interactive Embedded Map (**Completed & Verified**)  
**Last Updated**: 2026-12-26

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
- **Backend Automated Tests (`src/backend/tests/test_schedule_api.py`)**
  - Verified with `pytest` (7 tests passing against SQLite in-memory DB + FastAPI `TestClient`): JSON seeding idempotency, destination/location search & filters, full trip/schedule/reorder/comment/export/import lifecycle, authorization boundaries, nullable field updates, append/replace import modes, and Alembic migration chain validation.
- **Frontend Auth, Multi-Page Routing & Schedule UI (`src/frontend/src/`)**
  - Preserved Figma *Nordic Cobalt & Sunlit Amber* auth UI (`LoginPage.tsx`, `RegisterPage.tsx`, `AuthLayout.tsx`, `ProtectedRoute.tsx`).
  - Top navbar with **Dashboard** (`/dashboard`), **My Trips** (`/trip`), and **Profile** (`/profile`); **Expenses** and **Travel Buddies** moved into trip-scoped sub-navigation under `/trip/:tripCode` (`/trip/:tripCode`, `/trip/:tripCode/expenses`, `/trip/:tripCode/buddies`).
  - `WorkspaceScreen.tsx` wired to real `tripsApi` and `locationsApi` for `Dashboard` & `My Trips` KPIs, search, filters, and live `user.created_at` join date (`Profile`).
  - `CreateTripModal.tsx`: create empty multi-day schedules or pick attractions/restaurants/cafés directly from the seeded database place catalog; newly created trips open directly in the Planner.
  - `PlannerView.tsx`, `ActivityModal.tsx`, `EditTripModal.tsx`: dynamic day-by-day Kanban board, drag-and-drop & up/down/move-day reordering, same-day overlap warning banner & toast, place details spotlight, persisted activity comments, trip edit/delete, empty-itinerary export warnings, PDF print, and JSON export/import with preview + Append/Replace confirmation.
  - Verified with `tsc --noEmit`, `pnpm build` (Vite 8), and live Chromium Playwright E2E testing against Uvicorn (`LOGOUT` cache clearing + BUG-03/04/05/06/08 fixes).

## 2. Partially Implemented Features

- **Prototype Workspace Tabs (`src/frontend/src/WorkspaceScreen.tsx`)**:
  - `Expenses`, `Travel Buddies`, `Profile`, `Delete Account`, `Leave Trip`, and `Sync Center` inside `WorkspaceScreen.tsx` remain preserved Figma prototype views operating on local in-memory React state (outside the current schedule-creation milestone).

## 3. Pending Features (Not Yet Implemented)

- Email OTP verification and Password Recovery (`otp_tokens` table & SMTP integration).
- User profile update & password change endpoints (`PATCH /api/v1/auth/me`).
- Collaborative invite acceptance / QR join flow & member role transfer endpoints.
- Shared expense ledger, custom categories, receipt uploads, currency conversion, and debt settlement (`expenses`, `expense_splits`, `expense_categories`, `debt_settlements`).
- Mapbox live route metrics & OpenWeather alerts (`weather_alerts`).
- AI itinerary generator (`ai_prompt_logs` & LLM integration — intentionally deferred).
- In-app notifications (`notifications`).
- Frontend automated test suite & live Docker PostgreSQL integration run (verify with `docker compose -f src/compose.yaml up --build`).

## 4. Known Issues & Limitations

- **Local Verification Environment**: `docker` / `podman` are not installed on this workstation, so `docker compose up --build` against PostgreSQL 16 must be verified in a Docker-enabled environment; `pnpm` (`uv run --with nodejs-wheel`), `tsc --noEmit`, `pnpm build`, `pytest` (7/7), and headless Google Chrome Playwright E2E against Uvicorn + Vite proxy were executed and verified passing on 2026-11-29.
- **Live Google OAuth Callback**: Implemented with Authlib, unconfigured fallback (`503` + disabled UI button) verified, live OAuth server login untested without Google credentials.
- **UI Primitives**: `shadcn/ui` and Radix UI are in the target stack but not yet installed in `src/frontend/package.json`.

## 5. Suggested Next Development Tasks

1. **Workspace Collaboration**: Add invite token join endpoint (`POST /api/v1/trips/join/{invite_token}`) and member management APIs (`trip_members`).
2. **Shared Expenses & Debt Settlement**: Implement `expenses`, `expense_splits`, `expense_categories`, `debt_settlements` models and wire the `Expenses` tab in `WorkspaceScreen.tsx`.
3. **AI Itinerary Generator (Optional)**: Integrate LLM prompt logging (`ai_prompt_logs`) into `CreateTripModal.tsx` when ready to enable AI suggestions.
4. **Profile & Auth Extensions**: Add `PATCH /api/v1/auth/me` and optional OTP recovery (`otp_tokens`).
