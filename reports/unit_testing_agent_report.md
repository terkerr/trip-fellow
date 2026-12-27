# Trip Fellow — Automated Unit Testing Agent Report

- **Generated At (UTC)**: `2026-12-27T15:08:22.568Z`

## Backend Unit Testing Agent

- **Agent Script**: `scripts/testing_agents/backend_unit_agent.py`
- **Status**: **PASSED**
- **Test Cases**: 120 Passed / 0 Failed / 120 Total
- **Statement Coverage**: `93.36%` (4427/4742) — Gate `>= 80%`
- **Method (Function) Coverage**: `95.9%` (234/244)
- **Branch Coverage**: `76.96%` (999/1298)
- **HTML Coverage Report**: `reports/coverage/backend-unit/index.html`

### Registered Components & Tag Verification

| Component ID | Use Cases | Test Script | Normal | BVA | Error | Mocks | Status |
| --- | --- | --- | :---: | :---: | :---: | :---: | :---: |
| `backend-auth-security` | UC 2.1, UC 2.2, UC 2.3, UC 2.7, UC 2.8, UC 2.20, UC 2.21 | `tests/test_auth_unit.py` | Yes | Yes | Yes | Yes | PASS |
| `backend-schedule-api` | UC 2.9, UC 2.10, UC 2.17, UC 2.18, UC 2.19 | `tests/test_schedule_api.py` | Yes | Yes | Yes | Yes | PASS |
| `backend-catalog-coordinates` | UC 2.9, UC 2.12 | `tests/test_catalog_coordinates.py` | Yes | Yes | Yes | Yes | PASS |
| `backend-buddies-expenses-map` | UC 2.5, UC 2.6, UC 2.11, UC 2.12, UC 2.22, UC 2.23, UC 2.24 | `tests/test_buddies_expenses_map.py` | Yes | Yes | Yes | Yes | PASS |
| `backend-expenses-api` | UC 2.4, UC 2.6, UC 2.11, UC 2.23 | `tests/test_expenses_api.py` | Yes | Yes | Yes | Yes | PASS |
| `backend-expenses-domain` | UC 2.4, UC 2.6, UC 2.11, UC 2.23 | `tests/test_expenses.py` | Yes | Yes | Yes | No | PASS |
| `backend-ai-itinerary` | UC 2.15, UC 2.16 | `tests/test_ai_unit.py` | Yes | Yes | Yes | Yes | PASS |
| `backend-notifications` | UC 2.14, UC 2.25 | `tests/test_notifications.py` | Yes | Yes | Yes | Yes | PASS |
| `backend-weather-alerts` | UC 2.13, UC 2.25 | `tests/test_weather_notifications.py` | Yes | Yes | Yes | Yes | PASS |

### Executed Test Cases

| Test Case Name | Suite / Script | Status |
| --- | --- | :---: |
| `test_security_hashing_and_jwt_normal` | `tests.test_auth_unit` | Passed |
| `test_register_creates_verified_user_and_starts_session` | `tests.test_auth_unit` | Passed |
| `test_register_password_length_bva[1234567-422]` | `tests.test_auth_unit` | Passed |
| `test_register_password_length_bva[12345678-201]` | `tests.test_auth_unit` | Passed |
| `test_register_password_length_bva[password2-201]` | `tests.test_auth_unit` | Passed |
| `test_register_password_length_bva[password3-422]` | `tests.test_auth_unit` | Passed |
| `test_register_duplicate_and_validation_errors` | `tests.test_auth_unit` | Passed |
| `test_login_providers_and_mocked_google_oauth` | `tests.test_auth_unit` | Passed |
| `test_deps_rejects_missing_tampered_invalid_jti_expired_and_revoked_sessions` | `tests.test_auth_unit` | Passed |
| `test_profile_update_bio_avatar_bva_and_change_password` | `tests.test_auth_unit` | Passed |
| `test_logout_current_vs_all_devices_and_idempotency` | `tests.test_auth_unit` | Passed |
| `test_delete_account_blocks_sole_leader_and_anonymizes_on_success` | `tests.test_auth_unit` | Passed |
| `test_delete_account_manual_and_random_leader_handoff_and_co_leader_rules` | `tests.test_auth_unit` | Passed |
| `test_seed_locations_loads_all_five_json_files_idempotently` | `tests.test_schedule_api` | Passed |
| `test_locations_endpoints_filter_and_search` | `tests.test_schedule_api` | Passed |
| `test_trip_and_schedule_full_lifecycle` | `tests.test_schedule_api` | Passed |
| `test_trip_update_delete_and_validation_edge_cases` | `tests.test_schedule_api` | Passed |
| `test_alembic_migration_chain_is_linear_and_valid` | `tests.test_schedule_api` | Passed |
| `test_seed_locations_without_autocommit_and_json_integrity` | `tests.test_schedule_api` | Passed |
| `test_clear_optional_fields_and_import_append_vs_replace` | `tests.test_schedule_api` | Passed |
| `test_export_trip_and_create_new_trip_from_imported_json` | `tests.test_schedule_api` | Passed |
| `test_import_new_trip_validates_day_bounds_and_duration` | `tests.test_schedule_api` | Passed |
| `test_catalog_coordinates` | `tests.test_catalog_coordinates` | Passed |
| `test_explicit_and_url_pairs_never_hash` | `tests.test_catalog_coordinates` | Passed |
| `test_targeted_invite_and_moderated_link_enforce_rbac` | `tests.test_buddies_expenses_map` | Passed |
| `test_priority_2_equal_expense_split_updates_outer_personal_budget_25k_of_100k` | `tests.test_buddies_expenses_map` | Passed |
| `test_priority_3_all_catalog_places_and_day_stops_have_lat_lon_coordinates` | `tests.test_buddies_expenses_map` | Passed |
| `test_moderated_link_private_inbox_and_rotation` | `tests.test_buddies_expenses_map` | Passed |
| `test_personal_invites_only_for_recipient` | `tests.test_buddies_expenses_map` | Passed |
| `test_leadership_limits_reviews_and_handoff` | `tests.test_buddies_expenses_map` | Passed |
| `test_private_request_notifications_and_stale_nomination` | `tests.test_buddies_expenses_map` | Passed |
| `test_expense_patch_edit_rbac_noop_and_notifications` | `tests.test_expenses_api` | Passed |
| `test_expense_validation_duplicates_fx_and_precision` | `tests.test_expenses_api` | Passed |
| `test_settlement_guards_partial_overpayment_former_member_and_undo` | `tests.test_expenses_api` | Passed |
| `test_category_normalization_duplicates_quota_and_rename` | `tests.test_expenses` | Passed |
| `test_expense_details_validate_trip_access_payer_and_category` | `tests.test_expenses` | Passed |
| `test_fx_uses_exact_rate_rounding_and_same_currency` | `tests.test_expenses` | Passed |
| `test_fx_rejects_invalid_amounts[0]` | `tests.test_expenses` | Passed |
| `test_fx_rejects_invalid_amounts[-1]` | `tests.test_expenses` | Passed |
| `test_fx_rejects_invalid_amounts[NaN]` | `tests.test_expenses` | Passed |
| `test_fx_rejects_invalid_amounts[Infinity]` | `tests.test_expenses` | Passed |
| `test_fx_rejects_invalid_amounts[0.001]` | `tests.test_expenses` | Passed |
| `test_fx_reports_unavailable_quote[None]` | `tests.test_expenses` | Passed |
| `test_fx_reports_unavailable_quote[rate1]` | `tests.test_expenses` | Passed |
| `test_fx_reports_unavailable_quote[rate2]` | `tests.test_expenses` | Passed |
| `test_fx_reports_unavailable_quote[rate3]` | `tests.test_expenses` | Passed |
| `test_equal_split_conserves_odd_total_and_breaks_ties_by_member_id` | `tests.test_expenses` | Passed |
| `test_exact_split_accepts_zero_share_and_uses_converted_total` | `tests.test_expenses` | Passed |
| `test_exact_split_reports_signed_discrepancy[99.99-0.01]` | `tests.test_expenses` | Passed |
| `test_exact_split_reports_signed_discrepancy[100.01--0.01]` | `tests.test_expenses` | Passed |
| `test_percentage_split_uses_largest_remainder_and_keeps_zero_shares` | `tests.test_expenses` | Passed |
| `test_percentage_split_rejects_even_a_small_mismatch_without_context_rounding` | `tests.test_expenses` | Passed |
| `test_split_rejects_invalid_participants_and_values[equal-shares0]` | `tests.test_expenses` | Passed |
| `test_split_rejects_invalid_participants_and_values[equal-shares1]` | `tests.test_expenses` | Passed |
| `test_split_rejects_invalid_participants_and_values[exact-shares2]` | `tests.test_expenses` | Passed |
| `test_split_rejects_invalid_participants_and_values[exact-shares3]` | `tests.test_expenses` | Passed |
| `test_split_rejects_invalid_participants_and_values[percentage-shares4]` | `tests.test_expenses` | Passed |
| `test_split_rejects_invalid_participants_and_values[percentage-shares5]` | `tests.test_expenses` | Passed |
| `test_ledger_aggregates_actual_shares_and_preserves_historical_members` | `tests.test_expenses` | Passed |
| `test_incomplete_expenses_fail_instead_of_displaying_misleading_transfers[shares0]` | `tests.test_expenses` | Passed |
| `test_incomplete_expenses_fail_instead_of_displaying_misleading_transfers[shares1]` | `tests.test_expenses` | Passed |
| `test_incomplete_expenses_fail_instead_of_displaying_misleading_transfers[shares2]` | `tests.test_expenses` | Passed |
| `test_optimal_transfers_improves_on_largest_first_greedy` | `tests.test_expenses` | Passed |
| `test_optimal_transfers_against_independent_zero_sum_partition_oracle` | `tests.test_expenses` | Passed |
| `test_settlement_confirmation_history_reversal_and_new_expense` | `tests.test_expenses` | Passed |
| `test_settlement_can_be_confirmed_by_either_party_or_leader[actor0]` | `tests.test_expenses` | Passed |
| `test_settlement_can_be_confirmed_by_either_party_or_leader[actor1]` | `tests.test_expenses` | Passed |
| `test_settlement_can_be_confirmed_by_either_party_or_leader[actor2]` | `tests.test_expenses` | Passed |
| `test_settlement_denies_unrelated_members_and_non_members[actor0]` | `tests.test_expenses` | Passed |
| `test_settlement_denies_unrelated_members_and_non_members[actor1]` | `tests.test_expenses` | Passed |
| `test_settlement_updates_only_the_selected_transfer_and_validates_payment_details` | `tests.test_expenses` | Passed |
| `test_co_leader_and_recorder_settlement_authorization` | `tests.test_expenses` | Passed |
| `test_optimal_transfers_greedy_fallback_for_more_than_12_unsettled_members` | `tests.test_expenses` | Passed |
| `test_currency_precision_and_travel_fx_rates` | `tests.test_expenses` | Passed |
| `test_gemini_client_success_and_fallback_normal` | `tests.test_ai_unit` | Passed |
| `test_gemini_client_error_cases` | `tests.test_ai_unit` | Passed |
| `test_trip_analyzer_overrides_form_fields_and_advanced_prefs_normal` | `tests.test_ai_unit` | Passed |
| `test_trip_analyzer_rejects_malformed_json_and_bad_schema_error` | `tests.test_ai_unit` | Passed |
| `test_location_filter_constraints_scoring_and_boundaries_bva` | `tests.test_ai_unit` | Passed |
| `test_itinerary_generator_and_ai_endpoints_normal` | `tests.test_ai_unit` | Passed |
| `test_ai_endpoints_error_and_vegetarian_fallback_error` | `tests.test_ai_unit` | Passed |
| `test_open_meteo_wmo_codes_and_scheduler_normal` | `tests.test_ai_unit` | Passed |
| `test_co_leader_settings_scope_and_demotion` | `tests.test_notifications` | Passed |
| `test_rbac_webhook_masking_and_disconnect` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[http://discord.com/api/webhooks/123456/token]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[https://evil.example/api/webhooks/123456/token]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[https://127.0.0.1/api/webhooks/123456/token]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[https://169.254.169.254/latest/meta-data/]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[https://user:pass@discord.com/api/webhooks/123456/token]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[https://discord.com:8443/api/webhooks/123456/token]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[https://discord.com/api/webhooks/123456/token?wait=true]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[https://discord.com/api/webhooks/not-a-number/token]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_rejects_unsafe_urls[https://discord.com/other/path]` | `tests.test_notifications` | Passed |
| `test_ssrf_webhook_validation_accepts_official_hosts_and_normalizes_trailing_slash` | `tests.test_notifications` | Passed |
| `test_discord_channel_masks_secret_token_on_timeout_and_http_error` | `tests.test_notifications` | Passed |
| `test_duplicate_active_webhook_warning_does_not_leak_other_trip_title` | `tests.test_notifications` | Passed |
| `test_dispatcher_category_toggle_and_channel_error_isolation` | `tests.test_notifications` | Passed |
| `test_in_app_feed_pagination_read_unread_and_trip_delete_set_null` | `tests.test_notifications` | Passed |
| `test_phase3_hooks_trips_activities_and_ai_single_summary` | `tests.test_notifications` | Passed |
| `test_phase3_expense_hooks_option_a_settlement_and_balance_summary` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[http://discord.gg/tripfellow]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[http://discord.com/invite/tripfellow]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[javascript:alert(1)]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://evil.example/invite/tripfellow]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://127.0.0.1/invite/tripfellow]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://user:pass@discord.gg/tripfellow]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://discord.gg:8443/tripfellow]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://discord.gg/tripfellow?ref=1]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://discord.gg/tripfellow#section]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://discord.gg/]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://discord.gg/extra/path]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://discord.com/tripfellow]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://discord.com/invite/]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_rejects_unsafe_urls[https://discord.com/invite/bad_underscore]` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_validation_accepts_official_hosts_and_blank` | `tests.test_notifications` | Passed |
| `test_discord_invite_url_rbac_set_read_and_clear` | `tests.test_notifications` | Passed |
| `test_three_tier_coordinate_resolution_and_caching` | `tests.test_weather_notifications` | Passed |
| `test_evening_briefing_timezone_idempotency_end_date_cutoff_and_toggle` | `tests.test_weather_notifications` | Passed |
| `test_severe_alert_thresholds_quiet_hours_and_cooldown` | `tests.test_weather_notifications` | Passed |
| `test_manual_weather_check_does_not_mutate_scheduler_state_and_handles_errors` | `tests.test_weather_notifications` | Passed |

## Frontend Unit Testing Agent

- **Agent Script**: `scripts/testing_agents/frontend_unit_agent.mjs`
- **Status**: **PASSED**
- **Test Cases**: 68 Passed / 0 Failed / 68 Total
- **Statement Coverage**: `80.03%` (3247/4057) — Gate `>= 80%`
- **Method (Function) Coverage**: `72.26%` (951/1316)
- **Branch Coverage**: `73.29%` (3283/4479)
- **HTML Coverage Report**: `reports/coverage/frontend-unit/index.html`

### Registered Components & Tag Verification

| Component ID | Use Cases | Test Script | Normal | BVA | Error | Mocks | Status |
| --- | --- | --- | :---: | :---: | :---: | :---: | :---: |
| `frontend-api-client` | UC 2.1, UC 2.2, UC 2.3, UC 2.7, UC 2.8, UC 2.13, UC 2.14, UC 2.15, UC 2.16, UC 2.20, UC 2.21, UC 2.24, UC 2.25 | `src/lib/__tests__/api.test.ts` | Yes | Yes | Yes | Yes | PASS |
| `frontend-schedule-utils` | UC 2.9, UC 2.10, UC 2.18, UC 2.19 | `src/lib/__tests__/scheduleUtils.test.ts` | Yes | Yes | Yes | No | PASS |
| `frontend-auth-pages` | UC 2.1, UC 2.2 | `src/pages/__tests__/authPages.test.tsx` | Yes | Yes | Yes | Yes | PASS |
| `frontend-profile-account` | UC 2.3, UC 2.7, UC 2.8, UC 2.20, UC 2.21 | `src/pages/__tests__/profileAccount.test.tsx` | Yes | Yes | Yes | Yes | PASS |
| `frontend-schedule-modals` | UC 2.9, UC 2.10, UC 2.19 | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Yes | Yes | Yes | Yes | PASS |
| `frontend-planner-view` | UC 2.10, UC 2.12, UC 2.17, UC 2.18, UC 2.19 | `src/components/schedule/__tests__/PlannerView.test.tsx` | Yes | Yes | Yes | Yes | PASS |
| `frontend-route-metrics` | UC 2.12 | `src/lib/__tests__/routeMetrics.test.ts` | Yes | Yes | Yes | Yes | PASS |
| `frontend-embedded-map` | UC 2.12 | `src/components/schedule/__tests__/TripEmbeddedMap.test.tsx` | Yes | Yes | Yes | Yes | PASS |
| `frontend-buddies-join` | UC 2.5, UC 2.22, UC 2.24 | `src/components/buddies/__tests__/TripBuddiesView.test.tsx` | Yes | Yes | Yes | Yes | PASS |
| `frontend-notifications-weather` | UC 2.13, UC 2.14, UC 2.25 | `src/components/notifications/__tests__/Notifications.test.tsx` | Yes | Yes | Yes | Yes | PASS |
| `frontend-ai-planner` | UC 2.15, UC 2.16 | `src/components/ai/__tests__/AiPlanner.test.tsx` | Yes | Yes | Yes | Yes | PASS |
| `frontend-expenses` | UC 2.4, UC 2.6, UC 2.11, UC 2.23 | `src/components/expenses/__tests__/Expenses.test.tsx` | Yes | Yes | Yes | Yes | PASS |

### Executed Test Cases

| Test Case Name | Suite / Script | Status |
| --- | --- | :---: |
| `Typed API Client & Auth Store [normal] invokes authApi endpoints with credentials include and JSON body` | `src/lib/__tests__/api.test.ts` | Passed |
| `Typed API Client & Auth Store [bva] builds query strings cleanly for optional params and updates authStore` | `src/lib/__tests__/api.test.ts` | Passed |
| `Typed API Client & Auth Store [error] parses string detail, Pydantic validation list detail, and non-JSON error responses into ApiError` | `src/lib/__tests__/api.test.ts` | Passed |
| `routeMetrics utilities [normal] computes multi-stop distance, travel time, OSRM URL, and Google Maps directions URL` | `src/lib/__tests__/routeMetrics.test.ts` | Passed |
| `routeMetrics utilities [bva] handles 0, 1, identical stops, formatting thresholds, and caps Google Maps waypoints at 9` | `src/lib/__tests__/routeMetrics.test.ts` | Passed |
| `routeMetrics utilities [error] rejects invalid coordinates and falls back cleanly when OSRM fails` | `src/lib/__tests__/routeMetrics.test.ts` | Passed |
| `Schedule & Itinerary Domain Utilities (scheduleUtils) [normal] formats dates, money, day headers, categories, and valid imported JSON` | `src/lib/__tests__/scheduleUtils.test.ts` | Passed |
| `Schedule & Itinerary Domain Utilities (scheduleUtils) [bva] enforces inclusive 1-day floor, non-finite money fallback, and 200-item / day bounds` | `src/lib/__tests__/scheduleUtils.test.ts` | Passed |
| `Schedule & Itinerary Domain Utilities (scheduleUtils) [error] rejects malformed structures, missing titles/days, bad times, and negative costs` | `src/lib/__tests__/scheduleUtils.test.ts` | Passed |
| `Schedule & Itinerary Domain Utilities (scheduleUtils) [normal] resolves Today temporal status, Now line index, and drag edge auto-scroll velocity` | `src/lib/__tests__/scheduleUtils.test.ts` | Passed |
| `Schedule & Itinerary Domain Utilities (scheduleUtils) [bva] handles trip date boundaries, midnight/end-of-day clamps, and edge threshold limits` | `src/lib/__tests__/scheduleUtils.test.ts` | Passed |
| `Schedule & Itinerary Domain Utilities (scheduleUtils) [error] handles invalid time formats and degenerate auto-scroll bounds safely` | `src/lib/__tests__/scheduleUtils.test.ts` | Passed |
| `Schedule & Itinerary Domain Utilities (scheduleUtils) [normal] parses full exported Trip Fellow JSON into a new-trip import payload` | `src/lib/__tests__/scheduleUtils.test.ts` | Passed |
| `Schedule & Itinerary Domain Utilities (scheduleUtils) [error] rejects invalid or >30-day exported Trip Fellow JSON files` | `src/lib/__tests__/scheduleUtils.test.ts` | Passed |
| `Auth Pages & ProtectedRoute [normal] renders LoginPage with deleted notice and signs in to dashboard` | `src/pages/__tests__/authPages.test.tsx` | Passed |
| `Auth Pages & ProtectedRoute [normal] registers account and navigates directly to dashboard without OTP` | `src/pages/__tests__/authPages.test.tsx` | Passed |
| `Auth Pages & ProtectedRoute [bva] validates 7-char password boundary and blank name on RegisterPage` | `src/pages/__tests__/authPages.test.tsx` | Passed |
| `Auth Pages & ProtectedRoute [error] handles invalid login credentials, clears password, and redirects unauthenticated ProtectedRoute` | `src/pages/__tests__/authPages.test.tsx` | Passed |
| `Auth Pages & ProtectedRoute [normal] mounts App root and hydrates authenticated session or falls back to login` | `src/pages/__tests__/authPages.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [normal] renders real Profile info, updates profile via Edit Profile modal, and saves preferences` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [normal] opens Logout modal with active sessions and signs out all devices` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [bva] enforces password match and 8-char min in Change Password modal, and exact DELETE phrase` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [error] blocks account deletion when active shared trip leader guard is active and handles wrong password` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [normal] renders My Trips list with search and filters` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [normal] navigates Dashboard, changes password, and completes account deletion cleanly` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [bva] validates avatar upload type/size and toggles preferences/navigation` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [normal] supports Option 1 (manual) Trip Leader handoff during account deletion` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [normal] supports Option 2 (random) Trip Leader handoff during account deletion` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `Profile, Change Password, Logout Scope & Delete Account Flows [normal] calculates settlements and renders Dashboard invitations, Create Trip modals, pagination, and workspace tabs` | `src/pages/__tests__/profileAccount.test.tsx` | Passed |
| `AI Itinerary Components & CreateTripChoiceModal (UC 2.9, UC 2.15, UC 2.16) [normal] renders CreateTripChoiceModal and AiPlannerView full analyze, generate, variation, and JSON toggles` | `src/components/ai/__tests__/AiPlanner.test.tsx` | Passed |
| `AI Itinerary Components & CreateTripChoiceModal (UC 2.9, UC 2.15, UC 2.16) [bva] resets AdvancedPreferencesModal and completes AiCreateTripModal generate -> confirm trip flow` | `src/components/ai/__tests__/AiPlanner.test.tsx` | Passed |
| `AI Itinerary Components & CreateTripChoiceModal (UC 2.9, UC 2.15, UC 2.16) [error] displays Gemini unconfigured notice and handles AI endpoint error responses` | `src/components/ai/__tests__/AiPlanner.test.tsx` | Passed |
| `TripBuddiesView & JoinTripPage (UC 2.5, UC 2.22, UC 2.24) [normal] manages travelers, roles, email invites, link/QR sharing, pending requests, and leader transfer/leave` | `src/components/buddies/__tests__/TripBuddiesView.test.tsx` | Passed |
| `TripBuddiesView & JoinTripPage (UC 2.5, UC 2.22, UC 2.24) [bva] lets a Co-leader decline join requests, nominate members, and handle action errors` | `src/components/buddies/__tests__/TripBuddiesView.test.tsx` | Passed |
| `TripBuddiesView & JoinTripPage (UC 2.5, UC 2.22, UC 2.24) [bva] enforces 2/2 Co-leader cap hint, request approve/decline, and non-leader leave flow` | `src/components/buddies/__tests__/TripBuddiesView.test.tsx` | Passed |
| `TripBuddiesView & JoinTripPage (UC 2.5, UC 2.22, UC 2.24) [error] handles 403 restricted trip view and JoinTripPage states (open, approval-required, pending, already member, invalid token)` | `src/components/buddies/__tests__/TripBuddiesView.test.tsx` | Passed |
| `TripExpensesPanel, ExpenseLedgerView & expenseViewData (UC 2.4, UC 2.6, UC 2.11, UC 2.23) [normal] renders TripExpensesPanel, logs shared expense, filters categories, settles/undoes debt, and sends Discord balance summary` | `src/components/expenses/__tests__/Expenses.test.tsx` | Passed |
| `TripExpensesPanel, ExpenseLedgerView & expenseViewData (UC 2.4, UC 2.6, UC 2.11, UC 2.23) [bva] filters ExpenseLedgerView by custom category, calculates exact minor-unit subtotal, and exports CSV` | `src/components/expenses/__tests__/Expenses.test.tsx` | Passed |
| `TripExpensesPanel, ExpenseLedgerView & expenseViewData (UC 2.4, UC 2.6, UC 2.11, UC 2.23) [error] renders 403 restricted expense error state and handles Back to My Trips` | `src/components/expenses/__tests__/Expenses.test.tsx` | Passed |
| `TripExpensesPanel, ExpenseLedgerView & expenseViewData (UC 2.4, UC 2.6, UC 2.11, UC 2.23) [bva] edits an expense with FX currency, exercises exact and percentage split modes, and filters ledger` | `src/components/expenses/__tests__/Expenses.test.tsx` | Passed |
| `NotificationBell & TripNotificationsView (UC 2.13, UC 2.14, UC 2.25) [normal] renders NotificationBell with unread badge, invitations, mark read, mark all read, and navigation` | `src/components/notifications/__tests__/Notifications.test.tsx` | Passed |
| `NotificationBell & TripNotificationsView (UC 2.13, UC 2.14, UC 2.25) [normal] renders Leader settings in TripNotificationsView, saves webhook/toggles/schedule, and runs manual actions` | `src/components/notifications/__tests__/Notifications.test.tsx` | Passed |
| `NotificationBell & TripNotificationsView (UC 2.13, UC 2.14, UC 2.25) [bva] formats relative time boundaries and renders read-only Member notification panel with Disconnect flow` | `src/components/notifications/__tests__/Notifications.test.tsx` | Passed |
| `NotificationBell & TripNotificationsView (UC 2.13, UC 2.14, UC 2.25) [error] handles 403 forbidden trip notification access and API failures` | `src/components/notifications/__tests__/Notifications.test.tsx` | Passed |
| `NotificationBell & TripNotificationsView (UC 2.13, UC 2.14, UC 2.25) [error] exercises NotificationBell Escape/join/deleted events and TripNotificationsView load-more & mutation error handlers` | `src/components/notifications/__tests__/Notifications.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [normal] renders Kanban board, Embedded Map, comments, manual draft save, and export/delete modals` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [bva] enforces Member read-only controls and toggles details drawer` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [normal] previews JSON import with Append/Replace options and prints empty itinerary notice` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [error] handles 403 access restricted and remote trip load errors` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [normal] stages modal edits, supports drag-and-drop, discard, and leave confirmation` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [error] preserves staged draft when Save Changes fails and allows Save & Leave flow` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [normal] renders Today column highlight, Now time line, Day Strip drop, edge auto-scroll, and compact map bar for multi-day trips` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [bva] plots multiple distinct coordinates and estimated pins on TripEmbeddedMap with <=4 day pills` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `PlannerView Component (UC 2.10, 2.17, 2.19, 2.20) [error] handles comment failure, malformed import file, member read-only view, and delete error in PlannerView` | `src/components/schedule/__tests__/PlannerView.test.tsx` | Passed |
| `TripEmbeddedMap Route Metrics & Directions [normal] renders real OSRM road distance, street polyline, per-leg badge, and Google Maps multi-stop link` | `src/components/schedule/__tests__/TripEmbeddedMap.test.tsx` | Passed |
| `TripEmbeddedMap Route Metrics & Directions [bva] hides route metrics bar when fewer than 2 pinned stops exist on the selected day` | `src/components/schedule/__tests__/TripEmbeddedMap.test.tsx` | Passed |
| `TripEmbeddedMap Route Metrics & Directions [error] handles text-only activities without coordinates cleanly without rendering route metrics` | `src/components/schedule/__tests__/TripEmbeddedMap.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [normal] creates a trip from catalog places and switches to manual empty schedule` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [normal] picks catalog place, warns on overlap, saves activity, and updates trip via EditTripModal` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [bva] validates invalid end_time <= start_time in ActivityModal and inverted dates in EditTripModal` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [error] reports server error when trip creation fails` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [normal] supports header Back navigation in CreateTripModal and AiCreateTripModal (form & preview) without closing on interior whitespace click` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [bva] closes ModalDialog only on true outside backdrop clicks and ignores border, inside, drag-out, and disabled Back clicks` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [error] keeps AiCreateTripModal open on generation failure and interior clicks` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [normal] selects Import Trip in CreateTripChoiceModal and creates a trip via ImportTripModal` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [error] shows clear error in ImportTripModal when uploaded JSON is malformed` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [bva] filters CreateTripModal catalog by city/label/query, removes selected stop, and edits ActivityModal fields` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
| `Schedule Modals (CreateTripModal, ActivityModal, EditTripModal) [normal] imports valid exported JSON via ImportTripModal, previews days, validates date range, and rejects bad JSON` | `src/components/schedule/__tests__/scheduleModals.test.tsx` | Passed |
