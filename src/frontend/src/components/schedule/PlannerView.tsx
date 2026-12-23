import { useEffect, useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Clock,
  CloudRain,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  Route,
  Sparkles,
  Star,
  Trash2,
  WifiOff,
  X,
} from "lucide-react"

import {
  activitiesApi,
  ApiError,
  plannerExtensionsApi,
  tripsApi,
  type ActivityCreatePayload,
  type ActivityItem,
  type ActivityUpdatePayload,
  type DestinationSummary,
  type TripDetail,
  type TripImportPayload,
} from "@/lib/api"
import { ActivityModal } from "@/components/schedule/ActivityModal"
import { AiItineraryModal } from "@/components/schedule/AiItineraryModal"
import { EditTripModal } from "@/components/schedule/EditTripModal"
import { ModalDialog } from "@/components/schedule/ModalDialog"
import {
  formatDateRange,
  formatDayHeader,
  formatMoney,
  getCategoryTagClass,
  normalizeImportedItinerary,
} from "@/lib/scheduleUtils"
import { useOfflineStore } from "@/stores/offlineStore"

interface PlannerViewProps {
  tripId: string
  destinations: DestinationSummary[]
  initialOpenAi?: boolean
  onAiModalHandled?: () => void
  onOpenSyncCenter?: () => void
  onBack: () => void
  onDeleted: () => void
  onNotify: (message: string) => void
}

function downloadJSON(filename: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  )
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function PlannerView({
  tripId,
  destinations,
  initialOpenAi = false,
  onAiModalHandled,
  onOpenSyncCenter,
  onBack,
  onDeleted,
  onNotify,
}: PlannerViewProps) {
  const queryClient = useQueryClient()
  const {
    isOffline,
    cacheTripDetail,
    getCachedTrip,
    enqueueOperation,
    queue,
  } = useOfflineStore()

  const [drawerOpen, setDrawerOpen] = useState(true)
  const [mapFull, setMapFull] = useState(false)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(
    null,
  )
  const [commentText, setCommentText] = useState("")

  const [activityModalDay, setActivityModalDay] = useState<number | null>(null)
  const [editingActivity, setEditingActivity] = useState<ActivityItem | null>(
    null,
  )
  const [showEditTrip, setShowEditTrip] = useState(false)
  const [showExportModal, setShowExportModal] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [showAiModal, setShowAiModal] = useState(false)
  const [focusedDay, setFocusedDay] = useState(0)
  const [pendingImport, setPendingImport] = useState<{
    fileName: string
    payload: TripImportPayload
  } | null>(null)
  const [importReplaceExisting, setImportReplaceExisting] = useState(false)
  const importInputRef = useRef<HTMLInputElement>(null)

  const cachedTrip = useMemo(
    () => getCachedTrip(tripId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tripId, queue, isOffline],
  )

  const {
    data: remoteTrip,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["trip", tripId],
    queryFn: () => tripsApi.get(tripId),
    enabled: !isOffline,
  })

  useEffect(() => {
    if (remoteTrip) {
      cacheTripDetail(remoteTrip)
    }
  }, [remoteTrip, cacheTripDetail])

  const trip = isOffline ? cachedTrip : remoteTrip || cachedTrip
  const usingOfflineView = isOffline || (!remoteTrip && Boolean(cachedTrip))

  useEffect(() => {
    if (initialOpenAi && trip && !usingOfflineView) {
      setShowAiModal(true)
      onAiModalHandled?.()
    }
  }, [initialOpenAi, trip, usingOfflineView, onAiModalHandled])

  useEffect(() => {
    if (!trip) return
    if (focusedDay >= trip.duration_days) {
      setFocusedDay(0)
    }
    if (
      !selectedActivityId ||
      !trip.activities.some((a) => a.activity_id === selectedActivityId)
    ) {
      setSelectedActivityId(trip.activities[0]?.activity_id || null)
    }
  }, [trip, selectedActivityId, focusedDay])

  const selectedActivity = useMemo(
    () =>
      trip?.activities.find((a) => a.activity_id === selectedActivityId) ||
      trip?.activities[0] ||
      null,
    [trip, selectedActivityId],
  )

  const { data: weatherData } = useQuery({
    queryKey: ["trip-weather", trip?.trip_id],
    queryFn: () => plannerExtensionsApi.getWeather(trip!.trip_id),
    enabled: Boolean(trip?.trip_id && !usingOfflineView),
  })

  const { data: comments = [] } = useQuery({
    queryKey: ["activity-comments", tripId, selectedActivity?.activity_id],
    queryFn: () =>
      activitiesApi.listComments(tripId, selectedActivity!.activity_id),
    enabled: Boolean(
      selectedActivity?.activity_id && drawerOpen && !usingOfflineView,
    ),
  })

  const refreshTrip = (updatedTrip?: TripDetail) => {
    if (updatedTrip) {
      queryClient.setQueryData(["trip", tripId], updatedTrip)
      cacheTripDetail(updatedTrip)
    } else {
      queryClient.invalidateQueries({ queryKey: ["trip", tripId] })
    }
    queryClient.invalidateQueries({ queryKey: ["trip-weather", trip?.trip_id] })
    queryClient.invalidateQueries({ queryKey: ["trips"] })
  }

  const dismissAlertMutation = useMutation({
    mutationFn: (alertId: string) =>
      plannerExtensionsApi.dismissWeatherAlert(trip!.trip_id, alertId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["trip-weather", trip?.trip_id],
      })
      onNotify("Weather alert dismissed.")
    },
  })

  const deleteActivityMutation = useMutation({
    mutationFn: (activityId: string) =>
      activitiesApi.delete(tripId, activityId),
    onSuccess: () => {
      refreshTrip()
      onNotify("Activity removed from itinerary.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not remove activity.",
      )
    },
  })

  const reorderMutation = useMutation({
    mutationFn: (
      items: Array<{
        activity_id: string
        day_index: number
        order_index: number
      }>,
    ) => activitiesApi.reorder(tripId, { items }),
    onSuccess: () => {
      refreshTrip()
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not reorder schedule.",
      )
    },
  })

  const commentMutation = useMutation({
    mutationFn: ({
      activityId,
      content,
    }: {
      activityId: string
      content: string
    }) => activitiesApi.addComment(tripId, activityId, content),
    onSuccess: () => {
      setCommentText("")
      queryClient.invalidateQueries({
        queryKey: ["activity-comments", tripId, selectedActivity?.activity_id],
      })
      queryClient.invalidateQueries({ queryKey: ["trip", tripId] })
    },
  })

  const importMutation = useMutation({
    mutationFn: (payload: TripImportPayload) =>
      tripsApi.importJson(tripId, payload),
    onSuccess: (updated) => {
      refreshTrip(updated)
      setPendingImport(null)
      setShowExportModal(false)
      onNotify("Itinerary imported and saved to PostgreSQL.")
    },
    onError: (err) => {
      onNotify(err instanceof ApiError ? err.message : "Import failed.")
    },
  })

  const deleteTripMutation = useMutation({
    mutationFn: () => tripsApi.delete(tripId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      onNotify("Trip deleted.")
      onDeleted()
    },
  })

  if (isLoading && !trip) {
    return (
      <div className="surface" style={{ marginTop: "12px" }}>
        <p className="muted">Loading trip itinerary…</p>
      </div>
    )
  }

  if (!trip) {
    return (
      <div className="surface" style={{ marginTop: "12px" }}>
        <h2>
          {isOffline
            ? "Trip not available offline yet"
            : "Unable to open itinerary"}
        </h2>
        <p className="muted">
          {isOffline
            ? "This trip has not been cached on this device yet. Reconnect to load and cache it for offline viewing."
            : error instanceof ApiError
              ? error.message
              : "This trip workspace could not be loaded."}
        </p>
        <button
          type="button"
          className="btn btn-outline"
          style={{ marginTop: "14px" }}
          onClick={onBack}
        >
          ← Back to My Trips
        </button>
      </div>
    )
  }

  const isLeader = trip.role === "leader"
  const pendingTripOps = queue.filter(
    (op) => op.tripId === trip.trip_id && op.status !== "synced",
  )

  const moveActivity = (
    activityId: string,
    targetDayIndex: number,
    targetPosition?: number,
  ) => {
    if (!isLeader || usingOfflineView) return
    const current = trip.activities
    const moving = current.find((a) => a.activity_id === activityId)
    if (!moving) return

    const byDay: Record<number, ActivityItem[]> = {}
    for (let d = 0; d < trip.duration_days; d++) byDay[d] = []
    for (const act of current) {
      if (act.activity_id === activityId) continue
      const safeDay = Math.min(Math.max(act.day_index, 0), trip.duration_days - 1)
      byDay[safeDay].push(act)
    }

    const destList = byDay[targetDayIndex] || []
    const insertAt =
      targetPosition === undefined
        ? destList.length
        : Math.min(Math.max(targetPosition, 0), destList.length)
    destList.splice(insertAt, 0, moving)
    byDay[targetDayIndex] = destList

    const payloadItems: Array<{
      activity_id: string
      day_index: number
      order_index: number
    }> = []

    for (let d = 0; d < trip.duration_days; d++) {
      byDay[d].forEach((act, idx) => {
        payloadItems.push({
          activity_id: act.activity_id,
          day_index: d,
          order_index: idx,
        })
      })
    }

    reorderMutation.mutate(payloadItems)
  }

  const shiftWithinDay = (activity: ActivityItem, delta: -1 | 1) => {
    const dayItems = trip.activities.filter(
      (a) => a.day_index === activity.day_index,
    )
    const idx = dayItems.findIndex((a) => a.activity_id === activity.activity_id)
    const targetIdx = idx + delta
    if (idx < 0 || targetIdx < 0 || targetIdx >= dayItems.length) return
    moveActivity(activity.activity_id, activity.day_index, targetIdx)
  }

  const focusedDayActivities = trip.activities.filter(
    (a) => a.day_index === focusedDay,
  )
  const focusedDayWeather = weatherData?.days.find(
    (d) => d.day_index === focusedDay,
  )
  const activeWeatherAlerts = (weatherData?.alerts || []).filter(
    (a) => !a.dismissed,
  )
  const alertedActivityIds = new Set(
    activeWeatherAlerts
      .map((a) => a.activity_id)
      .filter((id): id is string => Boolean(id)),
  )

  const handleDeleteActivity = (act: ActivityItem) => {
    if (usingOfflineView) {
      enqueueOperation({
        tripId: trip.trip_id,
        tripTitle: trip.title,
        kind: "delete_activity",
        label: `Delete "${act.title}"`,
        activityId: act.activity_id,
      })
      onNotify("Offline delete queued for Sync Center.")
      return
    }
    deleteActivityMutation.mutate(act.activity_id)
  }

  const routePreviewBox = (
    <div className={`route-map ${mapFull ? "full-map" : ""}`} data-testid="route-map-panel">
      <div className="map-river" />
      <div className="map-road road-one" />
      <div className="map-road road-two" />
      <div className="map-road road-three" />
      <div className="map-park">{trip.destination.toUpperCase()}</div>
      <svg className="map-path" viewBox="0 0 300 210">
        <path d="M55 155 Q95 95 150 105 T245 72" />
      </svg>
      {focusedDayActivities.slice(0, 6).map((stop, i) => {
        const coords = [
          [18, 72],
          [34, 52],
          [52, 46],
          [68, 36],
          [82, 48],
          [74, 68],
        ][i]
        return (
          <span
            key={stop.activity_id}
            className="waypoint"
            title={stop.title}
            style={{ left: `${coords[0]}%`, top: `${coords[1]}%` }}
          >
            {i + 1}
          </span>
        )
      })}
      <span className="map-metric" data-testid="route-day-metric">
        <Route size={13} /> Day {focusedDay + 1} · {focusedDayActivities.length}{" "}
        {focusedDayActivities.length === 1 ? "stop" : "stops"}
      </span>
      <span className="map-sample">
        Day {focusedDay + 1} preview
      </span>
    </div>
  )

  const handleExportJson = async () => {
    try {
      const data = usingOfflineView
        ? {
            version: 1,
            trip: {
              title: trip.title,
              destination: trip.destination,
              start_date: trip.start_date,
              end_date: trip.end_date,
              total_budget: trip.total_budget,
              base_currency: trip.base_currency,
            },
            activities: trip.activities,
          }
        : await tripsApi.exportJson(trip.trip_id)
      const slug = trip.destination_slug || "trip"
      downloadJSON(`trip-fellow-${slug}.json`, data)
      onNotify(
        trip.activities.length === 0
          ? "Notice: Exported JSON has 0 scheduled activities."
          : "Trip itinerary exported as JSON.",
      )
    } catch {
      onNotify("Unable to export trip JSON.")
    }
  }

  return (
    <>
      {usingOfflineView && (
        <div
          className="safeguard warning"
          role="status"
          data-testid="planner-offline-banner"
          style={{ marginBottom: "14px" }}
        >
          <WifiOff size={18} />
          <div style={{ flex: 1 }}>
            <strong>Offline Mode — Viewing Cached Itinerary</strong>
            <p>
              You are offline. Online-only features (AI Studio, live route
              refresh, weather refresh) are paused. Activity edits are queued
              locally ({pendingTripOps.length} pending) for Sync Center.
            </p>
          </div>
          {onOpenSyncCenter && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={onOpenSyncCenter}
            >
              Sync Center ({pendingTripOps.length})
            </button>
          )}
        </div>
      )}

      {!usingOfflineView && pendingTripOps.length > 0 && onOpenSyncCenter && (
        <div
          className="safeguard"
          role="status"
          data-testid="pending-sync-banner"
          style={{ marginBottom: "14px" }}
        >
          <div style={{ flex: 1 }}>
            <strong>
              {pendingTripOps.length} offline change(s) ready to sync
            </strong>
            <p>
              Open Sync Center to replay queued edits and resolve any version
              conflicts.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onOpenSyncCenter}
          >
            Open Sync Center
          </button>
        </div>
      )}

      <div className="planner-breadcrumb">
        <button type="button" onClick={onBack}>
          My Trips
        </button>
        <span>/</span>
        <strong>{trip.title}</strong>
        <span className="sync-pill">
          <span className={`pill ${usingOfflineView ? "pill-amber" : "pill-blue"}`}>
            <span className="status-dot" />{" "}
            {usingOfflineView ? "Cached offline" : "Saved in PostgreSQL"}
          </span>
        </span>
      </div>

      <div className="page-heading">
        <div>
          <div className="eyebrow">
            INTERACTIVE SCHEDULE PLANNER · {trip.destination.toUpperCase()}
          </div>
          <h1>{trip.title}</h1>
          <p>
            {formatDateRange(trip.start_date, trip.end_date)} ·{" "}
            {trip.duration_days} {trip.duration_days === 1 ? "day" : "days"} ·{" "}
            {trip.activity_count} activities · Budget{" "}
            {formatMoney(trip.estimated_activities_cost, trip.base_currency)} /{" "}
            {formatMoney(trip.total_budget, trip.base_currency)}
          </p>
        </div>

        <div className="heading-actions">
          {isLeader && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={usingOfflineView}
                title={
                  usingOfflineView
                    ? "AI Assistant requires an internet connection"
                    : "Generate itinerary with AI Assistant"
                }
                onClick={() => setShowAiModal(true)}
              >
                <Sparkles size={14} /> AI Assistant
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={usingOfflineView}
                onClick={() => setShowEditTrip(true)}
              >
                <Edit3 size={14} /> Edit Trip
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={usingOfflineView}
                onClick={() => setShowDeleteConfirm(true)}
              >
                <Trash2 size={14} /> Delete
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setShowExportModal(true)}
          >
            <Download size={14} /> Export / Import
          </button>
          {isLeader && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingActivity(null)
                setActivityModalDay(focusedDay)
              }}
            >
              <Plus size={15} /> New Activity
            </button>
          )}
        </div>
      </div>

      {!usingOfflineView && focusedDayWeather && (
        <div
          className={`safeguard ${focusedDayWeather.severity === "info" ? "" : "warning"}`}
          role="status"
          data-testid="weather-banner"
          style={{ marginBottom: "14px" }}
        >
          <CloudRain size={18} />
          <div style={{ flex: 1 }}>
            <strong>
              Day {focusedDay + 1} Forecast ({focusedDayWeather.forecast_date}):{" "}
              {focusedDayWeather.temperature_c}°C ·{" "}
              {focusedDayWeather.condition.toUpperCase()} ·{" "}
              {focusedDayWeather.precipitation_prob}% rain
            </strong>
            <p>
              {focusedDayWeather.summary}
              {weatherData?.notifications_muted
                ? " (Weather alert notifications muted in your Profile preferences.)"
                : ""}
            </p>
            {!weatherData?.notifications_muted &&
              activeWeatherAlerts.length > 0 && (
                <div style={{ marginTop: "8px", display: "grid", gap: "6px" }}>
                  {activeWeatherAlerts.map((alert) => (
                    <div
                      key={alert.alert_id}
                      data-testid="weather-alert-item"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "10px",
                        fontSize: "13px",
                      }}
                    >
                      <span>
                        <AlertTriangle
                          size={13}
                          style={{ verticalAlign: "middle", marginRight: "6px" }}
                        />
                        {alert.message}
                      </span>
                      <button
                        type="button"
                        className="text-button"
                        disabled={dismissAlertMutation.isPending}
                        onClick={() =>
                          dismissAlertMutation.mutate(alert.alert_id)
                        }
                      >
                        Dismiss Alert
                      </button>
                    </div>
                  ))}
                </div>
              )}
          </div>
        </div>
      )}

      <div className="planner-controls">
        <div>
          <div className="segments">
            <button
              type="button"
              className={!mapFull ? "selected" : ""}
              onClick={() => setMapFull(false)}
            >
              Day-by-Day Board
            </button>
            <button
              type="button"
              className={mapFull ? "selected" : ""}
              onClick={() => setMapFull(true)}
            >
              Route Metrics &amp; Map
            </button>
          </div>
          <span className="muted desktop-only">
            Drag cards across days or pick curated places from the database.
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          {onOpenSyncCenter && (
            <button
              type="button"
              className="text-button"
              onClick={onOpenSyncCenter}
            >
              Sync Center
              {pendingTripOps.length > 0 ? ` (${pendingTripOps.length})` : ""}
            </button>
          )}
          <button
            type="button"
            className="text-button"
            onClick={() => setDrawerOpen((prev) => !prev)}
          >
            <Route size={15} />
            {drawerOpen ? "Hide" : "Show"} details &amp; comments
          </button>
        </div>
      </div>

      <div className={`planner-layout ${drawerOpen ? "" : "drawer-hidden"}`}>
        <div
          className={`kanban ${trip.duration_days > 3 ? "kanban-scroll" : ""}`}
          style={
            trip.duration_days <= 3
              ? {
                  gridTemplateColumns: `repeat(${Math.max(trip.duration_days, 1)}, minmax(0, 1fr))`,
                }
              : undefined
          }
        >
          {Array.from({ length: trip.duration_days }, (_, d) => {
            const dayInfo = formatDayHeader(trip.start_date, d)
            const dayActivities = trip.activities.filter(
              (a) => a.day_index === d,
            )
            const dayCost = dayActivities.reduce(
              (sum, a) => sum + Number(a.estimated_cost || 0),
              0,
            )

            return (
              <section
                key={d}
                className={`kanban-column ${focusedDay === d ? "focused-day" : ""}`}
                onClick={() => setFocusedDay(d)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  if (draggedId) {
                    moveActivity(draggedId, d)
                    setDraggedId(null)
                  }
                }}
              >
                <div className="column-title">
                  <div>
                    <h2>
                      Day {d + 1} <span>· {dayInfo.shortDate}</span>
                    </h2>
                    <small>
                      {dayInfo.weekday} · {dayActivities.length}{" "}
                      {dayActivities.length === 1 ? "activity" : "activities"}
                    </small>
                  </div>
                  <span className="pill pill-neutral">
                    {formatMoney(dayCost, trip.base_currency)}
                  </span>
                </div>

                <div className="column-cards">
                  {dayActivities.map((act, idx) => {
                    const hasWeatherRisk =
                      !weatherData?.notifications_muted &&
                      alertedActivityIds.has(act.activity_id)
                    return (
                      <article
                        key={act.activity_id}
                        className={`activity-card ${
                          selectedActivity?.activity_id === act.activity_id
                            ? "selected-card"
                            : ""
                        }`}
                        draggable={isLeader && !usingOfflineView}
                        onDragStart={() => setDraggedId(act.activity_id)}
                        onDragEnd={() => setDraggedId(null)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          if (draggedId && draggedId !== act.activity_id) {
                            moveActivity(draggedId, d, idx)
                            setDraggedId(null)
                          }
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedActivityId(act.activity_id)
                          setFocusedDay(d)
                        }}
                      >
                        <div className="activity-card-top">
                          <span className="drag-handle" aria-hidden="true">
                            ⠿
                          </span>
                          <time>
                            {act.start_time}
                            {act.end_time ? ` – ${act.end_time}` : ""}
                          </time>
                          <span
                            className={`category-tag ${getCategoryTagClass(act.category)}`}
                          >
                            {act.category}
                          </span>
                          {isLeader && (
                            <button
                              type="button"
                              className="delete-activity"
                              aria-label={`Remove ${act.title}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                handleDeleteActivity(act)
                              }}
                            >
                              ×
                            </button>
                          )}
                        </div>

                        <h3>{act.title}</h3>

                        {hasWeatherRisk && (
                          <div style={{ margin: "4px 0" }}>
                            <span
                              className="pill pill-amber"
                              data-testid="outdoor-weather-risk-badge"
                            >
                              <CloudRain size={11} /> Outdoor Weather Risk
                            </span>
                          </div>
                        )}

                        <p>
                          <MapPin size={12} />
                          <span>
                            {act.location?.address ||
                              act.location_name ||
                              trip.destination}
                          </span>
                        </p>

                        {act.location?.rating != null && (
                          <div className="activity-place-meta">
                            <span className="rating-badge">
                              <Star size={10} fill="currentColor" />
                              {act.location.rating.toFixed(1)}
                            </span>
                            {act.location.opening_hours?.[0] && (
                              <small>{act.location.opening_hours[0]}</small>
                            )}
                          </div>
                        )}

                        <div className="activity-card-bottom">
                          <span>
                            {Number(act.estimated_cost) > 0
                              ? `Est. ${formatMoney(Number(act.estimated_cost), trip.base_currency)}`
                              : "Free / Flexible"}
                          </span>
                          <div className="activity-card-controls">
                            {isLeader && !usingOfflineView && (
                              <>
                                <button
                                  type="button"
                                  aria-label={`Move ${act.title} up`}
                                  disabled={idx === 0}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    shiftWithinDay(act, -1)
                                  }}
                                >
                                  <ArrowUp size={12} />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Move ${act.title} down`}
                                  disabled={idx === dayActivities.length - 1}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    shiftWithinDay(act, 1)
                                  }}
                                >
                                  <ArrowDown size={12} />
                                </button>
                              </>
                            )}
                            {isLeader && (
                              <button
                                type="button"
                                aria-label={`Edit ${act.title}`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setEditingActivity(act)
                                  setActivityModalDay(d)
                                }}
                              >
                                <Edit3 size={12} />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Comments on ${act.title}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                setSelectedActivityId(act.activity_id)
                                setDrawerOpen(true)
                              }}
                            >
                              <MessageSquare size={12} />
                              {act.comments_count}
                            </button>
                          </div>
                        </div>

                        {isLeader &&
                          !usingOfflineView &&
                          trip.duration_days > 1 && (
                            <select
                              aria-label={`Move ${act.title} to day`}
                              className="move-day"
                              value={act.day_index}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                moveActivity(
                                  act.activity_id,
                                  Number(e.target.value),
                                )
                              }
                            >
                              {Array.from(
                                { length: trip.duration_days },
                                (_, target) => (
                                  <option key={target} value={target}>
                                    Move to Day {target + 1}
                                  </option>
                                ),
                              )}
                            </select>
                          )}
                      </article>
                    )
                  })}

                  {isLeader && (
                    <button
                      type="button"
                      className="dropzone"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditingActivity(null)
                        setActivityModalDay(d)
                      }}
                    >
                      <Plus size={15} />
                      {usingOfflineView
                        ? `Queue offline activity for Day ${d + 1}`
                        : `Add place or activity to Day ${d + 1}`}
                    </button>
                  )}
                </div>

                <div className="column-footer">
                  <Clock size={13} />
                  {dayActivities.length > 0
                    ? `${dayActivities[0].start_time} start · ${dayActivities.length} planned`
                    : "Open day ready for activities"}
                </div>
              </section>
            )
          })}
        </div>

        {drawerOpen && (
          <aside className="route-drawer">
            <div className="drawer-heading">
              <h2>Route, Details &amp; Notes</h2>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close drawer"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={15} />
              </button>
            </div>

            {routePreviewBox}

            {selectedActivity ? (
              <div className="place-spotlight">
                <div className="section-title" style={{ marginBottom: "6px" }}>
                  <span className="eyebrow">
                    DAY {selectedActivity.day_index + 1} ·{" "}
                    {selectedActivity.start_time}
                  </span>
                  {isLeader && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setEditingActivity(selectedActivity)
                        setActivityModalDay(selectedActivity.day_index)
                      }}
                    >
                      Edit
                    </button>
                  )}
                </div>
                <h3>{selectedActivity.title}</h3>
                {selectedActivity.description && (
                  <p className="spotlight-desc">
                    {selectedActivity.description}
                  </p>
                )}

                {selectedActivity.location && (
                  <div className="spotlight-details">
                    {selectedActivity.location.rating !== null && (
                      <div>
                        <Star size={12} fill="currentColor" />
                        <span>
                          {selectedActivity.location.rating.toFixed(1)} (
                          {selectedActivity.location.review_count?.toLocaleString() ||
                            0}{" "}
                          reviews)
                        </span>
                      </div>
                    )}
                    <div>
                      <MapPin size={12} />
                      <span>{selectedActivity.location.address}</span>
                    </div>
                    {selectedActivity.location.opening_hours?.[0] && (
                      <div>
                        <Clock size={12} />
                        <span>{selectedActivity.location.opening_hours[0]}</span>
                      </div>
                    )}
                    {selectedActivity.location.phone_number && (
                      <div>
                        <Phone size={12} />
                        <span>{selectedActivity.location.phone_number}</span>
                      </div>
                    )}
                    <div className="spotlight-links">
                      {selectedActivity.location.google_maps_url && (
                        <a
                          href={selectedActivity.location.google_maps_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Google Maps <ExternalLink size={11} />
                        </a>
                      )}
                      {selectedActivity.location.website && (
                        <a
                          href={selectedActivity.location.website}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Globe size={11} /> Website
                        </a>
                      )}
                      {selectedActivity.location.menu_url && (
                        <a
                          href={selectedActivity.location.menu_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Menu <ExternalLink size={11} />
                        </a>
                      )}
                      {selectedActivity.location.booking_url && (
                        <a
                          href={selectedActivity.location.booking_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Booking <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="safeguard">
                <div>
                  <strong>No activity selected yet</strong>
                  <p>
                    Add places from the catalog or click any card to view full
                    details and comments.
                  </p>
                </div>
              </div>
            )}

            <div className="drawer-comments">
              <div className="section-title">
                <h3>Activity Comments</h3>
                <MessageSquare size={15} />
              </div>
              <small>
                On {selectedActivity ? selectedActivity.title : "your trip"}
              </small>

              {usingOfflineView ? (
                <p className="muted" style={{ marginTop: "10px" }}>
                  Comments require an internet connection.
                </p>
              ) : comments.length === 0 ? (
                <p className="muted" style={{ marginTop: "10px" }}>
                  No notes yet. Start the conversation below.
                </p>
              ) : (
                comments.map((c) => (
                  <div className="comment" key={c.comment_id}>
                    <span className="avatar avatar-small">
                      {c.author_name
                        .split(" ")
                        .map((part) => part[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase()}
                    </span>
                    <div>
                      <strong>
                        {c.author_name}
                        <small>
                          {new Date(c.created_at).toLocaleString()}
                        </small>
                      </strong>
                      <p>{c.content}</p>
                    </div>
                  </div>
                ))
              )}

              {selectedActivity && !usingOfflineView && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!commentText.trim()) return
                    commentMutation.mutate({
                      activityId: selectedActivity.activity_id,
                      content: commentText.trim(),
                    })
                  }}
                >
                  <input
                    required
                    aria-label="Add a comment"
                    placeholder="Leave a note on this stop…"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                  />
                  <button
                    type="submit"
                    aria-label="Send comment"
                    disabled={commentMutation.isPending}
                  >
                    <ArrowRight size={15} />
                  </button>
                </form>
              )}
            </div>
          </aside>
        )}
      </div>

      {mapFull && (
        <section className="surface expanded-map" data-testid="expanded-route-view">
          <div className="section-title">
            <h3>
              Day {focusedDay + 1} Route Metrics ({focusedDayActivities.length}{" "}
              stops)
            </h3>
            <div className="filter-tabs">
              {Array.from({ length: trip.duration_days }, (_, d) => (
                <button
                  type="button"
                  key={d}
                  className={focusedDay === d ? "selected" : ""}
                  onClick={() => setFocusedDay(d)}
                >
                  Day {d + 1}
                </button>
              ))}
            </div>
          </div>
          {routePreviewBox}
          <div className="route-stops">
            {focusedDayActivities.map((stop, i) => (
              <div key={stop.activity_id}>
                <span className="transfer-number">{i + 1}</span>
                <strong>
                  {stop.start_time} · {stop.title}
                </strong>
                <small>
                  {stop.location?.address ||
                    stop.location_name ||
                    trip.destination}
                </small>
              </div>
            ))}
          </div>
        </section>
      )}

      {activityModalDay !== null && (
        <ActivityModal
          trip={trip}
          destinations={destinations}
          initialDayIndex={activityModalDay}
          editingActivity={editingActivity}
          isOffline={usingOfflineView}
          onQueueOffline={(kind, payload, editing) => {
            if (kind === "create_activity") {
              enqueueOperation({
                tripId: trip.trip_id,
                tripTitle: trip.title,
                kind: "create_activity",
                label: `Add "${String(payload.title || "Activity")}"`,
                createPayload: payload as unknown as ActivityCreatePayload,
              })
            } else if (editing) {
              enqueueOperation({
                tripId: trip.trip_id,
                tripTitle: trip.title,
                kind: "update_activity",
                label: `Edit "${String(payload.title || editing.title)}"`,
                activityId: editing.activity_id,
                updatePayload: payload as unknown as ActivityUpdatePayload,
              })
            }
            setActivityModalDay(null)
            setEditingActivity(null)
            onNotify("Offline change queued locally for Sync Center.")
          }}
          onClose={() => {
            setActivityModalDay(null)
            setEditingActivity(null)
          }}
          onSaved={(saved, overlapCount = 0) => {
            const wasEditing = Boolean(editingActivity)
            setActivityModalDay(null)
            setEditingActivity(null)
            setSelectedActivityId(saved.activity_id)
            refreshTrip()
            onNotify(
              overlapCount > 0
                ? `${wasEditing ? "Activity updated" : "Activity added"} (time overlaps with ${overlapCount} other stop${overlapCount > 1 ? "s" : ""} on Day ${saved.day_index + 1}).`
                : wasEditing
                  ? "Activity updated."
                  : "Activity added to itinerary.",
            )
          }}
        />
      )}

      {showAiModal && (
        <AiItineraryModal
          trip={trip}
          onClose={() => setShowAiModal(false)}
          onImported={(updated) => {
            setShowAiModal(false)
            refreshTrip(updated)
            onNotify("AI-generated itinerary imported into planner.")
          }}
        />
      )}

      {showEditTrip && (
        <EditTripModal
          trip={trip}
          onClose={() => setShowEditTrip(false)}
          onUpdated={(updated) => {
            setShowEditTrip(false)
            refreshTrip(updated)
            onNotify("Trip details updated.")
          }}
        />
      )}

      {showExportModal && (
        <ModalDialog
          title="Your schedule, wherever you go."
          eyebrow="EXPORT / IMPORT ITINERARY"
          onClose={() => {
            setPendingImport(null)
            setShowExportModal(false)
          }}
        >
          <div className="simple-form">
            <div className="safeguard">
              <div>
                <strong>Export PDF or portable JSON</strong>
                <p>
                  Print a formatted itinerary PDF or download/re-import a Trip
                  Fellow JSON file into PostgreSQL.
                </p>
              </div>
            </div>
            {trip.activities.length === 0 && (
              <div className="safeguard warning" role="status">
                <div>
                  <strong>This trip currently has 0 scheduled activities</strong>
                  <p>
                    Exporting now creates an empty itinerary file or blank
                    schedule printout. Add activities first if you expect stops
                    to be included.
                  </p>
                </div>
              </div>
            )}
            {pendingImport ? (
              <div>
                <div className="safeguard">
                  <div>
                    <strong>Import preview: {pendingImport.fileName}</strong>
                    <p>
                      Ready to import {pendingImport.payload.activities.length}{" "}
                      activit
                      {pendingImport.payload.activities.length === 1
                        ? "y"
                        : "ies"}{" "}
                      into &ldquo;{trip.title}&rdquo;.
                    </p>
                  </div>
                </div>
                <ul className="detail-list">
                  {pendingImport.payload.activities
                    .slice(0, 5)
                    .map((item, idx) => (
                      <li key={`${item.title}-${idx}`}>
                        <strong>
                          {typeof item.day_index === "number"
                            ? `Day ${item.day_index + 1}`
                            : item.activity_date}{" "}
                          · {item.start_time}
                          {item.end_time ? `–${item.end_time}` : ""}
                        </strong>{" "}
                        — {item.title}
                      </li>
                    ))}
                  {pendingImport.payload.activities.length > 5 && (
                    <li>
                      +{pendingImport.payload.activities.length - 5} more
                      activities in file
                    </li>
                  )}
                </ul>
                {trip.activity_count > 0 && (
                  <div>
                    <label
                      className={`choice-card ${!importReplaceExisting ? "chosen" : ""}`}
                    >
                      <input
                        type="radio"
                        name="importMode"
                        checked={!importReplaceExisting}
                        onChange={() => setImportReplaceExisting(false)}
                      />
                      <div>
                        <strong>Append to existing itinerary</strong>
                        <small>
                          Keeps your {trip.activity_count} current activities
                          and adds the imported stops.
                        </small>
                      </div>
                    </label>
                    <label
                      className={`choice-card ${importReplaceExisting ? "chosen" : ""}`}
                    >
                      <input
                        type="radio"
                        name="importMode"
                        checked={importReplaceExisting}
                        onChange={() => setImportReplaceExisting(true)}
                      />
                      <div>
                        <strong>Replace existing itinerary</strong>
                        <small>
                          Removes all {trip.activity_count} current activities
                          before importing this JSON file.
                        </small>
                      </div>
                    </label>
                  </div>
                )}
                <div className="modal-actions">
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={importMutation.isPending}
                    onClick={() => setPendingImport(null)}
                  >
                    Cancel Preview
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={importMutation.isPending}
                    onClick={() =>
                      importMutation.mutate({
                        ...pendingImport.payload,
                        replace_existing:
                          trip.activity_count === 0
                            ? true
                            : importReplaceExisting,
                      })
                    }
                  >
                    {importMutation.isPending
                      ? "Importing…"
                      : "Confirm Import"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    if (trip.activities.length === 0) {
                      onNotify(
                        "Notice: Printing an itinerary with 0 scheduled activities.",
                      )
                    }
                    window.print()
                  }}
                >
                  <Download size={14} /> Export PDF / Print
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleExportJson}
                >
                  <Download size={14} /> Export JSON
                </button>
                {isLeader && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={importMutation.isPending || usingOfflineView}
                    onClick={() => importInputRef.current?.click()}
                  >
                    {importMutation.isPending ? "Importing…" : "Import JSON"}
                  </button>
                )}
              </div>
            )}
            <input
              hidden
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                try {
                  const parsed = JSON.parse(await file.text())
                  const normalized = normalizeImportedItinerary(
                    parsed,
                    trip.duration_days,
                  )
                  setImportReplaceExisting(false)
                  setPendingImport({
                    fileName: file.name,
                    payload: normalized,
                  })
                } catch (err) {
                  onNotify(
                    err instanceof Error
                      ? err.message
                      : "Invalid Trip Fellow itinerary JSON file.",
                  )
                }
                e.target.value = ""
              }}
            />
          </div>
        </ModalDialog>
      )}

      {showDeleteConfirm && (
        <ModalDialog
          title={`Delete "${trip.title}"?`}
          eyebrow="DELETE TRIP WORKSPACE"
          onClose={() => setShowDeleteConfirm(false)}
        >
          <div className="simple-form">
            <p className="muted">
              This will permanently remove the trip and all{" "}
              {trip.activity_count} scheduled activities from the database.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowDeleteConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={deleteTripMutation.isPending}
                onClick={() => deleteTripMutation.mutate()}
              >
                {deleteTripMutation.isPending ? "Deleting…" : "Confirm Delete"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </>
  )
}
