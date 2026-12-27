import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CloudRain,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Save,
  Send,
  ShieldAlert,
  Unplug,
  Wallet,
  Webhook,
  X,
} from "lucide-react"

import { DiscordSetupGuideModal } from "@/components/notifications/DiscordSetupGuideModal"
import { ModalDialog } from "@/components/schedule/ModalDialog"
import {
  getCategoryMeta,
  formatRelativeTime,
} from "@/components/notifications/NotificationBell"
import {
  ApiError,
  notificationsApi,
  canManageTrip,
  tripsApi,
  type NotificationFeedResponse,
  type NotificationItem,
  type TripNotificationSettings,
  type TripNotificationSettingsUpdatePayload,
  type WeatherCheckMode,
} from "@/lib/api"
import "./notifications.css"

const PAGE_SIZE = 30

const CATEGORY_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "members_trip", label: "Trip & Members" },
  { value: "schedule", label: "Schedule" },
  { value: "expenses", label: "Expenses" },
  { value: "weather", label: "Weather" },
]

const PRESET_TIMEZONES = [
  "Asia/Ho_Chi_Minh",
  "Asia/Bangkok",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Asia/Taipei",
  "Europe/London",
  "Europe/Paris",
  "Europe/Lisbon",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
]

const DISCORD_TOGGLE_ITEMS: Array<{
  key:
    | "notify_members_trip"
    | "notify_schedule"
    | "notify_expenses"
    | "notify_weather"
  label: string
  description: string
}> = [
  {
    key: "notify_members_trip",
    label: "Trip & Members",
    description: "Joins, leaves, removals, trip updates, and deletion notices.",
  },
  {
    key: "notify_schedule",
    label: "Schedule",
    description: "Activity changes and AI itinerary import summaries.",
  },
  {
    key: "notify_expenses",
    label: "Expenses",
    description: "Shared expense updates, settlements, and balance summaries.",
  },
  {
    key: "notify_weather",
    label: "Weather",
    description: "Daily evening briefings and day-of severe weather alerts.",
  },
]

function mergeUniqueNotifications(
  head: NotificationItem[],
  tail: NotificationItem[],
): NotificationItem[] {
  const seen = new Set<string>()
  const result: NotificationItem[] = []
  for (const item of [...head, ...tail]) {
    if (seen.has(item.notification_id)) continue
    seen.add(item.notification_id)
    result.push(item)
  }
  return result
}

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`
}

function formatExactTimestamp(iso: string): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return iso
  return new Date(parsed).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function formatEventType(eventType: string): string {
  return eventType
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ")
}

interface TripNotificationsViewProps {
  tripRef: string
  onBackToTrips: () => void
  onNotify: (message: string) => void
}

export function TripNotificationsView({
  tripRef,
  onBackToTrips,
  onNotify,
}: TripNotificationsViewProps) {
  const queryClient = useQueryClient()

  const [categoryFilter, setCategoryFilter] = useState("")
  const [olderItems, setOlderItems] = useState<NotificationItem[]>([])
  const [totalOverride, setTotalOverride] = useState<number | null>(null)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState("")

  // Notification preferences and the Leader-only webhook field
  const [webhookInput, setWebhookInput] = useState("")
  const [initialWebhookUrl, setInitialWebhookUrl] = useState("")
  const [inviteUrlInput, setInviteUrlInput] = useState("")
  const [initialInviteUrl, setInitialInviteUrl] = useState("")
  const [showWebhookUrl, setShowWebhookUrl] = useState(false)
  const [isGuideOpen, setIsGuideOpen] = useState(false)
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false)
  const [markingId, setMarkingId] = useState<string | null>(null)
  const [notifyMembersTrip, setNotifyMembersTrip] = useState(true)
  const [notifySchedule, setNotifySchedule] = useState(true)
  const [notifyExpenses, setNotifyExpenses] = useState(true)
  const [notifyWeather, setNotifyWeather] = useState(true)
  const [weatherBriefingHour, setWeatherBriefingHour] = useState(20)
  const [timezone, setTimezone] = useState("Asia/Ho_Chi_Minh")
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null)

  const {
    data: trip,
    isLoading: isLoadingTrip,
    error: tripError,
    refetch: refetchTrip,
  } = useQuery({
    queryKey: ["trip", tripRef],
    queryFn: () => tripsApi.get(tripRef),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
    enabled: Boolean(tripRef),
  })

  const tripId = trip?.trip_id || ""
  const isLeader = trip?.role === "leader"
  const canEdit = canManageTrip(trip?.role)

  const {
    data: settings,
    isLoading: isLoadingSettings,
    error: settingsError,
    refetch: refetchSettings,
  } = useQuery({
    queryKey: ["trip-notification-settings", tripId, trip?.role],
    queryFn: () => notificationsApi.getTripSettings(tripId),
    gcTime: 0,
    enabled: Boolean(tripId) && !tripError,
  })

  // Do not carry a revealed webhook or a draft across roles or workspaces.
  useEffect(() => {
    setShowWebhookUrl(false)
    setWebhookInput("")
    setInitialWebhookUrl("")
    setInviteUrlInput("")
    setInitialInviteUrl("")
    setDuplicateWarning(null)
  }, [tripId, trip?.role])

  const syncFormFromSettings = (s: TripNotificationSettings) => {
    const serverWebhook = isLeader ? s.discord_webhook_url || "" : ""
    const serverInvite = s.discord_invite_url || ""
    setWebhookInput(serverWebhook)
    setInitialWebhookUrl(serverWebhook)
    setInviteUrlInput(serverInvite)
    setInitialInviteUrl(serverInvite)
    setNotifyMembersTrip(Boolean(s.notify_members_trip))
    setNotifySchedule(Boolean(s.notify_schedule))
    setNotifyExpenses(Boolean(s.notify_expenses))
    setNotifyWeather(Boolean(s.notify_weather))
    setWeatherBriefingHour(Number(s.weather_briefing_hour ?? 20))
    setTimezone(s.timezone || "Asia/Ho_Chi_Minh")
  }

  useEffect(() => {
    if (!settings) return
    syncFormFromSettings(settings)
  }, [settings])

  // Reset pagination whenever trip or category filter changes
  useEffect(() => {
    setOlderItems([])
    setTotalOverride(null)
    setLoadMoreError("")
    setIsLoadingMore(false)
  }, [tripId, categoryFilter])

  const {
    data: firstPage,
    isLoading: isLoadingFeed,
    error: feedError,
    refetch: refetchFeed,
  } = useQuery({
    queryKey: ["trip-notifications", tripId, categoryFilter],
    queryFn: () =>
      notificationsApi.getTripFeed(tripId, {
        category: categoryFilter || undefined,
        limit: PAGE_SIZE,
        offset: 0,
      }),
    enabled: Boolean(tripId) && !tripError,
  })

  const displayedItems = useMemo(
    () => mergeUniqueNotifications(firstPage?.items || [], olderItems),
    [firstPage?.items, olderItems],
  )

  const totalCount =
    totalOverride !== null
      ? Math.max(totalOverride, firstPage?.total ?? 0)
      : (firstPage?.total ?? 0)
  const hasMore = displayedItems.length < totalCount

  const timezoneOptions = useMemo(() => {
    const options = new Set(PRESET_TIMEZONES)
    if (timezone) options.add(timezone)
    if (settings?.timezone) options.add(settings.timezone)
    return Array.from(options)
  }, [timezone, settings?.timezone])

  const refreshNotificationQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["notifications", "global"] })
    queryClient.invalidateQueries({ queryKey: ["trip-notifications", tripId] })
    queryClient.invalidateQueries({
      queryKey: ["trip-notification-settings", tripId, trip?.role],
    })
  }

  const updateSettingsMutation = useMutation({
    mutationFn: (payload: TripNotificationSettingsUpdatePayload) =>
      notificationsApi.updateTripSettings(tripId, payload),
    onSuccess: (updated, sentPayload) => {
      const { warning, ...cleanSettings } = updated
      queryClient.setQueryData(
        ["trip-notification-settings", tripId, trip?.role],
        cleanSettings,
      )
      syncFormFromSettings(cleanSettings)
      setDuplicateWarning(warning || null)
      setShowDisconnectConfirm(false)
      if (
        "discord_webhook_url" in sentPayload &&
        (sentPayload.discord_webhook_url === null ||
          sentPayload.discord_webhook_url === "")
      ) {
        onNotify("Discord webhook disconnected.")
      } else {
        onNotify("Notification settings saved.")
      }
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError
          ? err.message
          : "Could not save notification settings.",
      )
    },
  })

  const testDiscordMutation = useMutation({
    mutationFn: () => notificationsApi.testDiscord(tripId),
    onSuccess: (res) => {
      onNotify(res.message || "Test Discord notification sent.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError
          ? err.message
          : "Could not send test Discord notification.",
      )
    },
  })

  const balanceSummaryMutation = useMutation({
    mutationFn: () => notificationsApi.sendBalanceSummary(tripId),
    onSuccess: (res) => {
      refreshNotificationQueries()
      onNotify(res.message || "Balance summary sent.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError
          ? err.message
          : "Could not send balance summary.",
      )
    },
  })

  const weatherCheckMutation = useMutation({
    mutationFn: (mode: WeatherCheckMode) =>
      notificationsApi.checkWeather(tripId, mode),
    onSuccess: (res) => {
      refreshNotificationQueries()
      onNotify(res.message || `Weather check completed (${res.location_label}).`)
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError
          ? err.message
          : "Could not run weather check.",
      )
    },
  })

  const markReadMutation = useMutation({
    mutationFn: (notificationId: string) => {
      setMarkingId(notificationId)
      return notificationsApi.markRead(notificationId)
    },
    onSuccess: (updated) => {
      // Update first-page cache across current filter immediately
      queryClient.setQueryData<NotificationFeedResponse>(
        ["trip-notifications", tripId, categoryFilter],
        (prev) => {
          if (!prev) return prev
          const wasUnread = prev.items.some(
            (i) => i.notification_id === updated.notification_id && !i.is_read,
          )
          return {
            ...prev,
            unread_count: wasUnread
              ? Math.max(0, prev.unread_count - 1)
              : prev.unread_count,
            items: prev.items.map((item) =>
              item.notification_id === updated.notification_id
                ? { ...item, is_read: true }
                : item,
            ),
          }
        },
      )
      // Also update appended older items
      setOlderItems((prev) =>
        prev.map((item) =>
          item.notification_id === updated.notification_id
            ? { ...item, is_read: true }
            : item,
        ),
      )
      queryClient.invalidateQueries({ queryKey: ["notifications", "global"] })
      queryClient.invalidateQueries({ queryKey: ["trip-notifications", tripId] })
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError
          ? err.message
          : "Could not mark notification as read.",
      )
    },
    onSettled: () => {
      setMarkingId(null)
    },
  })

  const handleSaveSettings = () => {
    const payload: TripNotificationSettingsUpdatePayload = {
      notify_members_trip: notifyMembersTrip,
      notify_schedule: notifySchedule,
      notify_expenses: notifyExpenses,
      notify_weather: notifyWeather,
      weather_briefing_hour: weatherBriefingHour,
      timezone,
    }
    // Only include discord_webhook_url if the user actually modified the input
    const trimmedInput = webhookInput.trim()
    if (isLeader && trimmedInput !== initialWebhookUrl.trim()) {
      payload.discord_webhook_url = trimmedInput === "" ? null : trimmedInput
    }
    // Only include discord_invite_url if the Leader actually modified the input
    const trimmedInvite = inviteUrlInput.trim()
    if (isLeader && trimmedInvite !== initialInviteUrl.trim()) {
      payload.discord_invite_url = trimmedInvite === "" ? null : trimmedInvite
    }
    updateSettingsMutation.mutate(payload)
  }

  const handleDisconnectDiscord = () => {
    updateSettingsMutation.mutate({ discord_webhook_url: null })
  }

  const handleLoadMore = async () => {
    if (!tripId || isLoadingMore || !hasMore) return
    setIsLoadingMore(true)
    setLoadMoreError("")
    const activeTripId = tripId
    const activeCategory = categoryFilter
    try {
      const nextPage = await notificationsApi.getTripFeed(activeTripId, {
        category: activeCategory || undefined,
        limit: PAGE_SIZE,
        offset: displayedItems.length,
      })
      // Ignore stale responses if the user switched trip/filter mid-request
      if (activeTripId !== tripId || activeCategory !== categoryFilter) return
      setOlderItems((prev) => mergeUniqueNotifications(prev, nextPage.items))
      setTotalOverride(nextPage.total)
    } catch (err) {
      setLoadMoreError(
        err instanceof ApiError
          ? err.message
          : "Could not load older notifications.",
      )
    } finally {
      setIsLoadingMore(false)
    }
  }

  const toggleValues = {
    notify_members_trip: notifyMembersTrip,
    notify_schedule: notifySchedule,
    notify_expenses: notifyExpenses,
    notify_weather: notifyWeather,
  }

  const setToggleValue = (
    key: keyof typeof toggleValues,
    value: boolean,
  ) => {
    if (key === "notify_members_trip") setNotifyMembersTrip(value)
    if (key === "notify_schedule") setNotifySchedule(value)
    if (key === "notify_expenses") setNotifyExpenses(value)
    if (key === "notify_weather") setNotifyWeather(value)
  }

  if (isLoadingTrip || isLoadingSettings) {
    return (
      <div
        className="surface trip-loading-card planner-state-card"
        role="status"
        aria-live="polite"
      >
        <div className="auth-loading-spinner" aria-hidden="true" />
        <p className="muted">Loading notification settings and history…</p>
      </div>
    )
  }

  const activeError = tripError || settingsError
  if (activeError || !trip || !settings) {
    const isForbidden =
      activeError instanceof ApiError && activeError.status === 403
    return (
      <div className="surface planner-state-card" role="alert">
        <h2 className="planner-error-title">
          <ShieldAlert size={20} aria-hidden="true" />
          {isForbidden
            ? "Access restricted — Invitation required"
            : "Unable to load notifications"}
        </h2>
        <p className="muted planner-error-desc">
          {activeError instanceof ApiError
            ? activeError.message
            : "This trip's notifications could not be loaded."}
        </p>
        <div className="button-row planner-error-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={onBackToTrips}
          >
            ← Back to My Trips
          </button>
          {!isForbidden && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                void refetchTrip()
                void refetchSettings()
              }}
            >
              Retry
            </button>
          )}
        </div>
      </div>
    )
  }

  const webhookChanged = webhookInput.trim() !== initialWebhookUrl.trim()
  const inviteChanged = inviteUrlInput.trim() !== initialInviteUrl.trim()
  const anyWeatherPending = weatherCheckMutation.isPending
  const activeWeatherMode = weatherCheckMutation.variables

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">IN-APP ALERTS · DISCORD · WEATHER</div>
          <h1>Notifications &amp; alerts.</h1>
          <p>
            {trip.title} ·{" "}
            {canEdit
              ? "Manage alerts, weather briefings, and manual checks."
              : "Review trip alerts and current notification status."}
          </p>
        </div>
        <div className="heading-actions">
          <span
            className={`pill ${settings.discord_connected ? "pill-green" : "pill-neutral"}`}
          >
            <span className="status-dot" />
            Discord {settings.discord_connected ? "connected" : "not connected"}
          </span>
        </div>
      </div>

      <div className="notif-layout">
        {/* Panel 1: Settings (Leader editable vs Member read-only) */}
        <section className="surface">
          {canEdit ? (
            <div className="notif-panel-stack">
              {isLeader && <div className="notif-section-block">
                <div className="notif-section-head">
                  <h3>
                    <Webhook size={15} /> Discord Integration
                  </h3>
                  <div className="notif-section-head-actions">
                    <button
                      type="button"
                      className="notif-guide-btn"
                      onClick={() => setIsGuideOpen(true)}
                    >
                      <BookOpen size={13} />
                      Setup Guide
                    </button>
                    <span className="pill pill-blue">Leader only</span>
                  </div>
                </div>
                <p className="muted">
                  Send real-time color-coded embeds to your group’s Discord
                  channel. Leave blank if you only want in-app alerts.
                </p>

                <label style={{ marginTop: "12px" }}>
                  Webhook URL
                  <div className="notif-webhook-row">
                    <input
                      type={showWebhookUrl ? "text" : "password"}
                      value={webhookInput}
                      onChange={(e) => setWebhookInput(e.target.value)}
                      placeholder="https://discord.com/api/webhooks/..."
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className="notif-webhook-eye"
                      aria-label={
                        showWebhookUrl
                          ? "Hide webhook URL"
                          : "Show webhook URL"
                      }
                      onClick={() => setShowWebhookUrl((prev) => !prev)}
                    >
                      {showWebhookUrl ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>

                {duplicateWarning && (
                  <div className="safeguard warning" role="alert">
                    <AlertTriangle size={18} />
                    <div style={{ flex: 1 }}>
                      <strong>Duplicate webhook detected</strong>
                      <p>{duplicateWarning}</p>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Dismiss warning"
                      onClick={() => setDuplicateWarning(null)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                <div className="notif-action-grid">
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={
                      !settings.discord_connected ||
                      testDiscordMutation.isPending
                    }
                    onClick={() => testDiscordMutation.mutate()}
                  >
                    <Send size={14} />
                    {testDiscordMutation.isPending
                      ? "Sending…"
                      : "Test Discord"}
                  </button>
                  {settings.discord_connected && (
                    <button
                      type="button"
                      className="btn btn-danger-outline"
                      disabled={updateSettingsMutation.isPending}
                      onClick={() => setShowDisconnectConfirm(true)}
                    >
                      <Unplug size={14} aria-hidden="true" />
                      Disconnect
                    </button>
                  )}
                </div>
                <div className="notif-invite-field">
                  <label>
                    Discord Server Invite Link (Optional)
                    <input
                      type="url"
                      value={inviteUrlInput}
                      onChange={(e) => setInviteUrlInput(e.target.value)}
                      placeholder="https://discord.gg/your-invite"
                      autoComplete="off"
                    />
                  </label>
                  <div className="notif-invite-meta-row">
                    <small className="muted">
                      Visible to all trip members so they can join your Discord
                      server. Clear and save to remove.
                    </small>
                    {settings.discord_invite_url && (
                      <a
                        href={settings.discord_invite_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="notif-invite-open-link"
                      >
                        Open Invite
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                </div>
              </div>}

              {!isLeader && settings.discord_invite_url && (
                <div className="notif-section-block">
                  <div className="notif-member-invite-box" style={{ marginTop: 0 }}>
                    <div className="notif-member-invite-copy">
                      <strong>Trip Discord Server</strong>
                      <small className="muted">
                        Join the group’s server to follow live trip updates and
                        weather alerts.
                      </small>
                    </div>
                    <a
                      href={settings.discord_invite_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary notif-join-discord-btn"
                    >
                      Join Discord Server
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </div>
              )}

              <div className="notif-section-block">
                <div className="notif-section-head">
                  <h3>
                    <Bell size={15} /> Discord Event Categories
                  </h3>
                </div>
                <div className="notif-switch-list">
                  {DISCORD_TOGGLE_ITEMS.map((item) => {
                    const enabled = toggleValues[item.key]
                    return (
                      <div className="notif-switch-row" key={item.key}>
                        <div>
                          <strong>{item.label}</strong>
                          <small>{item.description}</small>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`Toggle ${item.label} Discord notifications`}
                          className={`toggle ${enabled ? "on" : ""}`}
                          onClick={() => setToggleValue(item.key, !enabled)}
                        >
                          <span />
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="notif-section-block">
                <div className="notif-section-head">
                  <h3>
                    <CloudRain size={15} /> Weather Briefings &amp; Schedule
                  </h3>
                </div>

                <div className="form-two" style={{ marginBottom: "10px" }}>
                  <label>
                    Evening Briefing Hour
                    <select
                      value={weatherBriefingHour}
                      onChange={(e) =>
                        setWeatherBriefingHour(Number(e.target.value))
                      }
                    >
                      {Array.from({ length: 24 }, (_, hour) => (
                        <option key={hour} value={hour}>
                          {formatHour(hour)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Trip Timezone
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                    >
                      {timezoneOptions.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {settings.weather_location_label && (
                  <p className="muted">
                    Forecast location:{" "}
                    <strong>{settings.weather_location_label}</strong>
                  </p>
                )}

                <div style={{ marginTop: "14px" }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: "100%" }}
                    disabled={updateSettingsMutation.isPending}
                    onClick={handleSaveSettings}
                  >
                    <Save size={14} />
                    {updateSettingsMutation.isPending
                      ? "Saving…"
                      : isLeader && (webhookChanged || inviteChanged)
                        ? "Save Settings & Discord"
                        : "Save Settings"}
                  </button>
                </div>
              </div>

              <div className="notif-section-block">
                <div className="notif-section-head">
                  <h3>Manual Actions</h3>
                </div>
                <p className="muted">
                  Run a live check or broadcast the latest balances right away.
                </p>
                <div className="notif-action-grid">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={anyWeatherPending}
                    onClick={() => weatherCheckMutation.mutate("briefing")}
                  >
                    <CloudRain size={14} />
                    {anyWeatherPending && activeWeatherMode === "briefing"
                      ? "Checking…"
                      : "Check Weather Now (Briefing)"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-warning"
                    disabled={anyWeatherPending}
                    onClick={() => weatherCheckMutation.mutate("alert")}
                  >
                    <AlertTriangle size={14} />
                    {anyWeatherPending && activeWeatherMode === "alert"
                      ? "Checking…"
                      : "Check Weather Alerts"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={balanceSummaryMutation.isPending}
                    onClick={() => balanceSummaryMutation.mutate()}
                  >
                    <Wallet size={14} />
                    {balanceSummaryMutation.isPending
                      ? "Sending…"
                      : "Send Balance Summary"}
                  </button>
                </div>

                <div className="notif-attribution">
                  <CloudRain size={13} aria-hidden="true" />
                  <span>
                    Weather data by{" "}
                    <a
                      href="https://open-meteo.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open-Meteo.com
                    </a>
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <div className="notif-section-head">
                <h3>
                  <Lock size={15} /> Notification Status
                </h3>
                <span className="pill pill-neutral">Read-only</span>
              </div>
              <p className="muted">
                The Leader manages the Discord webhook. The Leader and Co-leaders
                can choose notification categories and set the weather schedule.
              </p>

              <div className="notif-member-kv">
                <div className="notif-member-kv-row">
                  <span>Discord channel</span>
                  <strong>
                    {settings.discord_connected ? "Connected" : "Not connected"}
                  </strong>
                </div>
                <div className="notif-member-kv-row">
                  <span>Daily weather briefing</span>
                  <strong>
                    {formatHour(settings.weather_briefing_hour)} (
                    {settings.timezone})
                  </strong>
                </div>
                {settings.weather_location_label && (
                  <div className="notif-member-kv-row">
                    <span>Forecast location</span>
                    <strong>{settings.weather_location_label}</strong>
                  </div>
                )}
              </div>

              <div className="notif-member-invite-box">
                {settings.discord_invite_url ? (
                  <>
                    <div className="notif-member-invite-copy">
                      <strong>Trip Discord Server</strong>
                      <small className="muted">
                        Join the group’s server to follow live trip updates and
                        weather alerts.
                      </small>
                    </div>
                    <a
                      href={settings.discord_invite_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary notif-join-discord-btn"
                    >
                      Join Discord Server
                      <ExternalLink size={14} />
                    </a>
                  </>
                ) : (
                  <p className="notif-member-invite-hint">
                    The Trip Leader hasn’t shared a Discord server invite link
                    yet.
                  </p>
                )}
              </div>

              <div style={{ marginTop: "14px" }}>
                <small className="muted">Enabled Discord categories</small>
                <div className="notif-chip-wrap">
                  {DISCORD_TOGGLE_ITEMS.filter(
                    (item) => settings[item.key],
                  ).map((item) => {
                    const catKey = item.key.replace("notify_", "")
                    const meta = getCategoryMeta(catKey)
                    return (
                      <span className={`pill ${meta.pillClass}`} key={item.key}>
                        {item.label}
                      </span>
                    )
                  })}
                  {DISCORD_TOGGLE_ITEMS.every((item) => !settings[item.key]) && (
                    <span className="muted">None enabled</span>
                  )}
                </div>
              </div>

              <div className="notif-attribution">
                <CloudRain size={13} />
                <span>
                  Weather data by{" "}
                  <a
                    href="https://open-meteo.com/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open-Meteo.com
                  </a>
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Panel 2: Trip Notification History */}
        <section className="surface">
          <div className="section-title" style={{ flexWrap: "wrap" }}>
            <div>
              <h2>Notification History</h2>
              <p className="muted">
                {totalCount} {totalCount === 1 ? "event" : "events"}
                {firstPage?.unread_count
                  ? ` · ${firstPage.unread_count} unread`
                  : ""}
              </p>
            </div>
          </div>

          <div
            className="filter-tabs notif-filter-tabs"
            role="group"
            aria-label="Filter notifications by category"
          >
            {CATEGORY_FILTERS.map((filter) => (
              <button
                key={filter.value || "all"}
                type="button"
                aria-pressed={categoryFilter === filter.value}
                className={categoryFilter === filter.value ? "selected" : ""}
                onClick={() => setCategoryFilter(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {isLoadingFeed ? (
            <div
              className="notif-feed-loading"
              role="status"
              aria-live="polite"
            >
              <div className="notif-spinner" aria-hidden="true" />
              <p className="muted">Loading trip notifications…</p>
            </div>
          ) : feedError ? (
            <div className="safeguard warning notif-feed-error" role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <div className="notif-feed-error-body">
                <strong>Unable to load notification history</strong>
                <p>
                  {feedError instanceof ApiError
                    ? feedError.message
                    : "Please refresh and try again."}
                </p>
                <button
                  type="button"
                  className="btn btn-outline notif-retry-btn"
                  onClick={() => void refetchFeed()}
                >
                  Retry
                </button>
              </div>
            </div>
          ) : displayedItems.length === 0 ? (
            <div className="empty-state notif-empty-state">
              <Bell size={26} aria-hidden="true" />
              <h3>No notifications in this view</h3>
              <p>
                {categoryFilter
                  ? "Try switching back to All categories to see other trip activity."
                  : "Updates about members, schedule, expenses, and weather will appear here."}
              </p>
              {categoryFilter && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setCategoryFilter("")}
                >
                  Show all categories
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="notif-feed-list">
                {displayedItems.map((item) => {
                  const meta = getCategoryMeta(item.category)
                  const isItemMarking = markingId === item.notification_id
                  const canMarkRead = !item.is_read && !markReadMutation.isPending
                  return (
                    <article
                      key={item.notification_id}
                      className={`notif-feed-card ${!item.is_read ? "unread clickable" : ""}`}
                      onClick={() => {
                        if (canMarkRead) {
                          markReadMutation.mutate(item.notification_id)
                        }
                      }}
                    >
                      <span
                        className={`notif-unread-dot ${!item.is_read ? "active" : ""}`}
                        aria-hidden="true"
                      />
                      <div className="notif-feed-body">
                        <div className="notif-feed-title-row">
                          <span className={`pill ${meta.pillClass}`}>
                            {meta.label}
                          </span>
                          <span className="pill pill-neutral">
                            {formatEventType(item.event_type)}
                          </span>
                          {!item.is_read && (
                            <span className="pill pill-coral">Unread</span>
                          )}
                        </div>
                        <h3>{item.title}</h3>
                        <p>{item.message}</p>
                        <div className="notif-feed-footer">
                          <span title={formatExactTimestamp(item.created_at)}>
                            {formatRelativeTime(item.created_at)} ·{" "}
                            {formatExactTimestamp(item.created_at)}
                          </span>
                          {!item.is_read && (
                            <button
                              type="button"
                              className="text-button"
                              disabled={markReadMutation.isPending}
                              onClick={(e) => {
                                e.stopPropagation()
                                markReadMutation.mutate(item.notification_id)
                              }}
                            >
                              {isItemMarking ? "Marking…" : "Mark read"}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>

              {loadMoreError && (
                <p className="field-error" role="alert">
                  {loadMoreError}
                </p>
              )}

              {hasMore && (
                <div className="notif-load-more">
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={isLoadingMore}
                    onClick={handleLoadMore}
                  >
                    {isLoadingMore
                      ? "Loading…"
                      : `Load more (${totalCount - displayedItems.length} remaining)`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {showDisconnectConfirm && (
        <ModalDialog
          eyebrow="DISCORD INTEGRATION"
          title="Disconnect Discord webhook?"
          titleId="disconnect-discord-title"
          maxWidth="460px"
          onClose={() => setShowDisconnectConfirm(false)}
        >
          <div className="simple-form">
            <div className="safeguard warning crew-modal-safeguard">
              <AlertTriangle size={18} aria-hidden="true" />
              <div>
                <strong>Discord channel alerts will stop</strong>
                <p>
                  TripFellow will stop sending embeds to your Discord channel.
                  In-app notifications will continue normally, and you can
                  reconnect a webhook at any time.
                </p>
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={updateSettingsMutation.isPending}
                onClick={() => setShowDisconnectConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={updateSettingsMutation.isPending}
                onClick={handleDisconnectDiscord}
              >
                {updateSettingsMutation.isPending
                  ? "Disconnecting…"
                  : "Disconnect"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}

      <DiscordSetupGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
      />
    </>
  )
}
