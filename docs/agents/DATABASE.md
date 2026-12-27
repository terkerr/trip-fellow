# Trip Fellow — Database Documentation

## 1. Current Database Engine & Setup

- **Engine**: PostgreSQL 16 (`postgres:16-alpine` in `src/compose.yaml`)
- **ORM**: SQLAlchemy 2 (`src/backend/app/core/database.py`, with automatic SQLite compatibility for isolated local pytest runs)
- **Driver**: Psycopg 3 (`psycopg[binary]`)
- **Migrations**: Alembic (`src/backend/alembic/`)

The [SAD v3.0](../analysis-and-design/TripFellow-SAD-v3.0.pdf) §4.8 documents the implemented PostgreSQL design. The applied schema is defined by the SQLAlchemy models and Alembic revisions in the repository (14 active ORM tables plus 1 legacy unused `otp_tokens` table retained for migration continuity).

---

## 2. Implemented Schema (Actual Tables)

Fifteen tables currently exist in PostgreSQL, managed by the linear Alembic revision chain:
`0001_create_users` → `0002_create_schedule_tables` → `0003_seed_locations` → `0004_add_trip_code` → `0005_expenses_and_coords` → `0006_notifications_and_weather` → `0007_trip_roles_and_requests` → `0008_auth_otp_sessions_profile` → **`0009_add_discord_invite_url`** *(current `alembic head`)*.

### Table: `users` (`0001_create_users`, extended by `0008_auth_otp_sessions_profile`)

Defined in `src/backend/app/models/user.py` (`User`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `user_id` | `UUID` (`postgresql.UUID(as_uuid=True)`) | `NO` | `Primary Key` (`uuid.uuid4`) | Unique user identifier |
| `email` | `VARCHAR(255)` | `NO` | `Unique`, `Indexed` (`ix_users_email`) | Normalized lowercase email address (anonymized on deletion) |
| `password_hash` | `VARCHAR(255)` | `YES` | `NULL` | Argon2 password hash (`NULL` for OAuth-only or deleted accounts) |
| `full_name` | `VARCHAR(255)` | `NO` | — | User's display name |
| `avatar_url` | `TEXT` | `YES` | `NULL` | Optional profile avatar URL or data URI (`0008` widened from `VARCHAR(512)` to `TEXT`) |
| `bio` | `VARCHAR(500)` | `YES` | `NULL` | Optional user bio (`0008`) |
| `travel_preferences` | `JSON` | `YES` | `NULL` | Preferred home currency, timezone, and travel defaults (`0008`) |
| `notification_preferences` | `JSON` | `YES` | `NULL` | Flags: `trip_updates`, `weather_alerts`, `email_inspiration` (`0008`) |
| `auth_provider` | `VARCHAR(50)` | `NO` | `"local"` | Authentication provider (`"local"` or `"google"`) |
| `is_verified` | `BOOLEAN` | `NO` | `False` | Account verification flag (set `True` immediately on local registration and Google OAuth) |
| `deleted_at` | `TIMESTAMPTZ` | `YES` | `NULL` | Soft-deletion timestamp when account PII is anonymized (`UC 2.21`, `0008`) |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` (`server_default`) | Account creation timestamp |

### Table: `auth_sessions` (`0008_auth_otp_sessions_profile`)

Defined in `src/backend/app/models/auth.py` (`AuthSession`). Tracks server-side JWT sessions (`jti`) for instant revocation on logout (`current` vs `all`, `UC 2.20`), password change (`UC 2.3`), and account deletion (`UC 2.21`). *(Note: `0008_auth_otp_sessions_profile` also created the legacy `otp_tokens` table, which is no longer used by the application.)*

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `session_id` | `UUID` | `NO` | `Primary Key` | Matches JWT `jti` claim |
| `user_id` | `UUID` | `NO` | `FK -> users.user_id` (`CASCADE`), `Indexed` | Session owner |
| `user_agent` | `VARCHAR(512)` | `YES` | `NULL` | Client User-Agent captured at login |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` | Login timestamp |
| `expires_at` | `TIMESTAMPTZ` | `NO` | — | Session expiration timestamp |
| `revoked_at` | `TIMESTAMPTZ` | `YES` | `NULL` | Non-null when revoked (checked on every `get_current_user` call) |

### Table: `locations` (`0002_create_schedule_tables` + seeded by `0003_seed_locations` & `0005_expenses_and_coords`)

Defined in `src/backend/app/models/location.py` (`Location`). Stores the 147 curated Vietnamese places seeded from `src/backend/app/data/*.json` (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json`) plus custom locations. Includes `latitude`/`longitude` coordinates (118 direct pairs, 29 address-anchored estimates marked by computed `coordinates_estimated`).

### Table: `trips` (`0002_create_schedule_tables` + `0004_add_trip_code` + `0006_notifications_and_weather` + `0007_trip_roles_and_requests` + `0009_add_discord_invite_url`)

Defined in `src/backend/app/models/trip.py` (`Trip`). Contains trip metadata, unique 8-digit `trip_code`, `invite_token`, `link_requires_approval`, optimistic `version`, and notification/weather columns (`discord_webhook_url`, `discord_invite_url` (`VARCHAR(255)`, nullable, editable by Leader only and visible to all trip members), `notify_members_trip`, `notify_schedule`, `notify_expenses`, `notify_weather`, `weather_briefing_hour` with `0..23` check constraint, `timezone`, `weather_lat`, `weather_lng`, `weather_location_label`).

### Table: `trip_members` (`0002_create_schedule_tables` + `0007_trip_roles_and_requests`)

Defined in `src/backend/app/models/trip.py` (`TripMember`). Composite PK `(trip_id, user_id)`, `role` (`"leader"`, `"co_leader"`, or `"member"`), unique partial index guaranteeing one Leader per trip, and up to two Co-leaders serialized via row locks.

### Table: `trip_requests` (`0007_trip_roles_and_requests`)

Defined in `src/backend/app/models/trip.py` (`TripRequest`). Stores pending `join` and `promotion` requests with unique `(trip_id, user_id, kind)`.

### Table: `activities` & `activity_comments` (`0002_create_schedule_tables`)

Defined in `src/backend/app/models/activity.py` (`Activity`, `ActivityComment`). Stores day-by-day scheduled stops with optimistic `version`, optional `location_id`, `transit_distance_km` / `transit_duration_mins`, and discussion comments.

### Tables: `trip_invitations`, `expenses`, `expense_splits`, `expense_settlements` (`0005_expenses_and_coords`)

Defined in `src/backend/app/models/trip.py` (`TripInvitation`) and `src/backend/app/models/expense.py` (`Expense`, `ExpenseSplit`, `ExpenseSettlement`).

### Tables: `notifications`, `weather_alert_states` (`0006_notifications_and_weather`)

Defined in `src/backend/app/models/notification.py` (`Notification`, `WeatherAlertState`). Stores persistent In-App notifications (`trip_id ON DELETE SET NULL`) and per-trip Open-Meteo briefing/alert cooldown state.

---

## 3. Migration & Seeding Workflow (Alembic)

1. Check current heads before creating any migration:
   ```bash
   cd src/backend && alembic heads
   ```
2. Edit or add SQLAlchemy models in `src/backend/app/models/` and export them in `src/backend/app/models/__init__.py`.
3. Generate and apply a new migration:
   ```bash
   docker compose -f src/compose.yaml exec backend alembic revision --autogenerate -m "describe_change"
   docker compose -f src/compose.yaml exec backend alembic upgrade head
   ```
4. Catalog JSON data lives in `src/backend/app/data/` and is idempotently synced via `python -m app.core.seed` in `src/backend/entrypoint.sh`.

---

## 4. Initialization & Backup

- **Automatic Initialization**: `src/backend/entrypoint.sh` waits for PostgreSQL, runs `alembic upgrade head`, and runs `python -m app.core.seed` before starting Uvicorn.
- **Backup**: `docker compose -f src/compose.yaml exec -T db pg_dump -U tripfellow tripfellow > backup.sql`
- **Restore**: `cat backup.sql | docker compose -f src/compose.yaml exec -T db psql -U tripfellow -d tripfellow`
