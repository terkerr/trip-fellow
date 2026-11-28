# Trip Fellow — Database Documentation

## 1. Current Database Engine & Setup

- **Engine**: PostgreSQL 16 (`postgres:16-alpine` in `src/compose.yaml`)
- **ORM**: SQLAlchemy 2 (`src/backend/app/core/database.py`)
- **Driver**: Psycopg 3 (`psycopg[binary]`)
- **Migrations**: Alembic (`src/backend/alembic/`)

> **Note**: While `docs/analysis-and-design/rup_sad.docx.pdf` originally sketched a 14-entity Firestore NoSQL model, the implemented backend uses **PostgreSQL** with relational tables managed by SQLAlchemy 2 and Alembic.

---

## 2. Implemented Schema (Actual Tables)

Currently, **only the `users` table** exists in PostgreSQL (created by migration `0001_create_users_table.py`).

### Table: `users`

Defined in `src/backend/app/models/user.py` (`User`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `user_id` | `UUID` (`postgresql.UUID(as_uuid=True)`) | `NO` | `Primary Key` (`uuid.uuid4`) | Unique user identifier |
| `email` | `VARCHAR(255)` | `NO` | `Unique`, `Indexed` (`ix_users_email`) | Normalized lowercase email address |
| `password_hash` | `VARCHAR(255)` | `YES` | `NULL` | Argon2 password hash (`NULL` for OAuth-only accounts) |
| `full_name` | `VARCHAR(255)` | `NO` | — | User's display name |
| `avatar_url` | `VARCHAR(512)` | `YES` | `NULL` | Optional profile avatar URL (e.g., from Google OAuth) |
| `auth_provider` | `VARCHAR(50)` | `NO` | `"local"` | Authentication provider (`"local"` or `"google"`) |
| `is_verified` | `BOOLEAN` | `NO` | `True` | Verification flag (defaults to `True` until OTP is implemented) |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` (`server_default`) | Account creation timestamp |

### Indexes & Constraints

- **Primary Key**: `user_id`
- **Unique Index**: `ix_users_email` on `users(email)`
- **Foreign Keys**: None currently (single-table authentication scope).

---

## 3. Planned Tables (Not Yet Implemented)

Per `docs/analysis-and-design/rup_sad.docx.pdf` and `pa/pa3/Database.png`, the following entities are **planned for future milestones** and do **not** exist in PostgreSQL yet:

- `otp_tokens` (email verification & password recovery)
- `trips` & `trip_members` (collaborative workspaces & RBAC)
- `activities`, `locations`, `activity_comments`, `weather_alerts`
- `expenses`, `expense_splits`, `expense_categories`, `debt_settlements`
- `ai_prompt_logs`, `notifications`

---

## 4. Migration Workflow (Alembic)

1. Edit or add SQLAlchemy models in `src/backend/app/models/` and export them in `src/backend/app/models/__init__.py` so `alembic/env.py` detects them via `Base.metadata`.
2. Generate a new migration inside the running backend container:
   ```bash
   docker compose -f src/compose.yaml exec backend alembic revision --autogenerate -m "describe_change"
   ```
3. Review the generated file in `src/backend/alembic/versions/` and apply it:
   ```bash
   docker compose -f src/compose.yaml exec backend alembic upgrade head
   ```

---

## 5. Initialization & Backup

- **Automatic Initialization**: `src/backend/entrypoint.sh` waits for PostgreSQL (`depends_on: db: condition: service_healthy` in `src/compose.yaml`) and runs `alembic upgrade head` before starting Uvicorn.
- **Persistent Storage**: Data is stored in the Docker named volume `postgres_data`.
- **Backup**:
  ```bash
  docker compose -f src/compose.yaml exec -T db pg_dump -U tripfellow tripfellow > backup.sql
  ```
- **Restore**:
  ```bash
  Get-Content backup.sql | docker compose -f src/compose.yaml exec -T db psql -U tripfellow -d tripfellow
  ```
  *(On macOS/Linux: `cat backup.sql | docker compose -f src/compose.yaml exec -T db psql -U tripfellow -d tripfellow`)*
