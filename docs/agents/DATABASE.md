# Trip Fellow — Database Documentation

## 1. Current Database Engine & Setup

- **Engine**: PostgreSQL 16 (`postgres:16-alpine` in `src/compose.yaml`)
- **ORM**: SQLAlchemy 2 (`src/backend/app/core/database.py`, with automatic SQLite compatibility for isolated pytest & Playwright E2E runs)
- **Driver**: Psycopg 3 (`psycopg[binary]`)
- **Migrations**: Alembic (`src/backend/alembic/`)

> **Note**: While `docs/analysis-and-design/rup_sad.docx.pdf` originally sketched a 14-entity Firestore NoSQL model, the implemented backend uses **PostgreSQL** with relational tables managed by SQLAlchemy 2 and Alembic.

---

## 2. Implemented Schema (Actual Tables)

Ten tables currently exist in PostgreSQL, managed by the linear Alembic revision chain:
`0001_create_users` → `0002_create_schedule_tables` → `0003_seed_locations` → `0004_add_trip_code` → `0005_auth_otp_sessions_profile` → **`0006_planner_extensions_tables`** *(current `alembic head`)*.

### Table: `users` (`0001_create_users`, extended by `0005_auth_otp_sessions_profile`)

Defined in `src/backend/app/models/user.py` (`User`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `user_id` | `UUID` (`postgresql.UUID(as_uuid=True)`) | `NO` | `Primary Key` (`uuid.uuid4`) | Unique user identifier |
| `email` | `VARCHAR(255)` | `NO` | `Unique`, `Indexed` (`ix_users_email`) | Normalized lowercase email address (anonymized on deletion) |
| `password_hash` | `VARCHAR(255)` | `YES` | `NULL` | Argon2 password hash (`NULL` for OAuth-only or deleted accounts) |
| `full_name` | `VARCHAR(255)` | `NO` | — | User's display name |
| `avatar_url` | `TEXT` | `YES` | `NULL` | Optional profile avatar URL or data URI (`0005` widened from `VARCHAR(512)` to `TEXT`) |
| `bio` | `TEXT` | `YES` | `NULL` | Optional user bio (`0005`) |
| `travel_preferences` | `JSON` | `YES` | `NULL` | Preferred home currency, timezone, and travel defaults (`0005`) |
| `notification_preferences` | `JSON` | `YES` | `NULL` | Flags: `trip_updates`, `weather_alerts`, `email_inspiration` (`0005`) |
| `auth_provider` | `VARCHAR(50)` | `NO` | `"local"` | Authentication provider (`"local"` or `"google"`) |
| `is_verified` | `BOOLEAN` | `NO` | `False` | Email verification status (set `True` after 6-digit OTP verification or Google OAuth) |
| `deleted_at` | `TIMESTAMPTZ` | `YES` | `NULL` | Soft-deletion timestamp when account PII is anonymized (`UC 2.22`, `0005`) |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` (`server_default`) | Account creation timestamp |

### Table: `otp_tokens` (`0005_auth_otp_sessions_profile`)

Defined in `src/backend/app/models/auth.py` (`OtpToken`). Supports email registration verification (`UC 2.1`) and password recovery (`UC 2.3`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `otp_id` | `UUID` | `NO` | `Primary Key` | Unique OTP token identifier |
| `user_id` | `UUID` | `NO` | `FK -> users.user_id` (`CASCADE`), `Indexed` | Target user |
| `email` | `VARCHAR(255)` | `NO` | `Indexed` | Target email address |
| `code_hash` | `VARCHAR(128)` | `NO` | — | HMAC-SHA256 hash of 6-digit OTP |
| `purpose` | `VARCHAR(32)` | `NO` | `Indexed` | `"verify_email"` or `"reset_password"` |
| `expires_at` | `TIMESTAMPTZ` | `NO` | — | Expiry timestamp (10 minutes from creation) |
| `consumed_at` | `TIMESTAMPTZ` | `YES` | `NULL` | Timestamp when OTP was consumed or superseded |
| `attempts` | `INTEGER` | `NO` | `0` | Failed verification attempt counter (locked at 5) |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` | Creation timestamp |

### Table: `auth_sessions` (`0005_auth_otp_sessions_profile`)

Defined in `src/backend/app/models/auth.py` (`AuthSession`). Tracks server-side JWT sessions (`jti`) for instant revocation on logout (`current` vs `all`, `UC 2.21`), password reset (`UC 2.3`), and account deletion (`UC 2.22`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `session_id` | `UUID` | `NO` | `Primary Key` | Matches JWT `jti` claim |
| `user_id` | `UUID` | `NO` | `FK -> users.user_id` (`CASCADE`), `Indexed` | Session owner |
| `user_agent` | `VARCHAR(512)` | `YES` | `NULL` | Client User-Agent captured at login |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` | Login timestamp |
| `expires_at` | `TIMESTAMPTZ` | `NO` | — | Session expiration timestamp |
| `revoked_at` | `TIMESTAMPTZ` | `YES` | `NULL` | Non-null when revoked (checked on every `get_current_user` call) |

### Table: `locations` (`0002_create_schedule_tables`, seeded by `0003_seed_locations`, geocoded by `0006_planner_extensions_tables`)

Defined in `src/backend/app/models/location.py` (`Location`). Stores the 98 curated Vietnamese places seeded from `src/backend/app/data/*.json` (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json`) plus custom locations.

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `location_id` | `UUID` | `NO` | `Primary Key` (`uuid.uuid4`) | Unique location identifier |
| `city` | `VARCHAR(100)` | `NO` | `Indexed` | Display city name (`Đà Lạt`, `Hà Nội`, `Huế`, `Nha Trang`, `Vũng Tàu`) |
| `city_slug` | `VARCHAR(64)` | `NO` | `Indexed` | Normalized slug (`dalat`, `hanoi`, `hue`, `nhatrang`, `vungtau`, `custom`) |
| `label` | `VARCHAR(100)` | `NO` | `Indexed` | Place category (`địa điểm tham quan`, `quán ăn`, `cafe`, `công viên giải trí`, `khu nghỉ dưỡng`, `địa điểm mua sắm`) |
| `name` | `VARCHAR(255)` | `NO` | — | Place name |
| `rating` | `FLOAT` | `YES` | `NULL` | Average rating |
| `review_count` | `INTEGER` | `YES` | `NULL` | Review count |
| `address` | `VARCHAR(512)` | `NO` | — | Street address |
| `opening_hours` | `JSONB` (JSON) | `YES` | `NULL` | List of opening-hour strings |
| `phone_number` | `VARCHAR(64)` | `YES` | `NULL` | Contact phone number |
| `website` / `menu_url` / `booking_url` / `google_maps_url` | `VARCHAR(512)` | `YES` | `NULL` | External links |
| `booking_time` | `JSONB` (JSON) | `YES` | `NULL` | Booking hours list |
| `description` | `TEXT` | `YES` | `NULL` | Place description |
| `mapbox_place_id` | `VARCHAR(255)` | `YES` | `NULL` | Optional Mapbox geocoding ID |
| `latitude` / `longitude` | `FLOAT` | `YES` | Backfilled in `0006` | Deterministic coordinates for all 98 seeded Vietnamese catalog places (`core/seed.py`) |
| `is_catalog` | `BOOLEAN` | `NO` | `False` | `True` for JSON-seeded catalog places |
| `source_file` | `VARCHAR(100)` | `YES` | `NULL` | Source JSON filename |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` | Creation timestamp |

### Table: `trips` (`0002_create_schedule_tables` + `0004_add_trip_code`)

Defined in `src/backend/app/models/trip.py` (`Trip`). Contains `trip_id` (PK), `trip_code` (unique 8-digit numeric slug), `created_by` FK, `title`, `destination`, `destination_slug`, `description`, `start_date`, `end_date`, `total_budget`, `base_currency`, `travel_style`, `cover_image`, `invite_token`, `public_share_token`, `is_public`, `version`, `created_at`, `updated_at`.

### Table: `trip_members` (`0002_create_schedule_tables`)

Defined in `src/backend/app/models/trip.py` (`TripMember`). Composite PK `(trip_id, user_id)` with `CASCADE` FKs, `role` (`"leader"` or `"member"`), and `joined_at`.

### Table: `activities` (`0002_create_schedule_tables`)

Defined in `src/backend/app/models/activity.py` (`Activity`). Contains `activity_id` (PK), `trip_id` FK, `location_id` nullable FK, `title`, `description`, `category`, `location_name`, `activity_date`, `start_time`, `end_time`, `order_index`, `estimated_cost`, `is_outdoor`, `transit_distance_km` (ready for `UC 2.12` Workstream C), `transit_duration_mins` (ready for `UC 2.12` Workstream C), `version` (optimistic concurrency lock for `409` offline sync conflict detection), `created_at`, `updated_at`.

### Table: `activity_comments` (`0002_create_schedule_tables`)

Defined in `src/backend/app/models/activity.py` (`ActivityComment`). Stores `comment_id` (PK), `activity_id` FK, `user_id` FK, `content`, `created_at`.

### Table: `weather_alerts` (`0006_planner_extensions_tables`)

Defined in `src/backend/app/models/planner.py` (`WeatherAlert`). Persists outdoor rain/storm alerts and dismissal state (`UC 2.13`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `alert_id` | `UUID` | `NO` | `Primary Key` | Unique alert ID |
| `trip_id` | `UUID` | `NO` | `FK -> trips.trip_id` (`CASCADE`), `Indexed` | Owning trip |
| `activity_id` | `UUID` | `YES` | `FK -> activities.activity_id` (`CASCADE`), `Indexed` | Impacted outdoor activity |
| `alert_date` | `DATE` | `NO` | `Indexed` | Forecast calendar date |
| `condition` | `VARCHAR(50)` | `NO` | — | `"rain"`, `"storm"`, etc. |
| `severity` | `VARCHAR(32)` | `NO` | `"warning"` | `"info"`, `"warning"`, `"high"` |
| `temperature_c` | `FLOAT` | `YES` | `NULL` | Forecast temperature (°C) |
| `precipitation_prob` | `INTEGER` | `NO` | `0` | Rain probability (0–100%) |
| `message` | `TEXT` | `NO` | — | User-facing outdoor alert text |
| `dismissed` | `BOOLEAN` | `NO` | `False` | Persisted dismissal flag |
| `fetched_at` | `TIMESTAMPTZ` | `NO` | `now()` | Last forecast fetch timestamp |

### Table: `ai_prompt_logs` (`0006_planner_extensions_tables`)

Defined in `src/backend/app/models/planner.py` (`AiPromptLog`). Tracks AI itinerary prompts, structured draft JSON, and daily per-user generation quota (`UC 2.15`, `UC 2.16`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `prompt_id` | `UUID` | `NO` | `Primary Key` | Unique generation log ID |
| `trip_id` | `UUID` | `YES` | `FK -> trips.trip_id` (`SET NULL`), `Indexed` | Target trip |
| `user_id` | `UUID` | `NO` | `FK -> users.user_id` (`CASCADE`), `Indexed` | Requesting user (used for daily quota enforcement) |
| `destination` | `VARCHAR(255)` | `NO` | — | Requested destination |
| `duration_days` | `INTEGER` | `NO` | — | Requested duration (1–30) |
| `budget` | `NUMERIC(14,2)` | `NO` | `0.00` | Target budget |
| `travel_style` | `VARCHAR(100)` | `YES` | `NULL` | Travel style preset |
| `prompt_text` | `TEXT` | `YES` | `NULL` | Optional custom user preferences |
| `response_json` | `JSON` | `YES` | `NULL` | Structured generated itinerary draft |
| `status` | `VARCHAR(32)` | `NO` | `"generated"` | `"generated"`, `"imported"`, `"failed"` |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()`, `Indexed` | Creation timestamp |

---

## 3. Planned Tables (Remaining PA5 Workstreams — See [TEAM_HANDOFF.md](./TEAM_HANDOFF.md))

- **Workstream A (Trần Viết Bảo)**: `expense_categories`, `expenses`, `expense_splits`, `debt_settlements`
- **Workstream B (Hoàng Đức Thịnh)**: `notifications` (and optional `trip_invitations`)

---

## 4. Migration & Seeding Workflow (Alembic)

1. Check current heads before creating any migration:
   ```bash
   cd src/backend && .venv/bin/alembic heads
   ```
2. Edit or add SQLAlchemy models in `src/backend/app/models/` and export them in `src/backend/app/models/__init__.py`.
3. Generate and apply a new migration:
   ```bash
   docker compose -f src/compose.yaml exec backend alembic revision --autogenerate -m "describe_change"
   docker compose -f src/compose.yaml exec backend alembic upgrade head
   ```
4. If two parallel branches both branch from `0006_planner_extensions_tables`, merge them before PR:
   ```bash
   cd src/backend && .venv/bin/alembic merge heads -m "merge_parallel_workstreams"
   ```
5. Catalog JSON data lives in `src/backend/app/data/` (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json`) and is idempotently synced (with deterministic coordinates) via `python -m app.core.seed` in `src/backend/entrypoint.sh`.

---

## 5. Initialization & Backup

- **Automatic Initialization**: `src/backend/entrypoint.sh` waits for PostgreSQL, runs `alembic upgrade head`, and runs `python -m app.core.seed` before starting Uvicorn.
- **Persistent Storage**: Data is stored in the Docker named volume `postgres_data`.
- **Backup**:
  ```bash
  docker compose -f src/compose.yaml exec -T db pg_dump -U tripfellow tripfellow > backup.sql
  ```
- **Restore**:
  ```bash
  cat backup.sql | docker compose -f src/compose.yaml exec -T db psql -U tripfellow -d tripfellow
  ```
