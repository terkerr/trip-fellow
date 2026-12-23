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

export interface RegisterResponse {
  user: AuthUser
  requires_verification: boolean
  message: string
  otp_expires_in_seconds: number
  dev_otp: string | null
}

export interface OtpActionResponse {
  message: string
  otp_expires_in_seconds: number
  dev_otp: string | null
}

export interface VerifyOtpPayload {
  email: string
  code: string
}

export interface ResendOtpPayload {
  email: string
  purpose?: "verify_email" | "reset_password"
}

export interface ForgotPasswordPayload {
  email: string
}

export interface ResetPasswordPayload {
  email: string
  code: string
  new_password: string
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
}

export interface AuthSessionItem {
  session_id: string
  user_agent: string | null
  created_at: string
  expires_at: string
  is_current: boolean
}

export interface DeletionGuardStatus {
  can_delete: boolean
  blocking_trips: Array<{
    trip_id: string
    trip_code: string
    title: string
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
}

export interface TripMember {
  user_id: string
  full_name: string
  email: string
  avatar_url: string | null
  role: string
  joined_at: string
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
  invite_token: string
  is_public: boolean
  version: number
  created_at: string
  updated_at: string
  status: "Upcoming" | "Past" | string
  role: "leader" | "member" | string
  member_count: number
  activity_count: number
  estimated_activities_cost: number
}

export interface TripDetail extends TripSummary {
  members: TripMember[]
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

export interface WeatherAlertItem {
  alert_id: string
  trip_id: string
  activity_id: string | null
  activity_title: string | null
  alert_date: string
  condition: string
  severity: string
  temperature_c: number | null
  precipitation_prob: number | null
  message: string
  dismissed: boolean
  fetched_at: string
}

export interface DayWeatherForecast {
  day_index: number
  forecast_date: string
  condition: string
  temperature_c: number
  precipitation_prob: number
  severity: string
  is_extended_horizon: boolean
  outdoor_activity_count: number
  summary: string
}

export interface TripWeatherResponse {
  trip_id: string
  destination: string
  provider: string
  notifications_muted: boolean
  fallback_notice: string | null
  days: DayWeatherForecast[]
  alerts: WeatherAlertItem[]
}

export interface AiDraftActivity {
  draft_id: string
  day_index: number
  start_time: string
  end_time: string | null
  title: string
  location_id: string | null
  location_name: string | null
  category: string
  estimated_cost: number
  description: string | null
  is_outdoor: boolean
}

export interface AiGeneratePayload {
  destination: string
  duration_days: number
  budget: number
  travel_style: string
  prompt_text?: string
}

export interface AiGenerateResponse {
  prompt_id: string
  provider: string
  destination: string
  duration_days: number
  budget: number
  travel_style: string
  total_estimated_cost: number
  summary: string
  items: AiDraftActivity[]
}

export interface AiImportPayload {
  prompt_id?: string | null
  mode: "append" | "replace"
  items: Array<{
    day_index: number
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
    apiFetch<RegisterResponse>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  verifyOtp: (payload: VerifyOtpPayload) =>
    apiFetch<AuthUser>("/api/v1/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  resendOtp: (payload: ResendOtpPayload) =>
    apiFetch<OtpActionResponse>("/api/v1/auth/resend-otp", {
      method: "POST",
      body: JSON.stringify({
        email: payload.email,
        purpose: payload.purpose ?? "verify_email",
      }),
    }),
  forgotPassword: (payload: ForgotPasswordPayload) =>
    apiFetch<OtpActionResponse>("/api/v1/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  resetPassword: (payload: ResetPasswordPayload) =>
    apiFetch<{ message: string }>("/api/v1/auth/reset-password", {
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

export const plannerExtensionsApi = {
  getWeather: (
    tripId: string,
    params?: { simulate?: "storm" | "rain" | "clear" },
  ) => {
    const search = new URLSearchParams()
    if (params?.simulate) search.set("simulate", params.simulate)
    const query = search.toString()
    return apiFetch<TripWeatherResponse>(
      `/api/v1/trips/${tripId}/weather${query ? `?${query}` : ""}`,
    )
  },
  dismissWeatherAlert: (tripId: string, alertId: string) =>
    apiFetch<WeatherAlertItem>(
      `/api/v1/trips/${tripId}/weather/${alertId}/dismiss`,
      { method: "PATCH" },
    ),
  aiGenerate: (tripId: string, payload: AiGeneratePayload) =>
    apiFetch<AiGenerateResponse>(`/api/v1/trips/${tripId}/ai-generate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  aiImport: (tripId: string, payload: AiImportPayload) =>
    apiFetch<TripDetail>(`/api/v1/trips/${tripId}/ai-import`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
}
