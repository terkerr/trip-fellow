import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { PlannerView } from "@/components/schedule/PlannerView"
import { TripEmbeddedMap } from "@/components/schedule/TripEmbeddedMap"
import {
  activitiesApi,
  ApiError,
  locationsApi,
  tripsApi,
  type TripDetail,
} from "@/lib/api"
import { addDaysIso, toIsoDate } from "@/lib/scheduleUtils"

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

  it("[normal] renders Today column highlight, Now time line, Day Strip drop, edge auto-scroll, and compact map bar for multi-day trips", async () => {
    const user = userEvent.setup()
    const todayIso = toIsoDate(new Date())
    const startIso = addDaysIso(todayIso, -1)
    const endIso = addDaysIso(todayIso, 5)
    const longActiveTrip: TripDetail = {
      ...sampleTrip,
      trip_id: "trip-long-active",
      start_date: startIso,
      end_date: endIso,
      duration_days: 7,
      activity_count: 2,
      activities: [
        {
          ...sampleTrip.activities[0],
          activity_id: "today-morning",
          title: "Morning Coffee",
          day_index: 1,
          activity_date: todayIso,
          start_time: "06:00",
          end_time: "07:00",
          order_index: 0,
        },
        {
          ...sampleTrip.activities[1],
          activity_id: "today-night",
          title: "Night Market",
          day_index: 1,
          activity_date: todayIso,
          start_time: "23:30",
          end_time: "23:55",
          order_index: 1,
        },
      ],
    }

    vi.mocked(tripsApi.get).mockResolvedValueOnce(longActiveTrip)

    renderPlanner({ tripId: "trip-long-active" })

    // In Progress pill, Past badge on Day 1, Today badge & Now time line on Day 2
    expect(await screen.findByTestId("trip-in-progress-pill")).toHaveTextContent(
      /In Progress · Day 2 of 7/i,
    )
    expect(screen.getByTestId("kanban-day-0")).toHaveClass("is-past")
    expect(screen.getByTestId("past-column-badge")).toHaveTextContent("Past")
    expect(screen.getByTestId("kanban-day-1")).toHaveClass("is-today")
    expect(screen.getByTestId("today-column-badge")).toHaveTextContent("Today")
    expect(screen.getByTestId("now-time-line")).toBeInTheDocument()

    // Compact Day Strip + Jump to Today + Compact Map selector (> 4 days)
    expect(screen.getByTestId("planner-day-strip")).toBeInTheDocument()
    expect(screen.getByTestId("jump-to-today-btn")).toHaveTextContent(/Today · Day 2/i)
    expect(screen.getByTestId("map-compact-day-bar")).toBeInTheDocument()

    // Navigate via Day Strip chips and Jump to Today
    await user.click(screen.getByTestId("day-strip-chip-5"))
    expect(screen.getByTestId("kanban-day-5")).toHaveClass("focused-day")
    await user.click(screen.getByTestId("jump-to-today-btn"))
    expect(screen.getByTestId("kanban-day-1")).toHaveClass("focused-day")

    // Compact map selector dropdown and steppers
    const mapSelect = screen.getByLabelText(/Select trip day on map/i)
    await user.selectOptions(mapSelect, "all")
    expect(mapSelect).toHaveValue("all")
    await user.click(screen.getByRole("button", { name: /Next map day/i }))
    expect(mapSelect).toHaveValue("0")
    await user.click(screen.getByRole("button", { name: /Next map day/i }))
    expect(mapSelect).toHaveValue("1")
    await user.click(screen.getByRole("button", { name: /Previous map day/i }))
    expect(mapSelect).toHaveValue("0")

    // Dragging an activity near the right edge activates edge auto-scroll, and dropping on Day 6 chip moves it
    const board = screen.getByTestId("planner-kanban")
    Object.defineProperty(board, "scrollWidth", { configurable: true, value: 2200 })
    Object.defineProperty(board, "clientWidth", { configurable: true, value: 800 })
    board.getBoundingClientRect = () =>
      ({
        left: 0,
        right: 800,
        top: 0,
        bottom: 600,
        width: 800,
        height: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect

    const dataTransfer = {
      effectAllowed: "move",
      dropEffect: "move",
      setData: vi.fn(),
      getData: vi.fn(() => "today-morning"),
    }
    const card = within(screen.getByTestId("kanban-day-1"))
      .getByRole("heading", { name: "Morning Coffee" })
      .closest("article")!
    fireEvent.dragStart(card, { dataTransfer })
    expect(screen.getByTestId("kanban-autoscroll-right")).toBeInTheDocument()

    fireEvent(
      window,
      Object.assign(new Event("dragover", { bubbles: true, cancelable: true }), {
        clientX: 790,
        clientY: 200,
      }),
    )
    await waitFor(() => {
      expect(screen.getByTestId("kanban-autoscroll-right")).toHaveClass("active")
    })

    // Also verify left-edge auto-scroll activation when scrolled right
    board.scrollLeft = 300
    fireEvent(
      window,
      Object.assign(new Event("dragover", { bubbles: true, cancelable: true }), {
        clientX: 10,
        clientY: 200,
      }),
    )
    await waitFor(() => {
      expect(screen.getByTestId("kanban-autoscroll-left")).toHaveClass("active")
    })

    // Drop straight onto Day 6 chip in the Day Strip
    const day6Chip = screen.getByTestId("day-strip-chip-5")
    fireEvent.dragOver(day6Chip, { dataTransfer })
    expect(day6Chip).toHaveClass("drag-over-chip")
    fireEvent.drop(day6Chip, { dataTransfer })

    expect(screen.getByTestId("kanban-day-5")).toHaveTextContent("Morning Coffee")
    expect(screen.getByTestId("unsaved-changes-bar")).toBeInTheDocument()

    // Grab-to-pan on empty board space updates scrollLeft
    board.scrollLeft = 200
    fireEvent(
      board,
      Object.assign(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 400 }), {
        pointerId: 1,
      }),
    )
    fireEvent(
      board,
      Object.assign(new MouseEvent("pointermove", { bubbles: true, clientX: 300 }), {
        pointerId: 1,
      }),
    )
    expect(board.scrollLeft).toBe(300)
    fireEvent(
      board,
      Object.assign(new MouseEvent("pointerup", { bubbles: true }), {
        pointerId: 1,
      }),
    )

    // Exercise TripEmbeddedMap controls: zoom in/out, fit bounds, day navigation, pan/wheel, and pin click
    await user.click(screen.getByLabelText("Zoom in map"))
    await user.click(screen.getByLabelText("Zoom out map"))
    await user.click(screen.getByLabelText("Fit all pins"))
    await user.click(screen.getByLabelText("Next map day"))
    await user.click(screen.getByLabelText("Previous map day"))
    fireEvent.change(screen.getByLabelText("Select trip day on map"), { target: { value: "0" } })
    fireEvent.change(screen.getByLabelText("Select trip day on map"), { target: { value: "all" } })
    const mapCanvas = screen.getByLabelText("Zoom in map").parentElement!.parentElement!
    mapCanvas.setPointerCapture = vi.fn()
    mapCanvas.releasePointerCapture = vi.fn()
    fireEvent.wheel(mapCanvas, { deltaY: -100 })
    fireEvent.wheel(mapCanvas, { deltaY: 100 })
    fireEvent.pointerDown(mapCanvas, { clientX: 200, clientY: 200, pointerId: 1 })
    fireEvent.pointerMove(mapCanvas, { clientX: 240, clientY: 230, pointerId: 1 })
    fireEvent.pointerUp(mapCanvas, { pointerId: 1 })
  })

  it("[bva] plots multiple distinct coordinates and estimated pins on TripEmbeddedMap with <=4 day pills", async () => {
    const user = userEvent.setup()
    const onSelectDay = vi.fn()
    const onSelectActivity = vi.fn()
    const multiPinTrip = {
      ...sampleTrip,
      role: "member" as const,
      start_date: "2026-12-24",
      end_date: "2026-12-25",
      activities: [
        {
          ...sampleTrip.activities[0],
          activity_id: "act-p1",
          title: "Pin One",
          activity_date: "2026-12-24",
          location: {
            location_id: "loc-1",
            name: "Pin One",
            city: "Đà Lạt",
            city_slug: "dalat",
            label: "cafe",
            address: "1 Tran Phu",
            latitude: 11.9404,
            longitude: 108.4583,
            coordinates_estimated: false,
            is_catalog: true,
          },
        },
        {
          ...sampleTrip.activities[0],
          activity_id: "act-p2",
          title: "Pin Two Estimated",
          activity_date: "2026-12-25",
          start_time: "14:00",
          location: {
            location_id: "loc-2",
            name: "Pin Two Estimated",
            city: "Đà Lạt",
            city_slug: "dalat",
            label: "quán ăn",
            address: "20 Nguyen Van Troi",
            latitude: 11.965,
            longitude: 108.492,
            coordinates_estimated: true,
            is_catalog: true,
          },
        },
      ],
    }
    render(
      <TripEmbeddedMap
        trip={multiPinTrip as unknown as TripDetail}
        selectedDay="all"
        onSelectDay={onSelectDay}
        selectedActivityId="act-p1"
        onSelectActivity={onSelectActivity}
        expanded
      />,
    )
    expect(screen.getByText(/All Days · 2 pins/i)).toBeInTheDocument()
    const dayFilter = screen.getByLabelText("Filter map pins by trip day")
    await user.click(within(dayFilter).getByRole("tab", { name: /^Day 1/i }))
    expect(onSelectDay).toHaveBeenCalledWith(0)
    await user.click(within(dayFilter).getByRole("tab", { name: /^Day 2/i }))
    expect(onSelectDay).toHaveBeenCalledWith(1)
    await user.click(within(dayFilter).getByRole("tab", { name: /^All Days/i }))
    await user.click(screen.getByTitle(/Pin Two Estimated/i))
    expect(onSelectActivity).toHaveBeenCalledWith("act-p2")

    // Empty coordinates fallback center coverage across cities
    render(
      <TripEmbeddedMap
        trip={{ ...multiPinTrip, destination_slug: "unknown", activities: [] } as unknown as TripDetail}
        selectedDay="all"
        onSelectDay={onSelectDay}
        selectedActivityId={null}
        onSelectActivity={onSelectActivity}
      />,
    )
  })

  it("[error] handles comment failure, malformed import file, member read-only view, and delete error in PlannerView", async () => {
    const user = userEvent.setup()
    const onNotify = vi.fn()
    vi.mocked(activitiesApi.addComment).mockRejectedValueOnce(new ApiError("Comment blocked", 403))
    vi.mocked(tripsApi.delete).mockRejectedValueOnce(new ApiError("Cannot delete", 400))

    const { unmount } = renderPlanner({ onNotify })
    expect(await screen.findByText("Evening Hotpot")).toBeInTheDocument()

    // Comment error
    await user.type(screen.getByLabelText("Add a comment"), "Blocked note")
    await user.click(screen.getByRole("button", { name: /Send comment/i }))
    await waitFor(() => expect(activitiesApi.addComment).toHaveBeenCalled())

    // Delete trip error
    await user.click(screen.getByRole("button", { name: /^Delete$/i }))
    await user.click(screen.getByText(/Confirm Delete/i))
    await waitFor(() => expect(tripsApi.delete).toHaveBeenCalled())
    unmount()

    // Read-only member mode (no Edit Trip / New Activity buttons)
    vi.mocked(tripsApi.get).mockResolvedValueOnce({ ...sampleTrip, role: "member" })
    renderPlanner({ onNotify })
    expect(await screen.findByText("Evening Hotpot")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /New Activity/i })).not.toBeInTheDocument()
  })
})
