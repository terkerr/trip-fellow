import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { PlannerView } from "@/components/schedule/PlannerView"
import {
  activitiesApi,
  ApiError,
  locationsApi,
  tripsApi,
  type TripDetail,
} from "@/lib/api"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    tripsApi: {
      ...actual.tripsApi,
      get: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      exportJson: vi.fn(),
      importJson: vi.fn(),
    },
    activitiesApi: {
      ...actual.activitiesApi,
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      reorder: vi.fn(),
      listComments: vi.fn(),
      addComment: vi.fn(),
    },
    locationsApi: {
      ...actual.locationsApi,
      list: vi.fn(),
    },
  }
})

const sampleTrip: TripDetail = {
  trip_id: "trip-1",
  trip_code: "87654321",
  created_by: "u1",
  title: "Đà Lạt Planner Test",
  destination: "Đà Lạt",
  destination_slug: "dalat",
  description: null,
  start_date: "2027-03-01",
  end_date: "2027-03-02",
  duration_days: 2,
  total_budget: 4000000,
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
  activity_count: 2,
  estimated_activities_cost: 150000,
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
      title: "Datanla Waterfall",
      description: "Outdoor pine canyon waterfall",
      category: "địa điểm tham quan",
      location_name: "QL20 Đèo Prenn, Đà Lạt",
      activity_date: "2027-03-01",
      day_index: 0,
      start_time: "08:30",
      end_time: "10:30",
      order_index: 0,
      estimated_cost: 100000,
      is_outdoor: true,
      transit_distance_km: 0,
      transit_duration_mins: 0,
      version: 1,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z",
      comments_count: 1,
      location: {
        location_id: "loc-1",
        city: "Đà Lạt",
        city_slug: "dalat",
        label: "địa điểm tham quan",
        name: "Datanla Waterfall",
        rating: 4.5,
        review_count: 3500,
        address: "QL20 Đèo Prenn",
        opening_hours: ["07:00 - 17:00"],
        phone_number: "0263 3823 238",
        website: "https://datanla.vn",
        menu_url: null,
        booking_url: null,
        booking_time: null,
        google_maps_url: "https://maps.google.com",
        description: "Waterfall",
        latitude: 11.903,
        longitude: 108.45,
        coordinates_estimated: false,
        is_catalog: true,
        created_at: "2026-12-01T00:00:00Z",
      },
    },
    {
      activity_id: "act-2",
      trip_id: "trip-1",
      location_id: null,
      title: "Evening Hotpot",
      description: null,
      category: "quán ăn",
      location_name: "Dalat Market",
      activity_date: "2027-03-01",
      day_index: 0,
      start_time: "18:00",
      end_time: "20:00",
      order_index: 1,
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

function renderPlanner(props: Partial<React.ComponentProps<typeof PlannerView>> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <PlannerView
        tripId="trip-1"
        destinations={[]}
        onBack={vi.fn()}
        onDeleted={vi.fn()}
        onNotify={vi.fn()}
        {...props}
      />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()

  vi.mocked(tripsApi.get).mockResolvedValue(sampleTrip)
  vi.mocked(locationsApi.list).mockResolvedValue([])
  vi.mocked(activitiesApi.listComments).mockResolvedValue([
    {
      comment_id: "c1",
      activity_id: "act-1",
      user_id: "u1",
      author_name: "Minh Tuan",
      author_email: "tuan@tripfellow.vn",
      content: "Bring a raincoat!",
      created_at: "2026-12-20T10:00:00Z",
    },
  ])
})

describe("PlannerView Component (UC 2.10, 2.17, 2.19, 2.20)", () => {
  it("[normal] renders Kanban board, Embedded Map, comments, manual draft save, and export/delete modals", async () => {
    const user = userEvent.setup()
    const onNotify = vi.fn()
    vi.mocked(activitiesApi.addComment).mockResolvedValueOnce({
      comment_id: "c2",
      activity_id: "act-1",
      user_id: "u1",
      author_name: "Minh Tuan",
      author_email: "tuan@tripfellow.vn",
      content: "See you at 8:30!",
      created_at: "2026-12-20T11:00:00Z",
    })

    renderPlanner({ onNotify })

    expect(await screen.findByRole("heading", { name: "Đà Lạt Planner Test" })).toBeInTheDocument()

    // Open expanded map view
    await user.click(screen.getByRole("button", { name: /Embedded Map & Day Stops/i }))
    expect(screen.getByTestId("expanded-route-view")).toBeInTheDocument()

    // Post comment
    await user.type(screen.getByLabelText("Add a comment"), "See you at 8:30!")
    await user.click(screen.getByRole("button", { name: /Send comment/i }))
    await waitFor(() => {
      expect(activitiesApi.addComment).toHaveBeenCalledWith("trip-1", "act-1", "See you at 8:30!")
    })

    // Reorder within day & move across days (draft mode — NO autosave yet!)
    vi.mocked(activitiesApi.reorder).mockResolvedValue(sampleTrip.activities)
    vi.mocked(activitiesApi.delete).mockResolvedValueOnce({ message: "Removed" })
    await user.click(screen.getByRole("button", { name: /Move Evening Hotpot up/i }))
    await user.selectOptions(screen.getByLabelText(/Move Datanla Waterfall to day/i), "1")
    await user.click(screen.getByRole("button", { name: /Remove Evening Hotpot/i }))

    // Verify manual save bar appears and APIs are NOT called before clicking Save Changes
    expect(await screen.findByTestId("unsaved-changes-bar")).toBeInTheDocument()
    expect(screen.getByTestId("planner-save-status")).toHaveTextContent(/Unsaved changes/i)
    expect(activitiesApi.reorder).not.toHaveBeenCalled()
    expect(activitiesApi.delete).not.toHaveBeenCalled()

    // Click Save Changes to persist staged edits to PostgreSQL
    await user.click(screen.getByTestId("save-trip-changes-btn"))
    await waitFor(() => {
      expect(activitiesApi.delete).toHaveBeenCalledWith("trip-1", "act-2")
      expect(activitiesApi.reorder).toHaveBeenCalledTimes(1)
    })

    // Export / Import modal + Export JSON + Edit Trip + Delete Trip confirm
    vi.mocked(tripsApi.exportJson).mockResolvedValueOnce({ version: 1, activities: [] })
    const origCreateObjectURL = URL.createObjectURL
    const origRevokeObjectURL = URL.revokeObjectURL
    URL.createObjectURL = vi.fn(() => "blob:mock")
    URL.revokeObjectURL = vi.fn()
    await user.click(screen.getByRole("button", { name: /Export \/ Import/i }))
    await user.click(screen.getByRole("button", { name: /Export JSON/i }))
    await waitFor(() => {
      expect(tripsApi.exportJson).toHaveBeenCalledWith("trip-1")
    })
    await user.click(screen.getByRole("button", { name: /Close dialog/i }))
    URL.createObjectURL = origCreateObjectURL
    URL.revokeObjectURL = origRevokeObjectURL

    await user.click(screen.getByRole("button", { name: /Edit Trip/i }))
    expect(screen.getByText(/Edit trip details/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }))

    vi.mocked(tripsApi.delete).mockResolvedValueOnce({ message: "Deleted" })
    await user.click(screen.getByRole("button", { name: /^Delete$/i }))
    await user.click(screen.getByRole("button", { name: /Confirm Delete/i }))
    await waitFor(() => {
      expect(tripsApi.delete).toHaveBeenCalledWith("trip-1")
    })
  })

  it("[bva] enforces Member read-only controls and toggles details drawer", async () => {
    const user = userEvent.setup()
    vi.mocked(tripsApi.get).mockResolvedValueOnce({
      ...sampleTrip,
      role: "member",
    })

    renderPlanner()

    expect(await screen.findByRole("heading", { name: "Đà Lạt Planner Test" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Edit Trip/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /^Delete$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /New Activity/i })).not.toBeInTheDocument()

    // Toggle details drawer closed and reopened
    await user.click(screen.getByRole("button", { name: /Close drawer/i }))
    expect(screen.queryByText(/Route, Details & Notes/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole("heading", { name: "Datanla Waterfall" }))
    expect(screen.getByText(/Route, Details & Notes/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Close drawer/i }))
    await user.click(screen.getByRole("button", { name: /Show details & comments/i }))
    expect(screen.getByText(/Route, Details & Notes/i)).toBeInTheDocument()
  })

  it("[normal] previews JSON import with Append/Replace options and prints empty itinerary notice", async () => {
    const user = userEvent.setup()
    const onNotify = vi.fn()
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {})
    vi.mocked(tripsApi.importJson).mockResolvedValueOnce(sampleTrip)

    const { container } = renderPlanner({ onNotify })
    expect(await screen.findByRole("heading", { name: "Đà Lạt Planner Test" })).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Export \/ Import/i }))
    await user.click(screen.getByRole("button", { name: /Export PDF \/ Print/i }))
    expect(printSpy).toHaveBeenCalled()

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement
    const jsonFile = new File(
      [
        JSON.stringify({
          version: 1,
          activities: [
            { day_index: 0, start_time: "10:00", title: "Imported Coffee", category: "cafe" },
          ],
        }),
      ],
      "dalat.json",
      { type: "application/json" },
    )
    Object.defineProperty(jsonFile, "text", {
      value: () =>
        Promise.resolve(
          JSON.stringify({
            version: 1,
            activities: [
              { day_index: 0, start_time: "10:00", title: "Imported Coffee", category: "cafe" },
            ],
          }),
        ),
    })
    await user.upload(fileInput, jsonFile)

    expect(await screen.findByText(/Import preview: dalat\.json/i)).toBeInTheDocument()
    await user.click(screen.getByLabelText(/Replace existing itinerary/i))
    await user.click(screen.getByRole("button", { name: /Confirm Import/i }))

    await waitFor(() => {
      expect(tripsApi.importJson).toHaveBeenCalledWith(
        "trip-1",
        expect.objectContaining({ replace_existing: true }),
      )
    })
    printSpy.mockRestore()
  })

  it("[error] handles 403 access restricted and remote trip load errors", async () => {
    vi.mocked(tripsApi.get).mockRejectedValueOnce(new ApiError("Access denied.", 403))
    renderPlanner({ tripId: "forbidden-trip" })
    expect(await screen.findByText(/Access restricted — Invitation required/i)).toBeInTheDocument()
    expect(screen.getByText(/Access denied/i)).toBeInTheDocument()
  })

  it("[normal] stages modal edits, supports drag-and-drop, discard, and leave confirmation", async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    const onNotify = vi.fn()
    renderPlanner({ onBack, onNotify })

    expect(await screen.findByRole("heading", { name: "Đà Lạt Planner Test" })).toBeInTheDocument()

    // Add activity in draft mode via modal
    await user.click(screen.getByRole("button", { name: /New Activity/i }))
    await user.type(screen.getByPlaceholderText(/Pick from catalog/i), "Draft Sunset Cafe")
    await user.click(screen.getByRole("button", { name: /Add to Draft/i }))
    expect((await screen.findAllByRole("heading", { name: "Draft Sunset Cafe" })).length).toBeGreaterThanOrEqual(1)
    expect(activitiesApi.create).not.toHaveBeenCalled()

    // Edit newly created draft activity
    await user.click(screen.getByRole("button", { name: /Edit Draft Sunset Cafe/i }))
    await user.clear(screen.getByPlaceholderText(/Pick from catalog/i))
    await user.type(screen.getByPlaceholderText(/Pick from catalog/i), "Draft Morning Tea")
    await user.click(screen.getByRole("button", { name: /Apply to Draft/i }))
    expect((await screen.findAllByRole("heading", { name: "Draft Morning Tea" })).length).toBeGreaterThanOrEqual(1)

    // Edit persisted activity in draft mode
    await user.click(screen.getByRole("button", { name: /Edit Evening Hotpot/i }))
    await user.clear(screen.getByPlaceholderText(/Pick from catalog/i))
    await user.type(screen.getByPlaceholderText(/Pick from catalog/i), "Evening Hotpot Edited")
    await user.click(screen.getByRole("button", { name: /Apply to Draft/i }))
    expect((await screen.findAllByRole("heading", { name: "Evening Hotpot Edited" })).length).toBeGreaterThanOrEqual(1)
    expect(activitiesApi.update).not.toHaveBeenCalled()

    // Edit trip metadata in draft mode
    await user.click(screen.getByRole("button", { name: /Edit Trip/i }))
    await user.clear(screen.getByLabelText(/Trip title/i))
    await user.type(screen.getByLabelText(/Trip title/i), "Staged Trip Title")
    await user.click(screen.getByRole("button", { name: /Apply to Draft/i }))
    expect(await screen.findByRole("heading", { name: "Staged Trip Title" })).toBeInTheDocument()
    expect(tripsApi.update).not.toHaveBeenCalled()

    // Drag and drop Evening Hotpot Edited onto Datanla Waterfall
    const dataTransfer = {
      effectAllowed: "move",
      dropEffect: "move",
      setData: vi.fn(),
      getData: vi.fn(() => "act-2"),
    }
    const cards = document.querySelectorAll("article.activity-card")
    expect(cards.length).toBeGreaterThanOrEqual(2)
    fireEvent.dragStart(cards[1], { dataTransfer })
    fireEvent.dragOver(cards[0], { dataTransfer, clientY: 0 })
    fireEvent.drop(cards[0], { dataTransfer, clientY: 0 })
    fireEvent.dragEnd(cards[1], { dataTransfer })
    expect(activitiesApi.reorder).not.toHaveBeenCalled()

    // Clicking an activity card online as leader opens its Edit modal
    await user.click(cards[0])
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Close dialog/i }))

    // Leaving while dirty triggers confirmation modal -> Discard & Leave
    await user.click(screen.getByRole("button", { name: /^My Trips$/i }))
    expect(await screen.findByText(/You have unsaved changes/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Keep Editing/i }))

    // Delete draft-only activity and discard remaining changes
    await user.click(screen.getByRole("button", { name: /Remove Draft Morning Tea/i }))
    await user.click(screen.getByRole("button", { name: /^Discard$/i }))
    expect(screen.queryByTestId("unsaved-changes-bar")).not.toBeInTheDocument()
    expect(await screen.findByRole("heading", { name: "Đà Lạt Planner Test" })).toBeInTheDocument()
  })

  it("[error] preserves staged draft when Save Changes fails and allows Save & Leave flow", async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    vi.mocked(tripsApi.update).mockRejectedValueOnce(new ApiError("Version conflict", 409))
    vi.mocked(activitiesApi.create).mockResolvedValueOnce({
      ...sampleTrip.activities[0],
      activity_id: "real-new-id",
      title: "Saved After Retry",
    })
    vi.mocked(activitiesApi.update).mockResolvedValueOnce(sampleTrip.activities[1])
    vi.mocked(activitiesApi.reorder).mockResolvedValueOnce(sampleTrip.activities)

    renderPlanner({ onBack })
    expect(await screen.findByRole("heading", { name: "Đà Lạt Planner Test" })).toBeInTheDocument()

    // Stage metadata + new activity + edit
    await user.click(screen.getByRole("button", { name: /Edit Trip/i }))
    await user.clear(screen.getByLabelText(/Trip title/i))
    await user.type(screen.getByLabelText(/Trip title/i), "Conflict Trip")
    await user.click(screen.getByRole("button", { name: /Apply to Draft/i }))

    await user.click(screen.getByRole("button", { name: /New Activity/i }))
    await user.type(screen.getByPlaceholderText(/Pick from catalog/i), "Saved After Retry")
    await user.click(screen.getByRole("button", { name: /Add to Draft/i }))

    // First save fails -> draft remains intact with error banner
    await user.click(screen.getByTestId("save-trip-changes-btn"))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Version conflict/i)
    expect(screen.getByTestId("unsaved-changes-bar")).toBeInTheDocument()

    // Retry via Save & Leave -> succeeds and navigates back
    vi.mocked(tripsApi.update).mockResolvedValueOnce({ ...sampleTrip, title: "Conflict Trip" })
    await user.click(screen.getByRole("button", { name: /^My Trips$/i }))
    await user.click(screen.getByRole("button", { name: /Save & Leave/i }))
    await waitFor(() => {
      expect(tripsApi.update).toHaveBeenCalledTimes(2)
      expect(activitiesApi.create).toHaveBeenCalledTimes(1)
      expect(onBack).toHaveBeenCalled()
    })
  })
})
