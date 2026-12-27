import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudSun,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  RotateCcw,
  Route,
  Save,
  ShieldAlert,
  Star,
  Trash2,
  X,
} from "lucide-react"

import {
  activitiesApi,
  ApiError,
  canManageTrip,
  roleLabels,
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
import { EditTripModal } from "@/components/schedule/EditTripModal"
import { ModalDialog } from "@/components/schedule/ModalDialog"
import { TripEmbeddedMap } from "@/components/schedule/TripEmbeddedMap"
import {
  addDaysIso,
  computeEdgeAutoScrollVelocity,
  computeNowLineIndex,
  diffDaysInclusive,
  formatDateRange,
  formatDayHeader,
  formatLabelDisplay,
  formatMinutesToTime,
  formatMoney,
  getCategoryTagClass,
  getDayTemporalStatus,
  getTripTodayIndex,
  normalizeImportedItinerary,
  parseTimeToMinutes,
  toIsoDate,
} from "@/lib/scheduleUtils"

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
  onBack,
  onDeleted,
  onNotify,
}: PlannerViewProps) {
  const queryClient = useQueryClient()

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
  const [dragOverChipDay, setDragOverChipDay] = useState<number | null>(null)
  const [autoScrollDir, setAutoScrollDir] = useState<"left" | "right" | null>(
    null,
  )
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)
  const [isPanningBoard, setIsPanningBoard] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const [justMovedId, setJustMovedId] = useState<string | null>(null)
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map())
  const columnRefs = useRef<Map<number, HTMLElement>>(new Map())
  const dayChipRefs = useRef<Map<number, HTMLButtonElement>>(new Map())
  const kanbanRef = useRef<HTMLDivElement>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map())
  const justMovedTimerRef = useRef<number | null>(null)
  const draftCounterRef = useRef(0)
  const autoScrollVelocityRef = useRef(0)
  const autoScrollRafRef = useRef<number | null>(null)
  const panStateRef = useRef<{
    pointerId: number
    startX: number
    startScrollLeft: number
  } | null>(null)
  const initialTodayScrollTripRef = useRef<string | null>(null)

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
  const [focusedDay, setFocusedDay] = useState(0)
  const [mapDay, setMapDay] = useState<number | "all">(0)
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
      if (autoScrollRafRef.current !== null) {
        window.cancelAnimationFrame(autoScrollRafRef.current)
      }
    }
  }, [])

  // Keep live "Now" clock fresh for Today column indicator & current-time line
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date())
    }, 60_000)
    return () => window.clearInterval(interval)
  }, [])

  const {
    data: remoteTrip,
    isLoading,
    error,
    refetch: refetchTrip,
  } = useQuery({
    queryKey: ["trip", tripId],
    queryFn: () => tripsApi.get(tripId),
    refetchInterval: draftTrip ? false : 15000,
    refetchOnWindowFocus: !draftTrip,
  })

  const baseTrip = remoteTrip
  const trip = draftTrip ?? baseTrip

  const pendingChangesCount =
    (draftMetadataPatch ? 1 : 0) +
    deletedIds.size +
    createdActivities.size +
    updatedActivities.size +
    (reorderDirty ? 1 : 0)
  const isDirty = pendingChangesCount > 0 && Boolean(draftTrip)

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

  const clearDragState = useCallback(() => {
    setDraggedId(null)
    setDragOverDay(null)
    setDragOverDropzoneDay(null)
    setDragOverTarget(null)
    setDragOverChipDay(null)
    autoScrollVelocityRef.current = 0
    setAutoScrollDir(null)
  }, [])

  const todayIso = useMemo(() => toIsoDate(now), [now])
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const nowLabel = formatMinutesToTime(nowMinutes)

  const todayDayIndex = useMemo(
    () =>
      trip
        ? getTripTodayIndex(trip.start_date, trip.end_date, todayIso)
        : null,
    [trip, todayIso],
  )

  const updateBoardScrollEdges = useCallback(() => {
    const el = kanbanRef.current
    if (!el) {
      setCanScrollLeft(false)
      setCanScrollRight(false)
      return
    }
    const maxScroll = el.scrollWidth - el.clientWidth
    setCanScrollLeft(el.scrollLeft > 4)
    setCanScrollRight(maxScroll > 4 && el.scrollLeft < maxScroll - 4)
  }, [])

  const scrollToDay = useCallback(
    (dayIndex: number, behavior: ScrollBehavior = "smooth") => {
      setFocusedDay(dayIndex)
      const col = columnRefs.current.get(dayIndex)
      const board = kanbanRef.current
      if (col && board && board.scrollWidth > board.clientWidth + 4) {
        const targetLeft = Math.max(
          0,
          col.offsetLeft - Math.max(24, (board.clientWidth - col.offsetWidth) / 2),
        )
        if (typeof board.scrollTo === "function") {
          board.scrollTo({ left: targetLeft, behavior })
        } else {
          board.scrollLeft = targetLeft
        }
      }
      const chip = dayChipRefs.current.get(dayIndex)
      if (chip && typeof chip.scrollIntoView === "function") {
        chip.scrollIntoView({ behavior, block: "nearest", inline: "center" })
      }
    },
    [],
  )

  const scrollBoardBy = useCallback((direction: -1 | 1) => {
    const board = kanbanRef.current
    if (!board) return
    const step = Math.max(280, Math.round(board.clientWidth * 0.72))
    if (typeof board.scrollBy === "function") {
      board.scrollBy({ left: direction * step, behavior: "smooth" })
    } else {
      board.scrollLeft += direction * step
    }
  }, [])

  // Track horizontal overflow edges for floating arrows & fade indicators
  useEffect(() => {
    updateBoardScrollEdges()
    const el = kanbanRef.current
    if (!el) return
    const onResize = () => updateBoardScrollEdges()
    window.addEventListener("resize", onResize)
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateBoardScrollEdges)
      observer.observe(el)
    }
    return () => {
      window.removeEventListener("resize", onResize)
      observer?.disconnect()
    }
  }, [trip?.trip_id, trip?.duration_days, drawerOpen, updateBoardScrollEdges])

  // Auto-scroll smoothly to Today once when opening an active multi-day trip
  useEffect(() => {
    if (!trip || todayDayIndex === null) return
    if (initialTodayScrollTripRef.current === trip.trip_id) return
    initialTodayScrollTripRef.current = trip.trip_id
    setFocusedDay(todayDayIndex)
    setMapDay(todayDayIndex)
    if (trip.duration_days > 3) {
      window.requestAnimationFrame(() => {
        scrollToDay(todayDayIndex, "auto")
        updateBoardScrollEdges()
      })
    }
  }, [trip, todayDayIndex, scrollToDay, updateBoardScrollEdges])

  // Smooth edge auto-scroll loop while dragging an activity card on scrollable boards
  useEffect(() => {
    if (!draggedId || !trip || trip.duration_days <= 3) {
      autoScrollVelocityRef.current = 0
      setAutoScrollDir(null)
      return
    }

    const updateVelocityFromPointer = (clientX: number, clientY: number) => {
      const board = kanbanRef.current
      if (!board) return
      const rect = board.getBoundingClientRect()
      // Avoid auto-scrolling horizontally when the user is dragging up to the Day Strip
      if (clientY < rect.top - 24 || clientY > rect.bottom + 48) {
        autoScrollVelocityRef.current = 0
        setAutoScrollDir(null)
        return
      }
      const velocity = computeEdgeAutoScrollVelocity(
        clientX,
        rect.left,
        rect.right,
        96,
        18,
      )
      autoScrollVelocityRef.current = velocity
      const maxScroll = board.scrollWidth - board.clientWidth
      if (velocity < 0 && board.scrollLeft > 0) {
        setAutoScrollDir("left")
      } else if (velocity > 0 && board.scrollLeft < maxScroll - 1) {
        setAutoScrollDir("right")
      } else {
        setAutoScrollDir(null)
      }
    }

    const handleWindowDragOver = (e: DragEvent) => {
      if (e.clientX === 0 && e.clientY === 0) return
      updateVelocityFromPointer(e.clientX, e.clientY)
    }

    const handleWindowDragEnd = () => {
      clearDragState()
    }

    let active = true
    const tick = () => {
      if (!active) return
      const board = kanbanRef.current
      const velocity = autoScrollVelocityRef.current
      if (board && Math.abs(velocity) > 0.25) {
        const prev = board.scrollLeft
        const maxScroll = Math.max(0, board.scrollWidth - board.clientWidth)
        const next = Math.max(0, Math.min(maxScroll, prev + velocity))
        if (next !== prev) {
          board.scrollLeft = next
          updateBoardScrollEdges()
        } else {
          setAutoScrollDir(null)
        }
      }
      autoScrollRafRef.current = window.requestAnimationFrame(tick)
    }

    // Use capture phase on dragover so child cards/dropzones calling stopPropagation() never block edge auto-scroll.
    // Keep dragend/drop in bubble phase so target onDrop handlers execute before cleanup.
    window.addEventListener("dragover", handleWindowDragOver, true)
    window.addEventListener("dragend", handleWindowDragEnd)
    window.addEventListener("drop", handleWindowDragEnd)
    autoScrollRafRef.current = window.requestAnimationFrame(tick)

    return () => {
      active = false
      window.removeEventListener("dragover", handleWindowDragOver, true)
      window.removeEventListener("dragend", handleWindowDragEnd)
      window.removeEventListener("drop", handleWindowDragEnd)
      if (autoScrollRafRef.current !== null) {
        window.cancelAnimationFrame(autoScrollRafRef.current)
        autoScrollRafRef.current = null
      }
      autoScrollVelocityRef.current = 0
      setAutoScrollDir(null)
    }
  }, [draggedId, trip, clearDragState, updateBoardScrollEdges])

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

  const {
    data: comments = [],
    isLoading: isLoadingComments,
    isError: isErrorComments,
  } = useQuery({
    queryKey: ["activity-comments", tripId, selectedActivity?.activity_id],
    queryFn: () =>
      activitiesApi.listComments(tripId, selectedActivity!.activity_id),
    enabled: Boolean(
      selectedActivity?.activity_id &&
        !isDraftActivityId(selectedActivity.activity_id) &&
        drawerOpen,
    ),
  })

  const refreshTrip = (updatedTrip?: TripDetail) => {
    if (updatedTrip) {
      queryClient.setQueryData(["trip", tripId], updatedTrip)
    } else {
      queryClient.invalidateQueries({ queryKey: ["trip", tripId] })
    }
    queryClient.invalidateQueries({ queryKey: ["trips"] })
  }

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
      onNotify("Itinerary imported and saved.")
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
      <div
        className="surface trip-loading-card planner-state-card"
        role="status"
        aria-live="polite"
      >
        <div className="auth-loading-spinner" aria-hidden="true" />
        <p className="muted">Loading trip itinerary…</p>
      </div>
    )
  }

  if (error || !trip) {
    const isForbidden = error instanceof ApiError && error.status === 403
    return (
      <div className="surface planner-state-card" role="alert">
        <h2 className="planner-error-title">
          <ShieldAlert size={20} aria-hidden="true" />
          {isForbidden
            ? "Access restricted — Invitation required"
            : "Unable to open itinerary"}
        </h2>
        <p className="muted planner-error-desc">
          {error instanceof ApiError
            ? error.message
            : "This trip workspace could not be loaded."}
        </p>
        <div className="button-row planner-error-actions">
          <button type="button" className="btn btn-outline" onClick={onBack}>
            ← Back to My Trips
          </button>
          {!isForbidden && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void refetchTrip()}
            >
              Retry
            </button>
          )}
        </div>
      </div>
    )
  }

  const canEdit = canManageTrip(trip.role)

  const moveActivity = (
    activityId: string,
    targetDayIndex: number,
    targetPosition?: number,
  ) => {
    if (!canEdit || saveDraftMutation.isPending) return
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

  const focusedDayActivities = trip.activities.filter((a) =>
    mapDay === "all" ? true : a.day_index === mapDay,
  )

  const handleDeleteActivity = (act: ActivityItem) => {
    if (!canEdit || saveDraftMutation.isPending) return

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
        ? `Staged in draft (overlaps with ${overlapCount} stop${overlapCount > 1 ? "s" : ""}). Click Save Changes to save.`
        : "Staged in draft — click Save Changes to save.",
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
    onNotify("Trip details staged in draft — click Save Changes to save.")
  }

  const openActivityDetails = (act: ActivityItem, dayIndex: number) => {
    setSelectedActivityId(act.activity_id)
    setFocusedDay(dayIndex)
    setDrawerOpen(true)
    if (canEdit && !saveDraftMutation.isPending) {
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

  const handleSelectMapDay = (nextDay: number | "all") => {
    setMapDay(nextDay)
    if (typeof nextDay === "number") {
      setFocusedDay(nextDay)
    }
  }

  const routePreviewBox = (
    <TripEmbeddedMap
      trip={trip}
      selectedDay={mapDay}
      onSelectDay={handleSelectMapDay}
      selectedActivityId={selectedActivity?.activity_id || null}
      onSelectActivity={setSelectedActivityId}
      expanded={mapFull}
    />
  )

  const handleExportJson = async () => {
    try {
      const data = await tripsApi.exportJson(trip.trip_id)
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
      <div className="planner-breadcrumb">
        <button type="button" onClick={handleBackClick}>
          My Trips
        </button>
        <span aria-hidden="true">/</span>
        <strong className="planner-breadcrumb-title" title={trip.title}>
          {trip.title}
        </strong>
        <span className="sync-pill">
          <span
            className={`pill ${isDirty ? "pill-amber" : "pill-blue"}`}
            data-testid="planner-save-status"
          >
            <span className="status-dot" aria-hidden="true" />{" "}
            {isDirty
              ? `Unsaved changes (${pendingChangesCount})`
              : "All changes saved"}
          </span>
        </span>
      </div>

      <div className="page-heading">
        <div className="planner-heading-copy">
          <div className="eyebrow">
            INTERACTIVE SCHEDULE PLANNER · {trip.destination.toUpperCase()}
          </div>
          <h1>{trip.title}</h1>
          <p className="planner-heading-meta">
            <span>
              {formatDateRange(trip.start_date, trip.end_date)} ·{" "}
              {trip.duration_days} {trip.duration_days === 1 ? "day" : "days"} ·{" "}
              {trip.activity_count}{" "}
              {trip.activity_count === 1 ? "activity" : "activities"} · My Budget{" "}
              <strong>
                {formatMoney(Number(trip.my_spent || 0), trip.base_currency)} /{" "}
                {formatMoney(trip.total_budget, trip.base_currency)}
              </strong>
            </span>
            <span className="planner-heading-pills">
              <span className="pill pill-green">
                Trip total · {formatMoney(trip.total_spent, trip.base_currency)}
              </span>
              {todayDayIndex !== null && (
                <span
                  className="pill pill-today"
                  data-testid="trip-in-progress-pill"
                >
                  <span className="today-pulse-dot" aria-hidden="true" />
                  In Progress · Day {todayDayIndex + 1} of {trip.duration_days}
                </span>
              )}
              <span className={`pill ${canEdit ? "pill-blue" : "pill-amber"}`}>
                {roleLabels[trip.role]}
              </span>
            </span>
          </p>
        </div>

        <div className="heading-actions">
          {canEdit && (
            <>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowEditTrip(true)}
              >
                <Edit3 size={14} aria-hidden="true" /> Edit Trip
              </button>
              {trip.role === "leader" && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={() => setShowDeleteConfirm(true)}
                >
                  <Trash2 size={14} aria-hidden="true" /> Delete
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setShowExportModal(true)}
          >
            <Download size={14} aria-hidden="true" />{" "}
            {canEdit ? "Export / Import" : "Export"}
          </button>
          {canEdit && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingActivity(null)
                setActivityModalDay(focusedDay)
              }}
            >
              <Plus size={15} aria-hidden="true" /> New Activity
            </button>
          )}
        </div>
      </div>

      <div className="planner-controls">
        <div className="planner-controls-primary">
          <div className="segments">
            <button
              type="button"
              aria-pressed={!mapFull}
              className={!mapFull ? "selected" : ""}
              onClick={() => setMapFull(false)}
            >
              Day-by-Day Board
            </button>
            <button
              type="button"
              aria-pressed={mapFull}
              className={mapFull ? "selected" : ""}
              onClick={() => setMapFull(true)}
            >
              Embedded Map &amp; Day Stops
            </button>
          </div>
          <span className="muted desktop-only">
            {!canEdit
              ? "Viewing itinerary in read-only mode. Click any stop for details and comments."
              : trip.duration_days > 3
                ? "Drag cards to board edges to auto-scroll, or drop onto any day chip below."
                : "Drag cards across days or pick curated places from the catalog."}
          </span>
        </div>

        <div className="planner-controls-secondary">
          <button
            type="button"
            className="text-button"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((prev) => !prev)}
          >
            <Route size={15} aria-hidden="true" />
            {drawerOpen ? "Hide" : "Show"} details &amp; comments
          </button>
        </div>
      </div>

      {trip.duration_days > 1 && (
        <div
          className="day-strip-bar"
          data-testid="planner-day-strip"
          aria-label="Trip days quick navigator"
        >
          {todayDayIndex !== null && (
            <button
              type="button"
              className="jump-today-btn"
              data-testid="jump-to-today-btn"
              onClick={() => {
                scrollToDay(todayDayIndex)
                setMapDay(todayDayIndex)
              }}
            >
              <CalendarClock size={13} aria-hidden="true" />
              <span>Today · Day {todayDayIndex + 1}</span>
            </button>
          )}

          <div className="day-strip-scroll" role="tablist" aria-label="Jump to trip day">
            {Array.from({ length: trip.duration_days }, (_, d) => {
              const info = formatDayHeader(trip.start_date, d)
              const count = trip.activities.filter((a) => a.day_index === d).length
              const temporal = getDayTemporalStatus(info.isoDate, todayIso)
              const isDropTarget = Boolean(draggedId && dragOverChipDay === d)
              return (
                <button
                  key={d}
                  ref={(el) => {
                    if (el) dayChipRefs.current.set(d, el)
                    else dayChipRefs.current.delete(d)
                  }}
                  type="button"
                  role="tab"
                  aria-selected={focusedDay === d}
                  data-testid={`day-strip-chip-${d}`}
                  className={`day-chip ${focusedDay === d ? "active" : ""} ${
                    temporal === "today" ? "is-today" : ""
                  } ${temporal === "past" ? "is-past" : ""} ${
                    isDropTarget ? "drag-over-chip" : ""
                  }`}
                  onClick={() => scrollToDay(d)}
                  onDragOver={(e) => {
                    if (!canEdit || !draggedId) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = "move"
                    if (dragOverChipDay !== d) setDragOverChipDay(d)
                  }}
                  onDragLeave={() => {
                    setDragOverChipDay((curr) => (curr === d ? null : curr))
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (draggedId) {
                      moveActivity(draggedId, d)
                      scrollToDay(d)
                    }
                    clearDragState()
                  }}
                >
                  {temporal === "today" && (
                    <span className="today-pulse-dot" aria-hidden="true" />
                  )}
                  <span className="day-chip-label">D{d + 1}</span>
                  <span className="day-chip-date">{info.shortDate}</span>
                  {count > 0 && <span className="day-chip-count">{count}</span>}
                </button>
              )
            })}
          </div>

          {trip.duration_days > 3 && (
            <div className="day-strip-arrows">
              <button
                type="button"
                className="icon-btn"
                aria-label="Scroll timeline left"
                disabled={!canScrollLeft}
                onClick={() => scrollBoardBy(-1)}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Scroll timeline right"
                disabled={!canScrollRight}
                onClick={() => scrollBoardBy(1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}
        </div>
      )}

      <div className={`planner-layout ${drawerOpen ? "" : "drawer-hidden"}`}>
        <div
          className={`kanban-viewport ${canScrollLeft ? "has-left-fade" : ""} ${
            canScrollRight ? "has-right-fade" : ""
          } ${draggedId && trip.duration_days > 3 ? "is-dragging-scrollable" : ""}`}
        >
          {trip.duration_days > 3 && !draggedId && canScrollLeft && (
            <button
              type="button"
              className="kanban-edge-btn left"
              aria-label="Scroll days left"
              onClick={() => scrollBoardBy(-1)}
            >
              <ChevronLeft size={18} />
            </button>
          )}
          {trip.duration_days > 3 && !draggedId && canScrollRight && (
            <button
              type="button"
              className="kanban-edge-btn right"
              aria-label="Scroll days right"
              onClick={() => scrollBoardBy(1)}
            >
              <ChevronRight size={18} />
            </button>
          )}

          {trip.duration_days > 3 && draggedId && (
            <>
              <div
                className={`kanban-edge-glow left ${
                  autoScrollDir === "left" ? "active" : ""
                }`}
                data-testid="kanban-autoscroll-left"
                aria-hidden="true"
              >
                <ChevronLeft size={20} />
              </div>
              <div
                className={`kanban-edge-glow right ${
                  autoScrollDir === "right" ? "active" : ""
                }`}
                data-testid="kanban-autoscroll-right"
                aria-hidden="true"
              >
                <ChevronRight size={20} />
              </div>
            </>
          )}

          <div
            ref={kanbanRef}
            data-testid="planner-kanban"
            className={`kanban ${trip.duration_days > 3 ? "kanban-scroll" : ""} ${
              trip.duration_days === 1
                ? "kanban-single"
                : trip.duration_days === 2
                  ? "kanban-cols-2"
                  : trip.duration_days === 3
                    ? "kanban-cols-3"
                    : ""
            } ${isPanningBoard ? "is-panning" : ""}`}
            onScroll={updateBoardScrollEdges}
            onPointerDown={(e) => {
              if (trip.duration_days <= 3 || e.button !== 0) return
              const target = e.target as HTMLElement
              if (
                target.closest(
                  "article.activity-card, button, select, input, textarea, a, [draggable='true']",
                )
              ) {
                return
              }
              const board = kanbanRef.current
              if (!board) return
              panStateRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startScrollLeft: board.scrollLeft,
              }
              setIsPanningBoard(true)
              if (typeof e.currentTarget.setPointerCapture === "function") {
                e.currentTarget.setPointerCapture(e.pointerId)
              }
            }}
            onPointerMove={(e) => {
              const pan = panStateRef.current
              const board = kanbanRef.current
              if (!pan || !board) return
              const dx = e.clientX - pan.startX
              board.scrollLeft = pan.startScrollLeft - dx
              updateBoardScrollEdges()
            }}
            onPointerUp={() => {
              if (panStateRef.current) {
                panStateRef.current = null
                setIsPanningBoard(false)
              }
            }}
            onPointerCancel={() => {
              if (panStateRef.current) {
                panStateRef.current = null
                setIsPanningBoard(false)
              }
            }}
          >
            {Array.from({ length: trip.duration_days }, (_, d) => {
              const dayInfo = formatDayHeader(trip.start_date, d)
              const temporal = getDayTemporalStatus(dayInfo.isoDate, todayIso)
              const dayActivities = trip.activities.filter(
                (a) => a.day_index === d,
              )
              const dayCost = dayActivities.reduce(
                (sum, a) => sum + Number(a.estimated_cost || 0),
                0,
              )
              const nowLineIdx =
                temporal === "today"
                  ? computeNowLineIndex(dayActivities, nowMinutes)
                  : -1

              return (
                <section
                  key={d}
                  ref={(el) => {
                    if (el) columnRefs.current.set(d, el)
                    else columnRefs.current.delete(d)
                  }}
                  data-testid={`kanban-day-${d}`}
                  className={`kanban-column ${focusedDay === d ? "focused-day" : ""} ${
                    temporal === "today" ? "is-today" : ""
                  } ${temporal === "past" ? "is-past" : ""} ${
                    draggedId && dragOverDay === d ? "drag-over-column" : ""
                  }`}
                  onClick={() => setFocusedDay(d)}
                  onDragOver={(e) => {
                    if (!canEdit || !draggedId) return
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
                        {temporal === "today" && (
                          <span
                            className="today-badge"
                            data-testid="today-column-badge"
                          >
                            <span className="today-pulse-dot" aria-hidden="true" />
                            Today
                          </span>
                        )}
                        {temporal === "past" && (
                          <span className="past-badge" data-testid="past-column-badge">
                            Past
                          </span>
                        )}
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
                    {temporal === "today" && dayActivities.length === 0 && (
                      <div
                        className="now-time-line"
                        data-testid="now-time-line"
                        aria-label={`Current time ${nowLabel}`}
                      >
                        <span className="now-time-dot" aria-hidden="true" />
                        <span className="now-time-label">{nowLabel} · Now</span>
                        <span className="now-time-rule" aria-hidden="true" />
                      </div>
                    )}

                    {dayActivities.map((act, idx) => {
                      const isDragging = draggedId === act.activity_id
                      const dropPos =
                        draggedId &&
                        draggedId !== act.activity_id &&
                        dragOverTarget?.activityId === act.activity_id
                          ? dragOverTarget.position
                          : null
                      const actEndOrStartMins =
                        parseTimeToMinutes(act.end_time || act.start_time)
                      const isPastTodayActivity =
                        temporal === "today" &&
                        actEndOrStartMins !== null &&
                        actEndOrStartMins < nowMinutes
                      return (
                        <div key={act.activity_id} className="activity-slot">
                          {temporal === "today" && nowLineIdx === idx && (
                            <div
                              className="now-time-line"
                              data-testid="now-time-line"
                              aria-label={`Current time ${nowLabel}`}
                            >
                              <span className="now-time-dot" aria-hidden="true" />
                              <span className="now-time-label">
                                {nowLabel} · Now
                              </span>
                              <span className="now-time-rule" aria-hidden="true" />
                            </div>
                          )}
                          <article
                            ref={(el) => {
                              if (el) cardRefs.current.set(act.activity_id, el)
                              else cardRefs.current.delete(act.activity_id)
                            }}
                            className={`activity-card ${
                              selectedActivity?.activity_id === act.activity_id
                                ? "selected-card"
                                : ""
                            } ${!canEdit ? "is-readonly" : ""} ${isDragging ? "dragging" : ""} ${
                              dropPos === "before" ? "drop-before" : ""
                            } ${dropPos === "after" ? "drop-after" : ""} ${
                              justMovedId === act.activity_id ? "just-moved" : ""
                            } ${isPastTodayActivity ? "is-past-activity" : ""}`}
                            draggable={canEdit && !saveDraftMutation.isPending}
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
                              {canEdit && (
                                <span
                                  className="drag-handle"
                                  aria-hidden="true"
                                  title="Drag to reorder or move across days"
                                >
                                  ⠿
                                </span>
                              )}
                              <time>
                                {act.start_time}
                                {act.end_time ? ` – ${act.end_time}` : ""}
                              </time>
                              <span
                                className={`category-tag ${getCategoryTagClass(act.category)}`}
                              >
                                {formatLabelDisplay(act.category)}
                              </span>
                              {canEdit && (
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

                            <p>
                              <MapPin size={12} aria-hidden="true" />
                              <span>
                                {act.location?.address ||
                                  act.location_name ||
                                  trip.destination}
                              </span>
                            </p>

                            {(act.location?.rating != null || act.is_outdoor) && (
                              <div className="activity-place-meta">
                                {act.location?.rating != null && (
                                  <span className="rating-badge">
                                    <Star size={10} fill="currentColor" aria-hidden="true" />
                                    {act.location.rating.toFixed(1)}
                                  </span>
                                )}
                                {act.is_outdoor && (
                                  <span className="outdoor-badge">
                                    <CloudSun size={11} aria-hidden="true" />
                                    Outdoor
                                  </span>
                                )}
                                {act.location?.opening_hours?.[0] && (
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
                                {canEdit && (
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
                                  </>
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

                            {canEdit && trip.duration_days > 1 && (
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
                        </div>
                      )
                    })}

                    {temporal === "today" &&
                      dayActivities.length > 0 &&
                      nowLineIdx === dayActivities.length && (
                        <div
                          className="now-time-line"
                          data-testid="now-time-line"
                          aria-label={`Current time ${nowLabel}`}
                        >
                          <span className="now-time-dot" aria-hidden="true" />
                          <span className="now-time-label">
                            {nowLabel} · Now
                          </span>
                          <span className="now-time-rule" aria-hidden="true" />
                        </div>
                      )}

                    {canEdit && (
                      <button
                        type="button"
                        className={`dropzone ${
                          draggedId && dragOverDropzoneDay === d
                            ? "drag-over-zone"
                            : ""
                        }`}
                        onDragOver={(e) => {
                          if (!draggedId) return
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
                          if (draggedId) {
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
                        {`Add place or activity to Day ${d + 1}`}
                      </button>
                    )}
                  </div>

                  <div className="column-footer">
                    <Clock size={13} />
                    {dayActivities.length > 0
                      ? `${dayActivities[0].start_time} start · ${dayActivities.length} planned`
                      : temporal === "today"
                        ? "Today is open — add your first stop"
                        : "Open day ready for activities"}
                  </div>
                </section>
              )
            })}
          </div>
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
                  {canEdit && (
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
                          rel="noopener noreferrer"
                        >
                          Google Maps <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      )}
                      {selectedActivity.location.website && (
                        <a
                          href={selectedActivity.location.website}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Globe size={11} aria-hidden="true" /> Website
                        </a>
                      )}
                      {selectedActivity.location.menu_url && (
                        <a
                          href={selectedActivity.location.menu_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Menu <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      )}
                      {selectedActivity.location.booking_url && (
                        <a
                          href={selectedActivity.location.booking_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Booking <ExternalLink size={11} aria-hidden="true" />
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
                <MessageSquare size={15} aria-hidden="true" />
              </div>
              <small>
                On {selectedActivity ? selectedActivity.title : "your trip"}
              </small>

              {selectedActivity &&
              isDraftActivityId(selectedActivity.activity_id) ? (
                <p className="muted drawer-comment-notice">
                  Save your trip changes first to post comments on this new
                  activity.
                </p>
              ) : isLoadingComments ? (
                <p
                  className="muted drawer-comment-notice"
                  role="status"
                  aria-live="polite"
                >
                  <Loader2
                    size={13}
                    className="ai-spinner-icon"
                    aria-hidden="true"
                  />{" "}
                  Loading comments…
                </p>
              ) : isErrorComments ? (
                <p className="field-error" role="alert">
                  Could not load comments right now.
                </p>
              ) : comments.length === 0 ? (
                <p className="muted drawer-comment-notice">
                  No notes yet. Start the conversation below.
                </p>
              ) : (
                comments.map((c) => {
                  const createdDate = new Date(c.created_at)
                  const formattedTime = Number.isNaN(createdDate.getTime())
                    ? ""
                    : createdDate.toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                  return (
                    <div className="comment" key={c.comment_id}>
                      <span className="avatar avatar-small">
                        {c.author_name
                          .split(" ")
                          .filter(Boolean)
                          .map((part) => part[0])
                          .join("")
                          .slice(0, 2)
                          .toUpperCase()}
                      </span>
                      <div>
                        <strong>
                          {c.author_name}
                          {formattedTime && (
                            <small title={createdDate.toLocaleString()}>
                              {formattedTime}
                            </small>
                          )}
                        </strong>
                        <p>{c.content}</p>
                      </div>
                    </div>
                  )
                })
              )}

              {commentMutation.isError && (
                <p className="field-error" role="alert">
                  {commentMutation.error instanceof ApiError
                    ? commentMutation.error.message
                    : "Could not post comment. Please try again."}
                </p>
              )}

              {selectedActivity &&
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
                      {commentMutation.isPending ? (
                        <Loader2
                          size={14}
                          className="ai-spinner-icon"
                          aria-hidden="true"
                        />
                      ) : (
                        <ArrowRight size={15} aria-hidden="true" />
                      )}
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
              {mapDay === "all"
                ? `All Trip Days (${focusedDayActivities.length} stops)`
                : `Day ${mapDay + 1} Stops (${focusedDayActivities.length})`}
            </h3>
          </div>
          {routePreviewBox}
          <div className="route-stops route-stops-list">
            {focusedDayActivities.length === 0 ? (
              <p className="muted">
                No stops scheduled for{" "}
                {mapDay === "all" ? "this trip" : `Day ${mapDay + 1}`} yet.
              </p>
            ) : (
              focusedDayActivities.map((act, i) => {
                const isSelected =
                  selectedActivity?.activity_id === act.activity_id
                return (
                  <button
                    type="button"
                    key={act.activity_id}
                    aria-pressed={isSelected}
                    className={`route-stop-btn ${isSelected ? "selected" : ""}`}
                    onClick={() => setSelectedActivityId(act.activity_id)}
                  >
                    <span className="transfer-number">{i + 1}</span>
                    <strong>
                      {mapDay === "all" ? `Day ${act.day_index + 1} · ` : ""}
                      {act.start_time} · {act.title}
                    </strong>
                    <small>
                      {act.location?.address ||
                        act.location_name ||
                        trip.destination}
                      {act.location?.coordinates_estimated
                        ? " (estimated location)"
                        : act.location?.latitude != null &&
                            act.location?.longitude != null
                          ? ` (${act.location.latitude.toFixed(4)}, ${act.location.longitude.toFixed(4)})`
                          : ""}
                    </small>
                  </button>
                )
              })
            )}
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
              <span>— click Save Changes to save your updates.</span>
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
          titleId="leave-confirm-title"
          maxWidth="520px"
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
                disabled={saveDraftMutation.isPending}
                onClick={() => setShowLeaveConfirm(false)}
              >
                Keep Editing
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={saveDraftMutation.isPending}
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

      {canEdit && activityModalDay !== null && (
        <ActivityModal
          trip={trip}
          destinations={destinations}
          initialDayIndex={activityModalDay}
          editingActivity={editingActivity}
          draftMode={canEdit}
          onDraftSave={handleDraftActivitySave}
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

      {canEdit && showEditTrip && (
        <EditTripModal
          trip={trip}
          draftMode={canEdit}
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
          titleId="export-import-title"
          maxWidth="620px"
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
                  Print a formatted itinerary PDF or download and re-import a
                  Trip Fellow JSON file into your trip workspace.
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
                {canEdit && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={importMutation.isPending}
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

      {trip.role === "leader" && showDeleteConfirm && (
        <ModalDialog
          title={`Delete "${trip.title}"?`}
          eyebrow="DELETE TRIP WORKSPACE"
          titleId="delete-trip-confirm-title"
          maxWidth="520px"
          onClose={() => setShowDeleteConfirm(false)}
        >
          <div className="simple-form">
            <p className="muted">
              This will permanently remove this trip and all{" "}
              {trip.activity_count} scheduled{" "}
              {trip.activity_count === 1 ? "activity" : "activities"}.
            </p>
            {deleteTripMutation.isError && (
              <p className="field-error" role="alert">
                {deleteTripMutation.error instanceof ApiError
                  ? deleteTripMutation.error.message
                  : "Could not delete trip right now."}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={deleteTripMutation.isPending}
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
