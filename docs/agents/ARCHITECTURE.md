# Trip Fellow — System Architecture

This document describes the **currently implemented** architecture of Trip Fellow (Milestone 1: Authentication Foundation).

## 1. Overall System Architecture

Trip Fellow runs as a three-container Docker Compose stack (`db`, `backend`, `frontend`) with Nginx acting as both the static SPA server and reverse proxy for `/api/` requests.

```mermaid
flowchart LR
    Browser["User Browser\n(http://localhost:5173)"]
    Nginx["frontend container\nNginx (:80 -> :5173)\nStatic Vite SPA + /api proxy"]
    FastAPI["backend container\nFastAPI + Uvicorn (:8000)"]
    Postgres["db container\nPostgreSQL 16 (:5432)"]
    Google["Google OAuth 2.0\n(Optional external IdP)"]

    Browser -->|"HTTP + HTTP-only Cookie"| Nginx
    Nginx -->|"Static assets / index.html"| Browser
    Nginx -->|"/api/* proxy_pass"| FastAPI
    FastAPI -->|"SQLAlchemy 2 + Psycopg 3"| Postgres
    FastAPI -.->|"Authlib OIDC (if configured)"| Google
```

## 2. Docker Compose Services (`src/compose.yaml`)

| Service | Container Name | Image / Build | Ports | Purpose |
| --- | --- | --- | --- | --- |
| `db` | `tripfellow-db` | `postgres:16-alpine` | `5432:5432` | Persistent PostgreSQL database (`postgres_data` volume) with `pg_isready` healthcheck |
| `backend` | `tripfellow-backend` | `./backend/Dockerfile` (`python:3.12-slim`) | `8000:8000` | Runs `alembic upgrade head` via `entrypoint.sh`, then serves FastAPI with Uvicorn |
| `frontend` | `tripfellow-frontend` | `./frontend/Dockerfile` (`node:22-alpine` -> `nginx:alpine`) | `5173:80` | Builds Vite bundle with `pnpm build`, serves `dist/` via Nginx, proxies `/api/` to `backend:8000` |

`compose.yaml` uses `${VAR:-default}` fallbacks and `env_file` with `required: false`, so the stack starts with sensible local defaults even if `src/.env` has not been created.

## 3. Frontend Architecture (`src/frontend/src/`)

- **Entry & Routing (`App.tsx`)**:
  - Wraps the app in `QueryClientProvider` (TanStack Query) and `BrowserRouter` (React Router).
  - Hydrates session state on mount by calling `GET /api/v1/auth/me` and syncing the result into Zustand (`useAuthStore`).
  - Routes:
    - `/login` -> `LoginPage.tsx` (redirects to `/dashboard` if already authenticated)
    - `/register` -> `RegisterPage.tsx` (redirects to `/dashboard` if already authenticated)
    - `/dashboard` -> wrapped in `ProtectedRoute.tsx`, renders `DashboardPage.tsx` -> `WorkspaceScreen.tsx`
    - `*` -> redirects to `/dashboard` or `/login`
- **API Client (`lib/api.ts`)**:
  - Typed `apiFetch<T>()` wrapper using `fetch` with `credentials: "include"` so the browser automatically sends and receives HTTP-only session cookies.
  - Uses relative `/api/v1/...` paths by default (or `VITE_API_URL` if set).
- **State & Forms**:
  - **Zustand (`stores/authStore.ts`)**: Holds `user` and `isInitialized`.
  - **TanStack Query**: Manages `/auth/providers`, `/auth/me`, and login/register/logout mutations.
  - **React Hook Form + Zod**: Client-side validation on `LoginPage.tsx` and `RegisterPage.tsx`.
- **UI Layer**:
  - `AuthLayout.tsx` + `index.css` preserve the Figma *Nordic Cobalt & Sunlit Amber* authentication shell.
  - `WorkspaceScreen.tsx` preserves the Figma workspace prototype and receives the authenticated `user` and `onSignOut` handler from `DashboardPage.tsx`.

## 4. Backend Architecture (`src/backend/app/`)

- **Application Factory (`main.py`)**:
  - Registers Starlette `SessionMiddleware` (required by Authlib for OAuth state/nonce), `CORSMiddleware` (`allow_credentials=True`), `/api/v1/auth` router, and `GET /api/v1/health`.
- **Configuration (`core/config.py`)**:
  - Loads env vars via `pydantic-settings`.
  - `google_oauth_enabled` returns `True` only when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` are all non-empty.
- **Security (`core/security.py`)**:
  - `hash_password` / `verify_password` using `argon2.PasswordHasher`.
  - `create_access_token` / `decode_access_token` using `PyJWT` (`HS256`, default 7-day expiry).
- **Auth Dependency (`api/deps.py`)**:
  - `get_current_user` reads `tripfellow_session` cookie, decodes the JWT `sub` UUID, and loads the `User` from PostgreSQL (raising `401` on missing/invalid/expired tokens).
- **Auth Router (`api/v1/auth.py`)**:
  - `GET /api/v1/auth/providers` — returns `{ email: true, google: bool, google_message: str | null }`.
  - `POST /api/v1/auth/register` — validates input, checks duplicate email (`409`), hashes password with Argon2, creates `User`, sets HTTP-only cookie, returns `UserResponse` (`201`).
  - `POST /api/v1/auth/login` — verifies Argon2 hash (`401` on failure), sets HTTP-only cookie, returns `UserResponse`.
  - `POST /api/v1/auth/logout` — deletes the session cookie.
  - `GET /api/v1/auth/me` — returns current authenticated `UserResponse`.
  - `GET /api/v1/auth/google/login` & `GET /api/v1/auth/google/callback` — Authlib OIDC flow; returns `503` with a clear JSON message when unconfigured.

## 5. Authentication Flow

```mermaid
sequenceDiagram
    participant U as Browser
    participant N as Nginx (/api proxy)
    participant B as FastAPI (/api/v1/auth)
    participant D as PostgreSQL (users)

    U->>N: POST /api/v1/auth/login (email, password)
    N->>B: Forward request
    B->>D: SELECT user by lower(email)
    D-->>B: User record (password_hash)
    B->>B: Verify Argon2 hash & sign JWT
    B-->>N: 200 OK + Set-Cookie: tripfellow_session (HttpOnly)
    N-->>U: 200 OK + UserResponse JSON
    U->>N: GET /api/v1/auth/me (with cookie)
    N->>B: Forward request + cookie
    B->>B: Decode JWT -> user_id
    B->>D: SELECT user by user_id
    D-->>B: User record
    B-->>U: 200 OK + UserResponse JSON
```

## 6. External Service Integration Strategy

- **Current**: Only Google OAuth 2.0 is integrated (via Authlib). It is strictly optional: when credentials are absent, the backend reports `google: false` on `/api/v1/auth/providers` and returns `503` on `/google/*` endpoints without crashing.
- **Planned (Not Yet Implemented)**: Mapbox (routing/geocoding), OpenWeather (weather alerts), LLM/GenAI (itinerary generation), and SMTP/email delivery (OTP & password recovery) are planned for future milestones and should follow the same graceful fallback/optional-config pattern.
