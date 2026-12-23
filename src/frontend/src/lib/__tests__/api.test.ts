import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  ApiError,
  activitiesApi,
  authApi,
  locationsApi,
  plannerExtensionsApi,
  tripsApi,
} from "@/lib/api"
import { useAuthStore } from "@/stores/authStore"

const mockFetch = vi.fn()

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch)
  mockFetch.mockReset()
  useAuthStore.setState({ user: null, isInitialized: false })
})

function okJson(data: unknown, status = 200) {
  return Promise.resolve({
    ok: true,
    status,
    json: () => Promise.resolve(data),
  })
}

function errorJson(detail: unknown, status = 400) {
  return Promise.resolve({
    ok: false,
    status,
    json: () => Promise.resolve({ detail }),
  })
}

describe("Typed API Client & Auth Store", () => {
  it("[normal] invokes authApi endpoints with credentials include and JSON body", async () => {
    mockFetch.mockReturnValueOnce(okJson({ email: true, google: false, google_message: null }))
    const providers = await authApi.getProviders()
    expect(providers.email).toBe(true)
    expect(mockFetch).toHaveBeenLastCalledWith(
      "/api/v1/auth/providers",
      expect.objectContaining({ credentials: "include" }),
    )

    mockFetch.mockReturnValueOnce(
      okJson({
        user: { user_id: "u1", email: "a@b.com", full_name: "Alice", is_verified: false },
        requires_verification: true,
        message: "OTP sent",
        otp_expires_in_seconds: 600,
        dev_otp: "123456",
      }, 201),
    )
    const reg = await authApi.register({
      full_name: "Alice",
      email: "a@b.com",
      password: "Password123",
    })
    expect(reg.dev_otp).toBe("123456")

    mockFetch.mockReturnValueOnce(okJson({ user_id: "u1", is_verified: true }))
    const verified = await authApi.verifyOtp({ email: "a@b.com", code: "123456" })
    expect(verified.is_verified).toBe(true)

    mockFetch.mockReturnValueOnce(okJson({ message: "Sent", otp_expires_in_seconds: 600, dev_otp: "654321" }))
    await authApi.resendOtp({ email: "a@b.com" })

    mockFetch.mockReturnValueOnce(okJson({ message: "Sent", otp_expires_in_seconds: 600, dev_otp: "111222" }))
    await authApi.forgotPassword({ email: "a@b.com" })

    mockFetch.mockReturnValueOnce(okJson({ message: "Reset" }))
    await authApi.resetPassword({ email: "a@b.com", code: "111222", new_password: "NewPassword1!" })

    mockFetch.mockReturnValueOnce(okJson({ message: "Signed out" }))
    await authApi.logout({ scope: "all" })
    expect(mockFetch).toHaveBeenLastCalledWith(
      "/api/v1/auth/logout",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ scope: "all" }),
      }),
    )

    mockFetch.mockReturnValueOnce(okJson([]))
    expect(await authApi.getSessions()).toEqual([])

    mockFetch.mockReturnValueOnce(okJson({ user_id: "u1", full_name: "Alice B" }))
    const updated = await authApi.updateMe({ full_name: "Alice B", bio: "Explorer" })
    expect(updated.full_name).toBe("Alice B")

    mockFetch.mockReturnValueOnce(okJson({ message: "Password updated" }))
    await authApi.changePassword({ current_password: "OldPassword1!", new_password: "NewPassword1!" })

    mockFetch.mockReturnValueOnce(okJson({ can_delete: true, blocking_trips: [] }))
    expect((await authApi.getDeletionCheck()).can_delete).toBe(true)

    mockFetch.mockReturnValueOnce(okJson({ message: "Deleted" }))
    await authApi.deleteMe({ password: "NewPassword1!", confirmation: "DELETE" })
    expect(authApi.getGoogleLoginUrl()).toBe("/api/v1/auth/google/login")
  })

  it("[bva] builds query strings cleanly for optional params and updates authStore", async () => {
    mockFetch.mockReturnValueOnce(okJson([]))
    await locationsApi.list()
    expect(mockFetch).toHaveBeenLastCalledWith("/api/v1/locations", expect.any(Object))

    mockFetch.mockReturnValueOnce(okJson([]))
    await locationsApi.list({ city: "dalat", label: "cafe", q: "pine", catalog_only: true, limit: 10 })
    const url = mockFetch.mock.calls.at(-1)?.[0] as string
    expect(url).toContain("city=dalat")
    expect(url).toContain("catalog_only=true")
    expect(url).toContain("limit=10")

    mockFetch.mockReturnValueOnce(okJson([]))
    await tripsApi.list({ status: "upcoming", q: "hue" })
    expect(mockFetch.mock.calls.at(-1)?.[0]).toBe("/api/v1/trips?status=upcoming&q=hue")

    mockFetch.mockReturnValueOnce(okJson([]))
    await activitiesApi.list("t1")
    expect(mockFetch.mock.calls.at(-1)?.[0]).toBe("/api/v1/trips/t1/activities")

    mockFetch.mockReturnValueOnce(okJson({}))
    await locationsApi.getDestinations()
    mockFetch.mockReturnValueOnce(okJson({}))
    await locationsApi.get("loc-1")
    mockFetch.mockReturnValueOnce(okJson({}))
    await locationsApi.create({ name: "Spot", address: "Da Lat" })

    mockFetch.mockReturnValueOnce(okJson({}))
    await tripsApi.get("t1")
    mockFetch.mockReturnValueOnce(okJson({}))
    await tripsApi.create({
      title: "Trip",
      destination: "Da Lat",
      start_date: "2027-01-01",
      end_date: "2027-01-02",
      total_budget: 1000,
      base_currency: "VND",
    })
    mockFetch.mockReturnValueOnce(okJson({}))
    await tripsApi.update("t1", { title: "Updated" })
    mockFetch.mockReturnValueOnce(okJson({ message: "Deleted" }))
    await tripsApi.delete("t1")
    mockFetch.mockReturnValueOnce(okJson({ version: 1, activities: [] }))
    await tripsApi.exportJson("t1")
    mockFetch.mockReturnValueOnce(okJson({}))
    await tripsApi.importJson("t1", { version: 1, activities: [] })

    mockFetch.mockReturnValueOnce(okJson({}))
    await activitiesApi.create("t1", { start_time: "09:00", title: "A" })
    mockFetch.mockReturnValueOnce(okJson({}))
    await activitiesApi.update("t1", "a1", { title: "B" })
    mockFetch.mockReturnValueOnce(okJson([]))
    await activitiesApi.reorder("t1", { items: [{ activity_id: "a1", order_index: 0 }] })
    mockFetch.mockReturnValueOnce(okJson({ message: "Removed" }))
    await activitiesApi.delete("t1", "a1")
    mockFetch.mockReturnValueOnce(okJson([]))
    await activitiesApi.listComments("t1", "a1")
    mockFetch.mockReturnValueOnce(okJson({}))
    await activitiesApi.addComment("t1", "a1", "Nice!")

    mockFetch.mockReturnValueOnce(okJson({}))
    await plannerExtensionsApi.getWeather("t1", { simulate: "storm" })
    expect(mockFetch.mock.calls.at(-1)?.[0]).toBe("/api/v1/trips/t1/weather?simulate=storm")
    mockFetch.mockReturnValueOnce(okJson({}))
    await plannerExtensionsApi.dismissWeatherAlert("t1", "al-1")
    mockFetch.mockReturnValueOnce(okJson({}))
    await plannerExtensionsApi.aiGenerate("t1", {
      destination: "Đà Lạt",
      duration_days: 2,
      budget: 2000000,
      travel_style: "Slow & local",
    })
    mockFetch.mockReturnValueOnce(okJson({}))
    await plannerExtensionsApi.aiImport("t1", {
      mode: "append",
      items: [{ day_index: 0, start_time: "09:00", title: "AI Stop", category: "cafe" }],
    })

    // Zustand auth store state transitions
    useAuthStore.getState().setInitialized(true)
    expect(useAuthStore.getState().isInitialized).toBe(true)
    useAuthStore.getState().setUser({
      user_id: "u1",
      email: "u@e.com",
      full_name: "User",
      avatar_url: null,
      bio: null,
      travel_preferences: null,
      notification_preferences: null,
      auth_provider: "local",
      is_verified: true,
      created_at: "2026-12-01T00:00:00Z",
    })
    expect(useAuthStore.getState().user?.full_name).toBe("User")
    useAuthStore.getState().clearUser()
    expect(useAuthStore.getState().user).toBeNull()
  })

  it("[error] parses string detail, Pydantic validation list detail, and non-JSON error responses into ApiError", async () => {
    mockFetch.mockReturnValueOnce(errorJson("Invalid credentials", 401))
    await expect(authApi.login({ email: "a@b.com", password: "bad" })).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      message: "Invalid credentials",
    })

    mockFetch.mockReturnValueOnce(errorJson([{ msg: "Field too short" }], 422))
    await expect(authApi.getMe()).rejects.toMatchObject({
      status: 422,
      message: "Field too short",
    })

    mockFetch.mockReturnValueOnce(
      Promise.resolve({
        ok: false,
        status: 503,
        json: () => Promise.reject(new SyntaxError("bad json")),
      }),
    )
    await expect(authApi.getMe()).rejects.toBeInstanceOf(ApiError)
  })
})
