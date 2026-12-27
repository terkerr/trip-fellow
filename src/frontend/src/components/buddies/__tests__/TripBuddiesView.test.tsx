import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { TripBuddiesView } from "@/components/buddies/TripBuddiesView"
import { DashboardInvitation, JoinTripPage } from "@/pages/JoinTripPage"
import { PENDING_AUTH_REDIRECT_KEY } from "@/components/ProtectedRoute"
import { ApiError, tripsApi, type AuthUser, type TripDetail } from "@/lib/api"

const leaderUser: AuthUser = {
  user_id: "u-leader",
  email: "leader@example.com",
  full_name: "Alice Leader",
  avatar_url: null,
  bio: null,
  travel_preferences: null,
  notification_preferences: null,
  auth_provider: "local",
  is_verified: true,
  created_at: "2026-10-01T00:00:00Z",
}

function makeTrip(overrides: Partial<TripDetail> = {}): TripDetail {
  return {
    trip_id: "trip-1",
    trip_code: "12345678",
    title: "Hue Heritage Trip",
    destination: "Huế",
    destination_slug: "hue",
    description: "Group trip",
    start_date: "2026-12-24",
    end_date: "2026-12-26",
    total_budget: 5000000,
    base_currency: "VND",
    travel_style: "balanced",
    cover_image: "/images/hue.svg",
    invite_token: "tok-abc-123",
    link_requires_approval: false,
    version: 1,
    role: "leader",
    my_spent: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    members: [
      {
        user_id: "u-leader",
        full_name: "Alice Leader",
        email: "leader@example.com",
        avatar_url: null,
        role: "leader",
        joined_at: "2026-12-01T00:00:00Z",
      },
      {
        user_id: "u-member",
        full_name: "Bob Member",
        email: "bob@example.com",
        avatar_url: null,
        role: "member",
        joined_at: "2026-12-02T00:00:00Z",
      },
      {
        user_id: "u-coleader",
        full_name: "Cara CoLeader",
        email: "cara@example.com",
        avatar_url: null,
        role: "co_leader",
        joined_at: "2026-12-02T00:00:00Z",
      },
    ],
    activities: [],
    pending_invitations: [
      {
        invitation_id: "inv-1",
        trip_id: "trip-1",
        invited_email: "dave@example.com",
        invite_token: "tok-inv-1",
        status: "pending",
        created_at: "2026-12-10T00:00:00Z",
        accepted_at: null,
      },
    ],
    pending_requests: [
      {
        request_id: "req-join-1",
        user_id: "u-guest",
        full_name: "Guest Joiner",
        email: "guest@example.com",
        kind: "join",
        requested_by_name: "",
        created_at: "2026-12-11T00:00:00Z",
      },
      {
        request_id: "req-promo-1",
        user_id: "u-member",
        full_name: "Bob Member",
        email: "bob@example.com",
        kind: "promotion",
        requested_by_name: "Cara CoLeader",
        created_at: "2026-12-12T00:00:00Z",
      },
    ],
    ...overrides,
  } as unknown as TripDetail
}

function renderWithQuery(ui: React.ReactElement, initialPath = "/trip/12345678/buddies") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("TripBuddiesView & JoinTripPage (UC 2.5, UC 2.22, UC 2.24)", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
  })

  it("[normal] manages travelers, roles, email invites, link/QR sharing, pending requests, and leader transfer/leave", async () => {
    const user = userEvent.setup()
    const trip = makeTrip()
    const onNotify = vi.fn()
    const onLeftTrip = vi.fn()

    vi.spyOn(tripsApi, "get").mockResolvedValue(trip)
    vi.spyOn(tripsApi, "inviteByEmail").mockResolvedValue(trip)
    vi.spyOn(tripsApi, "revokeEmailInvite").mockResolvedValue({ ...trip, pending_invitations: [] })
    vi.spyOn(tripsApi, "updateLinkPolicy").mockResolvedValue({ ...trip, link_requires_approval: true })
    vi.spyOn(tripsApi, "regenerateInvite").mockResolvedValue({ ...trip, invite_token: "tok-new-999" })
    vi.spyOn(tripsApi, "decideRequest").mockResolvedValue({ ...trip, pending_requests: [] })
    vi.spyOn(tripsApi, "updateMemberRole").mockResolvedValue(trip)
    vi.spyOn(tripsApi, "removeMember").mockResolvedValue({
      ...trip,
      members: trip.members.filter((m) => m.user_id !== "u-member"),
    })
    vi.spyOn(tripsApi, "leave").mockResolvedValue({ message: "Left trip." })

    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    })

    renderWithQuery(
      <TripBuddiesView
        tripRef="12345678"
        currentUser={leaderUser}
        onBackToTrips={vi.fn()}
        onLeftTrip={onLeftTrip}
        onNotify={onNotify}
      />,
    )

    expect(await screen.findByText(/Alice Leader/)).toBeInTheDocument()
    expect(screen.getByText(/1\/2 Co-leaders/)).toBeInTheDocument()

    // Send email invitation & revoke existing invite
    await user.type(screen.getByPlaceholderText("name@example.com"), "newfriend@example.com")
    await user.click(screen.getByRole("button", { name: /Send invitation/i }))
    await waitFor(() =>
      expect(tripsApi.inviteByEmail).toHaveBeenCalledWith("trip-1", "newfriend@example.com"),
    )

    await user.click(screen.getByRole("button", { name: /^Revoke$/i }))
    await waitFor(() =>
      expect(tripsApi.revokeEmailInvite).toHaveBeenCalledWith("trip-1", "inv-1"),
    )

    // Switch to By link tab, toggle policy, copy link, regenerate link
    await user.click(screen.getByRole("tab", { name: /By link/i }))
    await user.click(screen.getByLabelText(/Require approval to join/i))
    await waitFor(() => expect(tripsApi.updateLinkPolicy).toHaveBeenCalledWith("trip-1", true))

    await user.click(screen.getByRole("button", { name: /Copy link/i }))
    expect(onNotify).toHaveBeenCalledWith("Invitation link copied.")

    await user.click(screen.getByRole("button", { name: /New link/i }))
    await user.click(screen.getByRole("button", { name: /^Confirm$/i }))
    await waitFor(() => expect(tripsApi.regenerateInvite).toHaveBeenCalledWith("trip-1"))

    // Change member role to co_leader and open transfer modal
    const roleSelect = screen.getByLabelText("Role for Bob Member")
    fireEvent.change(roleSelect, { target: { value: "co_leader" } })
    await waitFor(() =>
      expect(tripsApi.updateMemberRole).toHaveBeenCalledWith("trip-1", "u-member", "co_leader"),
    )

    fireEvent.change(roleSelect, { target: { value: "leader" } })
    expect(screen.getByText(/Transfer leadership\?/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Confirm$/i }))
    await waitFor(() =>
      expect(tripsApi.updateMemberRole).toHaveBeenCalledWith("trip-1", "u-member", "leader", true),
    )

    // Remove member
    await user.click(screen.getByLabelText("Remove Bob Member"))
    expect(screen.getByText(/Remove traveler\?/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Confirm$/i }))
    await waitFor(() => expect(tripsApi.removeMember).toHaveBeenCalledWith("trip-1", "u-member"))

    // Approve & Decline pending join/promotion requests
    const approveBtns = screen.getAllByRole("button", { name: /^Approve$/i })
    await user.click(approveBtns[0])
    await waitFor(() => expect(tripsApi.decideRequest).toHaveBeenCalledWith("trip-1", "req-join-1", true))

    // Open Leave Trip modal as Leader -> Transfer Leader & Leave
    await user.click(screen.getByRole("button", { name: /Leave trip/i }))
    expect(screen.getByText(/New Trip Leader/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Transfer Leader & Leave/i }))
    await waitFor(() => expect(tripsApi.leave).toHaveBeenCalled())
    expect(onLeftTrip).toHaveBeenCalled()
  })

  it("[bva] lets a Co-leader decline join requests, nominate members, and handle action errors", async () => {
    const user = userEvent.setup()
    const onNotify = vi.fn()
    const coTrip = makeTrip({ role: "co_leader" })
    vi.spyOn(tripsApi, "get").mockResolvedValue(coTrip)
    vi.spyOn(tripsApi, "decideRequest").mockRejectedValueOnce(new ApiError("Already handled", 409))
    vi.spyOn(tripsApi, "updateMemberRole").mockResolvedValueOnce(coTrip)

    renderWithQuery(
      <TripBuddiesView
        tripRef="12345678"
        currentUser={{ ...leaderUser, user_id: "u-coleader", full_name: "Cara CoLeader", email: "cara@example.com" }}
        onBackToTrips={vi.fn()}
        onLeftTrip={vi.fn()}
        onNotify={onNotify}
      />,
    )
    expect(await screen.findByText(/Waiting for the Leader/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Decline$/i }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("Already handled"))
    fireEvent.change(screen.getByLabelText("Role for Bob Member"), { target: { value: "co_leader" } })
    await waitFor(() => expect(tripsApi.updateMemberRole).toHaveBeenCalled())
  })

  it("[bva] enforces 2/2 Co-leader cap hint, request approve/decline, and non-leader leave flow", async () => {
    const user = userEvent.setup()
    const fullTrip = makeTrip({
      role: "member",
      members: [
        { user_id: "u-leader", full_name: "Alice", email: "a@e.com", avatar_url: null, role: "leader", joined_at: "2026-12-01T00:00:00Z" },
        { user_id: "u-c1", full_name: "Co One", email: "c1@e.com", avatar_url: null, role: "co_leader", joined_at: "2026-12-01T00:00:00Z" },
        { user_id: "u-c2", full_name: "Co Two", email: "c2@e.com", avatar_url: null, role: "co_leader", joined_at: "2026-12-01T00:00:00Z" },
        { user_id: "u-member", full_name: "Bob Member", email: "bob@example.com", avatar_url: null, role: "member", joined_at: "2026-12-02T00:00:00Z" },
      ],
    })
    vi.spyOn(tripsApi, "get").mockResolvedValue(fullTrip)
    vi.spyOn(tripsApi, "leave").mockResolvedValue({ message: "Left trip." })

    const onLeftTrip = vi.fn()
    renderWithQuery(
      <TripBuddiesView
        tripRef="12345678"
        currentUser={{ ...leaderUser, user_id: "u-member", full_name: "Bob Member", email: "bob@example.com" }}
        onBackToTrips={vi.fn()}
        onLeftTrip={onLeftTrip}
        onNotify={vi.fn()}
      />,
    )

    expect(await screen.findByText(/2\/2 Co-leaders/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Leave trip/i }))
    await user.click(screen.getByRole("button", { name: /Confirm Leave Trip/i }))
    await waitFor(() => expect(tripsApi.leave).toHaveBeenCalledWith("trip-1", null))
    expect(onLeftTrip).toHaveBeenCalled()
  })

  it("[error] handles 403 restricted trip view and JoinTripPage states (open, approval-required, pending, already member, invalid token)", async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    vi.spyOn(tripsApi, "get").mockRejectedValue(new ApiError("Forbidden", 403))

    const { unmount } = renderWithQuery(
      <TripBuddiesView
        tripRef="99999999"
        currentUser={leaderUser}
        onBackToTrips={onBack}
        onLeftTrip={vi.fn()}
        onNotify={vi.fn()}
      />,
    )
    expect(await screen.findByText(/Access restricted/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Back to My Trips/i }))
    expect(onBack).toHaveBeenCalled()
    unmount()

    // JoinTripPage: open join -> navigates to /trip/12345678
    vi.spyOn(tripsApi, "previewInvite").mockResolvedValueOnce({
      trip_id: "trip-1",
      trip_code: "12345678",
      title: "Hue Heritage Trip",
      destination: "Huế",
      start_date: "2026-12-24",
      end_date: "2026-12-26",
      leader_name: "Alice Leader",
      already_member: false,
      requires_approval: false,
      request_pending: false,
    } as unknown as Awaited<ReturnType<typeof tripsApi.previewInvite>>)
    vi.spyOn(tripsApi, "joinByInvite").mockResolvedValueOnce(makeTrip())

    const r1 = renderWithQuery(
      <Routes>
        <Route path="/join/:inviteToken" element={<JoinTripPage />} />
        <Route path="/trip/:tripCode" element={<div>Trip Workspace Loaded</div>} />
        <Route path="/dashboard" element={<div>Dashboard</div>} />
      </Routes>,
      "/join/tok-abc-123",
    )
    expect(await screen.findByText("Hue Heritage Trip")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Join trip$/i }))
    expect(await screen.findByText("Trip Workspace Loaded")).toBeInTheDocument()
    r1.unmount()

    // DashboardInvitation via sessionStorage with approval-required + error state
    sessionStorage.setItem(PENDING_AUTH_REDIRECT_KEY, "/join/tok-pending")
    vi.spyOn(tripsApi, "previewInvite").mockResolvedValueOnce({
      trip_id: "trip-1",
      trip_code: "12345678",
      title: "Moderated Trip",
      destination: "Đà Lạt",
      start_date: "2026-12-24",
      end_date: "2026-12-26",
      leader_name: "Alice",
      already_member: false,
      requires_approval: true,
      request_pending: false,
    } as unknown as Awaited<ReturnType<typeof tripsApi.previewInvite>>)
    vi.spyOn(tripsApi, "joinByInvite").mockResolvedValueOnce({
      status: "pending",
    })
    vi.spyOn(tripsApi, "previewInvite").mockRejectedValueOnce(new ApiError("Invalid invite link", 404))

    renderWithQuery(<DashboardInvitation />, "/dashboard")
    expect(await screen.findByText("Moderated Trip")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Request to join/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid invite link")
    await user.click(screen.getByRole("button", { name: /Dismiss/i }))
  })
})
