import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AiCreateTripModal } from "@/components/ai/AiCreateTripModal"
import { ActivityModal } from "@/components/schedule/ActivityModal"
import { CreateTripChoiceModal } from "@/components/schedule/CreateTripChoiceModal"
import { CreateTripModal } from "@/components/schedule/CreateTripModal"
import { EditTripModal } from "@/components/schedule/EditTripModal"
import { ImportTripModal } from "@/components/schedule/ImportTripModal"
import {
  isDialogBackdropEvent,
  ModalDialog,
} from "@/components/schedule/ModalDialog"
import {
  activitiesApi,
  aiApi,
  ApiError,
  locationsApi,
  tripsApi,
  type DestinationSummary,
  type GenerateItineraryResponse,
  type LocationItem,
  type TripDetail,
} from "@/lib/api"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    aiApi: {
      ...actual.aiApi,
      getStatus: vi.fn(),
      getCities: vi.fn(),
      generateItinerary: vi.fn(),
      confirmTrip: vi.fn(),
    },
    locationsApi: {
      ...actual.locationsApi,
      list: vi.fn(),
      create: vi.fn(),
    },
    tripsApi: {
      ...actual.tripsApi,
      create: vi.fn(),
      createFromImport: vi.fn(),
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
  vi.mocked(aiApi.getStatus).mockResolvedValue({
    configured: true,
    model: "gemini-2.5-flash",
    message: "Configured",
  })
  vi.mocked(aiApi.getCities).mockResolvedValue([
    { city: "Huế", city_slug: "hue", data_file: "Hue.json" },
    { city: "Đà Lạt", city_slug: "dalat", data_file: "DaLat.json" },
  ])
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

  it("[normal] supports header Back navigation in CreateTripModal and AiCreateTripModal (form & preview) without closing on interior whitespace click", async () => {
    const user = userEvent.setup()
    const onManualBack = vi.fn()
    const manualRender = wrap(
      <CreateTripModal
        destinations={destinations}
        onBack={onManualBack}
        onClose={vi.fn()}
        onCreated={vi.fn()}
      />,
    )

    await user.click(screen.getByRole("button", { name: /Back to creation options/i }))
    expect(onManualBack).toHaveBeenCalledTimes(1)
    manualRender.unmount()

    const onAiBack = vi.fn()
    const onAiClose = vi.fn()
    const generatedPreview: GenerateItineraryResponse = {
      title: "Hue Heritage 3 Days",
      city: "Huế",
      data_file: "Hue.json",
      start_date: "2027-03-01",
      duration_days: 3,
      budget: 5000000,
      currency: "VND",
      travelers_group: "families",
      travel_pace: "balanced",
      summary: "Relaxed family itinerary",
      unmet_hard_constraints: [],
      notes: null,
      days: [
        {
          day_number: 1,
          day_index: 0,
          date: "2027-03-01",
          title: "Imperial Citadel",
          summary: "Historic highlights",
          activities: [],
        },
      ],
    }
    vi.mocked(aiApi.generateItinerary).mockResolvedValueOnce(generatedPreview)

    wrap(
      <AiCreateTripModal
        destinations={destinations}
        onBack={onAiBack}
        onClose={onAiClose}
        onCreated={vi.fn()}
      />,
    )

    // Clicking empty whitespace inside modal-surface must NOT close the modal
    fireEvent.mouseDown(screen.getByTestId("modal-surface"))
    fireEvent.click(screen.getByTestId("modal-surface"))
    expect(onAiClose).not.toHaveBeenCalled()

    // Header back button on form step navigates back to CreateTripChoiceModal
    await user.click(screen.getByRole("button", { name: /Back to creation options/i }))
    expect(onAiBack).toHaveBeenCalledTimes(1)

    // Generate itinerary -> preview step -> header back returns to form step instead of calling onBack
    await user.type(screen.getByLabelText(/Describe your trip/i), "Family trip to Hue")
    await user.click(screen.getByRole("button", { name: /Generate Itinerary/i }))
    expect(await screen.findByText(/Hue Heritage 3 Days/i)).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Back to trip preferences/i }))
    expect(screen.getByRole("button", { name: /Generate Itinerary/i })).toBeInTheDocument()
    expect(onAiBack).toHaveBeenCalledTimes(1)
    expect(onAiClose).not.toHaveBeenCalled()
  })

  it("[bva] closes ModalDialog only on true outside backdrop clicks and ignores border, inside, drag-out, and disabled Back clicks", async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    const onClose = vi.fn()

    const { container } = render(
      <ModalDialog
        title="Hitbox Test"
        eyebrow="DIALOG"
        onBack={onBack}
        backLabel="Go back"
        backDisabled
        onClose={onClose}
      >
        <div className="simple-form">Body</div>
      </ModalDialog>,
    )

    const backBtn = screen.getByRole("button", { name: /Go back/i })
    expect(backBtn).toBeDisabled()
    await user.click(backBtn)
    expect(onBack).not.toHaveBeenCalled()

    const dialog = container.querySelector("dialog") as HTMLDialogElement
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      left: 100,
      right: 900,
      top: 50,
      bottom: 650,
      width: 800,
      height: 600,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    })

    // Boundary clicks directly on dialog edges/interior (e.g., border or scrollbar) must NOT close
    fireEvent.mouseDown(dialog, { clientX: 100, clientY: 50 })
    fireEvent.click(dialog, { clientX: 100, clientY: 50 })
    fireEvent.mouseDown(dialog, { clientX: 900, clientY: 650 })
    fireEvent.click(dialog, { clientX: 900, clientY: 650 })
    expect(onClose).not.toHaveBeenCalled()

    // Mousedown inside modal-surface followed by mouseup/click outside on backdrop must NOT close
    fireEvent.mouseDown(screen.getByTestId("modal-surface"), { clientX: 300, clientY: 300 })
    fireEvent.click(dialog, { clientX: 20, clientY: 20 })
    expect(onClose).not.toHaveBeenCalled()

    // True outside backdrop click (x < rect.left) closes the modal
    fireEvent.mouseDown(dialog, { clientX: 20, clientY: 20 })
    fireEvent.click(dialog, { clientX: 20, clientY: 20 })
    expect(onClose).toHaveBeenCalledTimes(1)

    // Null dialog guard
    expect(isDialogBackdropEvent(null, { target: dialog, clientX: 0, clientY: 0 })).toBe(false)
  })

  it("[error] keeps AiCreateTripModal open on generation failure and interior clicks", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    vi.mocked(aiApi.generateItinerary).mockRejectedValueOnce(
      new ApiError("Gemini quota exceeded", 503),
    )

    wrap(
      <AiCreateTripModal
        destinations={destinations}
        onBack={vi.fn()}
        onClose={onClose}
        onCreated={vi.fn()}
      />,
    )

    await user.type(screen.getByLabelText(/Describe your trip/i), "Hue weekend")
    await user.click(screen.getByRole("button", { name: /Generate Itinerary/i }))
    expect(await screen.findByText(/Gemini quota exceeded/i)).toBeInTheDocument()

    fireEvent.click(screen.getByTestId("modal-surface"))
    expect(onClose).not.toHaveBeenCalled()
  })

  it("[normal] selects Import Trip in CreateTripChoiceModal and creates a trip via ImportTripModal", async () => {
    const user = userEvent.setup()
    const onSelectImport = vi.fn()
    const choiceView = wrap(
      <CreateTripChoiceModal
        onClose={vi.fn()}
        onSelectAi={vi.fn()}
        onSelectManual={vi.fn()}
        onSelectImport={onSelectImport}
      />,
    )
    await user.click(screen.getByTestId("choice-import-trip"))
    expect(onSelectImport).toHaveBeenCalledTimes(1)
    choiceView.unmount()

    vi.mocked(tripsApi.createFromImport).mockResolvedValueOnce(sampleTrip)
    const onCreated = vi.fn()
    wrap(<ImportTripModal onBack={vi.fn()} onClose={vi.fn()} onCreated={onCreated} />)

    const exportedJson = JSON.stringify({
      version: 1,
      trip: {
        title: "Đà Lạt Gửi Bạn",
        destination: "Đà Lạt",
        start_date: "2027-02-01",
        end_date: "2027-02-02",
        total_budget: 1500000,
        base_currency: "VND",
      },
      activities: [
        {
          day_index: 0,
          start_time: "08:00",
          title: "Tiệm Cà Phê Túi Mơ To",
          category: "cafe",
          estimated_cost: 60000,
        },
        {
          day_index: 1,
          start_time: "15:00",
          title: "Thác Datanla",
          category: "địa điểm tham quan",
          estimated_cost: 100000,
        },
      ],
    })
    const file = new File([exportedJson], "dalat-friend.json", {
      type: "application/json",
    })
    await user.upload(screen.getByTestId("import-trip-file-input"), file)

    expect(await screen.findByDisplayValue("Đà Lạt Gửi Bạn")).toBeInTheDocument()
    expect(screen.getByText("Tiệm Cà Phê Túi Mơ To")).toBeInTheDocument()
    expect(screen.getByText("Thác Datanla")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: /Create Trip \(2 Stops\)/i }),
    )
    await waitFor(() => {
      expect(tripsApi.createFromImport).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Đà Lạt Gửi Bạn",
          destination: "Đà Lạt",
        }),
      )
      expect(onCreated).toHaveBeenCalledWith(sampleTrip)
    })
  })

  it("[error] shows clear error in ImportTripModal when uploaded JSON is malformed", async () => {
    const user = userEvent.setup()
    wrap(<ImportTripModal onClose={vi.fn()} onCreated={vi.fn()} />)
    const badFile = new File(["{not-valid-json"], "broken.json", {
      type: "application/json",
    })
    await user.upload(screen.getByTestId("import-trip-file-input"), badFile)
    expect(await screen.findByRole("alert")).toBeInTheDocument()
  })

  it("[bva] filters CreateTripModal catalog by city/label/query, removes selected stop, and edits ActivityModal fields", async () => {
    const user = userEvent.setup()
    vi.mocked(tripsApi.create).mockRejectedValueOnce(new ApiError("Server busy", 503))

    const rCreate = wrap(
      <CreateTripModal
        destinations={destinations}
        onClose={vi.fn()}
        onCreated={vi.fn()}
      />,
    )
    await user.selectOptions(screen.getByLabelText("Filter catalog city"), "dalat")
    await user.type(screen.getByLabelText("Search catalog places"), "Túi Mơ To")
    const addBtn = await screen.findByRole("button", { name: /Add to Day 1/i })
    await user.click(addBtn)
    await user.click(screen.getByRole("button", { name: /Remove/i }))
    await user.type(screen.getByLabelText(/Trip name/i), "Error Trip")
    await user.click(screen.getByRole("button", { name: /Create Trip/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Server busy/i)
    rCreate.unmount()

    const onSaved = vi.fn()
    wrap(
      <ActivityModal
        trip={sampleTrip}
        destinations={destinations}
        initialDayIndex={0}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    )
    await user.type(screen.getByPlaceholderText(/Pick from catalog/i), "Custom Sunset Walk")
    await user.type(screen.getByLabelText(/Est\. cost/i), "75000")
    await user.type(screen.getByLabelText(/Notes/i), "Bring jacket")
    await user.click(screen.getByRole("checkbox"))
    await user.click(screen.getByRole("button", { name: /Add to Schedule/i }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })

  it("[normal] imports valid exported JSON via ImportTripModal, previews days, validates date range, and rejects bad JSON", async () => {
    const user = userEvent.setup()
    const onCreated = vi.fn()
    vi.mocked(tripsApi.createFromImport).mockResolvedValueOnce({
      ...sampleTrip,
      title: "Imported Da Lat",
    })
    wrap(<ImportTripModal onBack={vi.fn()} onClose={vi.fn()} onCreated={onCreated} />)

    const fileInput = screen.getByTestId("import-trip-file-input")
    // Invalid JSON rejected cleanly
    const badFile = new File(["{not json"], "bad.json", { type: "application/json" })
    fireEvent.change(fileInput, { target: { files: [badFile] } })
    expect(await screen.findByRole("alert")).toBeInTheDocument()

    // Valid exported JSON loaded & previewed
    const goodPayload = JSON.stringify({
      version: 1,
      trip: {
        title: "Exported Source",
        destination: "Đà Lạt",
        start_date: "2027-05-01",
        end_date: "2027-05-02",
        total_budget: 2000000,
        base_currency: "VND",
      },
      activities: [
        { day_index: 0, start_time: "08:00", end_time: "09:30", title: "Coffee", category: "cafe", location_name: "Downtown Cafe", estimated_cost: 50000 },
        { day_index: 1, start_time: "11:00", end_time: "12:30", title: "Lunch", category: "dining", estimated_cost: 120000 },
      ],
    })
    const goodFile = new File([goodPayload], "dalat.json", { type: "application/json" })
    fireEvent.change(fileInput, { target: { files: [goodFile] } })
    expect(await screen.findByText(/Loaded: dalat\.json/i)).toBeInTheDocument()

    const nameInput = screen.getByLabelText(/Trip name/i)
    await user.clear(nameInput)
    await user.type(nameInput, "Imported Da Lat")
    fireEvent.change(screen.getByLabelText(/Start date/i), { target: { value: "2027-06-01" } })
    fireEvent.change(screen.getByLabelText(/End date/i), { target: { value: "2027-06-01" } })
    expect(await screen.findByRole("alert")).toHaveTextContent(/at least 2 days/i)
    fireEvent.change(screen.getByLabelText(/End date/i), { target: { value: "2027-06-02" } })
    await user.click(screen.getByRole("button", { name: /Create Trip \(2 Stops\)/i }))
    await waitFor(() => expect(tripsApi.createFromImport).toHaveBeenCalled())
    expect(onCreated).toHaveBeenCalled()
  })

  it("[normal] creates a private trip-only custom place with Bến xe category inside ActivityModal", async () => {
    const user = userEvent.setup()
    vi.mocked(locationsApi.list).mockResolvedValue([])
    vi.mocked(locationsApi.create).mockResolvedValueOnce({
      location_id: "loc-custom-bus-1",
      city: "Đà Lạt",
      city_slug: "dalat",
      label: "bến xe",
      name: "Bến xe Liên tỉnh Đà Lạt",
      rating: null,
      review_count: null,
      address: "01 Tô Hiến Thành, Phường 3, Đà Lạt",
      opening_hours: null,
      phone_number: null,
      website: null,
      menu_url: null,
      booking_url: null,
      booking_time: null,
      google_maps_url: "https://maps.google.com/?q=11.9296,108.4452",
      description: null,
      latitude: 11.9296,
      longitude: 108.4452,
      coordinates_estimated: false,
      is_catalog: false,
      created_at: "2027-01-01T00:00:00Z",
    })

    wrap(
      <ActivityModal
        trip={sampleTrip}
        destinations={destinations}
        initialDayIndex={0}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    await user.click(screen.getByTestId("toggle-custom-place-form"))
    expect(screen.getByTestId("custom-place-inline-form")).toBeInTheDocument()

    // Validation when blank
    await user.click(screen.getByTestId("custom-place-submit-btn"))
    expect(screen.getByRole("alert")).toHaveTextContent(/Place name is required/i)

    await user.type(
      screen.getByLabelText(/Custom place name/i),
      "Bến xe Liên tỉnh Đà Lạt",
    )
    await user.selectOptions(screen.getByLabelText(/Custom place category/i), "bến xe")
    await user.type(
      screen.getByLabelText(/Custom place address/i),
      "01 Tô Hiến Thành, Phường 3, Đà Lạt",
    )
    await user.type(
      screen.getByLabelText(/Custom place Google Maps link/i),
      "https://maps.google.com/?q=11.9296,108.4452",
    )
    await user.click(screen.getByTestId("custom-place-submit-btn"))

    await waitFor(() => {
      expect(locationsApi.create).toHaveBeenCalledWith({
        city: "Đà Lạt",
        label: "bến xe",
        name: "Bến xe Liên tỉnh Đà Lạt",
        address: "01 Tô Hiến Thành, Phường 3, Đà Lạt",
        google_maps_url: "https://maps.google.com/?q=11.9296,108.4452",
      })
    })
    expect(await screen.findByText(/TRIP CUSTOM PLACE \(PRIVATE\)/i)).toBeInTheDocument()
    expect(
      screen.getAllByDisplayValue("Bến xe Liên tỉnh Đà Lạt").length,
    ).toBeGreaterThanOrEqual(1)
  })
})
