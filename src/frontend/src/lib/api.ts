export interface AuthUser {
  user_id: string
  email: string
  full_name: string
  avatar_url: string | null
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
  logout: () =>
    apiFetch<{ message: string }>("/api/v1/auth/logout", {
      method: "POST",
    }),
  getGoogleLoginUrl: () => `${API_BASE}/api/v1/auth/google/login`,
}
