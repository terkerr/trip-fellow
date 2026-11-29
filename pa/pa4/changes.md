# Revision History & Changelog

Project: **Trip Fellow (Team 8 / Group 08)**  
Repository: [https://github.com/terkerr/trip-fellow](https://github.com/terkerr/trip-fellow)

## [29/11/2026] — PA4 Changes vs. PA3

### 1. Documentation & Design (`pa/pa4/`, `docs/`)
Compared to PA3 (`rup_sad.docx`, `TripFellow-UI-Design-v1.0.pdf`, `Use-case Specs` v2.0, `Database.png`):
* **Software Architecture (`TripFellow-SAD-v2.0.pdf`, `.docx`):** Aligned with the implemented **React 19 + TypeScript + Vite 8 + FastAPI + SQLAlchemy 2 + PostgreSQL 16 + Docker Compose** stack; completed Sections 5–6, UC 2.1–2.26 diagrams, component class diagrams, and 16-table target ERD.
* **UI Design (`TripFellow-UI-Design-v2.0.pdf`):** Added Option 2 alternatives and standardized core screens on the Nordic cobalt / ocean blue + sunlit amber / terracotta system (Option 2 selected); covered UC 2.1–2.26 including OTP/password recovery, multiday Kanban planner, AI preview, collaboration/profile, and lifecycle/sync flows.
* **Use-Case Specs (`docs/requirements/TripFellow-Use-Case-Specs-v2.1.pdf`, `.docx`):** Expanded from 20 to **26 use cases** (added UC 2.21–2.26: *Log Out*, *Delete Account*, *Leave Trip & Transfer Leader Role*, *Mark Debt as Settled*, *Split Shared Expense Unequally*, *Sync Changes After Reconnection*).
* **Weekly Reports:** Added `Weekly Report (15-22 Nov 2026).pdf` and `Weekly Report (22-29 Nov 2026).pdf`.
* **Testing Docs:** Added `TripFellow-Test-Plan-v1.0.pdf` (`.docx`), `TripFellow-Test-Cases-v1.0.pdf` and `TripFellow-Test-Report-v1.0.pdf`.

### 2. Implemented Features
PA3 contained design/spec documents only; PA4 added source code across three feature branches (`feature/schedule`, `feature/trip-routing-and-code`, `feature/expenses`):
* **`feature/schedule` (UC 2.1, 2.2, 2.7, 2.9, 2.10, 2.17, 2.19, 2.20, 2.21):** Implemented Auth (Argon2 + HTTP-only JWT cookies, optional Google OAuth), PostgreSQL migrations `0001`–`0003` with 98 seeded Vietnamese catalog places (`DaLat`, `HaNoi`, `Hue`, `NhaTrang`, `VungTau`), trip & itinerary CRUD, drag-and-drop day reordering, leader RBAC, optimistic `version` locking, comments, JSON export/import, and the React planner workspace (`WorkspaceScreen.tsx`, `CreateTripModal.tsx`, `PlannerView.tsx`, `ActivityModal.tsx`, `EditTripModal.tsx`).
* **`feature/trip-routing-and-code` (UC 2.5, 2.7, 2.9, 2.10, 2.11):** Added unique 8-digit `trip_code` (`0004_add_trip_code_to_trips.py`), multi-page routes (`/trip`, `/trip/:tripCode`, `/trip/:tripCode/expenses`, `/trip/:tripCode/buddies`, `/profile`), and trip-scoped sub-navigation (`App.tsx`, `WorkspaceScreen.tsx`).
* **`feature/expenses` (UC 2.4, 2.6, 2.11, 2.24, 2.25):** Added expense validation, currency minor-unit conversion/unequal splits (`equal`, `exact`, `percentage`), and balance/settlement & confirmation/reversal logic (`src/backend/app/expenses/`, `test_expenses.py`), along with shared ledger, optimal settlement, and custom category views (`src/frontend/src/components/expenses/`).

### 3. Testing & Bug Fixes (`pa/pa4/`, `docs/testing/`, `src/`)
* **Tests & Fixes:** Added 7 schedule tests (`test_schedule_api.py`) and expense unit tests (`test_expenses.py`); fixed PA4 defects (`BUG-03`, `BUG-04`, `BUG-05`, `BUG-06`, `BUG-08`, nullable trip updates, and logout cache clearing), with 3 PA5-scoped defects remaining open.
