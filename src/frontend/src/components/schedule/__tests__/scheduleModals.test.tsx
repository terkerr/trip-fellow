import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ActivityModal } from "@/components/schedule/ActivityModal"
import { CreateTripModal } from "@/components/schedule/CreateTripModal"
import { EditTripModal } from "@/components/schedule/EditTripModal"
import {
  activitiesApi,
  ApiError,
  locationsApi,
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
  coordinates_estimated: false,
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
  link_requires_approval: true,
  is_public: false,
  version: 1,
  created_at: "2026-12-20T00:00:00Z",
  updated_at: "2026-12-20T00:00:00Z",
  status: "Upcoming",
  role: "leader",
  member_count: 1,
  activity_count: 1,
  estimated_activities_cost: 60000,
  my_spent: 0,
  total_spent: 0,
  expense_count: 0,
  members: [],
  pending_requests: [],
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

describe("Schedule Modals (CreateTripModal, ActivityModal, EditTripModal)", () => {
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

  it("[bva] validates invalid end_time <= start_time in ActivityModal and inverted dates in EditTripModal", async () => {
    const user = userEvent.setup()
    const first = wrap(
      <ActivityModal
        trip={sampleTrip}
        destinations={destinations}
        initialDayIndex={0}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    await user.type(screen.getByPlaceholderText(/Pick from catalog/i), "Morning Stop")
    const endTimeInput = screen.getByLabelText(/End time/i)
    await user.type(endTimeInput, "08:00") // earlier than default 09:00
    expect(screen.getByText(/End time must be after start time/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Add to Schedule/i })).toBeDisabled()
    first.unmount()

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

  it("[error] reports server error when trip creation fails", async () => {
    const user = userEvent.setup()
    vi.mocked(tripsApi.create).mockRejectedValueOnce(new ApiError("Failed to create trip.", 500))
    wrap(
      <CreateTripModal
        destinations={destinations}
        onClose={vi.fn()}
        onCreated={vi.fn()}
      />,
    )
    await user.type(screen.getByPlaceholderText(/Đà Lạt 3 ngày/i), "Error Trip")
    await user.click(screen.getByRole("button", { name: /Empty Schedule/i }))
    await user.click(screen.getByRole("button", { name: /Create Trip Workspace/i }))
    expect(await screen.findByText(/Failed to create trip/i)).toBeInTheDocument()
  })
})
