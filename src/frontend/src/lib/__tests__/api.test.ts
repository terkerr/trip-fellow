import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  ApiError,
  activitiesApi,
  aiApi,
  authApi,
  expensesApi,
  locationsApi,
  notificationsApi,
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
      okJson({ user_id: "u1", email: "a@b.com", full_name: "Alice", is_verified: true }, 201),
    )
    const reg = await authApi.register({
      full_name: "Alice",
      email: "a@b.com",
      password: "Password123",
    })
    expect(reg.is_verified).toBe(true)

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
    await aiApi.getStatus()
    expect(mockFetch.mock.calls.at(-1)?.[0]).toBe("/api/v1/ai/status")
    mockFetch.mockReturnValueOnce(okJson([]))
    await aiApi.getCities()
    mockFetch.mockReturnValueOnce(okJson({}))
    await aiApi.analyzeTrip({ prompt: "3 days in Hue", city: "Huế" })
    mockFetch.mockReturnValueOnce(okJson({}))
    await aiApi.generateItinerary({ prompt: "3 days in Hue", city: "Huế" })
    mockFetch.mockReturnValueOnce(okJson({}))
    await aiApi.confirmTrip({
      title: "Hue",
      destination: "Huế",
      duration_days: 2,
      total_budget: 2000000,
      base_currency: "VND",
      days: [],
    })

    // Trip buddy, invite, role & leave endpoints
    for (let i = 0; i < 12; i++) mockFetch.mockReturnValueOnce(okJson({}))
    await tripsApi.previewInvite("tok-1")
    await tripsApi.joinByInvite("tok-1")
    await tripsApi.listMyInvitations()
    await tripsApi.declineMyInvitation("inv-1")
    await tripsApi.inviteByEmail("t1", "bob@e.com")
    await tripsApi.revokeEmailInvite("t1", "inv-1")
    await tripsApi.regenerateInvite("t1")
    await tripsApi.updateLinkPolicy("t1", true)
    await tripsApi.decideRequest("t1", "req-1", true)
    await tripsApi.updateMemberRole("t1", "u2", "co_leader", false)
    await tripsApi.removeMember("t1", "u2")
    await tripsApi.leave("t1", "u2")

    // Expenses endpoints
    for (let i = 0; i < 5; i++) mockFetch.mockReturnValueOnce(okJson({}))
    await expensesApi.getOverview("t1")
    await expensesApi.create("t1", { description: "Pho", amount: 100000 })
    await expensesApi.delete("t1", "e1")
    await expensesApi.recordSettlement("t1", {
      from_user_id: "u1",
      to_user_id: "u2",
      amount: 50000,
    })
    await expensesApi.undoSettlement("t1", "s1")

    // Notifications endpoints
    for (let i = 0; i < 9; i++) mockFetch.mockReturnValueOnce(okJson({ items: [], unread_count: 0, total: 0 }))
    await notificationsApi.getGlobalFeed({ unread_only: true, limit: 10, offset: 0 })
    await notificationsApi.markRead("n1")
    await notificationsApi.markAllRead()
    await notificationsApi.getTripFeed("t1", { category: "weather", limit: 20, offset: 0 })
    await notificationsApi.getTripSettings("t1")
    await notificationsApi.updateTripSettings("t1", { notify_weather: true })
    await notificationsApi.testDiscord("t1")
    await notificationsApi.sendBalanceSummary("t1")
    await notificationsApi.checkWeather("t1", "briefing")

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
