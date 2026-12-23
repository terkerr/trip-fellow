# Trip Fellow — Development Status

**Current Milestone**: **PA5 Part 1 Complete** — Automated Testing Harness, Auth/Account Lifecycle, Weather Alerts, AI Itinerary, Offline Sync & Teammate Handoff (**17 / 26 Use Cases Implemented & Verified**)  
**Current Alembic Head**: `0006_planner_extensions_tables`  
**Last Updated**: 2026-12-23

---

## 1. Completed Features (17 / 26 Use Cases — Verified End-to-End)

### A. Shared Automated Testing & Coverage Infrastructure (PA5 Section 8)
- **Backend Unit Testing Agent (`scripts/testing_agents/backend_unit_agent.py`)**: Runs `pytest` under `coverage.py --branch`, verifies `normal`/`bva`/`error` markers per registered component in `scripts/testing_agents/components_manifest.json`, computes AST-based Python method coverage (`py_coverage_metrics.py`), and enforces `>= 80%` statement coverage.
- **Frontend Unit Testing Agent (`scripts/testing_agents/frontend_unit_agent.mjs`)**: Runs `Vitest` + `@vitest/coverage-v8` + React Testing Library, validates `[normal]`/`[bva]`/`[error]` test tags, enforces `>= 80%` statement coverage, and emits `reports/unit_testing_agent_report.{json,md}`.
- **Playwright System & UI Testing Harness (`scripts/run_system_tests.sh` & `scripts/testing_agents/system_coverage_report.mjs`)**: Runs FastAPI under `coverage run --branch --source=app`, serves Vite with `VITE_COVERAGE=true` (`vite-plugin-istanbul`), executes Playwright via `e2e/fixtures/coverage.ts` (capturing `window.__coverage__` into `.nyc_output/`), computes `Functional coverage = (tested / total) * 100%` against `src/frontend/e2e/functional_coverage_map.json`, and outputs separate system coverage HTML/JSON/MD reports.

### B. Auth, Login, Security, Profile & Account Lifecycle (`UC 2.1, 2.2, 2.3, 2.7, 2.8, 2.21, 2.22`)
Resolved open PA4 defects **`BUG-01`**, **`BUG-02`**, and **`BUG-07`**:
- **Alembic `0005_auth_otp_sessions_profile.py`**: Added `otp_tokens` and `auth_sessions` tables; extended `users` with `bio`, `travel_preferences`, `notification_preferences`, `deleted_at`, and `TEXT` `avatar_url`.
- **`UC 2.1` (`BUG-01`)**: Email registration creates unverified account + 6-digit OTP (10-min expiry, 5-attempt lockout), optional SMTP with deterministic local dev/test delivery, `POST /api/v1/auth/verify-otp` and `POST /api/v1/auth/resend-otp`, and 6-digit OTP UI step in `RegisterPage.tsx`.
- **`UC 2.2`**: Email/password Argon2 login + optional Google OAuth 2.0 + HTTP-only session cookie (`tripfellow_session`), anti-enumeration errors, password clearing on failure.
- **`UC 2.3` (`BUG-02`)**: `"Forgot password?"` link on `LoginPage.tsx` → `/forgot-password` 2-step recovery OTP (`POST /api/v1/auth/forgot-password` & `/reset-password`) revoking all existing active sessions.
- **`UC 2.7` & `UC 2.8`**: Real profile view (`created_at` join month/year, verified badge, initials fallback), `PATCH /api/v1/auth/me` (name, avatar, bio, travel & notification preferences), and `POST /api/v1/auth/change-password`.
- **`UC 2.21` (`BUG-07`)**: JWT `jti` checked against `auth_sessions` on every authenticated request; `GET /api/v1/auth/sessions` and `POST /api/v1/auth/logout` with `scope: "current" | "all"`.
- **`UC 2.22`**: `GET /api/v1/auth/me/deletion-check` and `DELETE /api/v1/auth/me` (password re-auth + `"DELETE"` phrase + leader guard blocking deletion while sole leader of an active multi-member trip + session revocation & PII anonymization).

### C. Trips, Place Catalog, Interactive Planner, Comments & Export/Import (`UC 2.9, 2.10, 2.17, 2.19, 2.20`)
- 98 curated Vietnamese places seeded idempotently across 5 cities (`DaLat`, `HaNoi`, `Hue`, `NhaTrang`, `VungTau`) with deterministic coordinates backfilled in `0006`.
- Trip creation (empty or catalog-populated), 8-digit numeric `trip_code`, interactive day-by-day Kanban board, drag-and-drop / up-down / cross-day reordering, overlap warning, optimistic concurrency (`version` → `409`), leader RBAC (`403`), persisted activity comments, PDF print & JSON schema-v1 export/import (Append & Replace modes).

### D. Smart Planner Extensions & Offline Sync (`UC 2.13, 2.15, 2.16, 2.18, 2.26`)
- **Alembic `0006_planner_extensions_tables.py`**: Added `weather_alerts` and `ai_prompt_logs` tables and backfilled coordinates for catalog `locations` (also ready for `UC 2.12` Route Metrics in Workstream C).
- **`UC 2.13` Weather Alerts**: `GET /api/v1/trips/{trip_id}/weather` & `PATCH .../weather/{alert_id}/dismiss` (OpenWeather or deterministic seasonal fallback; outdoor-only rain/storm flagging; >7-day extended horizon notice; persisted dismissal; respects Profile `weather_alerts` mute preference).
- **`UC 2.15` & `UC 2.16` AI Itinerary Generation & Selective Import**: `POST /api/v1/trips/{trip_id}/ai-generate` (input validation, prompt-injection guard, daily quota, `ai_prompt_logs` persistence, LLM or 98-location catalog fallback) & `POST /api/v1/trips/{trip_id}/ai-import` (leader-only selective subset import in `append` or `replace` mode via `AiItineraryModal.tsx`).
- **`UC 2.18` & `UC 2.26` Offline Viewing Mode & Reconnection Sync**: `src/frontend/src/stores/offlineStore.ts` caches trips/details in `localStorage`, switches gracefully to cached read-only/queued mode offline, disables online-only controls, clears cache on sign-out, queues offline create/update/delete activity mutations, and replays them in `Sync Center` on reconnect with `409` conflict resolution (`Keep Local` / `Use Server`).

---

## 2. Verified Automated Test & Coverage Results (2026-12-23)

| Verification Layer | Command | Tests Passed | Statement Coverage (Gate `>= 80%`) | Method Coverage | Branch Coverage |
| --- | --- | :---: | :---: | :---: | :---: |
| **Backend Unit Testing Agent** | `STRICT_UNIT_TAGS=true ./scripts/run_unit_tests.sh` | `62 / 62` | **`94.00%`** (2163/2301) | `96.27%` (129/134) | `78.54%` (421/536) |
| **Frontend Unit Testing Agent** | `STRICT_UNIT_TAGS=true ./scripts/run_unit_tests.sh` | `30 / 30` | **`81.16%`** | `74.25%` | `77.61%` |
| **Backend System Testing (Playwright)** | `./scripts/run_system_tests.sh` | `85 / 85` *(+5 skipped `UC 2.12`)* | **`84.63%`** (1740/2056) | `86.55%` (103/119) | `57.11%` (249/436) |
| **Frontend System Testing (Playwright)** | `./scripts/run_system_tests.sh` | `85 / 85` *(+5 skipped `UC 2.12`)* | **`81.78%`** | `74.26%` | `80.49%` |
| **Functional Coverage (`UC 2.1–2.26`)** | `functional_coverage_map.json` | `17 / 26 UCs` | **`65.38%`** (`>= 5` scenarios/UC; `100%` after Workstreams A, B & C) | — | — |

---

## 3. Remaining Features (9 / 26 Use Cases — Handed Off in [TEAM_HANDOFF.md](./TEAM_HANDOFF.md))

Deferred prototype UI tabs are isolated cleanly in `src/frontend/src/components/prototype/DeferredWorkspaceTabs.tsx` so teammates can replace them without touching completed features:

1. **Workstream A — Shared Expenses & Debt Settlement (`UC 2.4, 2.6, 2.11, 2.24, 2.25`, Owner: Trần Viết Bảo)**:
   - Pure backend domain math (`app/expenses/{money,settlements,validation}.py`, 37 passing unit tests) and presentational `src/frontend/src/components/expenses/ExpensesView.tsx` already exist; pending DB migration (`expense_categories`, `expenses`, `expense_splits`, `debt_settlements`), REST API (`app/api/v1/expenses.py`), frontend API wiring, and Playwright E2E scenarios (`>= 25`).
2. **Workstream B — Collaboration, Members & Notifications (`UC 2.5, 2.14, 2.23`, Owner: Hoàng Đức Thịnh)**:
   - Pending `notifications` migration, invite/join/role/remove/leave + notification REST endpoints, notification trigger hooks, live UI wiring (replacing `DeferredBuddiesTab` & `DeferredLeaveTripTab`), and Playwright E2E scenarios (`>= 15`).
3. **Workstream C — Route Metrics & Mapping (`UC 2.12`, Owner: Diệp Minh Khánh Tuân)**:
   - Catalog location coordinates (`0006`) and `activities.transit_distance_km` / `transit_duration_mins` columns are ready, and all **5 Playwright E2E scenarios (`[E2E-UC2.12-01..05]`)** are pre-written (skipped) in `src/frontend/e2e/planner_extensions_offline.spec.ts`. Pending `app/services/routing.py`, `GET /api/v1/trips/{trip_id}/routes`, and `PlannerView.tsx` Route Metrics UI wiring.

---

## 4. Known Environment Notes

- **Optional External APIs**: Google OAuth, SMTP, Mapbox, OpenWeather, and LLM are fully integrated with mocked unit tests and deterministic local fallbacks; live third-party calls activate automatically whenever the corresponding credentials are populated in `src/.env`.
- **Docker Verification**: Local workstation runs without Docker daemon; all backend/frontend builds, migrations (`test_alembic_migration_chain_is_linear_and_valid`), unit testing agents, and full 90-scenario Chromium Playwright system tests were verified natively on 2026-12-23.
