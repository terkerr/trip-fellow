# Trip Fellow — Teammate AI Agent Handoff Guide (PA5 Part 2)

> **Audience**: AI coding agents and human teammates completing the final **9 Use Cases** of Trip Fellow for PA5 (`UC 2.4, 2.5, 2.6, 2.11, 2.12, 2.14, 2.23, 2.24, 2.25`).
> **Prerequisite Reading**: Also read [docs/agents/AGENTS.md](./AGENTS.md) (especially **Section 8: Automated Testing & Testing Agent Standard**), [docs/agents/ARCHITECTURE.md](./ARCHITECTURE.md), [docs/agents/DATABASE.md](./DATABASE.md), and [docs/agents/DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md).

---

## 1. Baseline Already Completed (17 / 26 UCs — Do NOT Regress)

As of **PA5 Part 1** (`feature/schedule`, Alembic head `0006_planner_extensions_tables`), **17 of 26 Use Cases** are fully implemented end-to-end (database, FastAPI API, React UI, automated unit tests with mocks, and `>= 5` Playwright E2E scenarios per UC = **85 passing automated E2E scenarios**, `65.38%` functional coverage, plus **5 pre-written skipped Playwright E2E scenarios** ready for `UC 2.12`):

| Domain | Completed Use Cases | Key Modules (Do Not Break) |
| --- | --- | --- |
| **Auth, Security, Profile & Account Lifecycle** | `UC 2.1`, `UC 2.2`, `UC 2.3`, `UC 2.7`, `UC 2.8`, `UC 2.21`, `UC 2.22` | `app/api/v1/auth.py`, `app/api/deps.py`, `app/core/security.py`, `app/services/email.py`, `app/models/auth.py`, `LoginPage.tsx`, `RegisterPage.tsx`, `ForgotPasswordPage.tsx`, `ProtectedRoute.tsx`, `WorkspaceScreen.tsx` (Profile/Security/Delete/Logout) |
| **Trips, Place Catalog, Kanban Planner, Comments, Export/Import** | `UC 2.9`, `UC 2.10`, `UC 2.17`, `UC 2.19`, `UC 2.20` | `app/api/v1/locations.py`, `app/api/v1/trips.py`, `app/api/v1/activities.py`, `app/core/seed.py`, `CreateTripModal.tsx`, `PlannerView.tsx`, `ActivityModal.tsx`, `EditTripModal.tsx`, `scheduleUtils.ts` |
| **Smart Planner Extensions & Offline Sync** | `UC 2.13`, `UC 2.15`, `UC 2.16`, `UC 2.18`, `UC 2.26` | `app/api/v1/planner_extensions.py`, `app/services/{weather,ai_planner}.py`, `app/models/planner.py`, `AiItineraryModal.tsx`, `stores/offlineStore.ts`, `PlannerView.tsx`, `WorkspaceScreen.tsx` (Sync Center) |

### Current Database & Alembic State
- **Current Alembic Head**: `0006_planner_extensions_tables`
- **Linear Revision Chain**:
  `0001_create_users` → `0002_create_schedule_tables` → `0003_seed_locations` → `0004_add_trip_code` → `0005_auth_otp_sessions_profile` → `0006_planner_extensions_tables`
- **Existing Tables (10)**: `users`, `otp_tokens`, `auth_sessions`, `locations` (98 seeded Vietnamese places with deterministic coordinates), `trips`, `trip_members`, `activities`, `activity_comments`, `weather_alerts`, `ai_prompt_logs`.
- **Deferred Prototype Tabs**: Isolated cleanly in `src/frontend/src/components/prototype/DeferredWorkspaceTabs.tsx` (`DeferredExpensesTab`, `DeferredBuddiesTab`, `DeferredLeaveTripTab`) so teammates can replace them cleanly without disturbing completed tabs.

---

## 2. Remaining Workstream A — Shared Expenses & Debt Settlement

- **Owner**: **Trần Viết Bảo**
- **Target Use Cases (5)**:
  - `UC 2.4` — Manage Custom Expense Categories
  - `UC 2.6` — Calculate Optimal Debt Settlement
  - `UC 2.11` — Manage Shared Expenses
  - `UC 2.24` — Mark Debt as Settled
  - `UC 2.25` — Split Shared Expense Unequally (`equal`, `exact`, `percentage`)
- **Functional Coverage Impact**: Adds `+5` UCs (`+19.23%`). Combined with Part 1 (`17/26`), this reaches **22/26 = `84.62%`** (exceeding the `>= 80%` PA5 requirement).

### A.1 Database Migration & Models
1. Always check current head first:
   ```bash
   cd src/backend && .venv/bin/alembic heads
   ```
2. Create `src/backend/app/models/expense.py` and export all models in `src/backend/app/models/__init__.py`.
3. Create Alembic migration `0007_create_expense_tables.py` with `down_revision` set to the current `alembic head` (`0006_planner_extensions_tables`, or the latest merged head if Workstream B lands first).
4. Required tables & key columns:
   - **`expense_categories`**:
     - `category_id` (UUID PK), `trip_id` (UUID FK → `trips.trip_id` ON DELETE CASCADE, indexed), `name` (VARCHAR 100), `icon` (VARCHAR 50), `is_default` (BOOL default `False`), `is_archived` (BOOL default `False`), `created_by` (UUID FK → `users.user_id` ON DELETE SET NULL, nullable), `created_at` (TIMESTAMPTZ).
     - Enforce case-insensitive uniqueness per active trip + max 20 custom categories using `app.expenses.validation.validate_custom_category`.
   - **`expenses`**:
     - `expense_id` (UUID PK), `trip_id` (UUID FK → `trips.trip_id` ON DELETE CASCADE, indexed), `paid_by` (UUID FK → `users.user_id` ON DELETE RESTRICT), `category_id` (UUID FK → `expense_categories.category_id` ON DELETE RESTRICT), `description` (VARCHAR 255), `original_amount` (NUMERIC 14,2), `original_currency` (VARCHAR 10), `exchange_rate` (NUMERIC 14,6 default `1.0`), `converted_minor` (BIGINT — trip base currency minor units from `convert_expense`), `split_type` (VARCHAR 20: `"equal" | "exact" | "percentage"`), `receipt_url` (TEXT nullable), `incurred_at` (DATE), `version` (INT default `1`), `created_at` / `updated_at` (TIMESTAMPTZ).
   - **`expense_splits`**:
     - `split_id` (UUID PK), `expense_id` (UUID FK → `expenses.expense_id` ON DELETE CASCADE, indexed), `user_id` (UUID FK → `users.user_id` ON DELETE RESTRICT), `amount_minor` (BIGINT), `percentage` (NUMERIC 6,2 nullable).
     - Unique constraint on `(expense_id, user_id)`.
   - **`debt_settlements`**:
     - `settlement_id` (UUID PK), `trip_id` (UUID FK → `trips.trip_id` ON DELETE CASCADE, indexed), `debtor_id` (UUID FK → `users.user_id` ON DELETE RESTRICT), `creditor_id` (UUID FK → `users.user_id` ON DELETE RESTRICT), `amount_minor` (BIGINT), `payment_method` (VARCHAR 50), `payment_date` (DATE), `reference` (VARCHAR 255 nullable), `recorded_by` (UUID FK → `users.user_id`), `status` (VARCHAR 20: `"confirmed" | "reversed"`), `reversed_by` (UUID nullable), `reversed_at` (TIMESTAMPTZ nullable), `created_at` (TIMESTAMPTZ).

### A.2 Backend Router & Pure Domain Wiring
Already implemented & unit-tested (**91%+** coverage in `tests/test_expenses.py`):
- `src/backend/app/expenses/money.py`: `convert_expense()`, `allocate_split()`, `ExchangeRateUnavailable`, `SplitTotalMismatch`
- `src/backend/app/expenses/settlements.py`: `compute_member_balances()`, `compute_optimal_transfers()`, `confirm_settlement()`, `reverse_settlement()`, `InvalidLedger`, `SettlementConflict`
- `src/backend/app/expenses/validation.py`: `validate_expense_details()`, `validate_custom_category()`, `MAX_CUSTOM_CATEGORIES`

Create `src/backend/app/schemas/expense.py` and `src/backend/app/api/v1/expenses.py`, then register `expenses.router` in `src/backend/app/main.py`:
- `GET /api/v1/trips/{trip_id}/expense-categories` & `POST / PATCH / DELETE .../expense-categories/{category_id}` (`UC 2.4`)
- `GET /api/v1/trips/{trip_id}/expenses` & `POST / PATCH / DELETE .../expenses/{expense_id}` (`UC 2.11`, `UC 2.25` — delegate conversion & split math directly to `app.expenses.money` and `app.expenses.validation`; support `trip_code` or UUID via `get_trip_and_membership` from `app/api/v1/trips.py`)
- `GET /api/v1/trips/{trip_id}/settlements` (`UC 2.6` — returns per-member balances, minimal optimal transfer list, and audit history using `app.expenses.settlements`)
- `POST /api/v1/trips/{trip_id}/settlements` & `POST /api/v1/trips/{trip_id}/settlements/{settlement_id}/reverse` (`UC 2.24` — enforce actor is debtor, creditor, or trip leader)

### A.3 Frontend Wiring & Removing Temporary Exclusions
1. Add `expensesApi` and TypeScript interfaces to `src/frontend/src/lib/api.ts`.
2. Wire `src/frontend/src/components/expenses/ExpensesView.tsx` and `ExpenseLedgerView.tsx` (currently presentational components in `src/frontend/src/components/expenses/`) to TanStack Query mutations/queries for adding/editing/deleting expenses, uneven splits (`equal` / `exact` / `percentage` with live discrepancy validation), custom category CRUD, optimal transfer cards, and Mark as Settled / Reverse modals.
3. Replace `<DeferredExpensesTab ... />` in `src/frontend/src/WorkspaceScreen.tsx` with the live `<ExpensesView ... />`.
4. **Important — Re-enable Coverage Tracking**: Once wired, remove `"src/components/expenses/**"` from exclusions in `src/frontend/vitest.config.ts`, `src/frontend/vite.config.ts`, and `src/frontend/.nycrc.json`, and remove `--exclude-prefix "app/expenses/"` from `scripts/run_system_tests.sh`.

---

## 3. Remaining Workstream B — Collaboration, Members & Notifications

- **Owner**: **Hoàng Đức Thịnh**
- **Target Use Cases (3)**:
  - `UC 2.5` — Manage Workspace Members & Roles (invite via link/email/8-digit `trip_code`, join, promote/demote leader/member, remove member)
  - `UC 2.14` — Receive Notifications (real-time/polling in-app notification feed, unread badge, mark single/all read, respect user `notification_preferences`)
  - `UC 2.23` — Leave Trip & Transfer Leader Role (mandatory leader handoff before sole leader can leave a multi-member trip; solo leader leave/archive handling)
- **Functional Coverage Impact**: Adds `+3` UCs (`+11.54%`). Together with Part 1, Workstream A, and Workstream C (`UC 2.12`), pushes total functional coverage to **26/26 = `100.0%`**.

### B.1 Database Migration & Models (Parallel Migration Safety!)
1. Always inspect current Alembic heads before creating a migration:
   ```bash
   cd src/backend && .venv/bin/alembic heads
   ```
   - If Workstream A has NOT merged yet, set `down_revision = "0006_planner_extensions_tables"`.
   - If Workstream A and B create parallel revisions branching from `0006`, when merging branches run:
     ```bash
     cd src/backend && .venv/bin/alembic merge heads -m "merge_expenses_and_collab_heads"
     ```
     and verify `test_alembic_migration_chain_is_linear_and_valid` passes (`len(heads) == 1`).
2. Create `src/backend/app/models/notification.py` (export in `app/models/__init__.py`) and migration `0007_create_notifications_and_invites.py` (or `0008_...` if after Workstream A):
   - **`notifications`**:
     - `notification_id` (UUID PK), `user_id` (UUID FK → `users.user_id` ON DELETE CASCADE, indexed), `trip_id` (UUID FK → `trips.trip_id` ON DELETE CASCADE, nullable), `type` (VARCHAR 50: `"member_joined" | "role_changed" | "member_removed" | "activity_updated" | "comment_added" | "expense_logged" | "debt_settled" | "weather_alert"`), `title` (VARCHAR 255), `body` (TEXT), `link_path` (VARCHAR 255 nullable), `is_read` (BOOL default `False`, indexed), `created_at` (TIMESTAMPTZ, indexed).
   - *(Optional)* **`trip_invitations`** (if tracking email invites with expiry/revocation in addition to `trips.invite_token` and `trips.trip_code`): `invite_id`, `trip_id` FK, `invited_email`, `invited_by` FK, `token` (unique), `status` (`"pending" | "accepted" | "revoked"`), `expires_at`, `created_at`.

### B.2 Backend Routers & Notification Triggers
Create `src/backend/app/schemas/collaboration.py`, `src/backend/app/services/notifications.py` (`emit_trip_notification(...)` helper that checks each recipient's `user.notification_preferences["trip_updates"]`), `src/backend/app/api/v1/members.py`, and `src/backend/app/api/v1/notifications.py` (register both in `app/main.py`):
- **Member & Role Endpoints (`UC 2.5`, `UC 2.23`)**:
  - `GET /api/v1/trips/{trip_id}/members` — list members with roles, emails, avatar, join timestamps.
  - `POST /api/v1/trips/join` — join by `invite_token` or 8-digit `trip_code` (idempotent if already member; prevents duplicate join).
  - `POST /api/v1/trips/{trip_id}/invite/regenerate` — leader rotates `invite_token`.
  - `PATCH /api/v1/trips/{trip_id}/members/{user_id}/role` — leader promotes/demotes `"leader" | "member"` (prevent demoting the sole remaining leader).
  - `DELETE /api/v1/trips/{trip_id}/members/{user_id}` — leader removes another member (block removing self via this endpoint; emit notification).
  - `POST /api/v1/trips/{trip_id}/leave` — member leaves directly; if caller is the **sole leader** of a multi-member trip, require `new_leader_id` in payload (return `400/409` if omitted or invalid), atomically promote `new_leader_id` to `"leader"`, then remove caller.
- **Notification Endpoints (`UC 2.14`)**:
  - `GET /api/v1/notifications` (`unread_only`, `limit`, `offset`) — returns `{ unread_count, items }`.
  - `PATCH /api/v1/notifications/{notification_id}/read` — marks single notification read (enforces ownership).
  - `POST /api/v1/notifications/read-all` — marks all caller notifications read.
- **Trigger Hooks**: Call `emit_trip_notification(...)` from member join/role/remove/leave, `activities.py` comment creation, and (when integrated) `expenses.py`.

### B.3 Frontend Wiring & Removing Prototype Tabs
1. Add `membersApi` and `notificationsApi` to `src/frontend/src/lib/api.ts`.
2. Add a `/join/:token` route (or Join Trip modal on `/trip`) wired to `membersApi.join`.
3. Replace `<DeferredBuddiesTab ... />` and `<DeferredLeaveTripTab ... />` in `src/frontend/src/WorkspaceScreen.tsx` with live components (`MembersView.tsx`, `LeaveTripModal.tsx`) and wire the top-navbar notification bell badge & dropdown panel to `notificationsApi` (with TanStack Query refetch).
4. Once both Workstreams A & B have replaced all deferred prototype tabs, delete `src/frontend/src/components/prototype/DeferredWorkspaceTabs.tsx` and remove `"src/components/prototype/**"` from coverage exclusions.

---

## 4. Remaining Workstream C — Route Metrics & Mapping (`UC 2.12`)

- **Owner**: **Diệp Minh Khánh Tuân**
- **Target Use Case (1)**:
  - `UC 2.12` — View Route Metrics & Mapping
- **Pre-Built Infrastructure Ready to Use**:
  - **Database**: No new migration needed! `locations.latitude` / `locations.longitude` are already backfilled deterministically for all 98 seeded Vietnamese places (migration `0006` + `app/core/seed.py`), and `activities.transit_distance_km` / `activities.transit_duration_mins` already exist in `activities`.
  - **Environment Variable**: `MAPBOX_ACCESS_TOKEN` is already declared in `src/backend/app/core/config.py` and `src/.env.example`.
  - **Pre-Written System Autotests (Ready to Unskip)**: All **5 Playwright E2E acceptance scenarios** (`[E2E-UC2.12-01]` through `[E2E-UC2.12-05]`) are already written and waiting inside `src/frontend/e2e/planner_extensions_offline.spec.ts` (currently wrapped in `test.describe.skip(...)`).

### C.1 Backend Implementation Blueprint
1. Create `src/backend/app/services/routing.py` implementing:
   - `haversine_km(lat1, lon1, lat2, lon2)` deterministic fallback (with road factor & speed estimates for `driving` vs `walking` so walking ETA > driving ETA).
   - Optional Mapbox Directions API call (`https://api.mapbox.com/directions/v5/mapbox/{profile}/{coords}`) when `settings.MAPBOX_ACCESS_TOKEN` is set, with graceful fallback (`provider = "haversine_fallback"`, `fallback_notice`) on timeout/error.
   - Persist `transit_distance_km` and `transit_duration_mins` onto each geocoded `Activity`, while collecting custom stops without coordinates in `missing_coordinate_stops` instead of failing.
2. Add Pydantic schemas (`RouteStopMetric`, `RouteLegMetric`, `DayRouteSummary`, `TripRoutesResponse`) in `src/backend/app/schemas/planner.py` and register `GET /api/v1/trips/{trip_id}/routes` (`mode: Literal["driving", "walking"]`, optional `day_index: int | None`) in `src/backend/app/api/v1/planner_extensions.py` (enforcing trip membership `403` and day-bounds `422`).
3. Add backend unit tests (Normal + BVA + Error + mocked Mapbox success/timeout) in `src/backend/tests/test_planner_extensions_unit.py` and register `app/services/routing.py` + `"UC 2.12"` in `scripts/testing_agents/components_manifest.json`.

### C.2 Frontend Implementation Blueprint & Unskipping E2E Tests
1. Add `plannerExtensionsApi.getRoutes(tripId, { mode, day_index })` and TypeScript response types to `src/frontend/src/lib/api.ts`.
2. In `src/frontend/src/components/schedule/PlannerView.tsx`:
   - Add `routeMode` (`"driving" | "walking"`) toggle buttons (`Driving`, `Walking`) in `planner-controls`.
   - Query `plannerExtensionsApi.getRoutes(trip.trip_id, { mode: routeMode })` and invalidate `["trip-routes", trip.trip_id]` in `refreshTrip()`.
   - Render `data-testid="route-day-metric"` (`"<km> km · <mins> min (<mode>)"`), `data-testid="route-metrics-summary"` with leg rows (`data-testid="route-leg-row"`), and missing-coordinate notice (`data-testid="missing-coords-notice"`), plus per-stop coordinates & transit metrics in `data-testid="expanded-route-view"`.
3. Add frontend unit tests in `src/frontend/src/lib/__tests__/api.test.ts` and `src/frontend/src/components/schedule/__tests__/PlannerView.test.tsx`.
4. **Activate Pre-Written System Autotests**:
   - In `src/frontend/e2e/planner_extensions_offline.spec.ts`, change `test.describe.skip("UC 2.12 ..."` → `test.describe("UC 2.12 — View Route Metrics & Mapping"`.
   - In `src/frontend/e2e/functional_coverage_map.json`, flip `UC 2.12` `"status": "pending"` → `"implemented"`.
   - Run `./scripts/run_system_tests.sh e2e/planner_extensions_offline.spec.ts` to verify all 5 `[E2E-UC2.12-01..05]` scenarios turn green!

---

## 5. Mandatory Automated Testing Checklist for Teammate Agents (Step-by-Step)

Per `docs/agents/AGENTS.md` (Section 8) and `PA5-24C01.pdf`, **every PR must pass BOTH automated Unit and System testing gates** before merge.

### Step 1 — Add Unit Tests (Normal + BVA + Error + Mocks)
1. **Backend (`src/backend/tests/`)**:
   - Create `tests/test_expenses_api_unit.py` (Workstream A) and/or `tests/test_collaboration_notifications_unit.py` (Workstream B).
   - Tag every test with `@pytest.mark.normal`, `@pytest.mark.bva`, and `@pytest.mark.error` (every registered component MUST cover all 3 categories).
   - Mock external dependencies (FX rate providers, email/notification dispatchers) with `monkeypatch` / `unittest.mock.patch`.
   ```python
   import pytest

   @pytest.mark.normal
   def test_create_shared_expense_normal(client):
       ...

   @pytest.mark.bva
   @pytest.mark.parametrize("pct_sum,expected_status", [(99.99, 422), (100.0, 201), (100.01, 422)])
   def test_percentage_split_boundary(client, pct_sum, expected_status):
       ...

   @pytest.mark.error
   def test_non_member_expense_forbidden_403(client):
       ...
   ```
2. **Frontend (`src/frontend/src/**/__tests__/`)**:
   - Create unit test files using Vitest + React Testing Library + `vi.mock("@/lib/api", ...)`.
   - Prefix test titles with `[normal]`, `[bva]`, and `[error]`:
   ```ts
   describe("ExpensesView (UC 2.4, 2.6, 2.11, 2.24, 2.25)", () => {
     it("[normal] renders ledger, logs shared expense, and confirms settlement", async () => { ... })
     it("[bva] enforces exact/percentage 100% split sum and 20-category limit", async () => { ... })
     it("[error] displays API validation and 403/409 errors cleanly", async () => { ... })
   })
   ```
3. **Register Your Component in `scripts/testing_agents/components_manifest.json`**:
   Add entries under `"backend_components"` and `"frontend_components"` so the reusable unit testing agents automatically discover, run, and validate tag coverage for your modules:
   ```json
   {
     "id": "backend-expenses-api",
     "name": "Shared Expenses, Custom Categories & Settlement REST API",
     "use_cases": ["UC 2.4", "UC 2.6", "UC 2.11", "UC 2.24", "UC 2.25"],
     "source_files": ["app/api/v1/expenses.py", "app/schemas/expense.py"],
     "test_file": "tests/test_expenses_api_unit.py",
     "requires_mocks": true
   }
   ```

### Step 2 — Add Playwright E2E System Tests (`>= 5` Scenarios per UC)
1. Create a new spec file under `src/frontend/e2e/`:
   - Workstream A: `src/frontend/e2e/expenses_settlement.spec.ts` (**`>= 25` scenarios** across `UC 2.4, 2.6, 2.11, 2.24, 2.25`)
   - Workstream B: `src/frontend/e2e/collaboration_notifications.spec.ts` (**`>= 15` scenarios** across `UC 2.5, 2.14, 2.23`)
2. **CRITICAL**: Always import `{ expect, test }` from `"./fixtures/coverage"` (NEVER directly from `"@playwright/test"`) so Istanbul `window.__coverage__` is automatically collected into `.nyc_output/`.
3. **CRITICAL**: Prefix every test title with `[E2E-UC<id>-<nn>]` so `system_coverage_report.mjs` maps it automatically:
   ```ts
   import { expect, test } from "./fixtures/coverage"

   test.describe("UC 2.11 — Manage Shared Expenses", () => {
     test("[E2E-UC2.11-01] Log a shared expense and verify updated trip total across reload", async ({ page }) => {
       ...
     })
     // ... at least 5 scenarios: E2E-UC2.11-01 through E2E-UC2.11-05
   })
   ```
4. Register all new scenario IDs and flip `"status": "implemented"` in `src/frontend/e2e/functional_coverage_map.json`:
   - Current Part 1 baseline: **17 / 26 UCs (`65.38%`)** (`85` passing + `5` pre-written skipped for `UC 2.12`)
   - After Workstream C (`UC 2.12`): **18 / 26 UCs (`69.23%`)** (`90` passing)
   - After Workstream A (`Expenses`): **22–23 / 26 UCs (`84.62%–88.46%`)** (exceeds PA5 `>= 80%` gate)
   - After Workstreams A + B + C: **26 / 26 UCs (`100.0%`)**

### Step 3 — Run the Single-Command Verification Gates Before Opening a PR
Run all three checks from the repository root and confirm **exit code 0**:

```bash
# 1. TypeScript type-check & production Vite build
cd src/frontend && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vite build && cd ../..

# 2. Separate Automated Unit Testing Gate (Backend + Frontend, strict Normal/BVA/Error tags, >= 80% stmts each)
STRICT_UNIT_TAGS=true ./scripts/run_unit_tests.sh

# 3. Separate Automated System & UI Testing Gate (Playwright + FastAPI coverage.py + Vite Istanbul/NYC, >= 80% stmts each)
./scripts/run_system_tests.sh
```

Verify the generated reports (git-ignored under `reports/`) before opening your PR:
- `reports/unit_testing_agent_report.md` — BOTH Backend & Frontend Unit Statement Coverage **`>= 80%`** (with Method & Branch metrics reported) and 0 tag warnings.
- `reports/system_testing_report.md` — ALL Playwright scenarios passing, Functional Coverage **`>= 80%`** (`100%` when both A & B land), and BOTH Backend & Frontend System Statement Coverage **`>= 80%`** (with Method & Branch metrics reported).
- HTML drill-down reports: `reports/coverage/{backend-unit,frontend-unit,backend-system,frontend-system}/index.html`.
