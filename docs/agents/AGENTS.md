# Trip Fellow — AI Agent & Developer Instructions

> **Mandatory Onboarding**: Before modifying any code, configuration, or schema in this repository, read this file along with [ARCHITECTURE.md](./ARCHITECTURE.md), [DATABASE.md](./DATABASE.md), and [DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md).

## 1. Project Overview

**Trip Fellow** is a responsive web application for individual and group travel management (collaborative trip workspaces, daily itinerary planning, shared expenses and debt settlement, maps/routes, weather alerts, and AI-assisted itinerary generation).

The repository implements **Milestone 1 (Authentication Foundation)**, **Milestone 2 (Trip & Schedule Creation with Seeded Location Catalog)**, **Milestone 3 (Trip Buddies Collaboration, Shared Expenses & Personal Budget Sync, and Interactive Embedded Map)**, **AI-Assisted Itinerary Generation** (`app/api/v1/ai.py`, `gemini_client.py`, `itinerary_generator.py`), and the **Dual-Channel Notification & Weather Alert System** (persistent In-App notifications, optional per-trip Discord Incoming Webhooks, Open-Meteo Forecast + Geocoding alerts via `APScheduler`). See [DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md) for verified behavior and remaining roadmap items.

For Expense Sharing tasks, read UC 2.4, 2.6, 2.11, and 2.23 in the [Use-Case Specification v3.0](../requirements/TripFellow-Use-Case-Specs-v3.0.pdf), §§4.4 and 4.8 of the [SAD v3.0](../analysis-and-design/TripFellow-SAD-v3.0.pdf), and the corresponding [PA5 test cases](../../pa/pa5/TripFellow-Test-Cases-v2.0.pdf). TC-UC2.4-02 and TC-UC2.6-05 define custom category filtering and CSV export.

## 2. Fixed Technology Stack

| Layer | Technologies (Verified in Repo) |
| --- | --- |
| **Frontend** | React 19, TypeScript 5.7 (`strict: true`), Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), React Router v7, TanStack Query v5, Zustand v5, React Hook Form + Zod, Lucide React, `qrcode.react` |
| **Frontend (Planned)** | `shadcn/ui` + Radix UI (not yet installed in `package.json`; add only when implementing new UI primitives) |
| **Backend** | Python 3.12+, FastAPI, Uvicorn, SQLAlchemy 2, Pydantic 2 (`pydantic-settings`), Alembic, Psycopg 3 (`psycopg[binary]`), `APScheduler` (`AsyncIOScheduler`), `httpx` |
| **External Integrations** | Google OAuth 2.0 (Authlib, optional), Gemini AI itinerary planner (`gemini_client.py`), Discord Incoming Webhooks (optional per trip), Open-Meteo Forecast & Geocoding APIs (free, keyless) |
| **Auth & Security** | Argon2 (`argon2-cffi`), PyJWT (HTTP-only session cookies), Authlib + `httpx` + `itsdangerous` (optional Google OAuth 2.0) |
| **Database** | PostgreSQL 16 (`postgres:16-alpine`) |
| **Dev & Deployment** | Docker, Docker Compose (`src/compose.yaml`), Nginx (`nginx:alpine` in frontend container) |

## 3. Project Folder Structure

```text
trip-fellow/
├── AGENTS.md                        # Root pointer to docs/agents/AGENTS.md
├── README.md                        # Developer setup, Docker, and troubleshooting guide
├── docs/
│   ├── agents/
│   │   ├── AGENTS.md                # This file (rules and conventions)
│   │   ├── ARCHITECTURE.md          # System, frontend, backend, and auth architecture
│   │   ├── DATABASE.md              # Current PostgreSQL schema and Alembic workflow
│   │   └── DEVELOPMENT_STATUS.md    # Implemented vs. pending features and next tasks
│   ├── analysis-and-design/         # SAD v2.0
│   └── requirements/                # Vision and Use-Case Specification v2.1
└── src/
    ├── .env.example                 # Environment variable template
    ├── compose.yaml                 # Docker Compose (db, backend, frontend)
    ├── backend/
    │   ├── Dockerfile
    │   ├── entrypoint.sh            # Runs `alembic upgrade head` & `python -m app.core.seed` then starts Uvicorn
    │   ├── requirements.txt
    │   ├── alembic.ini
    │   ├── alembic/                 # Migration environment & versions/
    │   ├── tests/                   # Schedule API, buddies/expenses/map, expense rules, notifications & weather tests
    │   └── app/
    │       ├── main.py              # FastAPI app, APScheduler lifespan (ENABLE_SCHEDULER), SessionMiddleware, CORS, /api/v1/health
    │       ├── api/deps.py          # `get_current_user` cookie dependency
    │       ├── api/v1/              # auth.py, ai.py, locations.py, trips.py, activities.py, expenses.py, notifications.py
    │       ├── core/                # config.py, database.py, security.py, seed.py
    │       ├── data/                # DaLat.json, HaNoi.json, Hue.json, NhaTrang.json, VungTau.json
    │       ├── expenses/            # Expense validation, money, splits, and settlement rules
    │       ├── models/              # SQLAlchemy ORM models (incl. notification.py)
    │       ├── schemas/             # Pydantic v2 request/response schemas (incl. notification.py, ai.py)
    │       └── services/            # gemini_client.py, itinerary_generator.py, location_filter.py, trip_analyzer.py, notifications/, weather/
    └── frontend/
        ├── Dockerfile               # Node 22 build -> Nginx serve + /api proxy
        ├── nginx.conf
        ├── package.json
        ├── tsconfig.json
        ├── vite.config.ts
        ├── public/                  # Static assets (favicon.svg, images/)
        └── src/
            ├── App.tsx              # QueryClientProvider, BrowserRouter, session hydration
            ├── index.css            # Preserved Figma design tokens & styles
            ├── WorkspaceScreen.tsx  # Main workspace shell and demo-backed Expenses
            ├── components/          # AuthLayout.tsx, ProtectedRoute.tsx, schedule/*, expenses/*, buddies/*, ai/*, notifications/*
            ├── lib/                 # api.ts (incl. notificationsApi), scheduleUtils.ts
            ├── pages/               # LoginPage.tsx, RegisterPage.tsx, DashboardPage.tsx, JoinTripPage.tsx
            └── stores/authStore.ts  # Zustand auth session store
```

## 4. Architecture & Coding Conventions

- **API Versioning**: All backend routes live under `/api/v1/...`.
- **Same-Origin Cookie Strategy**: Both Nginx (`src/frontend/nginx.conf`) and Vite dev server (`src/frontend/vite.config.ts`) proxy `/api/` to the FastAPI backend so HTTP-only cookies work on `localhost:5173` without cross-origin cookie issues.
  - When Vite and FastAPI run separately, set `VITE_API_PROXY_TARGET` to the backend origin if FastAPI uses a non-default port. Verify `/api/v1/health` through the frontend port before debugging authentication.
- **Backend Conventions**:
  - Use SQLAlchemy 2 typed mappings (`Mapped`, `mapped_column`, `DeclarativeBase`).
  - Use Pydantic 2 schemas (`BaseModel`, `ConfigDict(from_attributes=True)`) for all request/response contracts.
  - Keep configuration in `app/core/config.py` (`Settings` via `pydantic-settings`).
  - Keep functions focused and add concise docstrings to new modules, classes, and functions.
- **Frontend Conventions**:
  - Use `@/` path alias (`src/frontend/src/*`).
  - Preserve the existing Figma design language in `src/frontend/src/index.css` (`--ocean`, `--cerulean`, `--canvas`, `--terracotta`, `--amber`, Nordic Cobalt auth shell). Do not replace it with a generic template.
  - Use `React Hook Form` + `Zod` for form validation, `TanStack Query` for server state, and `Zustand` for client auth state.
  - Always send `credentials: "include"` on API requests (handled by `src/frontend/src/lib/api.ts`).
- **Expense Sharing Conventions**:
  - Keep financial rules in `app/expenses/` and expense UI in `src/frontend/src/components/expenses/`. Reuse `ExpenseLedgerView` when mounting the ledger and scope shared workspace edits to the Expenses branch.
  - Use exact amounts and integer minor units for ledger calculations. Keep category filtering local to the ledger and use the full ledger for balances and trip spending.
  - Check the use-case and test references before adding filters. The delivered filter is by category. Payer and original currency are expense fields. An expense creator filter would need an agreed creator ID.
  - Check [DATABASE.md](./DATABASE.md) before wiring additional expense changes or designing a migration. Keep the pure expense rule tests separate from API and PostgreSQL integration tests.
- **Notifications & Weather Conventions**:
  - All UI copy, notification titles/messages, Discord Embeds, and WMO weather descriptions must be in **English**.
  - Dispatch domain events immediately after DB commit via FastAPI `BackgroundTasks` using `dispatch_trip_event(..., session_factory=build_session_factory(db))` so isolated test engines and background tasks never share a closed request session or leak into global PostgreSQL `SessionLocal`.
  - **Actor exclusion:** The user who triggered an event does not receive an In-App notification for their own action, while Discord still receives the group embed. System weather events (`actor_id=None`) deliver to all trip members.
  - **Single summary for AI itinerary import:** `POST /api/v1/ai/confirm-trip` emits one `AI_ITINERARY_IMPORTED` notification instead of N `ACTIVITY_CREATED` notifications.
  - **Option A balances & settlements:** Expense create/delete emit concise per-expense alerts; manual `balance-summary` sends the full net balance & transfer breakdown to Discord (bypassing mute toggle); recording/reversing a settlement emits a new notification confirming the payment and summarizing remaining debts (or `"All balances are settled!"`).
  - **Timezones & scheduler:** Store DB timestamps in **UTC**. Evaluate evening weather briefings (default `20:00`) and waking-hour severe alerts (`06:00–20:59`, `3h` cooldown, `>= 70%` rain or severe WMO code) in each trip's IANA `timezone` (default `Asia/Ho_Chi_Minh`). Gate the in-process `APScheduler` 15-minute job in `main.py` lifespan with `ENABLE_SCHEDULER` (set `ENABLE_SCHEDULER=false` during tests).
  - Include **Open-Meteo** attribution in weather UI settings (`TripNotificationsView.tsx`).

## 5. Database Management Rules

- **PostgreSQL Only**: Although `rup_sad.docx.pdf` originally sketched a Firestore NoSQL diagram, the implemented stack uses **PostgreSQL** with SQLAlchemy 2 and Alembic.
- **Schema Changes**: Never modify database tables manually in production/containers. Update SQLAlchemy models in `src/backend/app/models/`, import them in `src/backend/app/models/__init__.py`, and create a new Alembic revision in `src/backend/alembic/versions/`.
- **Auto-Migration**: `src/backend/entrypoint.sh` runs `alembic upgrade head` automatically on container startup.

## 6. Authentication & Security Requirements

- **Password Hashing**: Always use Argon2 (`app/core/security.py`). Never store plaintext passwords.
- **Session Cookies**: Auth tokens are signed JWTs stored in `HTTP-only` cookies (`SameSite=lax`, `Secure` controlled by `COOKIE_SECURE`). Never store auth tokens in `localStorage` or `sessionStorage`.
- **Optional Third-Party Services**: Google OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`), Discord Incoming Webhooks (per-trip DB field, zero global `.env` credentials), and Gemini API key remain **optional**. Missing env vars must never crash the backend or block Email/Password auth; `GET /api/v1/auth/providers` reports availability without exposing secrets.
- **Webhook & External HTTP Security**: Validate `discord_webhook_url` strictly via `validate_discord_webhook_url` (HTTPS only, `discord.com` / `discordapp.com`, `/api/webhooks/<id>/<token>`, no credentials/custom ports/queries/fragments). Use async `httpx.AsyncClient` with a `5s` timeout for all Discord and Open-Meteo calls, mask webhook tokens via `mask_webhook_url` before logging, swallow transport errors without failing primary API calls, and never expose `discord_webhook_url` to non-leader trip members.
- **No Hardcoded Secrets**: Never commit `.env` files, real API keys, webhook tokens, or OAuth secrets.

## 7. Docker Commands

Run from `src/` (or pass `-f src/compose.yaml` from the repo root):

```bash
# Build and start all services (db, backend, frontend)
docker compose -f src/compose.yaml up --build -d

# View logs
docker compose -f src/compose.yaml logs -f backend

# Stop services (preserves database volume)
docker compose -f src/compose.yaml down

# Stop services and wipe database volume (destructive)
docker compose -f src/compose.yaml down -v
```

## 8. Automated Testing & Testing Agent Standard (PA5)

All feature development and verification in this repository MUST follow the **PA5 Automated Testing Standard** (derived from `PA5-24C01.pdf` Section `c`). Future AI agents working on any backend or frontend module must build, maintain, and execute automated tests according to these rules before marking any task complete.

### 8.1 Automated Unit Testing Agents (`c.1`)

- **Testing Agents**: Maintain runnable automated testing agent scripts (under `scripts/testing_agents/` or `src/backend/tests/agents/` and `src/frontend/tests/agents/`) that automatically discover/generate, execute, and report unit tests for all main components without manual intervention.
- **Target Components**:
  - **Backend**: API routers (`app/api/v1/*`), auth/security (`app/core/security.py`, `app/api/deps.py`), seed/data-access utilities (`app/core/seed.py`, ORM helpers), business logic (`app/expenses/*`, notification/weather/AI services), and Pydantic schema validators.
  - **Frontend**: Typed API client (`src/lib/api.ts`), domain utilities (`src/lib/scheduleUtils.ts`, `src/components/expenses/expenseViewData.ts`), auth store (`src/stores/authStore.ts`), and core interactive UI components (`components/schedule/*`, `components/expenses/*`, `components/buddies/*`, `components/notifications/*`, `pages/*`).
- **Required Libraries & Mocking**:
  - **Backend**: `pytest`, `pytest-cov`, `coverage[toml]`, and `unittest.mock` (`Mock`, `MagicMock`, `AsyncMock`, `patch`) to isolate components from PostgreSQL, SMTP, Google OAuth, Open-Meteo, Discord, and Gemini services.
  - **Frontend**: `vitest`, `@vitest/coverage-v8`, `@testing-library/react`, `@testing-library/user-event`, `jsdom`, and `vi.mock()` / `vi.spyOn()` to isolate API calls and browser APIs.
- **Test Design Rules**: Every component's unit test suite MUST assert expected outputs and cover:
  1. **Normal cases** (happy paths & typical inputs),
  2. **Boundary cases (BVA)** (empty/min/max lengths, zero/negative/precision limits, date/day bounds, pagination/quota limits such as 20 custom categories or 200 imported activities), and
  3. **Error / exception cases** (`401`/`403`/`404`/`409`/`422`/`503`, invalid tokens, revoked sessions, external API failures, permission violations).
- **Single-Command Execution**: All unit tests MUST be runnable via a single documented command (e.g., `./scripts/run_unit_tests.sh`, `pytest`, `pnpm test:unit`), and that exact command MUST be kept up to date in the root `README.md`.

### 8.2 Automated System & UI Testing (`c.2`)

- **Framework**: Use **Playwright** (`@playwright/test`, under `tests/e2e/` or `src/frontend/e2e/`) against the live running application (FastAPI backend + Vite/Nginx frontend).
- **Scenario Requirement**: Implement **at least 5 automated system/UI test scenarios per Use Case** across implemented use cases (`UC 2.1` to `UC 2.25`).
- **Functional Coverage (`>= 80%`)**:
  - Maintain a machine-readable feature/use-case mapping file (`src/frontend/e2e/functional_coverage_map.json`) listing all application features (`UC 2.1` to `UC 2.25`) and mapping each Playwright scenario ID to the feature(s) it exercises.
  - Report: `Functional coverage = (number of features tested by automated system tests / total number of features) × 100%` (must be **>= 80%**).

### 8.3 Code Coverage Measurement (`c.3`)

Code coverage MUST be measured and reported **separately for Unit Testing and System Testing**, capturing all three metrics:
1. **Code (Statement / Line) Coverage**: MUST achieve **>= 80% statement coverage** for **Unit Testing** AND **>= 80% statement coverage** for **System Testing**.
2. **Method (Function) Coverage**: Percentage of methods/functions invoked at least once.
3. **Branch Coverage**: Percentage of decision outcomes (both `True` and `False` branches) executed.

- **Backend Instrumentation**:
  - Unit tests: `coverage run --branch -m pytest && coverage report -m && coverage html -d reports/coverage/backend-unit`
  - System tests: Launch the FastAPI server under `coverage run --branch --source=app -m uvicorn app.main:app ...` while Playwright executes, then stop gracefully (`SIGINT`) to flush coverage data and export `reports/coverage/backend-system`.
- **Frontend Instrumentation**:
  - Unit tests: `pnpm test:unit -- --coverage` (Vitest V8 / Istanbul with statements, functions, branches enabled) -> `reports/coverage/frontend-unit`.
  - System tests: Build/serve with `vite-plugin-istanbul` enabled (`VITE_COVERAGE=true`), collect `window.__coverage__` in Playwright teardown into `.nyc_output/`, and generate reports via `nyc report` -> `reports/coverage/frontend-system`.

### 8.4 Reporting & Agent Verification Gate (`c.4`)

- Every automated testing agent run should output structured reports (JSON/Markdown/HTML) under `reports/` containing:
  1. List of testing agents, tested components, test case names, script paths, and Pass/Fail results.
  2. Application feature list, system-test-to-feature mapping, and calculated functional coverage (`>= 80%`).
  3. Separate Unit Testing and System Testing coverage summaries (Statement `>= 80%`, Method, Branch) plus exported HTML reports / screenshots.
- **Mandatory Agent Gate**: Whenever an AI agent adds or modifies a feature:
  1. Add/update isolated unit tests (normal, BVA, error cases) and register/run the relevant testing agent.
  2. Add/update Playwright system scenarios (`>= 5` per UC) and update the functional coverage map.
  3. Run unit tests + coverage and verify `tsc --noEmit`, `pnpm build`, and **>= 80% statement coverage** pass before reporting completion.

## 9. Important Restrictions for Future AI Agents

1. **Stay Within Requested Scope**: Do not implement unrequested Trip Fellow modules unless explicitly instructed by the user or active milestone plan.
2. **Preserve Figma Assets & UI**: Adapt `WorkspaceScreen.tsx` incrementally rather than rewriting or discarding existing visual styles.
3. **No Fabricated Status**: Only mark features or coverage targets as implemented/passed after verifying the actual code and running tests/checks.
4. **Keep Docs in Sync**: Update `README.md`, `docs/agents/DEVELOPMENT_STATUS.md`, `docs/agents/DATABASE.md`, and `docs/agents/ARCHITECTURE.md` whenever you add models, endpoints, test commands, or modules.
