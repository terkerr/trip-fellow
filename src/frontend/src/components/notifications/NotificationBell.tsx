import { useNavigate } from "react-router-dom"
import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Bell, CheckCheck } from "lucide-react"

import {
  notificationsApi,
  type NotificationItem,
  type TripSummary,
  type MyPendingInvitation,
} from "@/lib/api"
import "./notifications.css"

export const NOTIFICATION_CATEGORY_META: Record<
  string,
  { label: string; pillClass: string }
> = {
  members_trip: { label: "Trip & Members", pillClass: "pill-blue" },
  schedule: { label: "Schedule", pillClass: "pill-indigo" },
  expenses: { label: "Expenses", pillClass: "pill-green" },
  weather: { label: "Weather", pillClass: "pill-amber" },
}

export function getCategoryMeta(category: string) {
  return (
    NOTIFICATION_CATEGORY_META[category] || {
      label: category.replace(/_/g, " "),
      pillClass: "pill-neutral",
    }
  )
}

export function formatRelativeTime(iso: string): string {
  const timestamp = Date.parse(iso)
  if (!Number.isFinite(timestamp)) return ""
  const diffSeconds = Math.floor((Date.now() - timestamp) / 1000)
  if (diffSeconds < 45) return "Just now"
  if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)}m ago`
  if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)}h ago`
  if (diffSeconds < 7 * 86400) return `${Math.floor(diffSeconds / 86400)}d ago`
  return new Date(timestamp).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })
}

interface NotificationBellProps {
  invitations: MyPendingInvitation[]
  responding: boolean
  onAccept: (token: string) => void
  onDecline: (id: string) => void
  trips: TripSummary[]
  onNavigateToTripNotifications: (tripCode: string) => void
  onNotify: (message: string) => void
}

export function NotificationBell({
  invitations, responding, onAccept, onDecline,
  trips,
  onNavigateToTripNotifications,
  onNotify,
}: NotificationBellProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const {
    data: feed,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["notifications", "global"],
    queryFn: () =>
      notificationsApi.getGlobalFeed({
        unread_only: false,
        limit: 20,
        offset: 0,
      }),
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
  })

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [open])

  const markReadMutation = useMutation({
    mutationFn: (notificationId: string) =>
      notificationsApi.markRead(notificationId),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["notifications", "global"] })
      if (updated.trip_id) {
        queryClient.invalidateQueries({
          queryKey: ["trip-notifications", updated.trip_id],
        })
      }
    },
  })

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["notifications", "global"] })
      queryClient.invalidateQueries({ queryKey: ["trip-notifications"] })
      if (res.updated_count > 0) {
        onNotify(
          `Marked ${res.updated_count} ${res.updated_count === 1 ? "notification" : "notifications"} as read.`,
        )
      }
    },
    onError: (err) => {
      onNotify(
        err instanceof Error
          ? err.message
          : "Could not mark notifications as read.",
      )
    },
  })

  const unreadCount = (feed?.unread_count ?? 0) + invitations.length
  const items = feed?.items ?? []
  const badgeLabel = unreadCount > 99 ? "99+" : String(unreadCount)

  const handleItemClick = (item: NotificationItem) => {
    if (!item.is_read) {
      markReadMutation.mutate(item.notification_id)
    }
    if (["JOIN_REQUEST", "JOIN_APPROVED", "JOIN_DECLINED", "CO_LEADER_NOMINATION", "NOMINATION_RESULT"].includes(item.event_type)) {
      setOpen(false)
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      queryClient.invalidateQueries({ queryKey: ["trip"] })
      const code = item.metadata_json?.trip_code
      navigate(item.event_type === "JOIN_DECLINED" || !item.trip_id || typeof code !== "string"
        ? "/dashboard" : "/trip/" + code + "/buddies")
      return
    }
    const matchedTrip = item.trip_id
      ? trips.find((t) => t.trip_id === item.trip_id)
      : null

    if (matchedTrip) {
      setOpen(false)
      onNavigateToTripNotifications(matchedTrip.trip_code || matchedTrip.trip_id)
      return
    }

    setOpen(false)
    if (!item.trip_id || item.event_type === "TRIP_DELETED") {
      onNotify("That trip is no longer available.")
    } else {
      onNavigateToTripNotifications(item.trip_id)
    }
  }

  return (
    <div className="notif-bell-wrap" ref={containerRef}>
      <button
        type="button"
        className="notif-bell-trigger"
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
      >
        <Bell size={17} />
        {unreadCount > 0 && (
          <span className="notif-bell-badge">{badgeLabel}</span>
        )}
      </button>

      {open && (
        <>
          <button
            type="button"
            className="menu-scrim"
            aria-label="Close notifications"
            onClick={() => setOpen(false)}
          />
          <div className="notif-dropdown" role="menu" aria-label="Notifications">
            <div className="notif-dropdown-header">
              <div className="notif-dropdown-title">
                <strong>Notifications</strong>
                {unreadCount > 0 && (
                  <span className="pill pill-coral">{unreadCount} unread</span>
                )}
              </div>
              <button
                type="button"
                className="text-button"
                disabled={!feed?.unread_count || markAllReadMutation.isPending}
                onClick={() => markAllReadMutation.mutate()}
              >
                <CheckCheck size={14} />
                Mark all read
              </button>
            </div>

            <div className="notif-dropdown-list">
              {invitations.map(inv => (
                <div key={inv.invitation_id} style={{ padding: 16, borderBottom: "1px solid var(--border)" }}>
                  <strong>{inv.title}</strong>
                  <p className="muted">{inv.inviter_name} invited you to {inv.destination}.</p>
                  <div className="heading-actions" style={{marginTop: 10}}>
                    <button className="btn btn-outline" type="button" disabled={responding}
                      onClick={() => onDecline(inv.invitation_id)}>Decline</button>
                    <button className="btn btn-primary" type="button" disabled={responding}
                      onClick={() => { setOpen(false); onAccept(inv.invite_token) }}>Accept</button>
                  </div>
                </div>
              ))}
              {isLoading ? (
                <div className="notif-dropdown-empty">
                  <p className="muted">Loading notifications…</p>
                </div>
              ) : isError ? (
                <div className="notif-dropdown-empty">
                  <strong>Unable to load notifications</strong>
                  <p className="muted">Please try again in a moment.</p>
                </div>
              ) : items.length === 0 && invitations.length > 0 ? null : items.length === 0 ? (
                <div className="notif-dropdown-empty">
                  <Bell size={22} />
                  <strong>You are all caught up</strong>
                  <p className="muted">
                    Trip updates, expenses, and weather alerts will show up
                    here.
                  </p>
                </div>
              ) : (
                items.map((item) => {
                  const meta = getCategoryMeta(item.category)
                  const tripExists = Boolean(
                    item.trip_id &&
                      item.event_type !== "TRIP_DELETED" &&
                      trips.some((t) => t.trip_id === item.trip_id),
                  )
                  return (
                    <button
                      key={item.notification_id}
                      type="button"
                      role="menuitem"
                      className={`notif-dropdown-item ${!item.is_read ? "unread" : ""}`}
                      onClick={() => handleItemClick(item)}
                    >
                      <span
                        className={`notif-unread-dot ${!item.is_read ? "active" : ""}`}
                        aria-hidden="true"
                      />
                      <div className="notif-item-body">
                        <div className="notif-item-meta">
                          <span className={`pill ${meta.pillClass}`}>
                            {meta.label}
                          </span>
                          <span className="notif-item-time">
                            {formatRelativeTime(item.created_at)}
                          </span>
                        </div>
                        <span className="notif-item-title">{item.title}</span>
                        <p className="notif-item-msg">{item.message}</p>
                        {!tripExists &&
                          (!item.trip_id ||
                            item.event_type === "TRIP_DELETED") && (
                            <span className="notif-deleted-hint">
                              Trip no longer exists
                            </span>
                          )}
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
