# Trip Fellow — Development Status

**Current Milestone**: Merged Auth/OTP/Sessions/Profile/Account Lifecycle + Interactive Draft Planner (`0008_auth_otp_sessions_profile`), Trip Roles, Invitations, Embedded Map, Shared Expenses, Gemini AI Itinerary & Dual-Channel Notifications/Open-Meteo Weather + Discord Setup Guide & Server Invite Link (`0005`–`0009`)

**Current Alembic Head**: `0009_add_discord_invite_url`
**Last Updated**: 2026-12-27

---

## 1. Completed Features

- **Docker & Environment Setup**
  - `src/compose.yaml` orchestrating `db` (PostgreSQL 16), `backend` (FastAPI), and `frontend` (Nginx + built Vite SPA) with automatic `alembic upgrade head` and `python -m app.core.seed`.
- **Auth, Sessions, Profile & Account Lifecycle (`0008_auth_otp_sessions_profile`, `auth.py`, `WorkspaceScreen.tsx`)**
  - Direct email registration (`POST /api/v1/auth/register`) creates an active local account (`is_verified=True`) and immediately sets the HTTP-only session cookie so users enter `/dashboard` right away (no OTP/SMTP required).
  - Argon2 email/password login + optional Google OAuth 2.0 + HTTP-only JWT session cookie (`tripfellow_session` with server-tracked `jti` in `auth_sessions`).
  - Persisted Profile & Preferences (`PATCH /api/v1/auth/me`: name, bio, avatar upload/URL, travel & notification preferences) and Change Password (`POST /api/v1/auth/change-password`).
  - Session revocation (`GET /api/v1/auth/sessions`, `POST /api/v1/auth/logout` with `scope: "current" | "all"`).
  - Account Deletion (`GET /api/v1/auth/me/deletion-check`, `DELETE /api/v1/auth/me` with password re-auth, `"DELETE"` phrase, inline Option 1 Manual / Option 2 Random Trip Leader transfer for shared led trips, direct zero-handoff deletion for Co-leaders & Members, solo-trip cleanup, session revocation, and PII anonymization).
- **Trips, 147-Place Catalog, Interactive Planner & Embedded Map (`locations.py`, `trips.py`, `activities.py`, `PlannerView.tsx`, `TripEmbeddedMap.tsx`)**
  - 147 curated Vietnamese places seeded idempotently across 5 cities with coordinate precedence (118 direct pairs, 29 address-anchored estimates marked on map/print).
  - Day-by-day Kanban board with FLIP drag-and-drop animations, manual Save/Discard draft bar (`unsaved-changes-bar` + leave-confirmation modal), Leader/Co-leader RBAC, activity comments, PDF print, JSON export/import (Append/Replace inside Planner), and `Create Trip -> Import Trip` (`ImportTripModal.tsx`, `POST /api/v1/trips/import-new`) to create a new trip directly from an exported JSON schedule.
- **Trip Buddies, Shareable & Email Invitations & Role Delegation (`0007_trip_roles_and_requests`, `TripBuddiesView.tsx`, `JoinTripPage.tsx`)**
  - Enforces 1 Leader and up to 2 Co-leaders, leadership transfer, member removal, email invitations (bell + Dashboard), moderated/open share links with QR code, and join/promotion approval workflows.
- **Shared Expenses & Personal Budget Sync (`0005_expenses_and_coords`, `expenses.py`, `app/expenses/`, `TripExpensesPanel.tsx`)**
  - PostgreSQL-backed `expenses`, `expense_splits`, and `expense_settlements` with full Add/Edit (`PATCH /api/v1/trips/{trip_id}/expenses/{expense_id}` emitting `EXPENSE_UPDATED` only on real changes) and Delete flows, `Equal | Exact | Percentage` split modes, multi-currency FX conversion (`VND`, `USD`, `EUR`, `GBP`, `JPY`, `KRW`, `SGD`, `THB`, `AUD` + custom rate override), live `my_spent / total_budget` progress, optimal settlements (exact DFS `<= 12` unsettled members with greedy fallback `> 12`), former-member debt settlement, `409 Conflict` overpayment/duplicate guards, destructive confirmation modals, search/payer/category/sort filtering, formula-safe CSV export, and Discord balance summary shortcut.
- **Gemini AI Itinerary Generation (`app/api/v1/ai.py`, `components/ai/*`)**
  - Trip requirement analysis, catalog filtering, itinerary preview, and single-notification trip creation (`POST /api/v1/ai/confirm-trip`).
- **Dual-Channel Notifications, Open-Meteo Weather Alerts & Discord Setup Guide/Invite Link (`0006_notifications_and_weather`, `0009_add_discord_invite_url`, `notifications.py`, `NotificationBell.tsx`, `TripNotificationsView.tsx`, `DiscordSetupGuideModal.tsx`)**
  - Persistent In-App notifications, optional SSRF-validated per-trip Discord Incoming Webhooks, optional validated Discord server invite link (`discord_invite_url`, editable by Trip Leader only, visible to all trip members as a one-click **"Join Discord Server"** button), accessible English Setup Guide modal (`DiscordSetupGuideModal.tsx`), Open-Meteo Forecast & Geocoding alerts via `APScheduler` (`ENABLE_SCHEDULER`), evening briefings, severe alert cooldowns, and manual trigger endpoints.
- **Automated Testing & Coverage Infrastructure (`scripts/testing_agents/`, `scripts/run_unit_tests.sh`, `scripts/run_system_tests.sh`)**
  - Backend pytest & coverage agent (`9` registered suites: `test_auth_unit.py`, `test_schedule_api.py`, `test_catalog_coordinates.py`, `test_buddies_expenses_map.py`, `test_expenses_api.py`, `test_expenses.py`, `test_ai_unit.py`, `test_notifications.py`, `test_weather_notifications.py`) and Frontend Vitest + Playwright harness (`12` registered unit suites incl. `routeMetrics.test.ts` and `TripEmbeddedMap.test.tsx`, plus 4 E2E spec files covering `UC 2.1` to `UC 2.25`).

---

## 2. Known Limitations & Remaining Follow-ups

- **Map accuracy**: The 29 estimated catalog pins use a deterministic offset near their address reference and have not been field-surveyed.
- **Expense Ledger Enhancements**: Persisted custom expense categories and receipt attachment storage remain pending.
- **Route Metrics (`UC 2.12`)**: Keyless OpenStreetMap OSRM road-network routing (real road distance, driving duration, street-following GeoJSON polyline, per-leg badges, automatic Haversine fallback) and multi-stop Google Maps Directions links are implemented in `TripEmbeddedMap.tsx` (`lib/routeMetrics.ts`); paid Mapbox turn-by-turn routing remains optional.
- **UI Primitives**: `shadcn/ui` and Radix UI are in the target stack but not yet installed in `src/frontend/package.json`.
