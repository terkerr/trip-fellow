# Trip Fellow — Database Documentation

## 1. Current Database Engine & Setup

- **Engine**: PostgreSQL 16 (`postgres:16-alpine` in `src/compose.yaml`)
- **ORM**: SQLAlchemy 2 (`src/backend/app/core/database.py`)
- **Driver**: Psycopg 3 (`psycopg[binary]`)
- **Migrations**: Alembic (`src/backend/alembic/`)

The [SAD v2.0](../analysis-and-design/TripFellow-SAD-v2.0.pdf) §4.8 shows the target PostgreSQL design. The applied schema is defined by the SQLAlchemy models and Alembic revisions in the repository.

---

## 2. Implemented Schema (Actual Tables)

Thirteen tables currently exist in PostgreSQL, managed by Alembic revisions `0001_create_users`, `0002_create_schedule_tables`, `0003_seed_locations`, `0004_add_trip_code`, `0005_expenses_and_coords`, `0006_notifications_and_weather`, and `0007_trip_roles_and_requests`.

### Table: `users` (`0001_create_users`)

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

### Table: `locations` (`0002_create_schedule_tables` + seeded by `0003_seed_locations`)

Defined in `src/backend/app/models/location.py` (`Location`). Stores the 147 curated Vietnamese places seeded from `src/backend/app/data/*.json` (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json`) as well as user-defined custom locations.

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
| `website` | `VARCHAR(512)` | `YES` | `NULL` | Official website or social URL |
| `menu_url` | `VARCHAR(512)` | `YES` | `NULL` | Menu link (when provided in JSON data) |
| `booking_url` | `VARCHAR(512)` | `YES` | `NULL` | Booking link (when provided in JSON data) |
| `booking_time` | `JSONB` (JSON) | `YES` | `NULL` | Booking hours list (when provided in JSON data) |
| `google_maps_url` | `VARCHAR(512)` | `YES` | `NULL` | Google Maps URL |
| `description` | `TEXT` | `YES` | `NULL` | Place description |
| `mapbox_place_id` | `VARCHAR(255)` | `YES` | `NULL` | Reserved for Mapbox geocoding integration |
| `latitude` | `FLOAT` | `YES` | `NULL` | Geographic latitude (populated for all 147 catalog places by `seed.py`) |
| `longitude` | `FLOAT` | `YES` | `NULL` | Geographic longitude (populated for all 147 catalog places by `seed.py`) |
| `is_catalog` | `BOOLEAN` | `NO` | `False` | `True` for JSON-seeded catalog places |
| `source_file` | `VARCHAR(100)` | `YES` | `NULL` | Source JSON filename (e.g., `DaLat.json`) |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` (`server_default`) | Creation timestamp |

Constraints & Indexes: `uq_locations_catalog_entry` unique constraint on `(city_slug, name, source_file)`, plus `ix_locations_city_slug_label` composite index.

The current files have 118 direct pairs and 29 estimates. Source-only `coordinate_reference` and `coordinate_hint` support offline seeding. The API computes `coordinates_estimated` from the catalog. The flag is not a database column.

### Table: `trips` (`0002_create_schedule_tables` + `0004_add_trip_code` + `0006_notifications_and_weather` + `0007_trip_roles_and_requests`)

Defined in `src/backend/app/models/trip.py` (`Trip`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `trip_id` | `UUID` | `NO` | `Primary Key` (`uuid.uuid4`) | Unique internal trip identifier |
| `trip_code` | `VARCHAR(12)` | `NO` | `Unique`, `Indexed` (`ix_trips_trip_code`) | Random 8-digit numeric code for `/trip/{trip_code}` URLs and future member invites |
| `created_by` | `UUID` | `NO` | `FK -> users.user_id` (`CASCADE`), `Indexed` | Creator user ID |
| `title` | `VARCHAR(255)` | `NO` | — | Trip title |
| `destination` | `VARCHAR(255)` | `NO` | — | Destination display string |
| `destination_slug` | `VARCHAR(64)` | `YES` | `Indexed` | Matched catalog slug if destination matches a seeded city |
| `description` | `TEXT` | `YES` | `NULL` | Optional trip notes |
| `start_date` | `DATE` | `NO` | — | Inclusive start date |
| `end_date` | `DATE` | `NO` | — | Inclusive end date |
| `total_budget` | `NUMERIC(14,2)` | `NO` | `0.00` | Target trip budget |
| `base_currency` | `VARCHAR(10)` | `NO` | `"VND"` | Base currency code (`VND`, `USD`, `EUR`, `JPY`, `GBP`) |
| `travel_style` | `VARCHAR(100)` | `YES` | `NULL` | Travel style preference |
| `cover_image` | `VARCHAR(512)` | `YES` | `NULL` | Cover artwork path (`/images/dalat.svg`, etc.) |
| `invite_token` | `VARCHAR(64)` | `NO` | `Unique` | Shareable workspace invite token |
| `link_requires_approval` | `BOOLEAN` | `NO` | `TRUE` | Require manager approval for shared link applications |
| `public_share_token` | `VARCHAR(64)` | `YES` | `Unique`, `NULL` | Optional public share token |
| `is_public` | `BOOLEAN` | `NO` | `False` | Public visibility flag |
| `version` | `INTEGER` | `NO` | `1` | Optimistic concurrency version |
| `discord_webhook_url` | `VARCHAR(512)` | `YES` | `NULL` | Optional SSRF-validated Discord Incoming Webhook URL (hidden from non-leaders) |
| `notify_members_trip` | `BOOLEAN` | `NO` | `TRUE` (`server_default`) | Toggle Discord delivery for trip & member events |
| `notify_schedule` | `BOOLEAN` | `NO` | `TRUE` (`server_default`) | Toggle Discord delivery for itinerary schedule events |
| `notify_expenses` | `BOOLEAN` | `NO` | `TRUE` (`server_default`) | Toggle Discord delivery for expense & settlement events |
| `notify_weather` | `BOOLEAN` | `NO` | `TRUE` (`server_default`) | Toggle Discord delivery for weather briefings & alerts |
| `weather_briefing_hour` | `INTEGER` | `NO` | `20` (`CHECK 0..23`) | Local hour (`0–23`) for daily evening weather briefing |
| `timezone` | `VARCHAR(64)` | `NO` | `"Asia/Ho_Chi_Minh"` | IANA timezone identifier for trip weather scheduling |
| `weather_lat` | `FLOAT` | `YES` | `NULL` | Cached destination latitude from Open-Meteo Geocoding |
| `weather_lng` | `FLOAT` | `YES` | `NULL` | Cached destination longitude from Open-Meteo Geocoding |
| `weather_location_label` | `VARCHAR(255)` | `YES` | `NULL` | Cached display label for resolved weather location |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NO` | `now()` | Last update timestamp |

Check constraint: `ck_trips_weather_briefing_hour_range` (`weather_briefing_hour >= 0 AND weather_briefing_hour <= 23`).

### Table: `trip_members` (`0002_create_schedule_tables`)

Defined in `src/backend/app/models/trip.py` (`TripMember`). Composite primary key `(trip_id, user_id)` with `CASCADE` foreign keys to `trips` and `users`, `role` (`"leader"`, `"co_leader"` or `"member"`), and `joined_at`.

Revision `0007_trip_roles_and_requests` checks role values and adds a unique partial index on `trip_id` for Leaders. Each nonempty roster keeps one Leader, preferring the creator among existing Leaders, then the earliest join and user ID. Up to two additional legacy Leaders become Co-leaders. Further Leaders become Members. Back up the database before upgrading. A downgrade discards pending requests and maps Co-leaders to Members. It cannot recover the old assignments.

The API locks the trip row with PostgreSQL `FOR NO KEY UPDATE` before reading the roster for membership mutations. This serializes the two-seat Co-leader check while allowing notification inserts to validate their foreign keys. Leaving as Leader requires a successor. A transfer releases the old Leader slot and assigns the next Leader in a single transaction.

### Table: `trip_requests` (`0007_trip_roles_and_requests`)

`TripRequest` stores pending decisions with `request_id` (UUID primary key), `trip_id`, `user_id` (applicant or nominee), `requested_by` (applicant or nominating Co-leader), `kind` (`join` or `promotion`) and `created_at`. The foreign keys cascade on deletion. A unique key on `(trip_id, user_id, kind)` prevents duplicate pending decisions. Approval rechecks current eligibility. Decisions delete the pending row.

### Table: `activities` (`0002_create_schedule_tables`)

Defined in `src/backend/app/models/activity.py` (`Activity`).

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `activity_id` | `UUID` | `NO` | `Primary Key` (`uuid.uuid4`) | Unique activity identifier |
| `trip_id` | `UUID` | `NO` | `FK -> trips.trip_id` (`CASCADE`), `Indexed` | Owning trip ID |
| `location_id` | `UUID` | `YES` | `FK -> locations.location_id` (`SET NULL`), `Indexed` | Linked catalog or custom location |
| `title` | `VARCHAR(255)` | `NO` | — | Activity title |
| `description` | `TEXT` | `YES` | `NULL` | Activity notes/description |
| `category` | `VARCHAR(100)` | `NO` | `"địa điểm tham quan"` | Activity category / place label |
| `location_name` | `VARCHAR(255)` | `YES` | `NULL` | Location display label |
| `activity_date` | `DATE` | `NO` | `Indexed` | Scheduled calendar date |
| `start_time` | `VARCHAR(10)` | `NO` | — | Start time (`HH:MM`) |
| `end_time` | `VARCHAR(10)` | `YES` | `NULL` | Optional end time (`HH:MM`) |
| `order_index` | `INTEGER` | `NO` | `0` | Intra-day sort sequence |
| `estimated_cost` | `NUMERIC(14,2)` | `NO` | `0.00` | Estimated cost in trip's `base_currency` |
| `is_outdoor` | `BOOLEAN` | `NO` | `False` | Outdoor indicator |
| `transit_distance_km` | `FLOAT` | `YES` | `NULL` | Reserved for Mapbox routing |
| `transit_duration_mins` | `INTEGER` | `YES` | `NULL` | Reserved for Mapbox routing |
| `version` | `INTEGER` | `NO` | `1` | Optimistic concurrency version |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NO` | `now()` | Last update timestamp |

### Table: `activity_comments` (`0002_create_schedule_tables`)

Defined in `src/backend/app/models/activity.py` (`ActivityComment`). Stores `comment_id` (PK), `activity_id` (`FK -> activities.activity_id`, `CASCADE`), `user_id` (`FK -> users.user_id`, `CASCADE`), `content`, and `created_at`.

### Tables: `trip_invitations`, `expenses`, `expense_splits`, `expense_settlements` (`0005_expenses_and_coords`)

Defined in `src/backend/app/models/trip.py` (`TripInvitation`) and `src/backend/app/models/expense.py` (`Expense`, `ExpenseSplit`, `ExpenseSettlement`):
- **`trip_invitations`**: `invitation_id` (UUID PK), `trip_id` (`FK -> trips.trip_id`, `CASCADE`), `invited_email` (indexed lowercase email), `invite_token` (unique), `invited_by` (`FK -> users.user_id`), `status` (`"pending" | "accepted"`), `created_at`, `accepted_at`, with unique `(trip_id, invited_email)`. Only the invited email can accept the personal token. Declining or revoking removes the pending row. A shared link uses the separate trip policy.
- **`expenses`**: `expense_id` (UUID PK), `trip_id` (`FK -> trips.trip_id`, `CASCADE`), `paid_by` (`FK -> users.user_id`), `created_by` (`FK -> users.user_id`), `description`, `category`, `amount` (`NUMERIC(14,2)` in trip `base_currency`), `currency`, `original_amount`, `split_mode` (`"equal" | "exact" | "percentage"`), `expense_date`, `note`, `created_at`.
- **`expense_splits`**: Composite PK `(expense_id, user_id)` with `share_amount` (`NUMERIC(14,2)`) storing each participating member's allocated share (summed per user as `my_spent` against `trips.total_budget`).
- **`expense_settlements`**: `settlement_id` (UUID PK), `trip_id`, `from_user_id`, `to_user_id`, `amount`, `payment_method`, `payment_date`, `reference`, `recorded_by`, `created_at`.

### Tables: `notifications`, `weather_alert_states` (`0006_notifications_and_weather`)

Defined in `src/backend/app/models/notification.py` (`Notification`, `WeatherAlertState`).

#### `notifications`

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `notification_id` | `UUID` (`postgresql.UUID(as_uuid=True)`) | `NO` | `Primary Key` (`uuid.uuid4`) | Unique notification identifier |
| `user_id` | `UUID` | `NO` | `FK -> users.user_id` (`CASCADE`), `Indexed` (`ix_notifications_user_id`) | Recipient user ID |
| `trip_id` | `UUID` | `YES` | `FK -> trips.trip_id` (`SET NULL`), `Indexed` (`ix_notifications_trip_id`) | Associated trip ID (preserved as `NULL` after trip deletion) |
| `actor_id` | `UUID` | `YES` | `FK -> users.user_id` (`SET NULL`) | User who triggered the event (`NULL` for system weather events) |
| `category` | `VARCHAR(32)` | `NO` | — | Category (`members_trip`, `schedule`, `expenses`, `weather`) |
| `event_type` | `VARCHAR(64)` | `NO` | — | Specific event type (e.g., `ACTIVITY_CREATED`, `SETTLEMENT_RECORDED`, `WEATHER_ALERT`) |
| `title` | `VARCHAR(255)` | `NO` | — | Short English notification headline |
| `message` | `TEXT` | `NO` | — | Detailed English notification body |
| `metadata_json` | `JSONB` (JSON) | `YES` | `NULL` | Structured event metadata (balances, weather details, counts) |
| `is_read` | `BOOLEAN` | `NO` | `FALSE` (`server_default`), `Indexed` (`ix_notifications_is_read`) | Unread/read state for bell badge and feeds |
| `created_at` | `TIMESTAMPTZ` | `NO` | `now()` (`server_default`) | UTC creation timestamp |

#### `weather_alert_states`

| Column | Type | Nullable | Default / Constraint | Description |
| --- | --- | --- | --- | --- |
| `state_id` | `UUID` (`postgresql.UUID(as_uuid=True)`) | `NO` | `Primary Key` (`uuid.uuid4`) | Unique weather state identifier |
| `trip_id` | `UUID` | `NO` | `FK -> trips.trip_id` (`CASCADE`), `Unique`, `Indexed` (`ix_weather_alert_states_trip_id`) | One state row per trip |
| `last_briefing_for_date` | `DATE` | `YES` | `NULL` | Target date of last sent evening briefing (idempotency guard) |
| `last_alert_code` | `INTEGER` | `YES` | `NULL` | Worst WMO code of last sent severe weather alert |
| `last_alerted_at` | `TIMESTAMPTZ` | `YES` | `NULL` | UTC timestamp of last sent severe alert (3h cooldown guard) |
| `last_checked_at` | `TIMESTAMPTZ` | `YES` | `NULL` | UTC timestamp of last successful Open-Meteo check |

---

## 3. Planned Tables (Not Yet Implemented)

The remaining entities in the target design include `otp_tokens` and `ai_prompt_logs`. (`notifications` and `weather_alert_states` are implemented in `0006_notifications_and_weather`, and `expenses`, `expense_splits`, and `expense_settlements` are implemented in `0005_expenses_and_coords`.)

### Planned Expense Sharing schema

| Target table | Purpose |
| --- | --- |
| `expenses` | Trip, payer, category, original amount and currency, applied FX rate, converted amount, date, split mode, receipt reference, and version. |
| `expense_splits` | One allocation per expense and participant. |
| `expense_categories` | Category names and metadata, including category archive state. |
| `debt_settlements` | Trip-scoped transfer identity and settlement state. |
| `settlement_events` | Confirmation and reversal history with actor, timestamp, payment details, and the referenced event for reversals. |

These are target entities from SAD v2.0 §§4.3 and 4.8. Expense ORM models and migrations are pending. Before writing the migration, resolve the following design decisions with the team.

- **Category ownership and history.** The SAD shows categories associated with a user. The PA4 tests expect uniqueness and a maximum of 20 custom categories per trip, plus color metadata. Agree on scope, case-insensitive uniqueness, and preservation of historical references when categories are archived.
- **Monetary precision and denomination.** Agree on supported currency scales and FX precision. Preserve the original amount and applied rate. The trip API currently allows edits to `trips.base_currency`, so decide how to handle an existing ledger before permitting writes in a different denomination.
- **Participants and audit history.** Expense and split writes need one transaction. Keep participant attribution when a membership ends. Define stable transfer IDs and transaction or version checks for duplicate confirmations and reversals. Reversals should append an audit event.
- **Optional fields.** The PA4 tests mention an optional activity link, which the SAD expense entity does not define. The SAD identifies the payer but has no separate creator field. Agree on either field before adding it to the contract.

---

## 4. Migration & Seeding Workflow (Alembic)

1. Edit or add SQLAlchemy models in `src/backend/app/models/` and export them in `src/backend/app/models/__init__.py` so `alembic/env.py` detects them via `Base.metadata`.
2. Generate a new migration inside the running backend container:
   ```bash
   docker compose -f src/compose.yaml exec backend alembic revision --autogenerate -m "describe_change"
   ```
3. Review the generated file in `src/backend/alembic/versions/` and apply it:
   ```bash
   docker compose -f src/compose.yaml exec backend alembic upgrade head
   ```
4. Catalog JSON data lives in `src/backend/app/data/` (`DaLat.json`, `HaNoi.json`, `Hue.json`, `NhaTrang.json`, `VungTau.json`) and is seeded automatically by migration `0003_seed_locations_from_json.py` as well as idempotently synced via `python -m app.core.seed` in `src/backend/entrypoint.sh`.

---

## 5. Initialization & Backup

- **Automatic Initialization**: `src/backend/entrypoint.sh` waits for PostgreSQL (`depends_on: db: condition: service_healthy` in `src/compose.yaml`), runs `alembic upgrade head`, and runs `python -m app.core.seed` before starting Uvicorn.
- **Persistent Storage**: Data is stored in the Docker named volume `postgres_data`.
- **Backup**:
  ```bash
  docker compose -f src/compose.yaml exec -T db pg_dump -U tripfellow tripfellow > backup.sql
  ```
- **Restore**:
  ```bash
  # Linux / macOS
  cat backup.sql | docker compose -f src/compose.yaml exec -T db psql -U tripfellow -d tripfellow
  ```
