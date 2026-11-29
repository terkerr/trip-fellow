# PA4 Revision History & Changelog

- **Project**: **Trip Fellow (Team 8 / Group 08)**
- **Repository**: [https://github.com/terkerr/trip-fellow](https://github.com/terkerr/trip-fellow)
- **Milestone**: PA4 — Architecture Revision, Final UI Design, Schedule MVP Implementation & System Testing
- **Date**: 29/11/2026

---

## 1. Architecture, Requirements & Design Documentation (`pa/pa4/` & `docs/`)

- **Revised Software Architecture Document (`pa/pa4/TripFellow-SAD-v2.0.pdf`, `docs/analysis-and-design/TripFellow-SAD-v2.0.docx`)**
  - Updated Sections 1–4 and completed Sections 5 (Deployment) and 6 (Implementation View) aligned with the implemented **React 19 + TypeScript + Vite 8 + FastAPI + SQLAlchemy 2 + PostgreSQL 16 + Docker Compose** stack.
  - Added consolidated Use-Case Model diagram (UC 2.1–2.26), per-component UML class diagrams (4.1–4.7, 4.9–4.10), and 16-table target PostgreSQL ERD (Section 4.8).
  - Removed unfinished draft annotations, aligned the Section 6 repository tree with `src/` / `docs/` / `pa/`, and synchronized the Table of Contents page numbers.
- **Final User Interface Design (`pa/pa4/TripFellow-UI-Design-v2.0.pdf`)**
  - Consolidated final PA4 UI specifications incorporating the selected PA3 design options, component system, responsive breakpoints, and screen-to-use-case traceability.
- **Consolidated Use-Case Specifications (`docs/requirements/TripFellow-Use-Case-Specs-v2.1.pdf`, `.docx`)**
  - Replaced the outdated overview diagram from the legacy template with the consolidated Trip Fellow Use-Case Model diagram (`UC 2.1–2.26`).
  - Preserved UC 2.1–2.20 and appended complete specifications for UC 2.21–2.26 (`Log Out`, `Delete Account`, `Leave Trip & Transfer Leader Role`, `Mark Debt as Settled`, `Split Shared Expense Unequally`, and `Sync Changes After Reconnection`).

## 2. Source Code Implementation & Bug Fixes (`src/`)

- **Milestone 1 (Authentication Foundation)** & **Milestone 2 (Trip & Interactive Schedule Planner with Seeded 98-Place Vietnamese Catalog)** implemented on branch `feature/schedule` and merged into `main`:
  - `src/backend/`: FastAPI routers (`/api/v1/auth`, `/locations`, `/trips`, `/trips/{trip_id}/activities`), Alembic migrations `0001`–`0003` (seeding 98 curated places across Đà Lạt, Hà Nội, Huế, Nha Trang, Vũng Tàu), Argon2 + HTTP-only JWT cookie authentication, RBAC (`leader` / `member`), optimistic concurrency (`version` -> HTTP 409), in-app comments, and JSON export/import.
  - `src/frontend/`: React 19 + TypeScript + Vite 8 workspace (`WorkspaceScreen.tsx`, `CreateTripModal.tsx`, `PlannerView.tsx`, `ActivityModal.tsx`, `EditTripModal.tsx`).
- **Defects Resolved After PA4 System Testing**:
  - **BUG-03 (`WorkspaceScreen.tsx`)**: Replaced static `'Fellow traveler since October 2024'` join date with formatted `user.created_at`.
  - **BUG-04 (`ActivityModal.tsx`, `PlannerView.tsx`)**: Added same-day schedule time-overlap detection displaying a non-blocking warning banner and confirmation toast (plus `endTime <= startTime` guard).
  - **BUG-05 (`PlannerView.tsx`)**: Added an empty-itinerary warning banner and toast notice when exporting/printing a 0-activity trip.
  - **BUG-06 (`PlannerView.tsx`)**: Added a JSON Import preview panel (summary, up to 5 items preview, Append vs. Replace radio choice, Confirm/Cancel buttons) before writing to the database.
  - **BUG-08 (`WorkspaceScreen.tsx`)**: Synchronized the `['trips']` React Query cache on trip creation and guarded the active-trip selection `useEffect` against background refetches so newly created trips open directly in the Planner.
  - **Additional Fixes (`trips.py`, `DashboardPage.tsx`)**: Allowed explicitly clearing nullable trip fields (`description`, `travel_style`) via `model_fields_set`; cleared React Query cache on sign-out to prevent cross-account stale cache flash.

## 3. System Testing Deliverables (`pa/pa4/` & `docs/testing/`)

- **Test Plan (`pa/pa4/TripFellow-Test-Plan-v1.0.pdf`, `docs/testing/TripFellow-Test-Plan-v1.0.docx`)**: Aligned with LN09 black-box methodology, `pnpm`, `7/7` backend `pytest` tests, and cross-browser E2E runs.
- **Test Cases & Traceability Matrix (`pa/pa4/TripFellow-Test-Cases-v1.0.pdf`, `docs/testing/TripFellow-Test-Cases-v1.0.xlsx`)**: 158 test cases across all 26 UCs (`UC 2.1–2.26`), corrected endpoint routes (`UC 2.10`, `UC 2.17`), and updated post-fix re-test verdicts (`52 Pass / 4 Fail [PA5-deferred] / 102 Not Run`).
- **Test Report (`pa/pa4/TripFellow-Test-Report-v1.0.pdf`, `docs/testing/TripFellow-Test-Report-v1.0.xlsx`)**: Recorded browser & API test environments, 3 embedded UI verification screenshots, `7/7` passing `pytest` baseline, `tsc --noEmit` & `pnpm build` checks, and defect status (`5 Closed / 3 Open [PA5 backlog]`).
- **Weekly Reports (`pa/pa4/Weekly Report (15-22 Nov 2026).pdf`, `pa/pa4/Weekly Report (22-29 Nov 2026).pdf`)**: Consolidated weekly progress, Jira sprint snapshots, and stack transition notes.
