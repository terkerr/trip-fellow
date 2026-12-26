import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ActivityModal } from "@/components/schedule/ActivityModal"
import { AiItineraryModal } from "@/components/schedule/AiItineraryModal"
import { CreateTripModal } from "@/components/schedule/CreateTripModal"
import { EditTripModal } from "@/components/schedule/EditTripModal"
import {
  activitiesApi,
  ApiError,
  locationsApi,
  plannerExtensionsApi,
  tripsApi,
  type DestinationSummary,
  type LocationItem,
  type TripDetail,
} from "@/lib/api"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    locationsApi: {
      ...actual.locationsApi,
      list: vi.fn(),
    },
    tripsApi: {
      ...actual.tripsApi,
      create: vi.fn(),
      update: vi.fn(),
    },
    activitiesApi: {
      ...actual.activitiesApi,
      create: vi.fn(),
      update: vi.fn(),
    },
    plannerExtensionsApi: {
      ...actual.plannerExtensionsApi,
      aiGenerate: vi.fn(),
      aiImport: vi.fn(),
    },
  }
})

const destinations: DestinationSummary[] = [
  {
    city: "Đà Lạt",
    city_slug: "dalat",
    cover_image: "/images/dalat.svg",
    total_places: 20,
    labels: ["cafe", "địa điểm tham quan"],
  },
]

const catalogPlace: LocationItem = {
  location_id: "loc-1",
  city: "Đà Lạt",
  city_slug: "dalat",
  label: "cafe",
  name: "Tiệm Cà Phê Túi Mơ To",
  rating: 4.6,
  review_count: 1200,
  address: "Hẻm 31 Sào Nam, Đà Lạt",
  opening_hours: ["07:45 - 21:45"],
  phone_number: null,
  website: null,
  menu_url: null,
  booking_url: null,
  booking_time: null,
  google_maps_url: "https://maps.google.com/?q=tui+mo+to",
  description: "Pine hill coffee spot.",
  latitude: 11.945,
  longitude: 108.46,
  is_catalog: true,
  created_at: "2026-12-01T00:00:00Z",
}

const sampleTrip: TripDetail = {
  trip_id: "trip-1",
  trip_code: "12345678",
  created_by: "u1",
  title: "Đà Lạt 3 ngày",
  destination: "Đà Lạt",
  destination_slug: "dalat",
  description: "Relaxing trip",
  start_date: "2027-02-01",
  end_date: "2027-02-03",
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
  estimated_activities_cost: 60000,
  members: [],
  activities: [
    {
      activity_id: "act-1",
      trip_id: "trip-1",
      location_id: "loc-1",
      title: "Morning Coffee",
      description: null,
      category: "cafe",
      location_name: "Tiệm Cà Phê Túi Mơ To",
      activity_date: "2027-02-01",
      day_index: 0,
      start_time: "08:00",
      end_time: "09:30",
      order_index: 0,
      estimated_cost: 60000,
      is_outdoor: false,
      transit_distance_km: 0,
      transit_duration_mins: 0,
      version: 1,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z",
      comments_count: 0,
      location: catalogPlace,
    },
  ],
}

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(locationsApi.list).mockResolvedValue([catalogPlace])
})

describe("Schedule Modals (CreateTripModal, ActivityModal, EditTripModal, AiItineraryModal)", () => {
  it("[normal] creates a trip from catalog places and switches to manual empty schedule", async () => {
    const user = userEvent.setup()
    const onCreated = vi.fn()
    vi.mocked(tripsApi.create).mockResolvedValueOnce(sampleTrip)

    wrap(
      <CreateTripModal
        destinations={destinations}
        onClose={vi.fn()}
        onCreated={onCreated}
      />,
    )

    expect(await screen.findByText("Tiệm Cà Phê Túi Mơ To")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Đà Lạt \(20\)/i }))
    await user.click(screen.getByRole("button", { name: /^Cafe$/i }))
    await user.click(screen.getByRole("button", { name: /Add to Day 1/i }))
    await user.click(screen.getByRole("button", { name: /Add again \(1\)/i }))
    await user.click(screen.getAllByRole("button", { name: /Remove Tiệm Cà Phê/i })[0])
    await user.type(screen.getByPlaceholderText(/Đà Lạt 3 ngày/i), "Đà Lạt Chill")
    await user.click(screen.getByRole("button", { name: /Empty Schedule/i }))
    expect(screen.getAllByText(/Empty day column ready/i)).toHaveLength(3)
    await user.click(screen.getByRole("button", { name: /Pick from Place Catalog/i }))
    await user.click(screen.getByRole("button", { name: /Create Trip with 1 Activities/i }))

    await waitFor(() => {
      expect(tripsApi.create).toHaveBeenCalled()
      expect(onCreated).toHaveBeenCalledWith(sampleTrip, false)
    })

    // Editing an existing activity + unlinking catalog place
    vi.mocked(activitiesApi.update).mockResolvedValueOnce(sampleTrip.activities[0])
    const onSavedEdit = vi.fn()
    wrap(
      <ActivityModal
        trip={sampleTrip}
        destinations={destinations}
        initialDayIndex={0}
        editingActivity={sampleTrip.activities[0]}
        onClose={vi.fn()}
        onSaved={onSavedEdit}
      />,
    )
    await user.click(screen.getByRole("button", { name: /Unlink/i }))
    await user.click(screen.getByRole("button", { name: /Save Changes/i }))
    await waitFor(() => {
      expect(activitiesApi.update).toHaveBeenCalledWith(
        "trip-1",
        "act-1",
        expect.objectContaining({ clear_location: true }),
      )
    })
  })

  it("[normal] picks catalog place, warns on overlap, saves activity, and updates trip via EditTripModal", async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    vi.mocked(activitiesApi.create).mockResolvedValueOnce(sampleTrip.activities[0])

    wrap(
      <ActivityModal
        trip={sampleTrip}
        destinations={destinations}
        initialDayIndex={0}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    )

    expect(await screen.findByText("Tiệm Cà Phê Túi Mơ To")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Use this place/i }))
    // Default start_time 09:00 overlaps existing 08:00-09:30 -> warning banner shown!
    expect(screen.getByText(/Schedule overlap on Day 1/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Add to Schedule/i }))

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(sampleTrip.activities[0], 1)
    })

    // EditTripModal update flow
    const onUpdated = vi.fn()
    vi.mocked(tripsApi.update).mockResolvedValueOnce({ ...sampleTrip, title: "Renamed Trip" })
    wrap(<EditTripModal trip={sampleTrip} onClose={vi.fn()} onUpdated={onUpdated} />)
    const titleInput = screen.getByDisplayValue("Đà Lạt 3 ngày")
    await user.clear(titleInput)
    await user.type(titleInput, "Renamed Trip")
    await user.click(screen.getByRole("button", { name: /Save Trip Changes/i }))

    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ title: "Renamed Trip" }))
    })
  })

  it("[bva] generates AI draft, toggles selective items (0 disables import), and imports subset", async () => {
    const user = userEvent.setup()
    const onImported = vi.fn()
    vi.mocked(plannerExtensionsApi.aiGenerate).mockResolvedValueOnce({
      prompt_id: "p-1",
      provider: "catalog_planner",
      destination: "Đà Lạt",
      duration_days: 3,
      budget: 5000000,
      travel_style: "Slow & local",
      total_estimated_cost: 200000,
      summary: "Generated 2 stops",
      items: [
        {
          draft_id: "d1",
          day_index: 0,
          start_time: "08:30",
          end_time: "10:30",
          title: "AI Stop 1",
          location_id: null,
          location_name: "Đà Lạt",
          category: "cafe",
          estimated_cost: 100000,
          description: "Stop 1",
          is_outdoor: false,
        },
        {
          draft_id: "d2",
          day_index: 1,
          start_time: "14:00",
          end_time: "16:00",
          title: "AI Stop 2",
          location_id: null,
          location_name: "Đà Lạt",
          category: "địa điểm tham quan",
          estimated_cost: 100000,
          description: "Stop 2",
          is_outdoor: true,
        },
      ],
    })
    vi.mocked(plannerExtensionsApi.aiImport).mockResolvedValueOnce(sampleTrip)

    wrap(<AiItineraryModal trip={sampleTrip} onClose={vi.fn()} onImported={onImported} />)
    await user.click(screen.getByRole("button", { name: /Generate AI Itinerary/i }))

    expect(await screen.findByText(/AI Stop 1/i)).toBeInTheDocument()

    // BVA: Uncheck all disables Import button and shows message
    await user.click(screen.getByRole("button", { name: /Uncheck all/i }))
    expect(screen.getByText(/Select at least 1 activity/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Import 0 Selected/i })).toBeDisabled()

    // Re-check only 1 item and import in Replace mode
    await user.click(screen.getByRole("checkbox", { name: /AI Stop 1/i }))
    await user.click(screen.getByLabelText(/Replace existing itinerary/i))
    await user.click(screen.getByRole("button", { name: /Import 1 Selected/i }))

    await waitFor(() => {
      expect(plannerExtensionsApi.aiImport).toHaveBeenCalledWith(
        "trip-1",
        expect.objectContaining({ mode: "replace", items: [expect.objectContaining({ title: "AI Stop 1" })] }),
      )
      expect(onImported).toHaveBeenCalled()
    })
  })

  it("[error] validates invalid end_time <= start_time, offline queueing, and AI server errors", async () => {
    const user = userEvent.setup()
    const onQueueOffline = vi.fn()
    const first = wrap(
      <ActivityModal
        trip={sampleTrip}
        destinations={destinations}
        initialDayIndex={0}
        isOffline={true}
        onQueueOffline={onQueueOffline}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    await user.type(screen.getByPlaceholderText(/Pick from catalog/i), "Offline Stop")
    const endTimeInput = screen.getByLabelText(/End time/i)
    await user.type(endTimeInput, "08:00") // earlier than default 09:00
    expect(screen.getByText(/End time must be after start time/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Queue Offline Change/i })).toBeDisabled()

    await user.clear(endTimeInput)
    await user.type(endTimeInput, "10:30")
    await user.click(screen.getByRole("button", { name: /Queue Offline Change/i }))
    expect(onQueueOffline).toHaveBeenCalledWith(
      "create_activity",
      expect.objectContaining({ title: "Offline Stop" }),
    )
    first.unmount()

    // AI client validation (blank destination, invalid days=0) + server error (429 rate limit)
    vi.mocked(plannerExtensionsApi.aiGenerate).mockRejectedValueOnce(
      new ApiError("Daily AI generation limit reached.", 429),
    )
    const second = wrap(<AiItineraryModal trip={sampleTrip} onClose={vi.fn()} onImported={vi.fn()} />)
    const destInput = screen.getByLabelText(/^Destination$/i)
    await user.clear(destInput)
    await user.click(screen.getByRole("button", { name: /Generate AI Itinerary/i }))
    expect(screen.getByRole("alert")).toHaveTextContent(/Please enter a destination/i)

    await user.type(destInput, "Đà Lạt")
    const daysInput = screen.getByLabelText(/Days \(trip has/i)
    await user.clear(daysInput)
    await user.type(daysInput, "0")
    await user.click(screen.getByRole("button", { name: /Generate AI Itinerary/i }))
    expect(screen.getByRole("alert")).toHaveTextContent(/between 1 and 30 days/i)

    await user.clear(daysInput)
    await user.type(daysInput, "3")
    await user.type(screen.getByLabelText(/Custom preferences/i), "Local cafes")
    await user.selectOptions(screen.getByLabelText(/Travel vibe/i), "Food & hidden gems")
    await user.click(screen.getByRole("button", { name: /Generate AI Itinerary/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Daily AI generation limit/i)
    second.unmount()

    // EditTripModal inverted date validation, field edits & server error
    vi.mocked(tripsApi.update).mockRejectedValueOnce(new ApiError("Version conflict", 409))
    wrap(<EditTripModal trip={sampleTrip} onClose={vi.fn()} onUpdated={vi.fn()} />)
    const startInput = screen.getByLabelText(/Start date/i)
    const endInput = screen.getByLabelText(/End date/i)
    await user.clear(endInput)
    await user.type(endInput, "2027-01-01")
    expect(screen.getByRole("alert")).toHaveTextContent(/End date must be on or after start date/i)
    await user.clear(startInput)
    await user.type(startInput, "2027-01-01")
    await user.clear(screen.getByLabelText(/Destination/i))
    await user.type(screen.getByLabelText(/Destination/i), "Huế")
    await user.clear(screen.getByLabelText(/^Budget$/i))
    await user.type(screen.getByLabelText(/^Budget$/i), "9000000")
    await user.selectOptions(screen.getByLabelText(/^Currency$/i), "USD")
    await user.selectOptions(screen.getByLabelText(/^Travel style$/i), "Culture & discovery")
    await user.type(screen.getByLabelText(/^Notes$/i), "Updated notes")
    await user.click(screen.getByRole("button", { name: /Save Trip Changes/i }))
    expect(await screen.findByText(/Version conflict/i)).toBeInTheDocument()
  })

  it("[normal] renders AI loading animation stage while generating draft and CreateTripModal AI overlay", async () => {
    const user = userEvent.setup()
    let resolveGenerate!: (value: unknown) => void
    vi.mocked(plannerExtensionsApi.aiGenerate).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveGenerate = resolve
      }) as never,
    )

    const aiView = wrap(<AiItineraryModal trip={sampleTrip} onClose={vi.fn()} onImported={vi.fn()} />)
    await user.click(screen.getByRole("button", { name: /Generate AI Itinerary/i }))
    expect(await screen.findByTestId("ai-loading-stage")).toBeInTheDocument()
    expect(screen.getByText(/Analyzing destination/i)).toBeInTheDocument()

    resolveGenerate({
      prompt_id: "p-anim",
      provider: "catalog_planner",
      destination: "Đà Lạt",
      duration_days: 3,
      budget: 5000000,
      travel_style: "Slow & local",
      total_estimated_cost: 0,
      summary: "Animated draft",
      items: [],
    })
    expect(await screen.findByText(/Animated draft/i)).toBeInTheDocument()
    aiView.unmount()

    let resolveCreate!: (value: unknown) => void
    vi.mocked(tripsApi.create).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreate = resolve
      }) as never,
    )
    wrap(
      <CreateTripModal
        destinations={destinations}
        onClose={vi.fn()}
        onCreated={vi.fn()}
      />,
    )
    await user.type(screen.getByPlaceholderText(/Đà Lạt 3 ngày/i), "AI Launch Trip")
    await user.click(screen.getByLabelText(/Open AI Itinerary Studio/i))
    await user.click(screen.getByRole("button", { name: /Create Trip Workspace/i }))
    expect(await screen.findByTestId("create-trip-ai-overlay")).toBeInTheDocument()
    expect(screen.getByText(/launching AI Studio/i)).toBeInTheDocument()
    resolveCreate(sampleTrip)
  })
})
