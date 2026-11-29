# Trip Fellow — AI Agent & Developer Instructions

> **Mandatory Onboarding**: Before modifying any code, configuration, or schema in this repository, read this file along with [ARCHITECTURE.md](./ARCHITECTURE.md), [DATABASE.md](./DATABASE.md), and [DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md).

## 1. Project Overview

**Trip Fellow** is a responsive web application for individual and group travel management (collaborative trip workspaces, daily itinerary planning, shared expenses and debt settlement, maps/routes, weather alerts, and AI-assisted itinerary generation).

The repository implements **Milestone 1 (Authentication Foundation)** and **Milestone 2 (Trip & Schedule Creation with Seeded Location Catalog)** backed by PostgreSQL and FastAPI. **PA5 Expense Sharing is in progress.** The branch contains tested expense rules and a Shared Ledger component with category filtering and CSV export. At this handoff, the main workspace integration exists in the working tree and still needs to be included on the branch. Expense persistence and API wiring are pending. See [DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md) for verified behavior and next steps.

For Expense Sharing tasks, read UC 2.4, 2.6, 2.11, 2.24, and 2.25 in the [Use-Case Specification v2.1](../requirements/TripFellow-Use-Case-Specs-v2.1.pdf), §§4.3 and 4.8 of the [SAD v2.0](../analysis-and-design/TripFellow-SAD-v2.0.pdf), and the corresponding [PA4 test cases](../../pa/pa4/TripFellow-Test-Cases-v1.0.pdf). TC-UC2.11-06 defines category filtering, the filtered subtotal, and CSV export.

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
    │   ├── tests/                   # Schedule API, seed, and expense rule tests
    │   └── app/
    │       ├── main.py              # FastAPI app, SessionMiddleware, CORS, /api/v1/health
    │       ├── api/deps.py          # `get_current_user` cookie dependency
    │       ├── api/v1/              # auth.py, locations.py, trips.py, activities.py
    │       ├── core/                # config.py, database.py, security.py, seed.py
    │       ├── data/                # DaLat.json, HaNoi.json, Hue.json, NhaTrang.json, VungTau.json
    │       ├── expenses/            # Expense validation, money, splits, and settlement rules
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
            ├── WorkspaceScreen.tsx  # Main workspace shell and demo-backed Expenses
            ├── components/          # AuthLayout.tsx, ProtectedRoute.tsx, schedule/*, expenses/*
            ├── lib/                 # api.ts, scheduleUtils.ts
            ├── pages/               # LoginPage.tsx, RegisterPage.tsx, DashboardPage.tsx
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
  - Check [DATABASE.md](./DATABASE.md) before wiring expense writes or designing a migration. Keep the expense rule tests separate from API and PostgreSQL integration tests.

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

## 8. Important Restrictions for Future AI Agents

1. **Stay Within Requested Scope**: Do not implement unrequested Trip Fellow modules (trips, expenses, AI generator, maps, weather, notifications) unless explicitly instructed.
2. **Preserve Figma Assets & UI**: Adapt `WorkspaceScreen.tsx` incrementally rather than rewriting or discarding existing visual styles.
3. **No Fabricated Status**: Only mark features as implemented after verifying the actual code and running checks.
4. **Keep Docs in Sync**: Update `docs/agents/DEVELOPMENT_STATUS.md`, `docs/agents/DATABASE.md`, and `docs/agents/ARCHITECTURE.md` whenever you add models, endpoints, or modules.
