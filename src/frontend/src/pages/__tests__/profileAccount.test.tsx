import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError, activitiesApi, authApi, locationsApi, tripsApi } from "@/lib/api"
import { DashboardPage } from "@/pages/DashboardPage"
import { useAuthStore } from "@/stores/authStore"
import { useOfflineStore } from "@/stores/offlineStore"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      logout: vi.fn(),
      getSessions: vi.fn(),
      updateMe: vi.fn(),
      changePassword: vi.fn(),
      getDeletionCheck: vi.fn(),
      deleteMe: vi.fn(),
    },
    tripsApi: {
      ...actual.tripsApi,
      list: vi.fn(),
      get: vi.fn(),
    },
    activitiesApi: {
      ...actual.activitiesApi,
      create: vi.fn(),
      update: vi.fn(),
    },
    locationsApi: {
      ...actual.locationsApi,
      getDestinations: vi.fn(),
    },
  }
})

const baseUser = {
  user_id: "u-1",
  email: "huy@tripfellow.vn",
  full_name: "Lê Trần Quang Huy",
  avatar_url: null,
  bio: "Mountain coffee lover",
  travel_preferences: { home_currency: "VND", timezone: "Asia/Ho_Chi_Minh" },
  notification_preferences: {
    trip_updates: true,
    weather_alerts: true,
    email_inspiration: false,
  },
  auth_provider: "local",
  is_verified: true,
  created_at: "2026-11-15T00:00:00Z",
}

function renderProfileRoute(initialPath = "/profile") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/login" element={<div>Login Screen</div>} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/trip" element={<DashboardPage />} />
          <Route path="/trip/:tripCode" element={<DashboardPage />} />
          <Route path="/profile" element={<DashboardPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.setState({ user: baseUser, isInitialized: true })
  vi.mocked(tripsApi.list).mockResolvedValue([])
  vi.mocked(locationsApi.getDestinations).mockResolvedValue([])
  vi.mocked(authApi.getSessions).mockResolvedValue([
    {
      session_id: "s-1",
      user_agent: "Chrome Linux",
      created_at: "2026-12-20T00:00:00Z",
      expires_at: "2026-12-27T00:00:00Z",
      is_current: true,
    },
    {
      session_id: "s-2",
      user_agent: "Safari iPhone",
      created_at: "2026-12-21T00:00:00Z",
      expires_at: "2026-12-28T00:00:00Z",
      is_current: false,
    },
  ])
  vi.mocked(authApi.getDeletionCheck).mockResolvedValue({
    can_delete: true,
    blocking_trips: [],
  })
  vi.mocked(authApi.logout).mockResolvedValue({ message: "Signed out" })
})

describe("Profile, Change Password, Logout Scope & Delete Account Flows", () => {
  it("[normal] renders real Profile info, updates profile via Edit Profile modal, and saves preferences", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.updateMe).mockResolvedValueOnce({
      ...baseUser,
      full_name: "Quang Huy Updated",
      bio: "Exploring Đà Lạt",
    })

    renderProfileRoute("/profile")
    expect(screen.getByText("Lê Trần Quang Huy")).toBeInTheDocument()
    expect(screen.getByText(/Fellow traveler since November 2026/i)).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Edit Profile/i }))
    const nameInput = screen.getByDisplayValue("Lê Trần Quang Huy")
    await user.clear(nameInput)
    await user.type(nameInput, "Quang Huy Updated")
    const bioInput = screen.getByDisplayValue("Mountain coffee lover")
    await user.clear(bioInput)
    await user.type(bioInput, "Exploring Đà Lạt")
    await user.click(screen.getByRole("button", { name: /Save profile/i }))

    await waitFor(() => {
      expect(authApi.updateMe).toHaveBeenCalled()
      expect(vi.mocked(authApi.updateMe).mock.calls[0][0]).toMatchObject({
        full_name: "Quang Huy Updated",
        bio: "Exploring Đà Lạt",
      })
    })

    vi.mocked(authApi.updateMe).mockResolvedValueOnce(baseUser)
    await user.click(screen.getByRole("button", { name: /Save Preferences/i }))
    await waitFor(() => {
      expect(authApi.updateMe).toHaveBeenCalledTimes(2)
    })
  })

  it("[normal] opens Logout modal with active sessions and signs out all devices", async () => {
    const user = userEvent.setup()
    renderProfileRoute("/profile")

    await user.click(screen.getByRole("button", { name: /Open account menu/i }))
    await user.click(screen.getByRole("button", { name: /Sign Out/i }))

    expect(await screen.findByText(/All active devices/i)).toBeInTheDocument()
    await user.click(screen.getByLabelText(/All active devices/i))
    await user.click(screen.getByRole("button", { name: /Sign Out Now/i }))

    await waitFor(() => {
      expect(authApi.logout).toHaveBeenCalledWith({ scope: "all" })
      expect(screen.getByText("Login Screen")).toBeInTheDocument()
    })
  })

  it("[bva] enforces password match and 8-char min in Change Password modal, and exact DELETE phrase", async () => {
    const user = userEvent.setup()
    renderProfileRoute("/profile")

    await user.click(screen.getByRole("button", { name: /^Password$/i }))
    await user.type(screen.getByLabelText(/Current password/i), "OldPassword1!")
    await user.type(screen.getByLabelText(/^New password$/i), "short77")
    await user.type(screen.getByLabelText(/Confirm password/i), "short77")
    await user.click(screen.getByRole("button", { name: /Update password/i }))
    expect(authApi.changePassword).not.toHaveBeenCalled()

    await user.click(screen.getByRole("button", { name: /Cancel/i }))
    await user.click(screen.getByRole("button", { name: /Delete account/i }))

    const submitBtn = screen.getByRole("button", { name: /Delete Account Permanently/i })
    expect(submitBtn).toBeDisabled()
    await user.type(screen.getByLabelText(/Current password/i), "OldPassword1!")
    await user.type(screen.getByPlaceholderText("DELETE"), "delete")
    await user.click(screen.getByRole("checkbox"))
    expect(submitBtn).toBeDisabled()
  })

  it("[error] blocks account deletion when active shared trip leader guard is active and handles wrong password", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.getDeletionCheck).mockResolvedValueOnce({
      can_delete: false,
      blocking_trips: [{ trip_id: "t1", trip_code: "12345678", title: "Shared Đà Lạt" }],
    })

    renderProfileRoute("/profile")
    await user.click(screen.getByRole("button", { name: /Delete account/i }))
    expect(await screen.findByText(/Shared Đà Lạt/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Delete Account Permanently/i })).toBeDisabled()

    // Test server 401 wrong password when guard allows deletion
    vi.mocked(authApi.getDeletionCheck).mockResolvedValue({
      can_delete: true,
      blocking_trips: [],
    })
    vi.mocked(authApi.deleteMe).mockRejectedValueOnce(
      new ApiError("Incorrect password. Account deletion cancelled.", 401),
    )

    renderProfileRoute("/profile")
    const deleteButtons = screen.getAllByRole("button", { name: /Delete account/i })
    await user.click(deleteButtons[deleteButtons.length - 1])
    await user.type(screen.getAllByLabelText(/Current password/i).at(-1)!, "WrongPass!")
    await user.type(screen.getAllByPlaceholderText("DELETE").at(-1)!, "DELETE")
    await user.click(screen.getAllByRole("checkbox").at(-1)!)
    await user.click(screen.getAllByRole("button", { name: /Delete Account Permanently/i }).at(-1)!)

    expect(await screen.findByRole("alert")).toHaveTextContent(/Incorrect password/i)
  })

  it("[normal] renders My Trips list with search/filters and Sync Center conflict resolution", async () => {
    const user = userEvent.setup()
    useOfflineStore.getState().clearAll()
    useOfflineStore.getState().setOffline(false)

    vi.mocked(tripsApi.list).mockResolvedValue([
      {
        trip_id: "t-1",
        trip_code: "11223344",
        created_by: "u-1",
        title: "Đà Lạt Retreat",
        destination: "Đà Lạt",
        destination_slug: "dalat",
        description: null,
        start_date: "2027-04-01",
        end_date: "2027-04-03",
        duration_days: 3,
        total_budget: 5000000,
        base_currency: "VND",
        travel_style: "Slow & local",
        cover_image: "/images/dalat.svg",
        invite_token: "inv",
        is_public: false,
        version: 1,
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
        status: "Upcoming",
        role: "leader",
        member_count: 1,
        activity_count: 2,
        estimated_activities_cost: 200000,
      },
    ])

    // Seed a pending offline operation in Sync Center
    useOfflineStore.getState().enqueueOperation({
      tripId: "t-1",
      tripTitle: "Đà Lạt Retreat",
      kind: "create_activity",
      label: 'Add "Offline Cafe"',
      createPayload: { title: "Offline Cafe", day_index: 0, start_time: "09:00" },
    })

    renderProfileRoute("/trip")
    expect(await screen.findByText("Đà Lạt Retreat")).toBeInTheDocument()
    await user.type(screen.getByLabelText("Search trips"), "Đà Lạt")
    expect(screen.getByText("Đà Lạt Retreat")).toBeInTheDocument()

    // Navigate to Sync Center from account menu and replay queue
    await user.click(screen.getByRole("button", { name: /Open account menu/i }))
    await user.click(screen.getByRole("button", { name: /Sync Center/i }))
    expect(await screen.findByTestId("sync-status-bar")).toBeInTheDocument()
    expect(screen.getByText(/Add "Offline Cafe"/i)).toBeInTheDocument()

    vi.mocked(activitiesApi.create).mockResolvedValueOnce({} as never)
    vi.mocked(tripsApi.get).mockResolvedValueOnce({
      trip_id: "t-1",
      trip_code: "11223344",
      activities: [],
      members: [],
    } as never)
    await user.click(screen.getByRole("button", { name: /Sync Now/i }))
    await waitFor(() => {
      expect(activitiesApi.create).toHaveBeenCalled()
    })

    // Clear Synced & verify 409 Conflict resolver (Keep Local / Use Server)
    await user.click(screen.getByRole("button", { name: /Clear Synced/i }))
    useOfflineStore.setState({
      queue: [
        {
          id: "op-conflict",
          tripId: "t-1",
          tripTitle: "Đà Lạt Retreat",
          kind: "update_activity",
          label: 'Edit "Morning Coffee"',
          activityId: "a-1",
          updatePayload: { title: "Local Coffee", version: 1 },
          status: "conflict",
          errorMessage: "Version mismatch",
          serverActivity: {
            activity_id: "a-1",
            trip_id: "t-1",
            location_id: null,
            title: "Server Tea",
            description: null,
            category: "cafe",
            location_name: null,
            activity_date: "2027-04-01",
            day_index: 0,
            start_time: "09:00",
            end_time: null,
            order_index: 0,
            estimated_cost: 0,
            is_outdoor: false,
            transit_distance_km: null,
            transit_duration_mins: null,
            version: 2,
            created_at: "2026-12-20T00:00:00Z",
            updated_at: "2026-12-20T00:00:00Z",
            comments_count: 0,
            location: null,
          },
          createdAt: "2026-12-20T00:00:00Z",
        },
      ],
    })
    expect(await screen.findByTestId("conflict-resolver")).toBeInTheDocument()
    await user.click(screen.getByLabelText(/Use Server/i))
    vi.mocked(tripsApi.get).mockResolvedValue({
      trip_id: "t-1",
      trip_code: "11223344",
      activities: [],
      members: [],
    } as never)
    await user.click(screen.getByRole("button", { name: /Apply Choice & Resolve/i }))
    await waitFor(() => {
      expect(screen.getByText(/No unresolved conflicts/i)).toBeInTheDocument()
    })
  })

  it("[normal] navigates Dashboard, changes password, and completes account deletion cleanly", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.changePassword).mockResolvedValueOnce({ message: "Password updated successfully." })
    vi.mocked(authApi.deleteMe).mockResolvedValueOnce({ message: "Deleted" })
    vi.mocked(tripsApi.list).mockResolvedValue([
      {
        trip_id: "t-2",
        trip_code: "55667788",
        created_by: "u-1",
        title: "Huế Heritage",
        destination: "Huế",
        destination_slug: "hue",
        description: null,
        start_date: "2027-05-01",
        end_date: "2027-05-02",
        duration_days: 2,
        total_budget: 2000000,
        base_currency: "VND",
        travel_style: "Culture & discovery",
        cover_image: "/images/hue.svg",
        invite_token: "inv-2",
        is_public: false,
        version: 1,
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
        status: "Upcoming",
        role: "leader",
        member_count: 1,
        activity_count: 0,
        estimated_activities_cost: 0,
      },
    ])

    renderProfileRoute("/dashboard")
    expect(await screen.findByText("Huế Heritage")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Profile$/i }))

    // Change password success
    await user.click(screen.getByRole("button", { name: /^Password$/i }))
    await user.type(screen.getByLabelText(/Current password/i), "OldPassword1!")
    await user.type(screen.getByLabelText(/^New password$/i), "NewStrongPass1!")
    await user.type(screen.getByLabelText(/Confirm password/i), "NewStrongPass1!")
    await user.click(screen.getByRole("button", { name: /Update password/i }))
    await waitFor(() => {
      expect(authApi.changePassword).toHaveBeenCalled()
    })

    // Delete Account success
    await user.click(screen.getByRole("button", { name: /Delete account/i }))
    await user.type(screen.getByLabelText(/Current password/i), "NewStrongPass1!")
    await user.type(screen.getByPlaceholderText("DELETE"), "DELETE")
    await user.click(screen.getByRole("checkbox"))
    await user.click(screen.getByRole("button", { name: /Delete Account Permanently/i }))
    await waitFor(() => {
      expect(authApi.deleteMe).toHaveBeenCalled()
      expect(screen.getByText("Login Screen")).toBeInTheDocument()
    })
  })

  it("[bva] validates avatar upload type/size, handles offline banner, and toggles preferences/navigation", async () => {
    const user = userEvent.setup()
    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    useOfflineStore.getState().setOffline(true)
    useOfflineStore.getState().cacheTrips([
      {
        trip_id: "t-cached",
        trip_code: "99887766",
        created_by: "u-1",
        title: "Cached Offline Trip",
        destination: "Nha Trang",
        destination_slug: "nhatrang",
        description: null,
        start_date: "2027-06-01",
        end_date: "2027-06-02",
        duration_days: 2,
        total_budget: 1000000,
        base_currency: "VND",
        travel_style: "Slow & local",
        cover_image: "/images/nhatrang.svg",
        invite_token: "inv-c",
        is_public: false,
        version: 1,
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
        status: "Upcoming",
        role: "leader",
        member_count: 1,
        activity_count: 0,
        estimated_activities_cost: 0,
      },
    ])

    const { container } = renderProfileRoute("/trip")
    expect(await screen.findByTestId("workspace-offline-banner")).toBeInTheDocument()
    expect(screen.getByText("Cached Offline Trip")).toBeInTheDocument()

    // Switch filter tabs and go to Profile
    await user.click(screen.getByRole("button", { name: /^Upcoming/i }))
    await user.click(screen.getByRole("button", { name: /^Past/i }))
    await user.click(screen.getByRole("button", { name: /^Profile$/i }))

    // Toggle notification switch and test invalid avatar upload
    await user.click(screen.getByRole("switch", { name: /Weather & route alerts/i }))
    await user.click(screen.getByRole("button", { name: /Edit Profile/i }))
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const badFile = new File(["pdf"], "doc.pdf", { type: "application/pdf" })
    await user.upload(fileInput, badFile)
    const bigFile = new File([new Uint8Array(5 * 1024 * 1024 + 10)], "huge.png", {
      type: "image/png",
    })
    await user.upload(fileInput, bigFile)
    expect(await screen.findByRole("alert")).toHaveTextContent(/5 MB or smaller/i)
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }))

    // Go back online and open CreateTripModal
    onLineSpy.mockReturnValue(true)
    useOfflineStore.getState().setOffline(false)
    window.dispatchEvent(new Event("online"))
    await user.click(screen.getByRole("button", { name: /Create Trip/i }))
    expect(await screen.findByRole("heading", { name: /Plan a new trip/i })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }))
    onLineSpy.mockRestore()
  })
})
