import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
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
  RotateCcw,
  Route,
  Save,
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
  type LocationItem,
  type TripDetail,
  type TripImportPayload,
  type TripUpdatePayload,
} from "@/lib/api"
import { ActivityModal } from "@/components/schedule/ActivityModal"
import { AiItineraryModal } from "@/components/schedule/AiItineraryModal"
import { EditTripModal } from "@/components/schedule/EditTripModal"
import { ModalDialog } from "@/components/schedule/ModalDialog"
import {
  addDaysIso,
  diffDaysInclusive,
  formatDateRange,
  formatDayHeader,
  formatMoney,
  getCategoryTagClass,
  normalizeImportedItinerary,
} from "@/lib/scheduleUtils"
import { useOfflineStore } from "@/stores/offlineStore"

function isDraftActivityId(id: string): boolean {
  return id.startsWith("draft-")
}

function sortActivities(activities: ActivityItem[]): ActivityItem[] {
  return [...activities].sort(
    (a, b) =>
      a.day_index - b.day_index ||
      a.order_index - b.order_index ||
      a.start_time.localeCompare(b.start_time),
  )
}

function buildDraftTripSnapshot(
  source: TripDetail,
  activities: ActivityItem[],
  metadataPatch: TripUpdatePayload | null,
): TripDetail {
  const startDate = metadataPatch?.start_date ?? source.start_date
  const endDate = metadataPatch?.end_date ?? source.end_date
  const durationDays = Math.max(1, diffDaysInclusive(startDate, endDate))
  const normalized = sortActivities(activities).map((act) => ({
    ...act,
    activity_date: addDaysIso(startDate, Math.min(Math.max(act.day_index, 0), durationDays - 1)),
  }))
  const estTotal = normalized.reduce(
    (sum, item) => sum + Number(item.estimated_cost || 0),
    0,
  )
  return {
    ...source,
    title: metadataPatch?.title ?? source.title,
    destination: metadataPatch?.destination ?? source.destination,
    description:
      metadataPatch && "description" in metadataPatch
        ? (metadataPatch.description ?? null)
        : source.description,
    start_date: startDate,
    end_date: endDate,
    duration_days: durationDays,
    total_budget: metadataPatch?.total_budget ?? source.total_budget,
    base_currency: metadataPatch?.base_currency ?? source.base_currency,
    travel_style: metadataPatch?.travel_style ?? source.travel_style,
    activities: normalized,
    activity_count: normalized.length,
    estimated_activities_cost: estTotal,
  }
}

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
  const [dragOverDay, setDragOverDay] = useState<number | null>(null)
  const [dragOverDropzoneDay, setDragOverDropzoneDay] = useState<number | null>(
    null,
  )
  const [dragOverTarget, setDragOverTarget] = useState<{
    activityId: string
    position: "before" | "after"
  } | null>(null)
  const [justMovedId, setJustMovedId] = useState<string | null>(null)
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map())
  const drawerRef = useRef<HTMLElement>(null)
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map())
  const justMovedTimerRef = useRef<number | null>(null)
  const draftCounterRef = useRef(0)

  // Manual Save draft state (all edits staged until user clicks Save Changes)
  const [draftTrip, setDraftTrip] = useState<TripDetail | null>(null)
  const [draftMetadataPatch, setDraftMetadataPatch] =
    useState<TripUpdatePayload | null>(null)
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set())
  const [createdActivities, setCreatedActivities] = useState<
    Map<string, ActivityCreatePayload>
  >(() => new Map())
  const [updatedActivities, setUpdatedActivities] = useState<
    Map<string, ActivityUpdatePayload>
  >(() => new Map())
  const [reorderDirty, setReorderDirty] = useState(false)
  const [saveError, setSaveError] = useState("")
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false)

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

  const resetDraft = () => {
    setDraftTrip(null)
    setDraftMetadataPatch(null)
    setDeletedIds(new Set())
    setCreatedActivities(new Map())
    setUpdatedActivities(new Map())
    setReorderDirty(false)
    setSaveError("")
  }

  useEffect(() => {
    resetDraft()
  }, [tripId])

  useEffect(() => {
    return () => {
      if (justMovedTimerRef.current !== null) {
        window.clearTimeout(justMovedTimerRef.current)
      }
    }
  }, [])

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

  const baseTrip = isOffline ? cachedTrip : remoteTrip || cachedTrip
  const usingOfflineView = isOffline || (!remoteTrip && Boolean(cachedTrip))
  const trip = !usingOfflineView && draftTrip ? draftTrip : baseTrip

  const pendingChangesCount =
    (draftMetadataPatch ? 1 : 0) +
    deletedIds.size +
    createdActivities.size +
    updatedActivities.size +
    (reorderDirty ? 1 : 0)
  const isDirty =
    !usingOfflineView && pendingChangesCount > 0 && Boolean(draftTrip)

  useEffect(() => {
    if (!isDirty) return
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [isDirty])

  const activityOrderKey = useMemo(
    () =>
      trip
        ? trip.activities
            .map((a) => `${a.day_index}:${a.order_index}:${a.activity_id}`)
            .join("|")
        : "",
    [trip],
  )

  // FLIP layout animation when cards are reordered or moved across days
  useLayoutEffect(() => {
    const prevRects = prevRectsRef.current
    if (prevRects.size === 0) return

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      Boolean(
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
      )

    if (!prefersReducedMotion) {
      cardRefs.current.forEach((el, id) => {
        const prev = prevRects.get(id)
        if (!prev) return
        const next = el.getBoundingClientRect()
        const dx = prev.left - next.left
        const dy = prev.top - next.top
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return

        el.style.transition = "none"
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`
        // Force layout before playing transform back to natural position
        void el.getBoundingClientRect()
        el.style.transition = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)"
        el.style.transform = ""
        window.setTimeout(() => {
          if (el.isConnected) {
            el.style.transition = ""
          }
        }, 300)
      })
    }

    prevRectsRef.current = new Map()
  }, [activityOrderKey])

  const captureCardRects = () => {
    const next = new Map<string, DOMRect>()
    cardRefs.current.forEach((el, id) => {
      if (el.isConnected) {
        next.set(id, el.getBoundingClientRect())
      }
    })
    prevRectsRef.current = next
  }

  const flashMovedCard = (activityId: string) => {
    setJustMovedId(activityId)
    if (justMovedTimerRef.current !== null) {
      window.clearTimeout(justMovedTimerRef.current)
    }
    justMovedTimerRef.current = window.setTimeout(() => {
      setJustMovedId((current) => (current === activityId ? null : current))
    }, 680)
  }

  const clearDragState = () => {
    setDraggedId(null)
    setDragOverDay(null)
    setDragOverDropzoneDay(null)
    setDragOverTarget(null)
  }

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
      selectedActivity?.activity_id &&
        !isDraftActivityId(selectedActivity.activity_id) &&
        drawerOpen &&
        !usingOfflineView,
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

  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      if (!draftTrip || !baseTrip) return null

      let remainingMetadata = draftMetadataPatch
      const remainingDeleted = new Set(deletedIds)
      const remainingCreated = new Map(createdActivities)
      const remainingUpdated = new Map(updatedActivities)
      const tempIdToRealId = new Map<string, string>()

      try {
        // 1. Save trip metadata first (ensures date range expansions apply before activities)
        if (remainingMetadata) {
          await tripsApi.update(tripId, {
            ...remainingMetadata,
            version: baseTrip.version,
          })
          remainingMetadata = null
        }

        // 2. Delete removed persisted activities
        for (const id of Array.from(remainingDeleted)) {
          await activitiesApi.delete(tripId, id)
          remainingDeleted.delete(id)
        }

        // 3. Create newly drafted activities
        for (const [tempId, payload] of Array.from(remainingCreated.entries())) {
          const currentDraftAct = draftTrip.activities.find(
            (a) => a.activity_id === tempId,
          )
          const created = await activitiesApi.create(tripId, {
            ...payload,
            day_index: currentDraftAct?.day_index ?? payload.day_index,
            order_index: currentDraftAct?.order_index ?? payload.order_index,
          })
          tempIdToRealId.set(tempId, created.activity_id)
          remainingCreated.delete(tempId)
        }

        // 4. Update modified persisted activities
        for (const [actId, payload] of Array.from(remainingUpdated.entries())) {
          const currentDraftAct = draftTrip.activities.find(
            (a) => a.activity_id === actId,
          )
          await activitiesApi.update(tripId, actId, {
            ...payload,
            day_index: currentDraftAct?.day_index ?? payload.day_index,
          })
          remainingUpdated.delete(actId)
        }

        // 5. Persist final ordering across all days
        if (reorderDirty || tempIdToRealId.size > 0) {
          const byDay: Record<number, ActivityItem[]> = {}
          for (let d = 0; d < draftTrip.duration_days; d++) byDay[d] = []
          for (const act of sortActivities(draftTrip.activities)) {
            const safeDay = Math.min(
              Math.max(act.day_index, 0),
              draftTrip.duration_days - 1,
            )
            byDay[safeDay].push(act)
          }

          const items: Array<{
            activity_id: string
            day_index: number
            order_index: number
          }> = []
          for (let d = 0; d < draftTrip.duration_days; d++) {
            byDay[d].forEach((act, idx) => {
              const resolvedId =
                tempIdToRealId.get(act.activity_id) ?? act.activity_id
              if (!isDraftActivityId(resolvedId)) {
                items.push({
                  activity_id: resolvedId,
                  day_index: d,
                  order_index: idx,
                })
              }
            })
          }

          if (items.length > 0) {
            await activitiesApi.reorder(tripId, { items })
          }
        }
      } catch (err) {
        // Keep unsaved remainder so user can retry without losing work or duplicating created items
        setDraftMetadataPatch(remainingMetadata)
        setDeletedIds(remainingDeleted)
        setCreatedActivities(remainingCreated)
        setUpdatedActivities(remainingUpdated)
        if (tempIdToRealId.size > 0) {
          setDraftTrip((prev) => {
            if (!prev) return prev
            return {
              ...prev,
              activities: prev.activities.map((a) => {
                const realId = tempIdToRealId.get(a.activity_id)
                return realId ? { ...a, activity_id: realId } : a
              }),
            }
          })
        }
        throw err
      }

      const fresh = await tripsApi.get(tripId)
      return fresh
    },
    onSuccess: (fresh) => {
      resetDraft()
      refreshTrip(fresh || undefined)
      onNotify("All trip changes saved.")
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Could not save changes. Your draft is still intact."
      setSaveError(msg)
      onNotify(msg)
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
      resetDraft()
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
      resetDraft()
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
    if (!isLeader || usingOfflineView || saveDraftMutation.isPending) return
    const current = trip.activities
    const moving = current.find((a) => a.activity_id === activityId)
    if (!moving) return

    captureCardRects()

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

    const nextActivities: ActivityItem[] = []
    for (let d = 0; d < trip.duration_days; d++) {
      byDay[d].forEach((act, idx) => {
        nextActivities.push({
          ...act,
          day_index: d,
          order_index: idx,
          activity_date: addDaysIso(trip.start_date, d),
        })
      })
    }

    setSaveError("")
    setDraftTrip(buildDraftTripSnapshot(trip, nextActivities, draftMetadataPatch))
    setReorderDirty(true)
    flashMovedCard(activityId)
  }

  const handleDropOnCard = (
    targetActivity: ActivityItem,
    targetDayIndex: number,
    position: "before" | "after",
  ) => {
    if (!draggedId || draggedId === targetActivity.activity_id) {
      clearDragState()
      return
    }
    const dayWithoutDragged = trip.activities.filter(
      (a) => a.day_index === targetDayIndex && a.activity_id !== draggedId,
    )
    const targetIdx = dayWithoutDragged.findIndex(
      (a) => a.activity_id === targetActivity.activity_id,
    )
    const insertAt =
      targetIdx < 0
        ? dayWithoutDragged.length
        : position === "before"
          ? targetIdx
          : targetIdx + 1
    moveActivity(draggedId, targetDayIndex, insertAt)
    clearDragState()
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
    if (!isLeader || saveDraftMutation.isPending) return

    captureCardRects()
    const nextActivities = trip.activities.filter(
      (a) => a.activity_id !== act.activity_id,
    )
    setSaveError("")
    setDraftTrip(buildDraftTripSnapshot(trip, nextActivities, draftMetadataPatch))

    if (isDraftActivityId(act.activity_id)) {
      setCreatedActivities((prev) => {
        const next = new Map(prev)
        next.delete(act.activity_id)
        return next
      })
    } else {
      setDeletedIds((prev) => new Set(prev).add(act.activity_id))
      setUpdatedActivities((prev) => {
        const next = new Map(prev)
        next.delete(act.activity_id)
        return next
      })
    }
    onNotify("Staged removal in draft — click Save Changes to apply.")
  }

  const handleDraftActivitySave = (
    kind: "create" | "update",
    payload: ActivityCreatePayload | ActivityUpdatePayload,
    selectedLocation: LocationItem | null,
    editing?: ActivityItem | null,
    overlapCount = 0,
  ) => {
    setSaveError("")
    if (kind === "create") {
      const createPayload = payload as ActivityCreatePayload
      draftCounterRef.current += 1
      const tempId = `draft-${Date.now()}-${draftCounterRef.current}`
      const targetDay = Math.min(
        Math.max(createPayload.day_index ?? focusedDay, 0),
        trip.duration_days - 1,
      )
      const dayCount = trip.activities.filter(
        (a) => a.day_index === targetDay,
      ).length
      const nowIso = new Date().toISOString()
      const newActivity: ActivityItem = {
        activity_id: tempId,
        trip_id: trip.trip_id,
        location_id: selectedLocation?.location_id ?? null,
        title: createPayload.title || "New Activity",
        description: createPayload.description ?? null,
        category: createPayload.category || "Explore",
        location_name: createPayload.location_name ?? null,
        activity_date: addDaysIso(trip.start_date, targetDay),
        day_index: targetDay,
        start_time: createPayload.start_time,
        end_time: createPayload.end_time ?? null,
        order_index: dayCount,
        estimated_cost: Number(createPayload.estimated_cost || 0),
        is_outdoor: Boolean(createPayload.is_outdoor),
        transit_distance_km: null,
        transit_duration_mins: null,
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
        comments_count: 0,
        location: selectedLocation,
      }
      setCreatedActivities((prev) =>
        new Map(prev).set(tempId, {
          ...createPayload,
          day_index: targetDay,
          order_index: dayCount,
        }),
      )
      setDraftTrip(
        buildDraftTripSnapshot(
          trip,
          [...trip.activities, newActivity],
          draftMetadataPatch,
        ),
      )
      setSelectedActivityId(tempId)
      setFocusedDay(targetDay)
      flashMovedCard(tempId)
    } else if (editing) {
      const updatePayload = payload as ActivityUpdatePayload
      const targetDay = Math.min(
        Math.max(updatePayload.day_index ?? editing.day_index, 0),
        trip.duration_days - 1,
      )
      const nextActivities = trip.activities.map((a) => {
        if (a.activity_id !== editing.activity_id) return a
        return {
          ...a,
          title: updatePayload.title ?? a.title,
          description:
            "description" in updatePayload
              ? (updatePayload.description ?? null)
              : a.description,
          category: updatePayload.category ?? a.category,
          location_id: updatePayload.clear_location
            ? null
            : selectedLocation
              ? selectedLocation.location_id
              : a.location_id,
          location: updatePayload.clear_location
            ? null
            : selectedLocation
              ? selectedLocation
              : a.location,
          location_name:
            "location_name" in updatePayload
              ? (updatePayload.location_name ?? null)
              : a.location_name,
          day_index: targetDay,
          activity_date: addDaysIso(trip.start_date, targetDay),
          start_time: updatePayload.start_time ?? a.start_time,
          end_time:
            "end_time" in updatePayload
              ? (updatePayload.end_time ?? null)
              : a.end_time,
          estimated_cost:
            updatePayload.estimated_cost !== undefined
              ? Number(updatePayload.estimated_cost)
              : a.estimated_cost,
          is_outdoor:
            updatePayload.is_outdoor !== undefined
              ? updatePayload.is_outdoor
              : a.is_outdoor,
        }
      })

      if (isDraftActivityId(editing.activity_id)) {
        setCreatedActivities((prev) => {
          const existing = prev.get(editing.activity_id)
          if (!existing) return prev
          const next = new Map(prev)
          next.set(editing.activity_id, {
            ...existing,
            title: updatePayload.title ?? existing.title,
            description:
              "description" in updatePayload
                ? updatePayload.description
                : existing.description,
            category: updatePayload.category ?? existing.category,
            location_id: updatePayload.clear_location
              ? null
              : selectedLocation
                ? selectedLocation.location_id
                : existing.location_id,
            location_name:
              "location_name" in updatePayload
                ? updatePayload.location_name
                : existing.location_name,
            day_index: targetDay,
            start_time: updatePayload.start_time ?? existing.start_time,
            end_time:
              "end_time" in updatePayload
                ? updatePayload.end_time
                : existing.end_time,
            estimated_cost:
              updatePayload.estimated_cost !== undefined
                ? Number(updatePayload.estimated_cost)
                : existing.estimated_cost,
            is_outdoor:
              updatePayload.is_outdoor !== undefined
                ? updatePayload.is_outdoor
                : existing.is_outdoor,
          })
          return next
        })
      } else {
        setUpdatedActivities((prev) =>
          new Map(prev).set(editing.activity_id, {
            ...updatePayload,
            day_index: targetDay,
          }),
        )
      }

      setDraftTrip(
        buildDraftTripSnapshot(trip, nextActivities, draftMetadataPatch),
      )
      setSelectedActivityId(editing.activity_id)
      flashMovedCard(editing.activity_id)
    }

    setActivityModalDay(null)
    setEditingActivity(null)
    onNotify(
      overlapCount > 0
        ? `Staged in draft (overlaps with ${overlapCount} stop${overlapCount > 1 ? "s" : ""}). Click Save Changes to persist.`
        : "Staged in draft — click Save Changes to persist.",
    )
  }

  const handleDraftTripMetadataSave = (payload: TripUpdatePayload) => {
    const merged: TripUpdatePayload = {
      ...(draftMetadataPatch || {}),
      ...payload,
    }
    const nextStart = merged.start_date ?? trip.start_date
    const nextEnd = merged.end_date ?? trip.end_date
    const nextDuration = Math.max(1, diffDaysInclusive(nextStart, nextEnd))

    const clampedActivities = trip.activities.map((a) => {
      if (a.day_index >= nextDuration) {
        return { ...a, day_index: nextDuration - 1 }
      }
      return a
    })
    const anyClamped = clampedActivities.some(
      (a, idx) => a.day_index !== trip.activities[idx].day_index,
    )

    setSaveError("")
    setDraftMetadataPatch(merged)
    setDraftTrip(buildDraftTripSnapshot(trip, clampedActivities, merged))
    if (anyClamped) setReorderDirty(true)
    setShowEditTrip(false)
    onNotify("Trip details staged in draft — click Save Changes to persist.")
  }

  const openActivityDetails = (act: ActivityItem, dayIndex: number) => {
    setSelectedActivityId(act.activity_id)
    setFocusedDay(dayIndex)
    setDrawerOpen(true)
    if (isLeader && !usingOfflineView && !saveDraftMutation.isPending) {
      setEditingActivity(act)
      setActivityModalDay(dayIndex)
    }
    if (
      typeof window !== "undefined" &&
      window.innerWidth <= 980
    ) {
      window.requestAnimationFrame(() => {
        drawerRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        })
      })
    }
  }

  const handleBackClick = () => {
    if (isDirty) {
      setShowLeaveConfirm(true)
      return
    }
    onBack()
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
        <button type="button" onClick={handleBackClick}>
          My Trips
        </button>
        <span>/</span>
        <strong>{trip.title}</strong>
        <span className="sync-pill">
          <span
            className={`pill ${
              usingOfflineView || isDirty ? "pill-amber" : "pill-blue"
            }`}
            data-testid="planner-save-status"
          >
            <span className="status-dot" />{" "}
            {usingOfflineView
              ? "Cached offline"
              : isDirty
                ? `Unsaved changes (${pendingChangesCount})`
                : "Saved in PostgreSQL"}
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
                className={`kanban-column ${focusedDay === d ? "focused-day" : ""} ${
                  draggedId && dragOverDay === d ? "drag-over-column" : ""
                }`}
                onClick={() => setFocusedDay(d)}
                onDragOver={(e) => {
                  if (!isLeader || usingOfflineView || !draggedId) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = "move"
                  if (dragOverDay !== d) setDragOverDay(d)
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setDragOverDay((curr) => (curr === d ? null : curr))
                    setDragOverTarget((curr) => {
                      if (!curr) return null
                      const stillHere = dayActivities.some(
                        (a) => a.activity_id === curr.activityId,
                      )
                      return stillHere ? null : curr
                    })
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (draggedId) {
                    moveActivity(draggedId, d)
                  }
                  clearDragState()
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
                    const isDragging = draggedId === act.activity_id
                    const dropPos =
                      draggedId &&
                      draggedId !== act.activity_id &&
                      dragOverTarget?.activityId === act.activity_id
                        ? dragOverTarget.position
                        : null
                    return (
                      <article
                        key={act.activity_id}
                        ref={(el) => {
                          if (el) cardRefs.current.set(act.activity_id, el)
                          else cardRefs.current.delete(act.activity_id)
                        }}
                        className={`activity-card ${
                          selectedActivity?.activity_id === act.activity_id
                            ? "selected-card"
                            : ""
                        } ${isDragging ? "dragging" : ""} ${
                          dropPos === "before" ? "drop-before" : ""
                        } ${dropPos === "after" ? "drop-after" : ""} ${
                          justMovedId === act.activity_id ? "just-moved" : ""
                        }`}
                        draggable={
                          isLeader &&
                          !usingOfflineView &&
                          !saveDraftMutation.isPending
                        }
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "move"
                          e.dataTransfer.setData("text/plain", act.activity_id)
                          setDraggedId(act.activity_id)
                          setDragOverDay(d)
                        }}
                        onDragEnd={() => clearDragState()}
                        onDragOver={(e) => {
                          if (!draggedId || draggedId === act.activity_id) return
                          e.preventDefault()
                          e.stopPropagation()
                          e.dataTransfer.dropEffect = "move"
                          const rect = e.currentTarget.getBoundingClientRect()
                          const position: "before" | "after" =
                            e.clientY < rect.top + rect.height / 2
                              ? "before"
                              : "after"
                          setDragOverDay(d)
                          setDragOverDropzoneDay(null)
                          if (
                            dragOverTarget?.activityId !== act.activity_id ||
                            dragOverTarget.position !== position
                          ) {
                            setDragOverTarget({
                              activityId: act.activity_id,
                              position,
                            })
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          const rect = e.currentTarget.getBoundingClientRect()
                          const position: "before" | "after" =
                            e.clientY < rect.top + rect.height / 2
                              ? "before"
                              : "after"
                          handleDropOnCard(act, d, position)
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          openActivityDetails(act, d)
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
                      className={`dropzone ${
                        draggedId && dragOverDropzoneDay === d
                          ? "drag-over-zone"
                          : ""
                      }`}
                      onDragOver={(e) => {
                        if (!draggedId || usingOfflineView) return
                        e.preventDefault()
                        e.stopPropagation()
                        setDragOverDay(d)
                        setDragOverTarget(null)
                        if (dragOverDropzoneDay !== d) {
                          setDragOverDropzoneDay(d)
                        }
                      }}
                      onDragLeave={() => {
                        setDragOverDropzoneDay((curr) =>
                          curr === d ? null : curr,
                        )
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        if (draggedId && !usingOfflineView) {
                          moveActivity(draggedId, d)
                        }
                        clearDragState()
                      }}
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
          <aside className="route-drawer" ref={drawerRef}>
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
              <div
                className="place-spotlight spotlight-flash"
                key={selectedActivity.activity_id}
              >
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
              ) : selectedActivity &&
                isDraftActivityId(selectedActivity.activity_id) ? (
                <p className="muted" style={{ marginTop: "10px" }}>
                  Save your trip changes first to post comments on this new
                  activity.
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

              {selectedActivity &&
                !usingOfflineView &&
                !isDraftActivityId(selectedActivity.activity_id) && (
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

      {isDirty && (
        <div
          className="unsaved-changes-bar"
          role="region"
          aria-label="Unsaved trip changes"
          data-testid="unsaved-changes-bar"
        >
          <div className="unsaved-changes-info">
            <span className="unsaved-dot" aria-hidden="true" />
            <div>
              <strong>
                {pendingChangesCount} unsaved{" "}
                {pendingChangesCount === 1 ? "change" : "changes"}
              </strong>{" "}
              <span>
                — click Save Changes to apply your updates to the database.
              </span>
            </div>
          </div>
          <div className="unsaved-changes-actions">
            <button
              type="button"
              className="btn btn-discard"
              disabled={saveDraftMutation.isPending}
              onClick={() => {
                resetDraft()
                onNotify("Unsaved changes discarded.")
              }}
            >
              <RotateCcw size={14} /> Discard
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="save-trip-changes-btn"
              disabled={saveDraftMutation.isPending}
              onClick={() => {
                setSaveError("")
                saveDraftMutation.mutate()
              }}
            >
              <Save size={14} />{" "}
              {saveDraftMutation.isPending ? "Saving…" : "Save Changes"}
            </button>
          </div>
          {saveError && (
            <div className="unsaved-error-banner" role="alert">
              {saveError}
            </div>
          )}
        </div>
      )}

      {showLeaveConfirm && (
        <ModalDialog
          title="You have unsaved changes"
          eyebrow="UNSAVED TRIP EDITS"
          onClose={() => setShowLeaveConfirm(false)}
        >
          <div className="simple-form">
            <p className="muted">
              You made {pendingChangesCount} unsaved{" "}
              {pendingChangesCount === 1 ? "change" : "changes"} to &ldquo;
              {trip.title}&rdquo;. Do you want to save before leaving?
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowLeaveConfirm(false)}
              >
                Keep Editing
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => {
                  resetDraft()
                  setShowLeaveConfirm(false)
                  onBack()
                }}
              >
                Discard &amp; Leave
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saveDraftMutation.isPending}
                onClick={async () => {
                  try {
                    await saveDraftMutation.mutateAsync()
                    setShowLeaveConfirm(false)
                    onBack()
                  } catch {
                    setShowLeaveConfirm(false)
                  }
                }}
              >
                {saveDraftMutation.isPending ? "Saving…" : "Save & Leave"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}

      {activityModalDay !== null && (
        <ActivityModal
          trip={trip}
          destinations={destinations}
          initialDayIndex={activityModalDay}
          editingActivity={editingActivity}
          isOffline={usingOfflineView}
          draftMode={!usingOfflineView && isLeader}
          onDraftSave={handleDraftActivitySave}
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
            resetDraft()
            setShowAiModal(false)
            refreshTrip(updated)
            onNotify("AI-generated itinerary imported into planner.")
          }}
        />
      )}

      {showEditTrip && (
        <EditTripModal
          trip={trip}
          draftMode={!usingOfflineView && isLeader}
          onDraftSave={handleDraftTripMetadataSave}
          onClose={() => setShowEditTrip(false)}
          onUpdated={(updated) => {
            resetDraft()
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
