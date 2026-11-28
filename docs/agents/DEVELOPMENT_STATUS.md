# Trip Fellow — Development Status

**Current Milestone**: Milestone 1 — Authentication Foundation (**Completed**)  
**Last Updated**: 2026-11-28

---

## 1. Completed Features (Implemented & Verified)

- **Docker & Environment Setup**
  - `src/compose.yaml` orchestrating `db` (PostgreSQL 16), `backend` (FastAPI), and `frontend` (Nginx + built Vite SPA).
  - `src/.env.example` with local defaults so `docker compose up --build` runs without manual setup.
  - Automatic Alembic migration execution on backend startup (`src/backend/entrypoint.sh`).
- **Database Schema (Authentication)**
  - `users` table in PostgreSQL via SQLAlchemy 2 (`src/backend/app/models/user.py`) and Alembic migration `0001_create_users_table.py`.
- **Backend Authentication API (`src/backend/app/api/v1/auth.py`)**
  - `GET /api/v1/health`
  - `GET /api/v1/auth/providers` (detects `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` without exposing secrets)
  - `POST /api/v1/auth/register` (Argon2 password hashing, duplicate email `409` handling, HTTP-only JWT cookie)
  - `POST /api/v1/auth/login` (Argon2 verification, `401` on invalid credentials, HTTP-only JWT cookie)
  - `POST /api/v1/auth/logout` (clears HTTP-only session cookie)
  - `GET /api/v1/auth/me` (protected route dependency `get_current_user`)
  - `GET /api/v1/auth/google/login` and `GET /api/v1/auth/google/callback` (Authlib OAuth 2.0; returns `503` when unconfigured)
- **Frontend Authentication & Routing (`src/frontend/src/`)**
  - Preserved Figma *Nordic Cobalt & Sunlit Amber* auth UI (`AuthLayout.tsx`, `index.css`).
  - `LoginPage.tsx` and `RegisterPage.tsx` using React Hook Form + Zod, TanStack Query, and Zustand.
  - Google login button automatically disabled with configuration notice when Google OAuth is unconfigured.
  - `ProtectedRoute.tsx` and `DashboardPage.tsx` redirecting authenticated users to `/dashboard` and unauthenticated users to `/login`.

## 2. Partially Implemented Features

- **Workspace Dashboard (`src/frontend/src/WorkspaceScreen.tsx`)**:
  - The preserved Figma UI is rendered at `/dashboard` and receives the authenticated user's `full_name`, `email`, and real `onSignOut` handler.
  - All trip, itinerary, expense, settlement, map, weather, AI, and member-management interactions inside `WorkspaceScreen.tsx` currently operate on **local in-memory React state** (not yet persisted to PostgreSQL or backed by FastAPI endpoints).

## 3. Pending Features (Not Yet Implemented)

- Email OTP verification and Password Recovery (`otp_tokens` table & SMTP integration).
- User profile update & password change endpoints.
- Trip & Workspace management (`trips`, `trip_members`, invite links/QR join flow, RBAC).
- Interactive daily itinerary planner (`activities`, `locations`, `activity_comments`).
- Shared expense ledger, custom categories, receipt uploads, currency conversion, and debt settlement (`expenses`, `expense_splits`, `expense_categories`, `debt_settlements`).
- Mapbox route metrics & OpenWeather alerts (`weather_alerts`).
- AI itinerary generator & importer (`ai_prompt_logs`).
- In-app notifications (`notifications`) and Trip PDF/JSON export & import.
- Automated backend/frontend test suites.

## 4. Known Issues & Limitations

- **Live Google OAuth Callback**: The Google OAuth flow is implemented with Authlib, and unconfigured behavior (`503` + disabled UI button) is verified, but an end-to-end login against live Google OAuth servers has not been tested without real Google Cloud credentials.
- **No Automated Tests**: Automated test suites (`pytest`, `vitest`, Playwright) were intentionally excluded from Milestone 1.
- **UI Primitives**: `shadcn/ui` and Radix UI are in the target stack but not yet installed in `src/frontend/package.json`.

## 5. Suggested Next Development Tasks

1. **Profile Management**: Add `PATCH /api/v1/auth/me` (update `full_name`, `avatar_url`) and password change endpoint.
2. **Trip & Workspace Core**: Add `trips` and `trip_members` models + Alembic migration, CRUD endpoints, and wire `WorkspaceScreen.tsx` trip list/creation to the backend.
3. **OTP & Password Recovery** *(optional)*: Add `otp_tokens` table and email service integration.
4. **Testing Baseline**: Add `pytest` for backend auth/trip endpoints and TypeScript/build CI checks.
