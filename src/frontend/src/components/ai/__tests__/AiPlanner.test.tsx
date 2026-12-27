import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AdvancedPreferencesModal } from "@/components/ai/AdvancedPreferencesModal"
import { AiCreateTripModal } from "@/components/ai/AiCreateTripModal"
import { AiPlannerView } from "@/components/ai/AiPlannerView"
import { CreateTripChoiceModal } from "@/components/schedule/CreateTripChoiceModal"
import {
  aiApi,
  ApiError,
  type AnalyzeTripResponse,
  type GenerateItineraryResponse,
  type TripDetail,
} from "@/lib/api"

const mockAnalyzeResponse: AnalyzeTripResponse = {
  parsed: {
    trip_info: {
      city: "Huế",
      duration_days: 2,
      budget: 3000000,
      currency: "VND",
      travelers_group: "families",
      travel_pace: "relaxed",
    },
    hard_constraints: {
      must_visit: ["Đại Nội Huế"],
      must_visit_schedule: ["Day 1 morning"],
      avoid_categories: ["nightlife"],
      avoid_tags: ["bar"],
      avoid_places: ["Night Club"],
      vegetarian_only: true,
    },
    preferences: {
      interests: ["Historical sites"],
      categories: ["temple"],
      tags: ["heritage"],
      price_levels: ["budget"],
      suitable_for: ["families"],
      preferred_places: ["Chùa Thiên Mụ"],
      indoor_outdoor: "mixed",
      crowd_level: "low",
      travel_pace: "relaxed",
      low_walking: true,
      family_friendly: true,
      low_weather_dependency: true,
      prefer_free_or_budget: true,
    },
    notes: "Relaxed heritage itinerary",
  },
  city: "Huế",
  data_file: "Hue.json",
  total_available: 30,
  total_matched: 2,
  unmet_hard_constraints: ["Could not find optional palace"],
  locations: [
    {
      id: "hue-1",
      name: "Đại Nội Huế",
      label: "Heritage",
      category: "attraction",
      rating: 4.8,
      opening_hours: ["07:00 - 17:30"],
      estimated_visit_duration: { min_minutes: 60, max_minutes: 150, recommended_minutes: 120 },
      price_level: "moderate",
      latitude: 16.4698,
      longitude: 107.5784,
      description: "Imperial Citadel of Hue",
      match_type: "must_visit",
      match_reasons: ["Must visit match"],
      score: 100,
    },
    {
      id: "hue-2",
      name: "Chùa Thiên Mụ",
      label: "Temple",
      category: "temple",
      rating: 4.7,
      opening_hours: ["06:00 - 18:00"],
      estimated_visit_duration: { min_minutes: 45, max_minutes: 90, recommended_minutes: 60 },
      price_level: "free",
      latitude: 16.4533,
      longitude: 107.5449,
      description: "Historic pagoda overlooking Perfume River",
      match_type: "preferred",
      match_reasons: ["Preferred place"],
      score: 24,
    },
  ],
}

const mockItinerary: GenerateItineraryResponse = {
  title: "Hue 2-Day Heritage Journey",
  summary: "Balanced heritage stops with local meals.",
  city: "Huế",
  data_file: "Hue.json",
  duration_days: 2,
  budget: 3000000,
  currency: "VND",
  travelers_group: "families",
  travel_pace: "relaxed",
  start_date: "2026-12-24",
  unmet_hard_constraints: [],
  notes: "Enjoy Hue",
  days: [
    {
      day_number: 1,
      day_index: 0,
      date: "2026-12-24",
      title: "Imperial Citadel & Pagoda",
      summary: "Heritage core",
      activities: [
        {
          location_id: "hue-1",
          name: "Đại Nội Huế",
          label: "Heritage",
          category: "attraction",
          start_time: "08:30",
          end_time: "10:30",
          duration_minutes: 120,
          description: "Imperial Citadel",
          reason: "Must visit landmark",
          match_type: "must_visit",
          estimated_cost: 200000,
          latitude: 16.4698,
          longitude: 107.5784,
          is_outdoor: true,
          is_generic: false,
        },
        {
          location_id: "__generic_lunch_1",
          name: "Lunch",
          label: "Meal",
          category: "dining",
          start_time: "12:00",
          end_time: "13:00",
          duration_minutes: 60,
          description: "Local lunch",
          reason: "Midday break",
          match_type: "suggested",
          estimated_cost: 0,
          latitude: null,
          longitude: null,
          is_outdoor: false,
          is_generic: true,
        },
      ],
    },
  ],
}

const confirmedTrip = {
  trip_id: "trip-ai-1",
  trip_code: "87654321",
  title: "Hue 2-Day Heritage Journey",
  destination: "Huế",
  destination_slug: "hue",
  description: "AI Trip",
  start_date: "2026-12-24",
  end_date: "2026-12-25",
  total_budget: 3000000,
  base_currency: "VND",
  travel_style: "relaxed",
  cover_image: "/images/hue.svg",
  invite_token: "tok-ai",
  link_requires_approval: false,
  version: 1,
  role: "leader",
  my_spent: 0,
  created_at: "2026-12-24T00:00:00Z",
  updated_at: "2026-12-24T00:00:00Z",
  members: [],
  activities: [],
} as unknown as TripDetail

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

describe("AI Itinerary Components & CreateTripChoiceModal (UC 2.9, UC 2.15, UC 2.16)", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(aiApi, "getStatus").mockResolvedValue({
      configured: true,
      model: "gemini-flash-lite-latest",
      message: null,
    })
    vi.spyOn(aiApi, "getCities").mockResolvedValue([
      { city: "Huế", city_slug: "hue", data_file: "Hue.json" },
      { city: "Đà Lạt", city_slug: "dalat", data_file: "DaLat.json" },
      { city: "Hà Nội", city_slug: "hanoi", data_file: "HaNoi.json" },
      { city: "Nha Trang", city_slug: "nhatrang", data_file: "NhaTrang.json" },
      { city: "Vũng Tàu", city_slug: "vungtau", data_file: "VungTau.json" },
    ])
  })

  it("[normal] renders CreateTripChoiceModal and AiPlannerView full analyze, generate, variation, and JSON toggles", async () => {
    const user = userEvent.setup()
    const onAi = vi.fn()
    const onManual = vi.fn()
    const onClose = vi.fn()

    const rChoice = render(
      <CreateTripChoiceModal onClose={onClose} onSelectAi={onAi} onSelectManual={onManual} />,
    )
    await user.click(screen.getByRole("button", { name: /Create with AI/i }))
    expect(onAi).toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: /Create Manually/i }))
    expect(onManual).toHaveBeenCalled()
    rChoice.unmount()

    vi.spyOn(aiApi, "analyzeTrip").mockResolvedValue(mockAnalyzeResponse)
    vi.spyOn(aiApi, "generateItinerary").mockResolvedValue(mockItinerary)

    renderWithQuery(<AiPlannerView />)

    // Open Advanced Preferences modal, select options, apply
    await user.click(screen.getByRole("button", { name: /^Advanced$/i }))
    expect(screen.getByText("Advanced Preferences")).toBeInTheDocument()
    await user.click(screen.getByText(/^Both$/i))
    await user.click(screen.getByText(/Quiet & less crowded/i))
    await user.click(screen.getByText(/^Relaxed$/i))
    await user.click(screen.getByLabelText(/Minimal walking/i))
    await user.click(screen.getByLabelText(/Kid-friendly/i))
    await user.click(screen.getByLabelText(/Low weather dependency/i))
    await user.click(screen.getByLabelText(/Free or budget-friendly/i))
    await user.click(screen.getByText(/Save Preferences/i))

    // Toggle city, budget, currency, group, vegetarian, and interest chips
    await user.selectOptions(screen.getByLabelText(/^Destination$/i), "Đà Lạt")
    await user.selectOptions(screen.getByLabelText(/^Destination$/i), "Huế")
    await user.selectOptions(screen.getByLabelText(/Travel group/i), "couples")
    await user.selectOptions(screen.getByLabelText(/Currency/i), "USD")
    await user.selectOptions(screen.getByLabelText(/Currency/i), "VND")
    await user.click(screen.getByLabelText(/Vegetarian only/i))
    await user.click(screen.getByRole("button", { name: /^Nature$/i }))

    // Step 1: Analyze
    await user.click(screen.getByRole("button", { name: /Step 1: Analyze/i }))
    expect(await screen.findByText(/Filtered locations \(2 \/ 30\)/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Show raw JSON/i }))
    await user.click(screen.getByRole("button", { name: /Show summary/i }))

    // Step 2: Generate & variation & toggle JSON
    await user.click(screen.getByRole("button", { name: /Step 2: Generate Itinerary Preview/i }))
    expect(await screen.findByText("Hue 2-Day Heritage Journey")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Another variation/i }))
    await waitFor(() => expect(aiApi.generateItinerary).toHaveBeenCalledTimes(2))
    await user.click(screen.getAllByRole("button", { name: /Show raw JSON/i })[1])
  })

  it("[bva] resets AdvancedPreferencesModal and completes AiCreateTripModal generate -> confirm trip flow", async () => {
    const user = userEvent.setup()
    const onApply = vi.fn()
    const rAdv = render(
      <AdvancedPreferencesModal
        value={{
          indoor_outdoor: "indoor",
          crowd_level: "low",
          travel_pace: "explore",
          low_walking: true,
          family_friendly: true,
          low_weather_dependency: true,
          prefer_free_or_budget: true,
        }}
        onApply={onApply}
        onClose={vi.fn()}
      />,
    )
    await user.click(screen.getByText(/Clear all/i))
    await user.click(screen.getByText(/Save Preferences/i))
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ indoor_outdoor: null, low_walking: false }),
    )
    rAdv.unmount()

    vi.spyOn(aiApi, "generateItinerary").mockResolvedValue(mockItinerary)
    vi.spyOn(aiApi, "confirmTrip").mockResolvedValue(confirmedTrip)
    const onCreated = vi.fn()

    renderWithQuery(
      <AiCreateTripModal
        onClose={vi.fn()}
        onBack={vi.fn()}
        onCreated={onCreated}
        destinations={[
          { city: "Huế", city_slug: "hue", cover_image: "/images/hue.svg", total_places: 30, labels: [] },
          { city: "Đà Lạt", city_slug: "dalat", cover_image: "/images/dalat.svg", total_places: 30, labels: [] },
        ]}
      />,
    )
    const promptBox = screen.getByPlaceholderText(/Describe|Example|trip/i)
    await user.clear(promptBox)
    await user.type(promptBox, "2 days in Hue visiting heritage landmarks")
    await user.selectOptions(screen.getByLabelText(/^Destination$/i), "Đà Lạt")
    await user.selectOptions(screen.getByLabelText(/^Destination$/i), "Hà Nội")
    await user.selectOptions(screen.getByLabelText(/^Destination$/i), "Nha Trang")
    await user.selectOptions(screen.getByLabelText(/^Destination$/i), "Vũng Tàu")
    await user.selectOptions(screen.getByLabelText(/^Destination$/i), "Huế")
    await user.selectOptions(screen.getByLabelText(/Currency/i), "USD")
    await user.selectOptions(screen.getByLabelText(/Currency/i), "VND")
    await user.click(screen.getByLabelText(/Vegetarian only/i))
    await user.click(screen.getByRole("button", { name: /^Nature$/i }))
    await user.click(screen.getByRole("button", { name: /^Advanced$/i }))
    await user.click(screen.getByText(/^Outdoor$/i))
    await user.click(screen.getByText(/Lively & bustling/i))
    await user.click(screen.getByText(/^Fast-paced$/i))
    await user.click(screen.getByLabelText(/Minimal walking/i))
    await user.click(screen.getByLabelText(/Kid-friendly/i))
    await user.click(screen.getByLabelText(/Low weather dependency/i))
    await user.click(screen.getByLabelText(/Free or budget-friendly/i))
    await user.click(screen.getByText(/Save Preferences/i))
    await user.click(screen.getByRole("button", { name: /^Advanced/i }))
    await user.click(screen.getByText(/^Indoor$/i))
    await user.click(screen.getByText(/Quiet & less crowded/i))
    await user.click(screen.getByText(/^Balanced$/i))
    await user.click(screen.getByText(/Save Preferences/i))
    await user.click(screen.getByRole("button", { name: /^Advanced/i }))
    await user.click(screen.getByText(/^Both$/i))
    await user.click(screen.getByText(/^Relaxed$/i))
    await user.click(screen.getByText(/Save Preferences/i))
    await user.click(screen.getByRole("button", { name: /Generate/i }))
    expect(await screen.findByText("Hue 2-Day Heritage Journey")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Generate Another Itinerary/i }))
    await user.click(screen.getByRole("button", { name: /Regenerate with Changes/i }))
    await user.click(screen.getByRole("button", { name: /Generate/i }))
    expect(await screen.findByText("Hue 2-Day Heritage Journey")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Add to Trip \/ Confirm/i }))
    await waitFor(() => expect(aiApi.confirmTrip).toHaveBeenCalled())
    expect(onCreated).toHaveBeenCalledWith(confirmedTrip)
  })

  it("[error] displays Gemini unconfigured notice and handles AI endpoint error responses", async () => {
    const user = userEvent.setup()
    vi.spyOn(aiApi, "getStatus").mockResolvedValue({
      configured: false,
      model: "gemini-flash-lite-latest",
      message: "Set GEMINI_API_KEY in .env",
    })
    vi.spyOn(aiApi, "analyzeTrip").mockRejectedValue(new ApiError("Gemini rate limit exceeded", 429))

    renderWithQuery(<AiPlannerView />)
    expect(await screen.findByText(/AI trip planner is not configured yet/i)).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Step 1: Analyze/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Gemini rate limit exceeded")
  })
})
