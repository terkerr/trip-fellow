export interface AuthUser {
  user_id: string
  email: string
  full_name: string
  avatar_url: string | null
  bio: string | null
  travel_preferences: Record<string, unknown> | null
  notification_preferences: Record<string, unknown> | null
  auth_provider: string
  is_verified: boolean
  created_at: string
}

export interface AuthProviders {
  email: boolean
  google: boolean
  google_message: string | null
}

export interface LoginPayload {
  email: string
  password: string
}

export interface RegisterPayload {
  full_name: string
  email: string
  password: string
}

export interface LogoutPayload {
  scope?: "current" | "all"
}

export interface UserUpdatePayload {
  full_name?: string
  avatar_url?: string | null
  bio?: string | null
  travel_preferences?: Record<string, unknown> | null
  notification_preferences?: Record<string, unknown> | null
}

export interface ChangePasswordPayload {
  current_password: string
  new_password: string
}

export interface DeleteAccountPayload {
  password: string
  confirmation: string
  leader_handoff_mode?: "manual" | "random" | null
  leader_assignments?: Record<string, string>
}

export interface AuthSessionItem {
  session_id: string
  user_agent: string | null
  created_at: string
  expires_at: string
  is_current: boolean
}

export interface DeletionCandidateMember {
  user_id: string
  full_name: string
  email: string
  role: "co_leader" | "member"
}

export interface DeletionGuardStatus {
  can_delete: boolean
  blocking_trips: Array<{
    trip_id: string
    trip_code: string
    title: string
    candidates?: DeletionCandidateMember[]
  }>
}

export interface DestinationSummary {
  city: string
  city_slug: string
  cover_image: string
  total_places: number
  labels: string[]
}

export interface LocationItem {
  location_id: string
  city: string
  city_slug: string
  label: string
  name: string
  rating: number | null
  review_count: number | null
  address: string
  opening_hours: string[] | null
  phone_number: string | null
  website: string | null
  menu_url: string | null
  booking_url: string | null
  booking_time: string[] | null
  google_maps_url: string | null
  description: string | null
  latitude: number | null
  longitude: number | null
  coordinates_estimated: boolean
  is_catalog: boolean
  created_at: string
}

export interface LocationCreatePayload {
  city?: string
  label?: string
  name: string
  address: string
  description?: string | null
  opening_hours?: string[] | null
  phone_number?: string | null
  website?: string | null
  google_maps_url?: string | null
  latitude?: number | null
  longitude?: number | null
}

export const roleLabels = { leader: "Leader", co_leader: "Co-leader", member: "Member" } as const
export type TripRole = keyof typeof roleLabels
export const canManageTrip = (role?: TripRole) => role === "leader" || role === "co_leader"

export interface TripRequest {
  request_id: string
  kind: "join" | "promotion"
  user_id: string
  full_name: string
  email: string
  requested_by_name: string
  created_at: string
}

export interface TripMember {
  user_id: string
  full_name: string
  email: string
  avatar_url: string | null
  role: TripRole
  joined_at: string
}

export interface TripInvitationItem {
  invitation_id: string
  trip_id: string
  invited_email: string
  invite_token: string
  status: "pending" | "accepted" | string
  created_at: string
  accepted_at: string | null
}

export interface MyPendingInvitation {
  invitation_id: string
  invite_token: string
  trip_id: string
  trip_code: string
  title: string
  destination: string
  start_date: string
  end_date: string
  duration_days: number
  inviter_name: string
  created_at: string
}

export interface TripInvitePreview {
  trip_id: string
  trip_code: string
  title: string
  destination: string
  start_date: string
  end_date: string
  duration_days: number
  member_count: number
  leader_name: string
  requires_approval: boolean
  request_pending: boolean
  already_member: boolean
  current_role: string | null
}

export interface ActivityItem {
  activity_id: string
  trip_id: string
  location_id: string | null
  title: string
  description: string | null
  category: string
  location_name: string | null
  activity_date: string
  day_index: number
  start_time: string
  end_time: string | null
  order_index: number
  estimated_cost: number
  is_outdoor: boolean
  transit_distance_km: number | null
  transit_duration_mins: number | null
  version: number
  created_at: string
  updated_at: string
  comments_count: number
  location: LocationItem | null
}

export interface TripSummary {
  trip_id: string
  trip_code: string
  created_by: string
  title: string
  destination: string
  destination_slug: string | null
  description: string | null
  start_date: string
  end_date: string
  duration_days: number
  total_budget: number
  base_currency: string
  travel_style: string | null
  cover_image: string | null
  invite_token: string | null
  link_requires_approval: boolean | null
  is_public: boolean
  version: number
  created_at: string
  updated_at: string
  status: "Upcoming" | "Past" | string
  role: TripRole
  member_count: number
  activity_count: number
  estimated_activities_cost: number
  my_spent: number
  total_spent: number
  expense_count: number
}

export interface TripDetail extends TripSummary {
  members: TripMember[]
  pending_requests: TripRequest[]
  pending_invitations?: TripInvitationItem[]
  activities: ActivityItem[]
}

export interface InitialActivityPayload {
  location_id?: string | null
  title?: string | null
  description?: string | null
  category?: string | null
  location_name?: string | null
  day_index: number
  start_time: string
  end_time?: string | null
  estimated_cost?: number
  is_outdoor?: boolean | null
  order_index?: number | null
}

export interface TripCreatePayload {
  title: string
  destination: string
  description?: string | null
  start_date: string
  end_date: string
  total_budget: number
  base_currency: string
  travel_style?: string | null
  initial_activities?: InitialActivityPayload[]
}

export interface TripUpdatePayload {
  title?: string
  destination?: string
  description?: string | null
  start_date?: string
  end_date?: string
  total_budget?: number
  base_currency?: string
  travel_style?: string | null
  version?: number
}

export interface ActivityCreatePayload {
  location_id?: string | null
  title?: string | null
  description?: string | null
  category?: string | null
  location_name?: string | null
  activity_date?: string | null
  day_index?: number | null
  start_time: string
  end_time?: string | null
  order_index?: number | null
  estimated_cost?: number
  is_outdoor?: boolean | null
}

export interface ActivityUpdatePayload {
  location_id?: string | null
  clear_location?: boolean
  title?: string
  description?: string | null
  category?: string
  location_name?: string | null
  activity_date?: string | null
  day_index?: number | null
  start_time?: string
  end_time?: string | null
  order_index?: number
  estimated_cost?: number
  is_outdoor?: boolean
  version?: number
}

export interface ActivityReorderPayload {
  items: Array<{
    activity_id: string
    activity_date?: string | null
    day_index?: number | null
    order_index: number
  }>
}

export interface ActivityCommentItem {
  comment_id: string
  activity_id: string
  user_id: string
  author_name: string
  author_email: string
  content: string
  created_at: string
}

export interface TripImportPayload {
  version: number
  replace_existing?: boolean
  activities: Array<{
    day_index?: number | null
    activity_date?: string | null
    start_time: string
    end_time?: string | null
    title: string
    location_id?: string | null
    location_name?: string | null
    category: string
    estimated_cost?: number
    description?: string | null
    is_outdoor?: boolean
  }>
}

export interface TripImportNewPayload {
  title: string
  destination: string
  description?: string | null
  start_date: string
  end_date: string
  total_budget: number
  base_currency: string
  travel_style?: string | null
  activities: TripImportPayload["activities"]
}

export interface ExpenseSplitItem {
  user_id: string
  full_name: string
  email: string
  share_amount: number
}

export interface ExpenseRecord {
  expense_id: string
  trip_id: string
  description: string
  category: string
  amount: number
  currency: string
  original_amount: number
  split_mode: "equal" | "exact" | "percentage" | string
  expense_date: string
  note: string | null
  paid_by_user_id: string
  paid_by_name: string
  created_by_user_id: string
  created_at: string
  my_share: number
  splits: ExpenseSplitItem[]
}

export interface MemberExpenseBalance {
  user_id: string
  full_name: string
  email: string
  paid: number
  share: number
  repayments_net: number
  net: number
}

export interface SuggestedTransfer {
  from_user_id: string
  from_name: string
  to_user_id: string
  to_name: string
  amount: number
}

export interface SettlementRecord {
  settlement_id: string
  trip_id: string
  from_user_id: string
  from_name: string
  to_user_id: string
  to_name: string
  amount: number
  payment_method: string
  payment_date: string
  reference: string | null
  recorded_by_user_id: string
  recorded_by_name: string
  created_at: string
}

export interface TripExpensesOverview {
  trip_id: string
  trip_code: string
  base_currency: string
  total_budget: number
  total_spent: number
  my_spent: number
  member_count: number
  expenses: ExpenseRecord[]
  balances: MemberExpenseBalance[]
  suggested_transfers: SuggestedTransfer[]
  settlements: SettlementRecord[]
}

export interface ExpenseCreatePayload {
  description: string
  amount: number
  currency?: string
  exchange_rate?: number
  category?: string
  paid_by_user_id?: string
  participant_user_ids?: string[]
  split_mode?: "equal" | "exact" | "percentage"
  custom_splits?: Array<{ user_id: string; value: number }>
  expense_date?: string
  note?: string | null
}

export interface ExpenseUpdatePayload {
  description?: string
  amount?: number
  currency?: string
  exchange_rate?: number
  category?: string
  paid_by_user_id?: string
  participant_user_ids?: string[]
  split_mode?: "equal" | "exact" | "percentage"
  custom_splits?: Array<{ user_id: string; value: number }>
  expense_date?: string
  note?: string | null
}

export interface SettlementCreatePayload {
  from_user_id: string
  to_user_id: string
  amount: number
  payment_method?: string
  payment_date?: string
  reference?: string | null
}

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "ApiError"
    this.status = status
  }
}

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || ""

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  })

  if (!response.ok) {
    let message = "An unexpected error occurred."
    try {
      const data = await response.json()
      if (typeof data?.detail === "string") {
        message = data.detail
      } else if (Array.isArray(data?.detail) && data.detail.length > 0) {
        message = data.detail[0]?.msg || message
      }
    } catch {
      // Ignore JSON parse errors on empty/non-JSON responses
    }
    throw new ApiError(message, response.status)
  }

  return response.json() as Promise<T>
}

export const authApi = {
  getProviders: () => apiFetch<AuthProviders>("/api/v1/auth/providers"),
  getMe: () => apiFetch<AuthUser>("/api/v1/auth/me"),
  login: (payload: LoginPayload) =>
    apiFetch<AuthUser>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  register: (payload: RegisterPayload) =>
    apiFetch<AuthUser>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  logout: (payload?: LogoutPayload) =>
    apiFetch<{ message: string }>("/api/v1/auth/logout", {
      method: "POST",
      body: JSON.stringify({ scope: payload?.scope ?? "current" }),
    }),
  getSessions: () => apiFetch<AuthSessionItem[]>("/api/v1/auth/sessions"),
  updateMe: (payload: UserUpdatePayload) =>
    apiFetch<AuthUser>("/api/v1/auth/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  changePassword: (payload: ChangePasswordPayload) =>
    apiFetch<{ message: string }>("/api/v1/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getDeletionCheck: () =>
    apiFetch<DeletionGuardStatus>("/api/v1/auth/me/deletion-check"),
  deleteMe: (payload: DeleteAccountPayload) =>
    apiFetch<{ message: string }>("/api/v1/auth/me", {
      method: "DELETE",
      body: JSON.stringify(payload),
    }),
  getGoogleLoginUrl: () => `${API_BASE}/api/v1/auth/google/login`,
}

export const locationsApi = {
  getDestinations: () =>
    apiFetch<DestinationSummary[]>("/api/v1/locations/destinations"),
  list: (params?: {
    city?: string
    label?: string
    q?: string
    catalog_only?: boolean
    limit?: number
  }) => {
    const search = new URLSearchParams()
    if (params?.city) search.set("city", params.city)
    if (params?.label) search.set("label", params.label)
    if (params?.q) search.set("q", params.q)
    if (params?.catalog_only !== undefined) {
      search.set("catalog_only", String(params.catalog_only))
    }
    if (params?.limit !== undefined) search.set("limit", String(params.limit))
    const query = search.toString()
    return apiFetch<LocationItem[]>(
      `/api/v1/locations${query ? `?${query}` : ""}`,
    )
  },
  get: (locationId: string) =>
    apiFetch<LocationItem>(`/api/v1/locations/${locationId}`),
  create: (payload: LocationCreatePayload) =>
    apiFetch<LocationItem>("/api/v1/locations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
}

export const tripsApi = {
  list: (params?: { status?: string; q?: string }) => {
    const search = new URLSearchParams()
    if (params?.status) search.set("status", params.status)
    if (params?.q) search.set("q", params.q)
    const query = search.toString()
    return apiFetch<TripSummary[]>(`/api/v1/trips${query ? `?${query}` : ""}`)
  },
  get: (tripId: string) => apiFetch<TripDetail>(`/api/v1/trips/${tripId}`),
  create: (payload: TripCreatePayload) =>
    apiFetch<TripDetail>("/api/v1/trips", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (tripId: string, payload: TripUpdatePayload) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  delete: (tripId: string) =>
    apiFetch<{ message: string }>(`/api/v1/trips/${tripId}`, {
      method: "DELETE",
    }),
  exportJson: (tripId: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/trips/${tripId}/export`),
  importJson: (tripId: string, payload: TripImportPayload) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}/import`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  createFromImport: (payload: TripImportNewPayload) =>
    apiFetch<TripDetail>("/api/v1/trips/import-new", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  previewInvite: (inviteToken: string) =>
    apiFetch<TripInvitePreview>(`/api/v1/trips/invite/${encodeURIComponent(inviteToken)}`),
  joinByInvite: (inviteToken: string) =>
    apiFetch<TripDetail | {status: "pending"}>(`/api/v1/trips/join/${encodeURIComponent(inviteToken)}`, {
      method: "POST",
    }),
  listMyInvitations: () =>
    apiFetch<MyPendingInvitation[]>("/api/v1/trips/my-invitations"),
  declineMyInvitation: (invitationId: string) =>
    apiFetch<{ message: string }>(
      `/api/v1/trips/my-invitations/${invitationId}/decline`,
      { method: "POST" },
    ),
  inviteByEmail: (tripId: string, email: string) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}/invitations`, {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  revokeEmailInvite: (tripId: string, invitationId: string) =>
    apiFetch<TripDetail>(
      `/api/v1/trips/${tripId}/invitations/${invitationId}`,
      { method: "DELETE" },
    ),
  regenerateInvite: (tripId: string) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}/invite/regenerate`, {
      method: "POST",
    }),
  updateLinkPolicy: (tripId: string, requiresApproval: boolean) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}/invite/policy`, {
      method: "PATCH",
      body: JSON.stringify({ requires_approval: requiresApproval }),
    }),
  decideRequest: (tripId: string, requestId: string, approve: boolean) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}/requests/${requestId}/decision`, {
      method: "POST",
      body: JSON.stringify({ approve }),
    }),
  updateMemberRole: (tripId: string, userId: string, role: TripRole, confirmTransfer = false) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}/members/${userId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role, confirm_transfer: confirmTransfer }),
    }),
  removeMember: (tripId: string, userId: string) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}/members/${userId}`, {
      method: "DELETE",
    }),
  leave: (tripId: string, newLeaderId?: string | null) =>
    apiFetch<{ message: string }>(`/api/v1/trips/${tripId}/leave`, {
      method: "POST",
      body: JSON.stringify({ new_leader_id: newLeaderId || null }),
    }),
}

export const activitiesApi = {
  list: (tripId: string) =>
    apiFetch<ActivityItem[]>(`/api/v1/trips/${tripId}/activities`),
  create: (tripId: string, payload: ActivityCreatePayload) =>
    apiFetch<ActivityItem>(`/api/v1/trips/${tripId}/activities`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (tripId: string, activityId: string, payload: ActivityUpdatePayload) =>
    apiFetch<ActivityItem>(
      `/api/v1/trips/${tripId}/activities/${activityId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
  reorder: (tripId: string, payload: ActivityReorderPayload) =>
    apiFetch<ActivityItem[]>(`/api/v1/trips/${tripId}/activities/reorder`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  delete: (tripId: string, activityId: string) =>
    apiFetch<{ message: string }>(
      `/api/v1/trips/${tripId}/activities/${activityId}`,
      {
        method: "DELETE",
      },
    ),
  listComments: (tripId: string, activityId: string) =>
    apiFetch<ActivityCommentItem[]>(
      `/api/v1/trips/${tripId}/activities/${activityId}/comments`,
    ),
  addComment: (tripId: string, activityId: string, content: string) =>
    apiFetch<ActivityCommentItem>(
      `/api/v1/trips/${tripId}/activities/${activityId}/comments`,
      {
        method: "POST",
        body: JSON.stringify({ content }),
      },
    ),
}

export interface AiCityOption {
  city: string
  city_slug: string
  data_file: string
}

export interface AiStatusResponse {
  configured: boolean
  model: string
  message: string | null
}

export interface AdvancedPreferencesPayload {
  indoor_outdoor?: "indoor" | "outdoor" | "mixed" | null
  crowd_level?: "low" | "high" | null
  travel_pace?: "relaxed" | "balanced" | "explore" | null
  low_walking?: boolean
  family_friendly?: boolean
  low_weather_dependency?: boolean
  prefer_free_or_budget?: boolean
}

export interface AnalyzeTripPayload {
  prompt: string
  city?: string | null
  duration_days?: number | null
  budget?: number | null
  currency?: string
  travelers_group?: string | null
  interests?: string[]
  vegetarian_only?: boolean
  advanced_preferences?: AdvancedPreferencesPayload | null
}

export interface ParsedTripRequirements {
  trip_info: {
    city: string | null
    duration_days: number | null
    budget: number | null
    currency: string
    travelers_group: string | null
    travel_pace: string | null
  }
  hard_constraints: {
    must_visit: string[]
    must_visit_schedule: string[]
    avoid_categories: string[]
    avoid_tags: string[]
    avoid_places: string[]
    vegetarian_only: boolean
  }
  preferences: {
    interests: string[]
    categories: string[]
    tags: string[]
    price_levels: string[]
    suitable_for: string[]
    preferred_places: string[]
    indoor_outdoor: string | null
    crowd_level: string | null
    travel_pace: string | null
    low_walking: boolean
    family_friendly: boolean
    low_weather_dependency: boolean
    prefer_free_or_budget: boolean
  }
  notes: string | null
}

export interface FilteredLocationItem {
  id: string
  name: string
  label: string | null
  category: string | null
  rating: number | null
  opening_hours: string[] | null
  estimated_visit_duration: {
    min_minutes: number | null
    max_minutes: number | null
    recommended_minutes: number | null
  } | null
  price_level: string | null
  latitude: number | null
  longitude: number | null
  description: string | null
  match_type: "must_visit" | "preferred" | "filtered"
  match_reasons: string[]
  score: number
}

export interface AnalyzeTripResponse {
  parsed: ParsedTripRequirements
  city: string
  data_file: string
  total_available: number
  total_matched: number
  unmet_hard_constraints: string[]
  locations: FilteredLocationItem[]
}

export interface GenerateItineraryPayload extends AnalyzeTripPayload {
  start_date?: string | null
  variation_seed?: number | null
}

export interface ItineraryActivityPreview {
  location_id: string
  name: string
  label: string | null
  category: string | null
  start_time: string
  end_time: string | null
  duration_minutes: number | null
  description: string | null
  reason: string | null
  match_type: "must_visit" | "preferred" | "suggested"
  estimated_cost: number
  latitude: number | null
  longitude: number | null
  is_outdoor: boolean
  is_generic?: boolean
}

export interface ItineraryDayPreview {
  day_number: number
  day_index: number
  date: string | null
  title: string
  summary: string | null
  activities: ItineraryActivityPreview[]
}

export interface GenerateItineraryResponse {
  title: string
  summary: string | null
  city: string
  data_file: string
  duration_days: number
  budget: number | null
  currency: string
  travelers_group: string | null
  travel_pace: string | null
  start_date: string | null
  days: ItineraryDayPreview[]
  unmet_hard_constraints: string[]
  notes: string | null
}

export interface ConfirmAiTripPayload {
  title: string
  destination: string
  description?: string | null
  start_date?: string | null
  duration_days: number
  total_budget: number
  base_currency: string
  travel_style?: string | null
  days: ItineraryDayPreview[]
}

export const aiApi = {
  getStatus: () => apiFetch<AiStatusResponse>("/api/v1/ai/status"),
  getCities: () => apiFetch<AiCityOption[]>("/api/v1/ai/cities"),
  analyzeTrip: (payload: AnalyzeTripPayload) =>
    apiFetch<AnalyzeTripResponse>("/api/v1/ai/analyze-trip", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  generateItinerary: (payload: GenerateItineraryPayload) =>
    apiFetch<GenerateItineraryResponse>("/api/v1/ai/generate-itinerary", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  confirmTrip: (payload: ConfirmAiTripPayload) =>
    apiFetch<TripDetail>("/api/v1/ai/confirm-trip", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
}

function toFiniteNumber(value: number | string | null | undefined): number {
  const num = Number(value ?? 0)
  return Number.isFinite(num) ? num : 0
}

function normalizeExpensesOverview(raw: TripExpensesOverview): TripExpensesOverview {
  return {
    ...raw,
    total_budget: toFiniteNumber(raw.total_budget),
    total_spent: toFiniteNumber(raw.total_spent),
    my_spent: toFiniteNumber(raw.my_spent),
    expenses: (raw.expenses || []).map((exp) => ({
      ...exp,
      amount: toFiniteNumber(exp.amount),
      original_amount: toFiniteNumber(exp.original_amount),
      my_share: toFiniteNumber(exp.my_share),
      splits: (exp.splits || []).map((sp) => ({
        ...sp,
        share_amount: toFiniteNumber(sp.share_amount),
      })),
    })),
    balances: (raw.balances || []).map((b) => ({
      ...b,
      paid: toFiniteNumber(b.paid),
      share: toFiniteNumber(b.share),
      repayments_net: toFiniteNumber(b.repayments_net),
      net: toFiniteNumber(b.net),
    })),
    suggested_transfers: (raw.suggested_transfers || []).map((tr) => ({
      ...tr,
      amount: toFiniteNumber(tr.amount),
    })),
    settlements: (raw.settlements || []).map((st) => ({
      ...st,
      amount: toFiniteNumber(st.amount),
    })),
  }
}

export const expensesApi = {
  getOverview: async (tripId: string) =>
    normalizeExpensesOverview(
      await apiFetch<TripExpensesOverview>(`/api/v1/trips/${tripId}/expenses`),
    ),
  create: async (tripId: string, payload: ExpenseCreatePayload) =>
    normalizeExpensesOverview(
      await apiFetch<TripExpensesOverview>(`/api/v1/trips/${tripId}/expenses`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    ),
  update: async (
    tripId: string,
    expenseId: string,
    payload: ExpenseUpdatePayload,
  ) =>
    normalizeExpensesOverview(
      await apiFetch<TripExpensesOverview>(
        `/api/v1/trips/${tripId}/expenses/${expenseId}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    ),
  delete: async (tripId: string, expenseId: string) =>
    normalizeExpensesOverview(
      await apiFetch<TripExpensesOverview>(
        `/api/v1/trips/${tripId}/expenses/${expenseId}`,
        {
          method: "DELETE",
        },
      ),
    ),
  recordSettlement: async (tripId: string, payload: SettlementCreatePayload) =>
    normalizeExpensesOverview(
      await apiFetch<TripExpensesOverview>(
        `/api/v1/trips/${tripId}/expenses/settlements`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    ),
  undoSettlement: async (tripId: string, settlementId: string) =>
    normalizeExpensesOverview(
      await apiFetch<TripExpensesOverview>(
        `/api/v1/trips/${tripId}/expenses/settlements/${settlementId}`,
        {
          method: "DELETE",
        },
      ),
    ),
}

export type NotificationCategory =
  | "members_trip"
  | "schedule"
  | "expenses"
  | "weather"

export interface NotificationItem {
  notification_id: string
  user_id: string
  trip_id: string | null
  actor_id: string | null
  category: NotificationCategory | string
  event_type: string
  title: string
  message: string
  metadata_json: Record<string, unknown> | null
  is_read: boolean
  created_at: string
}

export interface NotificationFeedResponse {
  items: NotificationItem[]
  unread_count: number
  total: number
  limit: number
  offset: number
}

export interface MarkAllReadResponse {
  updated_count: number
}

export interface TripNotificationSettings {
  trip_id: string
  discord_connected: boolean
  discord_webhook_url: string | null
  discord_invite_url: string | null
  notify_members_trip: boolean
  notify_schedule: boolean
  notify_expenses: boolean
  notify_weather: boolean
  weather_briefing_hour: number
  timezone: string
  weather_location_label: string | null
}

export interface TripNotificationSettingsUpdatePayload {
  discord_webhook_url?: string | null
  discord_invite_url?: string | null
  notify_members_trip?: boolean
  notify_schedule?: boolean
  notify_expenses?: boolean
  notify_weather?: boolean
  weather_briefing_hour?: number
  timezone?: string
}

export interface TripNotificationSettingsUpdateResponse
  extends TripNotificationSettings {
  warning: string | null
}

export interface TestDiscordResponse {
  ok: boolean
  message: string
}

export interface BalanceSummaryTriggerResponse {
  ok: boolean
  discord_connected: boolean
  total_spent: number
  base_currency: string
  unsettled_count: number
  all_settled: boolean
  message: string
}

export type WeatherCheckMode = "briefing" | "alert"

export interface WeatherCheckResponse {
  ok: boolean
  mode: WeatherCheckMode | string
  location_label: string
  coord_source: string
  title: string
  severity_detected: string | null
  in_app_count: number
  discord_sent: boolean
  discord_connected: boolean
  message: string
}

export const notificationsApi = {
  getGlobalFeed: (params?: {
    unread_only?: boolean
    limit?: number
    offset?: number
  }) => {
    const search = new URLSearchParams()
    if (params?.unread_only !== undefined) {
      search.set("unread_only", String(params.unread_only))
    }
    if (params?.limit !== undefined) search.set("limit", String(params.limit))
    if (params?.offset !== undefined) {
      search.set("offset", String(params.offset))
    }
    const query = search.toString()
    return apiFetch<NotificationFeedResponse>(
      `/api/v1/notifications${query ? `?${query}` : ""}`,
    )
  },
  markRead: (notificationId: string) =>
    apiFetch<NotificationItem>(
      `/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
      {
        method: "PATCH",
      },
    ),
  markAllRead: () =>
    apiFetch<MarkAllReadResponse>("/api/v1/notifications/read-all", {
      method: "POST",
    }),
  getTripFeed: (
    tripId: string,
    params?: {
      category?: string
      limit?: number
      offset?: number
    },
  ) => {
    const search = new URLSearchParams()
    if (params?.category) search.set("category", params.category)
    if (params?.limit !== undefined) search.set("limit", String(params.limit))
    if (params?.offset !== undefined) {
      search.set("offset", String(params.offset))
    }
    const query = search.toString()
    return apiFetch<NotificationFeedResponse>(
      `/api/v1/trips/${encodeURIComponent(tripId)}/notifications${query ? `?${query}` : ""}`,
    )
  },
  getTripSettings: (tripId: string) =>
    apiFetch<TripNotificationSettings>(
      `/api/v1/trips/${encodeURIComponent(tripId)}/notification-settings`,
    ),
  updateTripSettings: (
    tripId: string,
    payload: TripNotificationSettingsUpdatePayload,
  ) =>
    apiFetch<TripNotificationSettingsUpdateResponse>(
      `/api/v1/trips/${encodeURIComponent(tripId)}/notification-settings`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
  testDiscord: (tripId: string) =>
    apiFetch<TestDiscordResponse>(
      `/api/v1/trips/${encodeURIComponent(tripId)}/notifications/test-discord`,
      {
        method: "POST",
      },
    ),
  sendBalanceSummary: (tripId: string) =>
    apiFetch<BalanceSummaryTriggerResponse>(
      `/api/v1/trips/${encodeURIComponent(tripId)}/notifications/balance-summary`,
      {
        method: "POST",
      },
    ),
  checkWeather: (tripId: string, mode: WeatherCheckMode) =>
    apiFetch<WeatherCheckResponse>(
      `/api/v1/trips/${encodeURIComponent(tripId)}/notifications/weather-check`,
      {
        method: "POST",
        body: JSON.stringify({ mode }),
      },
    ),
}
