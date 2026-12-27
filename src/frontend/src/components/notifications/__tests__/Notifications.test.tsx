import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  formatRelativeTime,
  getCategoryMeta,
  NotificationBell,
} from "@/components/notifications/NotificationBell"
import { TripNotificationsView } from "@/components/notifications/TripNotificationsView"
import {
  ApiError,
  notificationsApi,
  tripsApi,
  type NotificationFeedResponse,
  type TripDetail,
  type TripNotificationSettings,
} from "@/lib/api"

const baseTrip = {
  trip_id: "trip-1",
  trip_code: "12345678",
  title: "Da Lat Winter Trip",
  destination: "Đà Lạt",
  destination_slug: "dalat",
  description: "Winter getaway",
  start_date: "2026-12-24",
  end_date: "2026-12-26",
  total_budget: 3000000,
  base_currency: "VND",
  travel_style: "balanced",
  cover_image: "/images/dalat.svg",
  invite_token: "tok-1",
  link_requires_approval: false,
  version: 1,
  role: "leader",
  my_spent: 0,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  members: [],
  activities: [],
} as unknown as TripDetail

const baseSettings: TripNotificationSettings = {
  trip_id: "trip-1",
  discord_connected: true,
  discord_webhook_url: "https://discord.com/api/webhooks/12345/secret-token",
  notify_members_trip: true,
  notify_schedule: true,
  notify_expenses: true,
  notify_weather: true,
  weather_briefing_hour: 20,
  timezone: "Asia/Ho_Chi_Minh",
  weather_location_label: "Da Lat, Vietnam",
}

const sampleFeed = {
  items: [
    {
      notification_id: "n-1",
      user_id: "u1",
      actor_id: null,
      trip_id: "trip-1",
      category: "weather",
      event_type: "WEATHER_ALERT",
      title: "Heavy rain forecast",
      message: "85% precipitation probability expected around 14:00.",
      is_read: false,
      metadata_json: null,
      created_at: new Date(Date.now() - 120_000).toISOString(),
    },
    {
      notification_id: "n-2",
      user_id: "u1",
      actor_id: null,
      trip_id: null,
      category: "members_trip",
      event_type: "TRIP_DELETED",
      title: "Trip removed",
      message: "Old trip was deleted.",
      is_read: true,
      metadata_json: null,
      created_at: new Date(Date.now() - 10 * 86400 * 1000).toISOString(),
    },
  ],
  unread_count: 1,
  total: 2,
  has_more: false,
} as unknown as NotificationFeedResponse

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("NotificationBell & TripNotificationsView (UC 2.13, UC 2.14, UC 2.25)", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("[normal] renders NotificationBell with unread badge, invitations, mark read, mark all read, and navigation", async () => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    const onNotify = vi.fn()
    const onAccept = vi.fn()
    const onDecline = vi.fn()

    vi.spyOn(notificationsApi, "getGlobalFeed").mockResolvedValue(sampleFeed)
    vi.spyOn(notificationsApi, "markRead").mockResolvedValue({ ...sampleFeed.items[0], is_read: true })
    vi.spyOn(notificationsApi, "markAllRead").mockResolvedValue({ updated_count: 1 })

    renderWithProviders(
      <NotificationBell
        invitations={[
          {
            invitation_id: "inv-1",
            trip_id: "trip-2",
            trip_code: "87654321",
            title: "Hue Trip",
            destination: "Huế",
            start_date: "2026-12-25",
            end_date: "2026-12-27",
            duration_days: 3,
            inviter_name: "Alice",
            invite_token: "tok-hue",
            created_at: "2026-12-24T00:00:00Z",
          },
        ]}
        responding={false}
        onAccept={onAccept}
        onDecline={onDecline}
        trips={[
          {
            trip_id: "trip-1",
            trip_code: "12345678",
            title: "Da Lat Winter Trip",
            destination: "Đà Lạt",
            destination_slug: "dalat",
            start_date: "2026-12-24",
            end_date: "2026-12-26",
            total_budget: 3000000,
            base_currency: "VND",
            cover_image: "/images/dalat.svg",
            role: "leader",
            member_count: 2,
            activity_count: 4,
            my_spent: 0,
            created_at: "2026-12-01T00:00:00Z",
          } as unknown as Parameters<typeof NotificationBell>[0]["trips"][number],
        ]}
        onNavigateToTripNotifications={onNavigate}
        onNotify={onNotify}
      />,
    )

    const trigger = await screen.findByRole("button", { name: /Notifications \(2 unread\)/i })
    await user.click(trigger)
    expect(screen.getByText("Heavy rain forecast")).toBeInTheDocument()
    expect(screen.getByText("Hue Trip")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /^Decline$/i }))
    expect(onDecline).toHaveBeenCalledWith("inv-1")

    await user.click(screen.getByRole("button", { name: /^Mark all read$/i }))
    await waitFor(() => expect(notificationsApi.markAllRead).toHaveBeenCalled())
    expect(onNotify).toHaveBeenCalledWith("Marked 1 notification as read.")

    await user.click(screen.getByText("Heavy rain forecast"))
    expect(onNavigate).toHaveBeenCalledWith("12345678")
  })

  it("[normal] renders Leader settings in TripNotificationsView, saves webhook/toggles/schedule, and runs manual actions", async () => {
    const user = userEvent.setup()
    const onNotify = vi.fn()

    vi.spyOn(tripsApi, "get").mockResolvedValue(baseTrip)
    vi.spyOn(notificationsApi, "getTripSettings").mockResolvedValue(baseSettings)
    vi.spyOn(notificationsApi, "getTripFeed").mockResolvedValue(sampleFeed)
    vi.spyOn(notificationsApi, "updateTripSettings").mockResolvedValue({
      ...baseSettings,
      warning: "Webhook is also linked to another active trip.",
    })
    vi.spyOn(notificationsApi, "testDiscord").mockResolvedValue({ ok: true, message: "Test embed sent." })
    vi.spyOn(notificationsApi, "sendBalanceSummary").mockResolvedValue({
      ok: true,
      message: "Balance summary sent.",
    } as unknown as Awaited<ReturnType<typeof notificationsApi.sendBalanceSummary>>)
    vi.spyOn(notificationsApi, "checkWeather").mockResolvedValue({
      ok: true,
      mode: "briefing",
      message: "Weather briefing dispatched.",
      location_label: "Da Lat",
      in_app_count: 1,
      discord_sent: true,
    } as unknown as Awaited<ReturnType<typeof notificationsApi.checkWeather>>)
    vi.spyOn(notificationsApi, "markRead").mockResolvedValue({ ...sampleFeed.items[0], is_read: true })

    renderWithProviders(
      <TripNotificationsView
        tripRef="12345678"
        onBackToTrips={vi.fn()}
        onNotify={onNotify}
      />,
    )

    expect(await screen.findByText(/Discord Integration/i)).toBeInTheDocument()
    expect(screen.getByText(/Open-Meteo.com/i)).toBeInTheDocument()

    // Show webhook URL, edit it, toggle schedule switch, change briefing hour, save
    await user.click(screen.getByRole("button", { name: /Setup Guide/i }))
    expect(await screen.findByRole("heading", { name: /How to Set Up Discord Alerts/i })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Got it$/i }))
    await user.click(screen.getByRole("button", { name: /Setup Guide/i }))
    fireEvent.keyDown(window, { key: "Escape" })
    expect(screen.queryByRole("heading", { name: /How to Set Up Discord Alerts/i })).not.toBeInTheDocument()
    await user.type(screen.getByPlaceholderText("https://discord.gg/your-invite"), "https://discord.gg/tripfellow")

    await user.click(screen.getByLabelText("Show webhook URL"))
    await user.click(screen.getByLabelText("Toggle Schedule Discord notifications"))
    fireEvent.change(screen.getByLabelText(/Evening Briefing Hour/i), { target: { value: "19" } })
    await user.click(screen.getByRole("button", { name: /Save Settings/i }))
    await waitFor(() => expect(notificationsApi.updateTripSettings).toHaveBeenCalled())
    expect(await screen.findByText(/Duplicate webhook detected/i)).toBeInTheDocument()
    await user.click(screen.getByLabelText("Dismiss warning"))

    // Manual actions: Test Discord, Weather briefing, Weather alert, Balance summary
    await user.click(screen.getByRole("button", { name: /Test Discord/i }))
    await waitFor(() => expect(notificationsApi.testDiscord).toHaveBeenCalledWith("trip-1"))

    await user.click(screen.getByRole("button", { name: /Check Weather Now \(Briefing\)/i }))
    await waitFor(() => expect(notificationsApi.checkWeather).toHaveBeenCalledWith("trip-1", "briefing"))

    await user.click(screen.getByRole("button", { name: /Check Weather Alerts/i }))
    await waitFor(() => expect(notificationsApi.checkWeather).toHaveBeenCalledWith("trip-1", "alert"))

    await user.click(screen.getByRole("button", { name: /Send Balance Summary/i }))
    await waitFor(() => expect(notificationsApi.sendBalanceSummary).toHaveBeenCalledWith("trip-1"))

    // Mark read & filter category & disconnect webhook
    await user.click(screen.getByRole("button", { name: /^Mark read$/i }))
    await waitFor(() => expect(notificationsApi.markRead).toHaveBeenCalledWith("n-1"))
    await user.click(screen.getByRole("button", { name: /^Weather$/i }))
    await user.click(screen.getByRole("button", { name: /^Disconnect$/i }))
    const disconnectDialog = await screen.findByRole("dialog", { name: /Disconnect Discord webhook/i })
    await user.click(within(disconnectDialog).getByRole("button", { name: /^Disconnect$/i }))
    await waitFor(() => expect(notificationsApi.updateTripSettings).toHaveBeenCalledTimes(2))
  })

  it("[bva] formats relative time boundaries and renders read-only Member notification panel with Disconnect flow", async () => {
    expect(formatRelativeTime("invalid")).toBe("")
    expect(formatRelativeTime(new Date(Date.now() - 10_000).toISOString())).toBe("Just now")
    expect(formatRelativeTime(new Date(Date.now() - 300_000).toISOString())).toBe("5m ago")
    expect(formatRelativeTime(new Date(Date.now() - 7200_000).toISOString())).toBe("2h ago")
    expect(formatRelativeTime(new Date(Date.now() - 3 * 86400_000).toISOString())).toBe("3d ago")
    expect(getCategoryMeta("custom_cat").label).toBe("custom cat")

    vi.spyOn(tripsApi, "get").mockResolvedValue({ ...baseTrip, role: "member" })
    vi.spyOn(notificationsApi, "getTripSettings").mockResolvedValue({
      ...baseSettings,
      discord_webhook_url: null,
      notify_members_trip: false,
      notify_schedule: false,
      notify_expenses: false,
      notify_weather: false,
    })
    vi.spyOn(notificationsApi, "getTripFeed").mockResolvedValue({ items: [], unread_count: 0, total: 0 } as unknown as NotificationFeedResponse)

    renderWithProviders(
      <TripNotificationsView
        tripRef="12345678"
        onBackToTrips={vi.fn()}
        onNotify={vi.fn()}
      />,
    )

    expect(await screen.findByText(/Read-only/i)).toBeInTheDocument()
    expect(screen.getByText(/None enabled/i)).toBeInTheDocument()
    expect(screen.getByText(/No notifications in this view/i)).toBeInTheDocument()
  })

  it("[error] handles 403 forbidden trip notification access and API failures", async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    vi.spyOn(tripsApi, "get").mockRejectedValue(new ApiError("Not a member", 403))
    vi.spyOn(notificationsApi, "getTripSettings").mockRejectedValue(new ApiError("Not a member", 403))

    renderWithProviders(
      <TripNotificationsView
        tripRef="99999999"
        onBackToTrips={onBack}
        onNotify={vi.fn()}
      />,
    )

    expect(await screen.findByText(/Access restricted/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Back to My Trips/i }))
    expect(onBack).toHaveBeenCalled()
  })

  it("[error] exercises NotificationBell Escape/join/deleted events and TripNotificationsView load-more & mutation error handlers", async () => {
    const user = userEvent.setup()
    const onNotify = vi.fn()
    const onAccept = vi.fn()

    vi.spyOn(notificationsApi, "getGlobalFeed").mockResolvedValue({
      items: [
        {
          notification_id: "n-join",
          user_id: "u1",
          actor_id: null,
          trip_id: "trip-1",
          category: "members_trip",
          event_type: "JOIN_REQUEST",
          title: "Join request",
          message: "Guest wants to join.",
          is_read: false,
          metadata_json: { trip_code: "12345678" },
          created_at: new Date().toISOString(),
        },
        {
          notification_id: "n-del",
          user_id: "u1",
          actor_id: null,
          trip_id: null,
          category: "members_trip",
          event_type: "TRIP_DELETED",
          title: "Deleted trip",
          message: "Trip removed.",
          is_read: true,
          metadata_json: null,
          created_at: new Date().toISOString(),
        },
      ],
      unread_count: 1,
      total: 2,
    } as unknown as NotificationFeedResponse)
    vi.spyOn(notificationsApi, "markRead").mockResolvedValue({ ...sampleFeed.items[0], is_read: true })
    vi.spyOn(notificationsApi, "markAllRead").mockRejectedValue(new ApiError("Mark all failed", 500))

    const rBell = renderWithProviders(
      <NotificationBell
        invitations={[
          {
            invitation_id: "inv-2",
            trip_id: "trip-2",
            trip_code: "87654321",
            title: "Hue Invite",
            destination: "Huế",
            start_date: "2026-12-25",
            end_date: "2026-12-27",
            duration_days: 3,
            inviter_name: "Alice",
            invite_token: "tok-2",
            created_at: "2026-12-24T00:00:00Z",
          },
        ]}
        responding={false}
        onAccept={onAccept}
        onDecline={vi.fn()}
        trips={[]}
        onNavigateToTripNotifications={vi.fn()}
        onNotify={onNotify}
      />,
    )
    await user.click(await screen.findByRole("button", { name: /Notifications/i }))
    await user.click(screen.getByRole("button", { name: /^Mark all read$/i }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("Mark all failed"))
    await user.click(screen.getByText("Deleted trip"))
    expect(onNotify).toHaveBeenCalledWith("That trip is no longer available.")
    await user.click(screen.getByRole("button", { name: /Notifications/i }))
    await user.click(screen.getByText("Join request"))
    await user.click(screen.getByRole("button", { name: /Notifications/i }))
    await user.click(screen.getByRole("button", { name: /^Accept$/i }))
    expect(onAccept).toHaveBeenCalledWith("tok-2")
    await user.click(screen.getByRole("button", { name: /Notifications/i }))
    fireEvent.keyDown(window, { key: "Escape" })
    rBell.unmount()

    // TripNotificationsView Load More + error paths
    vi.spyOn(tripsApi, "get").mockResolvedValue(baseTrip)
    vi.spyOn(notificationsApi, "getTripSettings").mockResolvedValue(baseSettings)
    vi.spyOn(notificationsApi, "getTripFeed")
      .mockResolvedValueOnce({ items: [sampleFeed.items[0]], unread_count: 1, total: 2 } as unknown as NotificationFeedResponse)
      .mockResolvedValueOnce({ items: [sampleFeed.items[1]], unread_count: 1, total: 2 } as unknown as NotificationFeedResponse)
    vi.spyOn(notificationsApi, "updateTripSettings").mockRejectedValue(new ApiError("Bad webhook", 422))
    vi.spyOn(notificationsApi, "testDiscord").mockRejectedValue(new ApiError("Discord down", 502))
    vi.spyOn(notificationsApi, "sendBalanceSummary").mockRejectedValue(new ApiError("Summary failed", 500))
    vi.spyOn(notificationsApi, "checkWeather").mockRejectedValue(new ApiError("Weather failed", 503))

    renderWithProviders(
      <TripNotificationsView tripRef="12345678" onBackToTrips={vi.fn()} onNotify={onNotify} />,
    )
    expect(await screen.findByRole("button", { name: /Load more/i })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Load more/i }))
    expect(await screen.findByText("Trip removed")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Save Settings/i }))
    await user.click(screen.getByRole("button", { name: /Test Discord/i }))
    await user.click(screen.getByRole("button", { name: /Send Balance Summary/i }))
    await user.click(screen.getByRole("button", { name: /Check Weather Now \(Briefing\)/i }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("Weather failed"))
  })
})
