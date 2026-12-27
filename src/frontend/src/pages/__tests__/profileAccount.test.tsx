import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError, authApi, locationsApi, notificationsApi, tripsApi } from "@/lib/api"
import { DashboardPage } from "@/pages/DashboardPage"
import { calculateSettlement } from "@/WorkspaceScreen"
import { useAuthStore } from "@/stores/authStore"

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
      listMyInvitations: vi.fn(),
    },
    locationsApi: {
      ...actual.locationsApi,
      getDestinations: vi.fn(),
    },
    notificationsApi: {
      ...actual.notificationsApi,
      getGlobalFeed: vi.fn(),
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
          <Route path="/trip/:tripCode/expenses" element={<DashboardPage />} />
          <Route path="/trip/:tripCode/buddies" element={<DashboardPage />} />
          <Route path="/trip/:tripCode/notifications" element={<DashboardPage />} />
          <Route path="/ai-planner" element={<DashboardPage />} />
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
  vi.mocked(tripsApi.listMyInvitations).mockResolvedValue([])
  vi.mocked(locationsApi.getDestinations).mockResolvedValue([])
  vi.mocked(notificationsApi.getGlobalFeed).mockResolvedValue({
    items: [],
    unread_count: 0,
    total: 0,
    limit: 20,
    offset: 0,
  })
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
      blocking_trips: [
        {
          trip_id: "t1",
          trip_code: "12345678",
          title: "Shared Đà Lạt",
          candidates: [
            { user_id: "u2", full_name: "Bob Successor", email: "bob@example.com", role: "co_leader" },
            { user_id: "u3", full_name: "Cara Member", email: "cara@example.com", role: "member" },
          ],
        },
      ],
    })

    const rFirst = renderProfileRoute("/profile")
    await user.click(screen.getByRole("button", { name: /Delete account/i }))
    expect(await screen.findByText(/Shared Đà Lạt/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Delete Account Permanently/i })).toBeDisabled()
    await user.click(screen.getByTestId("handoff-option-manual"))
    await user.selectOptions(screen.getByLabelText(/New leader for Shared Đà Lạt/i), "u3")
    await user.click(screen.getByTestId("handoff-option-random"))
    await user.type(screen.getByLabelText(/Current password/i), "Password123!")
    await user.type(screen.getByPlaceholderText("DELETE"), "DELETE")
    await user.click(screen.getByRole("checkbox"))
    vi.mocked(authApi.deleteMe).mockResolvedValueOnce({
      deleted: true,
      message: "Account deleted",
    } as never)
    await user.click(screen.getByRole("button", { name: /Delete Account Permanently/i }))
    await waitFor(() =>
      expect(vi.mocked(authApi.deleteMe).mock.calls[0]?.[0]).toEqual(
        expect.objectContaining({ leader_handoff_mode: "random" }),
      ),
    )
    rFirst.unmount()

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

  it("[normal] renders My Trips list with search and filters", async () => {
    const user = userEvent.setup()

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
        link_requires_approval: true,
        is_public: false,
        version: 1,
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
        status: "Upcoming",
        role: "leader",
        member_count: 1,
        activity_count: 2,
        estimated_activities_cost: 200000,
        my_spent: 0,
        total_spent: 0,
        expense_count: 0,
      },
    ])

    renderProfileRoute("/trip")
    expect(await screen.findByText("Đà Lạt Retreat")).toBeInTheDocument()
    await user.type(screen.getByLabelText("Search trips"), "Đà Lạt")
    expect(screen.getByText("Đà Lạt Retreat")).toBeInTheDocument()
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
        link_requires_approval: true,
        is_public: false,
        version: 1,
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
        status: "Upcoming",
        role: "leader",
        member_count: 1,
        activity_count: 0,
        estimated_activities_cost: 0,
        my_spent: 0,
        total_spent: 0,
        expense_count: 0,
      },
    ])

    renderProfileRoute("/dashboard")
    expect((await screen.findAllByText("Huế Heritage")).length).toBeGreaterThanOrEqual(1)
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

  it("[bva] validates avatar upload type/size and toggles preferences/navigation", async () => {
    const user = userEvent.setup()
    const { container } = renderProfileRoute("/trip")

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
  })

  it("[normal] supports Option 1 (manual) Trip Leader handoff during account deletion", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.getDeletionCheck).mockResolvedValue({
      can_delete: false,
      blocking_trips: [
        {
          trip_id: "trip-shared-1",
          trip_code: "88776655",
          title: "Đà Lạt Hội Bạn",
          candidates: [
            {
              user_id: "u-colead",
              full_name: "Minh Co-Lead",
              email: "minh@tripfellow.vn",
              role: "co_leader",
            },
            {
              user_id: "u-mem",
              full_name: "Huy Member",
              email: "huy@tripfellow.vn",
              role: "member",
            },
          ],
        },
      ],
    })
    vi.mocked(authApi.deleteMe).mockResolvedValue({ message: "Deleted" })

    renderProfileRoute("/profile")
    await user.click(screen.getByRole("button", { name: /Delete account/i }))
    expect(await screen.findByText(/Đà Lạt Hội Bạn/i)).toBeInTheDocument()

    const submitBtn = screen.getByRole("button", { name: /Delete Account Permanently/i })
    await user.type(screen.getByLabelText(/Current password/i), "ValidPass1!")
    await user.type(screen.getByPlaceholderText("DELETE"), "DELETE")
    await user.click(screen.getByRole("checkbox"))
    expect(submitBtn).toBeDisabled()

    await user.click(screen.getByTestId("handoff-option-manual"))
    const select = screen.getByLabelText(/New leader for Đà Lạt Hội Bạn/i)
    await user.selectOptions(select, "u-mem")
    expect(submitBtn).not.toBeDisabled()

    await user.click(submitBtn)
    await waitFor(() => {
      expect(vi.mocked(authApi.deleteMe).mock.calls[0]?.[0]).toEqual({
        password: "ValidPass1!",
        confirmation: "DELETE",
        leader_handoff_mode: "manual",
        leader_assignments: { "trip-shared-1": "u-mem" },
      })
    })
  })

  it("[normal] supports Option 2 (random) Trip Leader handoff during account deletion", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.getDeletionCheck).mockResolvedValue({
      can_delete: false,
      blocking_trips: [
        {
          trip_id: "trip-shared-2",
          trip_code: "99887766",
          title: "Huế Nhóm Thân",
          candidates: [
            {
              user_id: "u-colead-2",
              full_name: "Lan Co-Lead",
              email: "lan@tripfellow.vn",
              role: "co_leader",
            },
          ],
        },
      ],
    })
    vi.mocked(authApi.deleteMe).mockResolvedValue({ message: "Deleted" })

    renderProfileRoute("/profile")
    await user.click(screen.getByRole("button", { name: /Delete account/i }))
    await user.click(await screen.findByTestId("handoff-option-random"))
    await user.type(screen.getByLabelText(/Current password/i), "ValidPass1!")
    await user.type(screen.getByPlaceholderText("DELETE"), "DELETE")
    await user.click(screen.getByRole("checkbox"))
    await user.click(screen.getByRole("button", { name: /Delete Account Permanently/i }))

    await waitFor(() => {
      expect(vi.mocked(authApi.deleteMe).mock.calls[0]?.[0]).toEqual({
        password: "ValidPass1!",
        confirmation: "DELETE",
        leader_handoff_mode: "random",
      })
    })
  })

  it("[normal] calculates settlements and renders Dashboard invitations, Create Trip modals, pagination, and workspace tabs", async () => {
    const user = userEvent.setup()

    // Direct unit check on calculateSettlement exported from WorkspaceScreen
    const settled = calculateSettlement(
      [
        {
          id: 1,
          name: "Hotel",
          category: "Lodging",
          date: "2026-12-24",
          amount: 200,
          currency: "USD",
          payer: "Alex Morgan",
          shares: [50, 50, 50, 50],
          note: "",
          receipt: "",
        },
        {
          id: 2,
          name: "Dinner",
          category: "Food",
          date: "2026-12-24",
          amount: 100,
          currency: "USD",
          payer: "Jamie Lin",
          shares: [25, 25, 25, 25],
          note: "",
          receipt: "",
        },
      ] as unknown as Parameters<typeof calculateSettlement>[0],
      [{ id: 1, from: "Jamie Lin", to: "Alex Morgan", amount: 25, date: "2026-12-24", method: "Cash", reference: "", receipt: "" }],
    )
    expect(settled.error).toBe(false)
    expect(settled.transfers.length).toBeGreaterThan(0)
    const invalidSettled = calculateSettlement([
      {
        id: 3,
        name: "Bad",
        category: "Food",
        date: "2026-12-24",
        amount: -10,
        currency: "USD",
        payer: "Unknown",
        shares: [10],
        note: "",
        receipt: "",
      },
    ] as unknown as Parameters<typeof calculateSettlement>[0])
    expect(invalidSettled.error).toBe(true)

    // 6 trips -> triggers My Trips pagination (2 pages) + Dashboard KPIs + pending invite
    const sixTrips = Array.from({ length: 6 }, (_, idx) => ({
      trip_id: `t-${idx + 1}`,
      trip_code: `1000000${idx + 1}`,
      title: `Trip ${idx + 1}`,
      destination: idx % 2 === 0 ? "Đà Lạt" : "Huế",
      destination_slug: idx % 2 === 0 ? "dalat" : "hue",
      start_date: idx === 0 ? "2020-01-01" : "2027-06-01",
      end_date: idx === 0 ? "2020-01-03" : "2027-06-04",
      duration_days: 3,
      total_budget: 2000000,
      base_currency: "VND",
      cover_image: "/images/dalat.svg",
      role: "leader" as const,
      member_count: 2,
      activity_count: 3,
      my_spent: 500000,
      created_at: "2026-12-01T00:00:00Z",
    }))
    vi.mocked(tripsApi.list).mockResolvedValue(sixTrips as unknown as Awaited<ReturnType<typeof tripsApi.list>>)
    vi.mocked(tripsApi.listMyInvitations).mockResolvedValue([
      {
        invitation_id: "inv-dash-1",
        trip_id: "t-ext",
        trip_code: "99998888",
        title: "Nha Trang Beach",
        destination: "Nha Trang",
        start_date: "2027-07-01",
        end_date: "2027-07-03",
        duration_days: 3,
        inviter_name: "Alice",
        invite_token: "tok-nt",
        created_at: "2026-12-20T00:00:00Z",
      },
    ])
    vi.spyOn(tripsApi, "declineMyInvitation").mockResolvedValue({ message: "Declined" })

    const rDash = renderProfileRoute("/dashboard")
    expect(await screen.findByText(/Nha Trang Beach/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Decline$/i }))
    await waitFor(() => expect(tripsApi.declineMyInvitation).toHaveBeenCalledWith("inv-dash-1"))
    rDash.unmount()

    // My Trips: open Create Trip choice modal -> AI -> Back -> Manual -> Cancel, plus pagination & open trip
    const rTrips = renderProfileRoute("/trip")
    expect(await screen.findByText("Trip 1")).toBeInTheDocument()
    await user.click(screen.getAllByRole("button", { name: /Create Trip/i })[0])
    expect(await screen.findByText(/Create with AI/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Create with AI/i }))
    expect(await screen.findByText(/Create trip with AI/i)).toBeInTheDocument()
    await user.click(screen.getByLabelText(/Back to creation options/i))
    await user.click(screen.getByRole("button", { name: /Create Manually/i }))
    expect(await screen.findByText(/Plan a new trip/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Cancel/i }))

    await user.click(screen.getByRole("button", { name: /Next/i }))
    expect(await screen.findByText("Trip 6")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Previous/i }))
    await user.click(screen.getByRole("button", { name: /^Trip 1$/i }))
    rTrips.unmount()

    // AI Planner route
    const rAi = renderProfileRoute("/ai-planner")
    expect(await screen.findByText(/AI Planner Sandbox/i)).toBeInTheDocument()
    rAi.unmount()

    // Trip-scoped tabs: Expenses, Buddies, Notifications
    const sampleTripDetail = {
      trip_id: "t-1",
      trip_code: "10000001",
      title: "Trip 1",
      destination: "Đà Lạt",
      destination_slug: "dalat",
      description: "Notes",
      start_date: "2027-06-01",
      end_date: "2027-06-03",
      total_budget: 2000000,
      base_currency: "VND",
      travel_style: "balanced",
      cover_image: "/images/dalat.svg",
      invite_token: "tok-1",
      link_requires_approval: false,
      version: 1,
      role: "leader" as const,
      my_spent: 0,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      members: [
        { user_id: baseUser.user_id, full_name: baseUser.full_name, email: baseUser.email, role: "leader" as const, joined_at: "2026-12-01T00:00:00Z" },
      ],
      activities: [],
    }
    vi.mocked(tripsApi.get).mockResolvedValue(sampleTripDetail as unknown as Awaited<ReturnType<typeof tripsApi.get>>)

    const rExp = renderProfileRoute("/trip/10000001/expenses")
    expect(await screen.findByRole("tab", { name: /^Expenses$/i })).toBeInTheDocument()
    rExp.unmount()

    const rBud = renderProfileRoute("/trip/10000001/buddies")
    expect(await screen.findByRole("heading", { name: /^Travelers/i })).toBeInTheDocument()
    rBud.unmount()

    const rNotif = renderProfileRoute("/trip/10000001/notifications")
    expect(await screen.findByRole("tab", { name: /^Notifications$/i })).toBeInTheDocument()
    rNotif.unmount()
  })
})
