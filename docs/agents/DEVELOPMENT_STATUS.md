# Trip Fellow — Development Status

**Current Milestone**: Milestone 2 — Trip & Schedule Creation with Seeded Location Catalog (**Completed**)  
**Last Updated**: 2026-11-28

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
  - `GET /api/v1/trips`, `POST /api/v1/trips` (empty workspace or pre-populated from selected catalog locations), `GET /api/v1/trips/{trip_id}`, `PATCH /api/v1/trips/{trip_id}`, `DELETE /api/v1/trips/{trip_id}`.
  - `GET /api/v1/trips/{trip_id}/export` and `POST /api/v1/trips/{trip_id}/import` for JSON itinerary portability.
  - `GET /api/v1/trips/{trip_id}/activities`, `POST`, `PATCH`, `POST /reorder`, `DELETE`, plus `GET`/`POST .../comments`.
  - Role-based checks (`leader` required for schedule/trip edits) and optimistic `version` conflict checks (`409`).
- **Backend Automated Tests (`src/backend/tests/test_schedule_api.py`)**
  - Verified with `pytest` (5 tests passing against SQLite in-memory DB + FastAPI `TestClient`): JSON seeding idempotency, destination/location search & filters, full trip/schedule/reorder/comment/export/import lifecycle, authorization boundaries, and Alembic migration chain validation.
- **Frontend Auth & Schedule Creation UI (`src/frontend/src/`)**
  - Preserved Figma *Nordic Cobalt & Sunlit Amber* auth UI (`LoginPage.tsx`, `RegisterPage.tsx`, `AuthLayout.tsx`, `ProtectedRoute.tsx`).
  - `WorkspaceScreen.tsx` wired to real `tripsApi` and `locationsApi` for `My Trips` & `Overview` KPIs, search, and filters.
  - `CreateTripModal.tsx`: create empty multi-day schedules or pick attractions/restaurants/cafés directly from the seeded database place catalog (no AI required).
  - `PlannerView.tsx`, `ActivityModal.tsx`, `EditTripModal.tsx`: dynamic day-by-day Kanban board, drag-and-drop & up/down/move-day reordering, place details spotlight (rating, hours, address, website/menu/booking/Google Maps links), persisted activity comments, trip edit/delete, PDF print, and JSON export/import.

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

- **Local Verification Environment**: `docker`, `node`/`pnpm`, and PostgreSQL were not installed on the build host, so backend API tests were verified with `pytest` against SQLite in-memory and Alembic script inspection; live Docker Compose build (`pnpm build` + `alembic upgrade head` against PostgreSQL 16) should be run in Docker.
- **Live Google OAuth Callback**: Implemented with Authlib, unconfigured fallback (`503` + disabled UI button) verified, live OAuth server login untested without Google credentials.
- **UI Primitives**: `shadcn/ui` and Radix UI are in the target stack but not yet installed in `src/frontend/package.json`.

## 5. Suggested Next Development Tasks

1. **Workspace Collaboration**: Add invite token join endpoint (`POST /api/v1/trips/join/{invite_token}`) and member management APIs (`trip_members`).
2. **Shared Expenses & Debt Settlement**: Implement `expenses`, `expense_splits`, `expense_categories`, `debt_settlements` models and wire the `Expenses` tab in `WorkspaceScreen.tsx`.
3. **AI Itinerary Generator (Optional)**: Integrate LLM prompt logging (`ai_prompt_logs`) into `CreateTripModal.tsx` when ready to enable AI suggestions.
4. **Profile & Auth Extensions**: Add `PATCH /api/v1/auth/me` and optional OTP recovery (`otp_tokens`).
