import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  activitiesApi,
  ApiError,
  tripsApi,
  type TripDetail,
} from "@/lib/api"
import { OFFLINE_STORAGE_KEY, useOfflineStore } from "@/stores/offlineStore"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    activitiesApi: {
      ...actual.activitiesApi,
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    tripsApi: {
      ...actual.tripsApi,
      get: vi.fn(),
    },
  }
})

const sampleTrip: TripDetail = {
  trip_id: "trip-1",
  trip_code: "12345678",
  created_by: "u-1",
  title: "Đà Lạt Cached",
  destination: "Đà Lạt",
  destination_slug: "dalat",
  description: null,
  start_date: "2027-01-10",
  end_date: "2027-01-12",
  duration_days: 3,
  total_budget: 5000000,
  base_currency: "VND",
  travel_style: "Slow & local",
  cover_image: "/images/dalat.svg",
  invite_token: "inv-1",
  is_public: false,
  version: 1,
  created_at: "2026-12-20T00:00:00Z",
  updated_at: "2026-12-20T00:00:00Z",
  status: "Upcoming",
  role: "leader",
  member_count: 1,
  activity_count: 1,
  estimated_activities_cost: 50000,
  members: [],
  activities: [
    {
      activity_id: "act-1",
      trip_id: "trip-1",
      location_id: null,
      title: "Morning Pho",
      description: null,
      category: "quán ăn",
      location_name: "Dalat",
      activity_date: "2027-01-10",
      day_index: 0,
      start_time: "08:00",
      end_time: "09:00",
      order_index: 0,
      estimated_cost: 50000,
      is_outdoor: false,
      transit_distance_km: null,
      transit_duration_mins: null,
      version: 1,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z",
      comments_count: 0,
      location: null,
    },
  ],
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  useOfflineStore.getState().clearAll()
  useOfflineStore.getState().setOffline(false)
})

describe("Offline Cache & Reconnection Sync Store (UC 2.18 & UC 2.26)", () => {
  it("[normal] caches trip details, queues offline mutations, and replays cleanly on reconnect", async () => {
    const store = useOfflineStore.getState()
    store.cacheTrips([sampleTrip])
    store.cacheTripDetail(sampleTrip)
    expect(store.getCachedTrip("trip-1")?.title).toBe("Đà Lạt Cached")
    expect(store.getCachedTrip("12345678")?.trip_id).toBe("trip-1")

    // Queue create, update, and delete while offline
    store.setOffline(true)
    store.enqueueOperation({
      tripId: "trip-1",
      tripTitle: sampleTrip.title,
      kind: "create_activity",
      label: 'Add "Offline Cafe"',
      createPayload: {
        title: "Offline Cafe",
        day_index: 0,
        start_time: "10:00",
      },
    })
    store.enqueueOperation({
      tripId: "trip-1",
      tripTitle: sampleTrip.title,
      kind: "update_activity",
      label: 'Edit "Morning Pho"',
      activityId: "act-1",
      updatePayload: { title: "Morning Pho Updated", version: 1 },
    })

    // Persisted in localStorage
    const raw = window.localStorage.getItem(OFFLINE_STORAGE_KEY)
    expect(raw).toContain("Offline Cafe")
    expect(useOfflineStore.getState().getCachedTrip("trip-1")?.activities).toHaveLength(2)

    vi.mocked(activitiesApi.create).mockResolvedValueOnce(sampleTrip.activities[0])
    vi.mocked(activitiesApi.update).mockResolvedValueOnce(sampleTrip.activities[0])
    vi.mocked(tripsApi.get).mockResolvedValueOnce(sampleTrip)

    store.setOffline(false)
    const result = await useOfflineStore.getState().replayQueue()
    expect(result).toEqual({ synced: 2, conflicts: 0, failed: 0, authPaused: false })

    useOfflineStore.getState().clearSynced()
    expect(useOfflineStore.getState().queue).toHaveLength(0)
  })

  it("[bva] handles cache misses, empty queue replay, delete queueing, and removeOperation", async () => {
    expect(useOfflineStore.getState().getCachedTrip("nonexistent")).toBeNull()
    const emptyReplay = await useOfflineStore.getState().replayQueue()
    expect(emptyReplay.synced).toBe(0)

    useOfflineStore.getState().cacheTripDetail(sampleTrip)
    const op = useOfflineStore.getState().enqueueOperation({
      tripId: "trip-1",
      tripTitle: sampleTrip.title,
      kind: "delete_activity",
      label: 'Delete "Morning Pho"',
      activityId: "act-1",
    })
    expect(useOfflineStore.getState().getCachedTrip("trip-1")?.activities).toHaveLength(0)

    useOfflineStore.getState().removeOperation(op.id)
    expect(useOfflineStore.getState().queue).toHaveLength(0)
  })

  it("[error] handles 409 conflicts (Keep Local & Use Server), 401 session pause, and 404 deleted targets", async () => {
    useOfflineStore.getState().cacheTripDetail(sampleTrip)

    // 1. 409 conflict -> Keep Local
    const conflictOp = useOfflineStore.getState().enqueueOperation({
      tripId: "trip-1",
      tripTitle: sampleTrip.title,
      kind: "update_activity",
      label: 'Edit "Morning Pho"',
      activityId: "act-1",
      updatePayload: { title: "Local Edit", version: 1 },
    })

    const remoteV2: TripDetail = {
      ...sampleTrip,
      activities: [{ ...sampleTrip.activities[0], title: "Server Edit", version: 2 }],
    }
    vi.mocked(activitiesApi.update).mockRejectedValueOnce(new ApiError("Version conflict", 409))
    vi.mocked(tripsApi.get).mockResolvedValueOnce(remoteV2)

    const replay1 = await useOfflineStore.getState().replayQueue()
    expect(replay1.conflicts).toBe(1)
    expect(useOfflineStore.getState().queue[0].status).toBe("conflict")

    // Resolve with Keep Local -> fetches latest version 2 and re-PATCHes
    vi.mocked(tripsApi.get).mockResolvedValueOnce(remoteV2).mockResolvedValueOnce(remoteV2)
    vi.mocked(activitiesApi.update).mockResolvedValueOnce({
      ...remoteV2.activities[0],
      title: "Local Edit",
      version: 3,
    })
    const okLocal = await useOfflineStore.getState().resolveConflict(conflictOp.id, "keep_local")
    expect(okLocal).toBe(true)
    expect(activitiesApi.update).toHaveBeenLastCalledWith(
      "trip-1",
      "act-1",
      expect.objectContaining({ title: "Local Edit", version: 2 }),
    )

    // 2. 404 target deleted -> failed status
    useOfflineStore.getState().clearSynced()
    useOfflineStore.getState().enqueueOperation({
      tripId: "trip-deleted",
      tripTitle: "Deleted Trip",
      kind: "delete_activity",
      label: "Delete missing",
      activityId: "act-missing",
    })
    vi.mocked(activitiesApi.delete).mockRejectedValueOnce(new ApiError("Not found", 404))
    const replay2 = await useOfflineStore.getState().replayQueue()
    expect(replay2.failed).toBe(1)

    // 3. 401 session expired -> authPaused
    useOfflineStore.getState().clearAll()
    useOfflineStore.getState().enqueueOperation({
      tripId: "trip-1",
      tripTitle: sampleTrip.title,
      kind: "create_activity",
      label: "Add while expired",
      createPayload: { title: "Blocked", day_index: 0, start_time: "11:00" },
    })
    vi.mocked(activitiesApi.create).mockRejectedValueOnce(new ApiError("Unauthorized", 401))
    const replay3 = await useOfflineStore.getState().replayQueue()
    expect(replay3.authPaused).toBe(true)
    expect(useOfflineStore.getState().syncAuthPaused).toBe(true)
  })
})
