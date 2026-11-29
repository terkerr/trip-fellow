# Trip Fellow

Trip Fellow is a responsive web application for individual and group travel management — combining trip workspaces, daily itinerary planning, shared expense tracking, debt settlement, route mapping, weather alerts, and AI-assisted itinerary generation.

> **Current Milestone**: **Milestone 1 & 2 Complete** — Authentication Foundation (Argon2 + HTTP-only JWT cookies + optional Google OAuth 2.0) and Trip & Interactive Schedule Planner (PostgreSQL 16 + Alembic 0001–0003 with 98 curated Vietnamese locations, day-by-day Kanban board, comments, JSON export/import). See [docs/agents/DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md) for full implementation status.

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router, TanStack Query, Zustand, React Hook Form + Zod, Lucide React
- **Backend**: Python 3.12, FastAPI, Uvicorn, SQLAlchemy 2, Pydantic 2, Alembic, Psycopg 3, Argon2 (`argon2-cffi`), Authlib, PyJWT
- **Database**: PostgreSQL 16
- **Infrastructure**: Docker, Docker Compose, Nginx

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose (`docker compose` v2)

You do **not** need Python, Node.js, or PostgreSQL installed locally to run the application.

## Installation & Quick Start

1. Clone the repository and enter the `src` directory:
   ```bash
   git clone <repository-url>
   cd trip-fellow/src
   ```
2. *(Optional)* Create a `.env` file from the template:
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*  
   This step is optional — `compose.yaml` provides sensible local defaults so the stack starts without a `.env` file.
3. Build and start all services:
   ```bash
   docker compose up --build
   ```
   Docker Compose starts PostgreSQL, waits for its healthcheck, automatically runs `alembic upgrade head`, starts FastAPI, and serves the React frontend via Nginx.
4. Open the app:
   - **Frontend**: [http://localhost:5173](http://localhost:5173)
   - **Backend Swagger Docs**: [http://localhost:8000/docs](http://localhost:8000/docs)
   - **Healthcheck**: [http://localhost:5173/api/v1/health](http://localhost:5173/api/v1/health)

## Environment Variables (`src/.env.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `POSTGRES_USER` | `tripfellow` | PostgreSQL username |
| `POSTGRES_PASSWORD` | `tripfellow` | PostgreSQL password |
| `POSTGRES_DB` | `tripfellow` | PostgreSQL database name |
| `POSTGRES_PORT` | `5432` | Exposed host port for PostgreSQL |
| `BACKEND_PORT` | `8000` | Exposed host port for FastAPI |
| `SECRET_KEY` | `dev-secret-key-...` | JWT & session signing key (replace in production) |
| `COOKIE_SECURE` | `false` | Set to `true` when serving over HTTPS |
| `FRONTEND_PORT` | `5173` | Exposed host port for Nginx frontend |
| `FRONTEND_URL` | `http://localhost:5173` | Frontend origin for OAuth redirects & CORS |
| `GOOGLE_CLIENT_ID` | *(empty)* | Optional Google OAuth 2.0 Client ID |
| `GOOGLE_CLIENT_SECRET` | *(empty)* | Optional Google OAuth 2.0 Client Secret |
| `GOOGLE_REDIRECT_URI` | `http://localhost:5173/api/v1/auth/google/callback` | Google OAuth callback URL |

## Enabling Google OAuth (Optional)

By default, Email/Password authentication works with zero external credentials and the **Continue with Google** button is disabled with a configuration notice.

To enable Google Login:
1. Create an OAuth 2.0 Client ID in the [Google Cloud Console](https://console.cloud.google.com/apis/credentials).
2. Add `http://localhost:5173/api/v1/auth/google/callback` as an **Authorized redirect URI**.
3. Copy `src/.env.example` to `src/.env` and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`.
4. Rebuild/restart from `src/`:
   ```bash
   docker compose up --build
   ```

## Stopping & Restarting

```bash
# Stop containers (preserves database data)
cd src
docker compose down

# Start again without rebuilding
docker compose up -d

# Stop and remove containers + database volume (resets database)
docker compose down -v
```

## Database Persistence & Backup

PostgreSQL data is persisted in the `postgres_data` Docker volume.

- **Backup**:
  ```bash
  docker compose -f src/compose.yaml exec -T db pg_dump -U tripfellow tripfellow > backup.sql
  ```
- **Restore**:
  ```bash
  # Linux / macOS
  cat backup.sql | docker compose -f src/compose.yaml exec -T db psql -U tripfellow -d tripfellow
  ```

## Troubleshooting

- **Backend fails with `password authentication failed for user "tripfellow"`**: An existing `postgres_data` volume was initialized with different credentials. Run `docker compose -f src/compose.yaml down -v` and `docker compose -f src/compose.yaml up --build` to initialize a fresh database.
- **Port `5173`, `8000`, or `5432` already in use**: Override `FRONTEND_PORT`, `BACKEND_PORT`, or `POSTGRES_PORT` in `src/.env`.
- **Google Login button is disabled**: Ensure all three variables (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`) are non-empty in `src/.env`, then restart `docker compose up -d`.

## Developer & AI Agent Documentation

- [AGENTS.md](./docs/agents/AGENTS.md) — Repository rules, coding conventions, and AI agent guidelines
- [ARCHITECTURE.md](./docs/agents/ARCHITECTURE.md) — System, frontend, backend, and authentication architecture
- [DATABASE.md](./docs/agents/DATABASE.md) — Current PostgreSQL schema and Alembic migration workflow
- [DEVELOPMENT_STATUS.md](./docs/agents/DEVELOPMENT_STATUS.md) — Implemented features, limitations, and next tasks
- [TripFellow-SAD-v2.0.pdf](./docs/analysis-and-design/TripFellow-SAD-v2.0.pdf) — Software Architecture Document (v2.0)
- [TripFellow-Use-Case-Specs-v2.1.pdf](./docs/requirements/TripFellow-Use-Case-Specs-v2.1.pdf) — Consolidated Use-Case Specifications (UC 2.1–2.26)
- [PA4 Submission Directory](./pa/pa4/) — PA4 deliverables (SAD, UI Design, Test Plan, Test Cases, Test Report, Weekly Reports, Changelog)
