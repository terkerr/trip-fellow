import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError, authApi, locationsApi, tripsApi } from "@/lib/api"
import { DashboardPage } from "@/pages/DashboardPage"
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
})
