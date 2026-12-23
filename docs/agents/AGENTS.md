# Trip Fellow — AI Agent & Developer Instructions

> **Mandatory Onboarding**: Before modifying any code, configuration, or schema in this repository, read this file along with [ARCHITECTURE.md](./ARCHITECTURE.md), [DATABASE.md](./DATABASE.md), and [DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md).

## 1. Project Overview

**Trip Fellow** is a responsive web application for individual and group travel management (collaborative trip workspaces, daily itinerary planning, shared expenses and debt settlement, maps/routes, weather alerts, and AI-assisted itinerary generation).

The repository currently implements **Milestone 1 (Authentication Foundation)** and **Milestone 2 (Trip & Schedule Creation with Seeded Location Catalog)** backed by PostgreSQL and FastAPI; the remaining tabs (`Expenses`, `Travel Buddies`, `Profile`) in `src/frontend/src/WorkspaceScreen.tsx` remain preserved Figma prototype views using local React state.

## 2. Fixed Technology Stack

| Layer | Technologies (Verified in Repo) |
| --- | --- |
| **Frontend** | React 19, TypeScript 5.7 (`strict: true`), Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), React Router v7, TanStack Query v5, Zustand v5, React Hook Form + Zod, Lucide React, `qrcode.react` |
| **Frontend (Planned)** | `shadcn/ui` + Radix UI (not yet installed in `package.json`; add only when implementing new UI primitives) |
| **Backend** | Python 3.12+, FastAPI, Uvicorn, SQLAlchemy 2, Pydantic 2 (`pydantic-settings`), Alembic, Psycopg 3 (`psycopg[binary]`) |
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
│   ├── analysis-and-design/         # rup_sad.docx.pdf
│   └── requirements/                # rup_vision_sp.docx.pdf, Use-case Specs v2.0
└── src/
    ├── .env.example                 # Environment variable template
    ├── compose.yaml                 # Docker Compose (db, backend, frontend)
    ├── backend/
    │   ├── Dockerfile
    │   ├── entrypoint.sh            # Runs `alembic upgrade head` & `python -m app.core.seed` then starts Uvicorn
    │   ├── requirements.txt
    │   ├── alembic.ini
    │   ├── alembic/                 # Migration environment & versions/
    │   ├── tests/                   # Pytest API & seed test suites
    │   └── app/
    │       ├── main.py              # FastAPI app, SessionMiddleware, CORS, /api/v1/health
    │       ├── api/deps.py          # `get_current_user` cookie dependency
    │       ├── api/v1/              # auth.py, locations.py, trips.py, activities.py
    │       ├── core/                # config.py, database.py, security.py, seed.py
    │       ├── data/                # DaLat.json, HaNoi.json, Hue.json, NhaTrang.json, VungTau.json
    │       ├── models/              # SQLAlchemy ORM models
    │       └── schemas/             # Pydantic v2 request/response schemas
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
            ├── WorkspaceScreen.tsx  # Main workspace shell (real Trips/Planner + preserved prototype tabs)
            ├── components/          # AuthLayout.tsx, ProtectedRoute.tsx, schedule/*
            ├── lib/                 # api.ts, scheduleUtils.ts
            ├── pages/               # LoginPage.tsx, RegisterPage.tsx, DashboardPage.tsx
            └── stores/authStore.ts  # Zustand auth session store
```

## 4. Architecture & Coding Conventions

- **API Versioning**: All backend routes live under `/api/v1/...`.
- **Same-Origin Cookie Strategy**: Both Nginx (`src/frontend/nginx.conf`) and Vite dev server (`src/frontend/vite.config.ts`) proxy `/api/` to the FastAPI backend so HTTP-only cookies work on `localhost:5173` without cross-origin cookie issues.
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

## 5. Database Management Rules

- **PostgreSQL Only**: Although `rup_sad.docx.pdf` originally sketched a Firestore NoSQL diagram, the implemented stack uses **PostgreSQL** with SQLAlchemy 2 and Alembic.
- **Schema Changes**: Never modify database tables manually in production/containers. Update SQLAlchemy models in `src/backend/app/models/`, import them in `src/backend/app/models/__init__.py`, and create a new Alembic revision in `src/backend/alembic/versions/`.
- **Auto-Migration**: `src/backend/entrypoint.sh` runs `alembic upgrade head` automatically on container startup.

## 6. Authentication & Security Requirements

- **Password Hashing**: Always use Argon2 (`app/core/security.py`). Never store plaintext passwords.
- **Session Cookies**: Auth tokens are signed JWTs stored in `HTTP-only` cookies (`SameSite=lax`, `Secure` controlled by `COOKIE_SECURE`). Never store auth tokens in `localStorage` or `sessionStorage`.
- **Optional Third-Party Services**: Google OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`) must remain **optional**. Missing env vars must never crash the backend or block Email/Password auth; `GET /api/v1/auth/providers` reports availability without exposing secrets.
- **No Hardcoded Secrets**: Never commit `.env` files, real API keys, or OAuth secrets.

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
  - **Backend**: API routers (`app/api/v1/*`), auth/security (`app/core/security.py`, `app/api/deps.py`), seed/data-access utilities (`app/core/seed.py`, ORM helpers), business logic (`app/expenses/*`, route/weather/AI/notification/sync services), and Pydantic schema validators.
  - **Frontend**: Typed API client (`src/lib/api.ts`), domain utilities (`src/lib/scheduleUtils.ts`, `src/components/expenses/expenseViewData.ts`), auth/offline stores (`src/stores/*`), and core interactive UI components (`components/schedule/*`, `components/expenses/*`, `pages/*`).
- **Required Libraries & Mocking**:
  - **Backend**: `pytest`, `pytest-cov`, `coverage[toml]`, and `unittest.mock` (`Mock`, `MagicMock`, `AsyncMock`, `patch`) to isolate components from PostgreSQL, SMTP, Google OAuth, Mapbox, OpenWeather, and LLM services.
  - **Frontend**: `vitest`, `@vitest/coverage-v8`, `@testing-library/react`, `@testing-library/user-event`, `jsdom`, and `vi.mock()` / `vi.spyOn()` to isolate API calls and browser storage/network APIs.
- **Test Design Rules**: Every component's unit test suite MUST assert expected outputs and cover:
  1. **Normal cases** (happy paths & typical inputs),
  2. **Boundary cases (BVA)** (empty/min/max lengths, zero/negative/precision limits, date/day bounds, pagination/quota limits such as 20 custom categories or 200 imported activities), and
  3. **Error / exception cases** (`401`/`403`/`404`/`409`/`422`/`503`, invalid tokens, expired OTPs, offline/external API failures, permission violations).
- **Single-Command Execution**: All unit tests MUST be runnable via a single documented command (e.g., `./scripts/run_unit_tests.sh`, `pytest`, `pnpm test:unit`), and that exact command MUST be kept up to date in the root `README.md`.

### 8.2 Automated System & UI Testing (`c.2`)

- **Framework**: Use **Playwright** (`@playwright/test`, under `tests/e2e/` or `src/frontend/e2e/`) against the live running application (FastAPI backend + Vite/Nginx frontend).
- **Scenario Requirement**: Implement **at least 5 automated system/UI test scenarios per Use Case** across implemented use cases (`UC 2.1 – UC 2.26`).
- **Functional Coverage (`>= 80%`)**:
  - Maintain a machine-readable feature/use-case mapping file (e.g., `tests/e2e/functional_coverage_map.json`) listing all application features (`UC 2.1 – UC 2.26`) and mapping each Playwright scenario ID to the feature(s) it exercises.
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
