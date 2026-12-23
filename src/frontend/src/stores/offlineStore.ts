import { create } from "zustand"
import {
  activitiesApi,
  ApiError,
  tripsApi,
  type ActivityCreatePayload,
  type ActivityItem,
  type ActivityUpdatePayload,
  type TripDetail,
  type TripSummary,
} from "@/lib/api"

export const OFFLINE_STORAGE_KEY = "tripfellow_offline_cache_v1"

export type OfflineOpKind =
  | "create_activity"
  | "update_activity"
  | "delete_activity"

export type OfflineOpStatus = "pending" | "synced" | "conflict" | "failed"

export interface OfflineOperation {
  id: string
  tripId: string
  tripTitle: string
  kind: OfflineOpKind
  label: string
  activityId?: string
  createPayload?: ActivityCreatePayload
  updatePayload?: ActivityUpdatePayload
  status: OfflineOpStatus
  errorMessage?: string
  serverActivity?: ActivityItem | null
  createdAt: string
}

interface PersistedOfflineData {
  cachedTrips: TripSummary[]
  cachedDetails: Record<string, TripDetail>
  queue: OfflineOperation[]
  lastSyncedAt: string | null
}

function loadPersistedState(): PersistedOfflineData {
  if (typeof window === "undefined") {
    return { cachedTrips: [], cachedDetails: {}, queue: [], lastSyncedAt: null }
  }
  try {
    const raw = window.localStorage.getItem(OFFLINE_STORAGE_KEY)
    if (!raw) {
      return { cachedTrips: [], cachedDetails: {}, queue: [], lastSyncedAt: null }
    }
    const parsed = JSON.parse(raw) as Partial<PersistedOfflineData>
    return {
      cachedTrips: Array.isArray(parsed.cachedTrips) ? parsed.cachedTrips : [],
      cachedDetails:
        parsed.cachedDetails && typeof parsed.cachedDetails === "object"
          ? parsed.cachedDetails
          : {},
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
      lastSyncedAt:
        typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt : null,
    }
  } catch {
    return { cachedTrips: [], cachedDetails: {}, queue: [], lastSyncedAt: null }
  }
}

function savePersistedState(data: PersistedOfflineData): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Ignore storage quota / private mode errors
  }
}

interface OfflineStoreState extends PersistedOfflineData {
  isOffline: boolean
  isSyncing: boolean
  syncAuthPaused: boolean
  setOffline: (offline: boolean) => void
  cacheTrips: (trips: TripSummary[]) => void
  cacheTripDetail: (trip: TripDetail) => void
  getCachedTrip: (idOrCode: string) => TripDetail | null
  enqueueOperation: (
    op: Omit<OfflineOperation, "id" | "status" | "createdAt">,
  ) => OfflineOperation
  removeOperation: (opId: string) => void
  clearSynced: () => void
  replayQueue: () => Promise<{
    synced: number
    conflicts: number
    failed: number
    authPaused: boolean
  }>
  resolveConflict: (
    opId: string,
    choice: "keep_local" | "use_server",
  ) => Promise<boolean>
  clearAll: () => void
}

const initialPersisted = loadPersistedState()

export const useOfflineStore = create<OfflineStoreState>((set, get) => ({
  ...initialPersisted,
  isOffline:
    typeof navigator !== "undefined" ? navigator.onLine === false : false,
  isSyncing: false,
  syncAuthPaused: false,

  setOffline: (offline) => set({ isOffline: offline }),

  cacheTrips: (trips) => {
    set((state) => {
      const next: PersistedOfflineData = {
        cachedTrips: trips,
        cachedDetails: state.cachedDetails,
        queue: state.queue,
        lastSyncedAt: new Date().toISOString(),
      }
      savePersistedState(next)
      return next
    })
  },

  cacheTripDetail: (trip) => {
    set((state) => {
      const nextDetails = {
        ...state.cachedDetails,
        [trip.trip_id]: trip,
        [trip.trip_code]: trip,
      }
      const next: PersistedOfflineData = {
        cachedTrips: state.cachedTrips,
        cachedDetails: nextDetails,
        queue: state.queue,
        lastSyncedAt: new Date().toISOString(),
      }
      savePersistedState(next)
      return next
    })
  },

  getCachedTrip: (idOrCode) => {
    const details = get().cachedDetails
    if (details[idOrCode]) return details[idOrCode]
    const match = Object.values(details).find(
      (t) => t.trip_id === idOrCode || t.trip_code === idOrCode,
    )
    return match || null
  },

  enqueueOperation: (op) => {
    const created: OfflineOperation = {
      ...op,
      id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      status: "pending",
      createdAt: new Date().toISOString(),
    }
    set((state) => {
      const nextQueue = [...state.queue, created]
      const nextDetails = { ...state.cachedDetails }
      const existingTrip = nextDetails[op.tripId]
      if (existingTrip) {
        let updatedActivities = [...existingTrip.activities]
        if (op.kind === "create_activity" && op.createPayload) {
          const fakeActivity: ActivityItem = {
            activity_id: `offline-${created.id}`,
            trip_id: existingTrip.trip_id,
            location_id: op.createPayload.location_id || null,
            title: op.createPayload.title || "Offline Activity",
            description: op.createPayload.description || null,
            category: op.createPayload.category || "địa điểm tham quan",
            location_name: op.createPayload.location_name || null,
            activity_date: existingTrip.start_date,
            day_index: op.createPayload.day_index ?? 0,
            start_time: op.createPayload.start_time,
            end_time: op.createPayload.end_time || null,
            order_index: updatedActivities.length,
            estimated_cost: op.createPayload.estimated_cost ?? 0,
            is_outdoor: Boolean(op.createPayload.is_outdoor),
            transit_distance_km: null,
            transit_duration_mins: null,
            version: 1,
            created_at: created.createdAt,
            updated_at: created.createdAt,
            comments_count: 0,
            location: null,
          }
          updatedActivities = [...updatedActivities, fakeActivity]
        } else if (
          op.kind === "update_activity" &&
          op.activityId &&
          op.updatePayload
        ) {
          updatedActivities = updatedActivities.map((a) =>
            a.activity_id === op.activityId
              ? {
                  ...a,
                  title: op.updatePayload?.title ?? a.title,
                  start_time: op.updatePayload?.start_time ?? a.start_time,
                  end_time:
                    op.updatePayload?.end_time !== undefined
                      ? op.updatePayload.end_time
                      : a.end_time,
                  description:
                    op.updatePayload?.description !== undefined
                      ? op.updatePayload.description
                      : a.description,
                }
              : a,
          )
        } else if (op.kind === "delete_activity" && op.activityId) {
          updatedActivities = updatedActivities.filter(
            (a) => a.activity_id !== op.activityId,
          )
        }
        const patchedTrip: TripDetail = {
          ...existingTrip,
          activities: updatedActivities,
          activity_count: updatedActivities.length,
        }
        nextDetails[existingTrip.trip_id] = patchedTrip
        nextDetails[existingTrip.trip_code] = patchedTrip
      }

      const persisted: PersistedOfflineData = {
        cachedTrips: state.cachedTrips,
        cachedDetails: nextDetails,
        queue: nextQueue,
        lastSyncedAt: state.lastSyncedAt,
      }
      savePersistedState(persisted)
      return persisted
    })
    return created
  },

  removeOperation: (opId) => {
    set((state) => {
      const nextQueue = state.queue.filter((item) => item.id !== opId)
      const persisted: PersistedOfflineData = {
        cachedTrips: state.cachedTrips,
        cachedDetails: state.cachedDetails,
        queue: nextQueue,
        lastSyncedAt: state.lastSyncedAt,
      }
      savePersistedState(persisted)
      return persisted
    })
  },

  clearSynced: () => {
    set((state) => {
      const nextQueue = state.queue.filter((item) => item.status !== "synced")
      const persisted: PersistedOfflineData = {
        cachedTrips: state.cachedTrips,
        cachedDetails: state.cachedDetails,
        queue: nextQueue,
        lastSyncedAt: state.lastSyncedAt,
      }
      savePersistedState(persisted)
      return persisted
    })
  },

  replayQueue: async () => {
    const state = get()
    if (state.isSyncing) {
      return { synced: 0, conflicts: 0, failed: 0, authPaused: false }
    }
    set({ isSyncing: true, syncAuthPaused: false })

    let synced = 0
    let conflicts = 0
    let failed = 0
    let authPaused = false
    const touchedTripIds = new Set<string>()
    const nextQueue = [...get().queue]

    for (let i = 0; i < nextQueue.length; i++) {
      const op = nextQueue[i]
      if (op.status !== "pending") continue
      try {
        if (op.kind === "create_activity" && op.createPayload) {
          await activitiesApi.create(op.tripId, op.createPayload)
        } else if (
          op.kind === "update_activity" &&
          op.activityId &&
          op.updatePayload
        ) {
          await activitiesApi.update(op.tripId, op.activityId, op.updatePayload)
        } else if (op.kind === "delete_activity" && op.activityId) {
          await activitiesApi.delete(op.tripId, op.activityId)
        }
        nextQueue[i] = { ...op, status: "synced", errorMessage: undefined }
        touchedTripIds.add(op.tripId)
        synced++
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 409) {
            let serverActivity: ActivityItem | null = null
            try {
              const latestTrip = await tripsApi.get(op.tripId)
              serverActivity =
                latestTrip.activities.find(
                  (a) => a.activity_id === op.activityId,
                ) || null
            } catch {
              // ignore fetch failure
            }
            nextQueue[i] = {
              ...op,
              status: "conflict",
              errorMessage: err.message,
              serverActivity,
            }
            conflicts++
          } else if (err.status === 401) {
            authPaused = true
            nextQueue[i] = {
              ...op,
              errorMessage: "Session expired. Please sign in again to resume sync.",
            }
            break
          } else {
            nextQueue[i] = {
              ...op,
              status: "failed",
              errorMessage: err.message,
            }
            failed++
          }
        } else {
          // Still offline or network failure — stop replaying remaining ops
          break
        }
      }
    }

    const updatedDetails = { ...get().cachedDetails }
    for (const tripId of touchedTripIds) {
      try {
        const fresh = await tripsApi.get(tripId)
        updatedDetails[fresh.trip_id] = fresh
        updatedDetails[fresh.trip_code] = fresh
      } catch {
        // ignore
      }
    }

    const lastSyncedAt =
      synced > 0 ? new Date().toISOString() : get().lastSyncedAt
    const persisted: PersistedOfflineData = {
      cachedTrips: get().cachedTrips,
      cachedDetails: updatedDetails,
      queue: nextQueue,
      lastSyncedAt,
    }
    savePersistedState(persisted)
    set({
      ...persisted,
      isSyncing: false,
      syncAuthPaused: authPaused,
    })
    return { synced, conflicts, failed, authPaused }
  },

  resolveConflict: async (opId, choice) => {
    const op = get().queue.find((item) => item.id === opId)
    if (!op || op.status !== "conflict") return false

    try {
      const latestTrip = await tripsApi.get(op.tripId)
      if (
        choice === "keep_local" &&
        op.kind === "update_activity" &&
        op.activityId &&
        op.updatePayload
      ) {
        const serverAct = latestTrip.activities.find(
          (a) => a.activity_id === op.activityId,
        )
        if (serverAct) {
          await activitiesApi.update(op.tripId, op.activityId, {
            ...op.updatePayload,
            version: serverAct.version,
          })
        }
      }

      const refreshedTrip = await tripsApi.get(op.tripId)
      set((state) => {
        const nextQueue = state.queue.map((item) =>
          item.id === opId
            ? {
                ...item,
                status: "synced" as OfflineOpStatus,
                errorMessage: undefined,
              }
            : item,
        )
        const nextDetails = {
          ...state.cachedDetails,
          [refreshedTrip.trip_id]: refreshedTrip,
          [refreshedTrip.trip_code]: refreshedTrip,
        }
        const persisted: PersistedOfflineData = {
          cachedTrips: state.cachedTrips,
          cachedDetails: nextDetails,
          queue: nextQueue,
          lastSyncedAt: new Date().toISOString(),
        }
        savePersistedState(persisted)
        return persisted
      })
      return true
    } catch {
      return false
    }
  },

  clearAll: () => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(OFFLINE_STORAGE_KEY)
      } catch {
        // ignore
      }
    }
    set({
      cachedTrips: [],
      cachedDetails: {},
      queue: [],
      lastSyncedAt: null,
      isSyncing: false,
      syncAuthPaused: false,
    })
  },
}))
