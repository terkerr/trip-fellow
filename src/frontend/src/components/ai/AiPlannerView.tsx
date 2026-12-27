import { useState, type FormEvent } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import {
  AlertCircle,
  AlertTriangle,
  Clock,
  Info,
  Leaf,
  Loader2,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Utensils,
} from "lucide-react"

import { AdvancedPreferencesModal } from "@/components/ai/AdvancedPreferencesModal"
import {
  aiApi,
  ApiError,
  type AdvancedPreferencesPayload,
  type AnalyzeTripResponse,
  type FilteredLocationItem,
  type GenerateItineraryResponse,
  type ItineraryActivityPreview,
} from "@/lib/api"

const INTEREST_OPTIONS = [
  "Historical sites",
  "Nature",
  "Local food",
  "Cafes",
  "Photography",
  "Wellness & spa",
  "Beach",
  "Museums",
  "Temples & culture",
  "Nightlife",
  "Shopping",
]

const GROUP_OPTIONS = [
  { value: "", label: "Not specified" },
  { value: "solo", label: "Solo traveler" },
  { value: "couples", label: "Couple" },
  { value: "families", label: "Family" },
  { value: "friends", label: "Friends" },
  { value: "seniors", label: "Seniors" },
  { value: "youth", label: "Young adults" },
  { value: "groups", label: "Large group" },
]

const EMPTY_ADVANCED: AdvancedPreferencesPayload = {
  indoor_outdoor: null,
  crowd_level: null,
  travel_pace: null,
  low_walking: false,
  family_friendly: false,
  low_weather_dependency: false,
  prefer_free_or_budget: false,
}

function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

function getPreferenceChips(prefs: AdvancedPreferencesPayload): string[] {
  const chips: string[] = []
  if (prefs.indoor_outdoor === "indoor") chips.push("Indoor")
  if (prefs.indoor_outdoor === "outdoor") chips.push("Outdoor")
  if (prefs.indoor_outdoor === "mixed") chips.push("Indoor & Outdoor")
  if (prefs.crowd_level === "low") chips.push("Quiet & less crowded")
  if (prefs.crowd_level === "high") chips.push("Lively & bustling")
  if (prefs.travel_pace === "relaxed") chips.push("Relaxed pace")
  if (prefs.travel_pace === "balanced") chips.push("Balanced pace")
  if (prefs.travel_pace === "explore") chips.push("Fast-paced")
  if (prefs.low_walking) chips.push("Minimal walking")
  if (prefs.family_friendly) chips.push("Kid-friendly")
  if (prefs.low_weather_dependency) chips.push("Low weather dependency")
  if (prefs.prefer_free_or_budget) chips.push("Free or budget-friendly")
  return chips
}

function matchBadge(type: FilteredLocationItem["match_type"]) {
  if (type === "must_visit") {
    return <span className="pill pill-coral">Must visit</span>
  }
  if (type === "preferred") {
    return <span className="pill pill-amber">Preferred</span>
  }
  return <span className="pill pill-blue">Suggested</span>
}

function activityMatchBadge(type: ItineraryActivityPreview["match_type"]) {
  if (type === "must_visit") {
    return <span className="pill pill-coral">Must visit</span>
  }
  if (type === "preferred") {
    return <span className="pill pill-amber">Preferred</span>
  }
  return null
}

function formatPrice(level: string | null) {
  switch (level) {
    case "free":
      return "Free"
    case "budget":
      return "Budget"
    case "moderate":
      return "Moderate"
    case "upscale":
      return "Upscale"
    default:
      return "Unknown"
  }
}

export function AiPlannerView() {
  const [prompt, setPrompt] = useState(
    "A 3-day family trip with seniors focused on historical sites and affordable local food. Must visit Đại Nội Huế and Chùa Thiên Mụ, and stop by Vỹ Dạ Xưa for coffee if convenient.",
  )
  const [city, setCity] = useState("Huế")
  const [startDate, setStartDate] = useState(todayISO())
  const [durationDays, setDurationDays] = useState("3")
  const [budget, setBudget] = useState("5000000")
  const [currency, setCurrency] = useState("VND")
  const [travelersGroup, setTravelersGroup] = useState("families")
  const [interests, setInterests] = useState<string[]>([
    "Historical sites",
    "Local food",
  ])
  const [vegetarianOnly, setVegetarianOnly] = useState(false)

  // Advanced preferences modal (matching AiCreateTripModal)
  const [advancedPrefs, setAdvancedPrefs] =
    useState<AdvancedPreferencesPayload>(EMPTY_ADVANCED)
  const [showAdvancedModal, setShowAdvancedModal] = useState(false)

  // Debug & verification state
  const [variationCount, setVariationCount] = useState(0)
  const [showAnalyzeJson, setShowAnalyzeJson] = useState(false)
  const [showItineraryJson, setShowItineraryJson] = useState(false)
  const [analyzeResult, setAnalyzeResult] = useState<AnalyzeTripResponse | null>(
    null,
  )
  const [itineraryResult, setItineraryResult] =
    useState<GenerateItineraryResponse | null>(null)

  const { data: status } = useQuery({
    queryKey: ["ai", "status"],
    queryFn: aiApi.getStatus,
    staleTime: 60_000,
  })

  const { data: cities = [] } = useQuery({
    queryKey: ["ai", "cities"],
    queryFn: aiApi.getCities,
    staleTime: 300_000,
  })

  const buildPayload = (variationSeed: number | null = null) => ({
    prompt: prompt.trim(),
    city: city || null,
    start_date: startDate || null,
    duration_days: durationDays ? Number(durationDays) : null,
    budget: budget ? Number(budget) : null,
    currency,
    travelers_group: travelersGroup || null,
    interests,
    vegetarian_only: vegetarianOnly,
    advanced_preferences: advancedPrefs,
    variation_seed: variationSeed,
  })

  const analyzeMutation = useMutation({
    mutationFn: aiApi.analyzeTrip,
    onSuccess: (data) => {
      setAnalyzeResult(data)
    },
  })

  const generateMutation = useMutation({
    mutationFn: aiApi.generateItinerary,
    onSuccess: (data) => {
      setItineraryResult(data)
    },
  })

  const toggleInterest = (item: string) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    )
  }

  const handleAnalyze = (e: FormEvent) => {
    e.preventDefault()
    if (!prompt.trim()) return
    analyzeMutation.mutate(buildPayload(null))
  }

  const handleGenerate = () => {
    if (!prompt.trim()) return
    setVariationCount(0)
    generateMutation.mutate(buildPayload(null))
  }

  const handleGenerateAnother = () => {
    if (!prompt.trim()) return
    const nextSeed = variationCount + 1
    setVariationCount(nextSeed)
    generateMutation.mutate(buildPayload(nextSeed))
  }

  const savedPreferenceChips = getPreferenceChips(advancedPrefs)
  const isBusy = analyzeMutation.isPending || generateMutation.isPending

  const activeError = analyzeMutation.error || generateMutation.error
  const errorMessage =
    activeError instanceof ApiError
      ? activeError.message
      : activeError
        ? "Something went wrong while calling the AI endpoints. Please try again."
        : null

  return (
    <div className="stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">AI DEBUG &amp; VERIFICATION SANDBOX</span>
          <h1>AI Planner Debug Console</h1>
          <p>
            Mirrors the <strong>Create trip with AI</strong> flow and exposes
            intermediate outputs for verification: parsed{" "}
            <code>hard_constraints</code> / <code>preferences</code> JSON,
            Python-scored locations, and the generated itinerary preview.{" "}
            <strong>Nothing on this page is saved to the database.</strong>
          </p>
        </div>
        <span className="pill pill-blue">
          <Sparkles size={13} /> Gemini{" "}
          {status?.model || "gemini-flash-lite-latest"}
        </span>
      </div>

      {status && !status.configured && (
        <div className="safeguard warning" role="status" style={{ margin: 0 }}>
          <Info size={18} />
          <div>
            <strong>Gemini API Key is not configured</strong>
            <p>{status.message}</p>
          </div>
        </div>
      )}

      <div className="two-col" style={{ alignItems: "start" }}>
        <form className="surface stack" onSubmit={handleAnalyze}>
          <div className="section-title" style={{ marginBottom: 0 }}>
            <h2>Trip input</h2>
            <span className="pill pill-neutral">Read-only debug</span>
          </div>

          <label>
            Describe your trip
            <textarea
              rows={4}
              required
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Example: A family trip with seniors focused on history and local food. Must visit Đại Nội Huế and Chùa Thiên Mụ, and stop by Vỹ Dạ Xưa if convenient."
            />
            <small className="muted" style={{ display: "block", marginTop: 4 }}>
              Form values below always take priority if they conflict with your
              prompt. Places marked as <strong>must visit</strong> are kept in{" "}
              <code>hard_constraints</code>.
            </small>
          </label>

          <div className="form-two" style={{ marginBottom: 0 }}>
            <label>
              Destination
              <select value={city} onChange={(e) => setCity(e.target.value)}>
                {(cities.length > 0
                  ? cities
                  : [
                      { city: "Huế", city_slug: "hue", data_file: "Hue.json" },
                      {
                        city: "Đà Lạt",
                        city_slug: "dalat",
                        data_file: "DaLat.json",
                      },
                      {
                        city: "Hà Nội",
                        city_slug: "hanoi",
                        data_file: "HaNoi.json",
                      },
                      {
                        city: "Nha Trang",
                        city_slug: "nhatrang",
                        data_file: "NhaTrang.json",
                      },
                      {
                        city: "Vũng Tàu",
                        city_slug: "vungtau",
                        data_file: "VungTau.json",
                      },
                    ]
                ).map((c) => (
                  <option key={c.city_slug} value={c.city}>
                    {c.city}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Start date
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>
          </div>

          <div className="form-two" style={{ marginBottom: 0 }}>
            <label>
              Duration (days)
              <input
                type="number"
                min={1}
                max={14}
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
              />
            </label>

            <label>
              Travel group
              <select
                value={travelersGroup}
                onChange={(e) => setTravelersGroup(e.target.value)}
              >
                {GROUP_OPTIONS.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="form-two" style={{ marginBottom: 0 }}>
            <label>
              Estimated budget
              <input
                type="number"
                min={0}
                step={100000}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </label>

            <label>
              Currency
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="VND">VND</option>
                <option value="USD">USD</option>
              </select>
            </label>
          </div>

          {/* Highlighted hard dietary constraint */}
          <label
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "flex-start",
              gap: 12,
              padding: "12px 14px",
              borderRadius: 10,
              border: vegetarianOnly
                ? "1.5px solid #ea580c"
                : "1px solid #fed7aa",
              background: vegetarianOnly ? "#fff7ed" : "#fffaf6",
              cursor: "pointer",
              margin: 0,
            }}
          >
            <input
              type="checkbox"
              checked={vegetarianOnly}
              onChange={(e) => setVegetarianOnly(e.target.checked)}
              style={{
                width: 18,
                height: 18,
                marginTop: 2,
                accentColor: "#ea580c",
                cursor: "pointer",
                flexShrink: 0,
              }}
            />
            <div style={{ flex: 1 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <Leaf size={15} color="#15803d" />
                <strong style={{ color: "var(--ocean)" }}>
                  Vegetarian only
                </strong>
                <span className="pill pill-coral">Required</span>
              </div>
              <span
                className="muted"
                style={{ display: "block", marginTop: 4, fontWeight: 400 }}
              >
                Only vegetarian restaurants and vegetarian-friendly dining spots
                will be selected for meals.
              </span>
            </div>
          </label>

          <div>
            <label style={{ marginBottom: 8 }}>
              Interests{" "}
              <span className="pill pill-neutral" style={{ marginLeft: 6 }}>
                Preferred, optional
              </span>
            </label>
            <div className="focus-tags" style={{ margin: 0 }}>
              {INTEREST_OPTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={interests.includes(item) ? "selected" : ""}
                  onClick={() => toggleInterest(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          {/* Advanced preferences modal trigger + saved chips */}
          <div className="stack" style={{ gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowAdvancedModal(true)}
              >
                <SlidersHorizontal size={15} />
                Advanced
                {savedPreferenceChips.length > 0 && (
                  <span className="pill pill-blue">
                    {savedPreferenceChips.length}
                  </span>
                )}
              </button>
              <span className="muted">
                Customize setting, atmosphere, pace, and soft preferences.
              </span>
            </div>

            {savedPreferenceChips.length > 0 && (
              <div className="focus-tags" style={{ margin: 0 }}>
                {savedPreferenceChips.map((chip) => (
                  <span key={chip} className="pill pill-blue">
                    {chip}
                  </span>
                ))}
              </div>
            )}
          </div>

          {errorMessage && (
            <div
              className="auth-error"
              role="alert"
              style={{ display: "flex", gap: 8, alignItems: "flex-start" }}
            >
              <AlertCircle size={16} style={{ marginTop: 2 }} />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="stack" style={{ gap: 10 }}>
            <button
              className="btn btn-outline"
              type="submit"
              disabled={isBusy || !prompt.trim()}
              style={{ width: "100%", minHeight: 42 }}
            >
              {analyzeMutation.isPending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Analyzing &amp; scoring locations...
                </>
              ) : (
                <>
                  <SlidersHorizontal size={16} />
                  Step 1: Analyze &amp; Filter Locations
                </>
              )}
            </button>

            <button
              className="btn btn-primary"
              type="button"
              onClick={handleGenerate}
              disabled={isBusy || !prompt.trim()}
              style={{ width: "100%", minHeight: 42 }}
            >
              {generateMutation.isPending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Generating itinerary preview...
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  Step 2: Generate Itinerary Preview
                </>
              )}
            </button>
          </div>
        </form>

        <div className="stack">
          {!analyzeResult && !itineraryResult && !isBusy && (
            <div
              className="surface empty-state"
              style={{ padding: "56px 24px" }}
            >
              <Sparkles size={28} />
              <h3>Ready to debug AI output</h3>
              <p>
                Run <strong>Step 1: Analyze &amp; Filter Locations</strong> to
                inspect the parsed JSON and Python-filtered places, or{" "}
                <strong>Step 2: Generate Itinerary Preview</strong> to test the
                full itinerary builder without saving to the database.
              </p>
            </div>
          )}

          {analyzeResult && (
            <div className="surface stack">
              <div className="section-title" style={{ marginBottom: 0 }}>
                <div>
                  <span className="eyebrow">
                    STEP 1 · GEMINI PARSED REQUIREMENTS
                  </span>
                  <h2 style={{ marginTop: 4 }}>Parsed JSON</h2>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowAnalyzeJson((prev) => !prev)}
                >
                  {showAnalyzeJson ? "Show summary" : "Show raw JSON"}
                </button>
              </div>

              {analyzeResult.unmet_hard_constraints.length > 0 && (
                <div
                  className="safeguard warning"
                  role="alert"
                  style={{ margin: 0 }}
                >
                  <AlertTriangle size={18} />
                  <div>
                    <strong>Unmet required constraints</strong>
                    {analyzeResult.unmet_hard_constraints.map((msg) => (
                      <p key={msg}>{msg}</p>
                    ))}
                  </div>
                </div>
              )}

              {showAnalyzeJson ? (
                <pre
                  style={{
                    background: "var(--canvas)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: 14,
                    fontSize: 12,
                    overflowX: "auto",
                    maxHeight: 420,
                    margin: 0,
                  }}
                >
                  {JSON.stringify(analyzeResult.parsed, null, 2)}
                </pre>
              ) : (
                <div className="stack" style={{ gap: 14 }}>
                  <div className="form-two" style={{ marginBottom: 0 }}>
                    <div className="info-banner">
                      <strong>City / Duration</strong>
                      <p>
                        {analyzeResult.parsed.trip_info.city ||
                          analyzeResult.city}{" "}
                        · {analyzeResult.parsed.trip_info.duration_days ?? "?"}{" "}
                        days
                        {analyzeResult.parsed.trip_info.travel_pace
                          ? ` · ${analyzeResult.parsed.trip_info.travel_pace}`
                          : ""}
                      </p>
                    </div>
                    <div className="info-banner">
                      <strong>Budget / Group</strong>
                      <p>
                        {analyzeResult.parsed.trip_info.budget != null
                          ? `${analyzeResult.parsed.trip_info.budget.toLocaleString("en-US")} ${analyzeResult.parsed.trip_info.currency}`
                          : "Unknown"}{" "}
                        ·{" "}
                        {analyzeResult.parsed.trip_info.travelers_group ||
                          "Unknown"}
                      </p>
                    </div>
                  </div>

                  {/* A. Hard Constraints */}
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 9,
                      border: "1px solid #fed7aa",
                      background: "#fffaf6",
                    }}
                  >
                    <strong style={{ fontSize: 12, color: "var(--terracotta)" }}>
                      A. Hard constraints (hard_constraints)
                    </strong>
                    <div className="focus-tags" style={{ margin: "8px 0 0" }}>
                      {analyzeResult.parsed.hard_constraints
                        .vegetarian_only && (
                        <span className="pill pill-coral">
                          <Leaf size={12} /> Vegetarian only
                        </span>
                      )}
                      {analyzeResult.parsed.hard_constraints.must_visit.map(
                        (p) => (
                          <span key={p} className="pill pill-coral">
                            Must visit: {p}
                          </span>
                        ),
                      )}
                      {analyzeResult.parsed.hard_constraints.must_visit_schedule.map(
                        (s) => (
                          <span key={s} className="pill pill-coral">
                            Schedule: {s}
                          </span>
                        ),
                      )}
                      {analyzeResult.parsed.hard_constraints.avoid_categories.map(
                        (c) => (
                          <span key={c} className="pill pill-coral">
                            Exclude category: {c}
                          </span>
                        ),
                      )}
                      {(analyzeResult.parsed.hard_constraints.avoid_tags || []).map(
                        (t) => (
                          <span key={`avoid-tag-${t}`} className="pill pill-coral">
                            Exclude tag: {t}
                          </span>
                        ),
                      )}
                      {(analyzeResult.parsed.hard_constraints.avoid_places || []).map(
                        (p) => (
                          <span key={`avoid-place-${p}`} className="pill pill-coral">
                            Exclude place: {p}
                          </span>
                        ),
                      )}
                      {!analyzeResult.parsed.hard_constraints.vegetarian_only &&
                        analyzeResult.parsed.hard_constraints.must_visit
                          .length === 0 &&
                        analyzeResult.parsed.hard_constraints
                          .must_visit_schedule.length === 0 &&
                        analyzeResult.parsed.hard_constraints.avoid_categories
                          .length === 0 &&
                        (analyzeResult.parsed.hard_constraints.avoid_tags || [])
                          .length === 0 &&
                        (analyzeResult.parsed.hard_constraints.avoid_places || [])
                          .length === 0 && (
                          <span className="muted">No hard constraints</span>
                        )}
                    </div>
                  </div>

                  {/* B. Soft Preferences */}
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 9,
                      border: "1px solid #bae6fd",
                      background: "var(--ice)",
                    }}
                  >
                    <strong style={{ fontSize: 12, color: "var(--cerulean)" }}>
                      B. Soft preferences (preferences — optional)
                    </strong>
                    <div className="focus-tags" style={{ margin: "8px 0 0" }}>
                      {analyzeResult.parsed.preferences.preferred_places.map(
                        (p) => (
                          <span key={`pref-${p}`} className="pill pill-amber">
                            Preferred: {p}
                          </span>
                        ),
                      )}
                      {analyzeResult.parsed.preferences.indoor_outdoor && (
                        <span className="pill pill-blue">
                          indoor_outdoor:{" "}
                          {analyzeResult.parsed.preferences.indoor_outdoor}
                        </span>
                      )}
                      {analyzeResult.parsed.preferences.crowd_level && (
                        <span className="pill pill-blue">
                          crowd_level:{" "}
                          {analyzeResult.parsed.preferences.crowd_level}
                        </span>
                      )}
                      {analyzeResult.parsed.preferences.travel_pace && (
                        <span className="pill pill-blue">
                          pace: {analyzeResult.parsed.preferences.travel_pace}
                        </span>
                      )}
                      {analyzeResult.parsed.preferences.low_walking && (
                        <span className="pill pill-blue">Minimal walking</span>
                      )}
                      {analyzeResult.parsed.preferences.family_friendly && (
                        <span className="pill pill-blue">Kid-friendly</span>
                      )}
                      {analyzeResult.parsed.preferences
                        .low_weather_dependency && (
                        <span className="pill pill-blue">
                          Low weather dependency
                        </span>
                      )}
                      {analyzeResult.parsed.preferences
                        .prefer_free_or_budget && (
                        <span className="pill pill-blue">
                          Free or budget-friendly
                        </span>
                      )}
                      {analyzeResult.parsed.preferences.categories.map((c) => (
                        <span key={`cat-${c}`} className="pill pill-neutral">
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>

                  {analyzeResult.parsed.notes && (
                    <p className="muted" style={{ margin: 0 }}>
                      Notes: {analyzeResult.parsed.notes}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {itineraryResult && (
            <div className="surface stack">
              <div className="section-title" style={{ marginBottom: 0 }}>
                <div>
                  <span className="eyebrow">
                    STEP 2 · GENERATED ITINERARY ({itineraryResult.data_file})
                  </span>
                  <h2 style={{ marginTop: 4 }}>{itineraryResult.title}</h2>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleGenerateAnother}
                    disabled={isBusy}
                  >
                    <RefreshCw size={14} />
                    Another variation
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setShowItineraryJson((prev) => !prev)}
                  >
                    {showItineraryJson ? "Show preview" : "Show raw JSON"}
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <span className="pill pill-neutral">
                  {itineraryResult.city} · {itineraryResult.duration_days}{" "}
                  {itineraryResult.duration_days === 1 ? "day" : "days"}
                </span>
                {itineraryResult.budget != null && (
                  <span className="pill pill-neutral">
                    {itineraryResult.budget.toLocaleString("en-US")}{" "}
                    {itineraryResult.currency}
                  </span>
                )}
                {itineraryResult.travel_pace && (
                  <span className="pill pill-blue">
                    pace: {itineraryResult.travel_pace}
                  </span>
                )}
                {vegetarianOnly && (
                  <span className="pill pill-coral">
                    <Leaf size={12} /> Vegetarian only
                  </span>
                )}
                {variationCount > 0 && (
                  <span className="pill pill-amber">
                    variation_seed: {variationCount}
                  </span>
                )}
              </div>

              {itineraryResult.summary && (
                <p className="muted" style={{ margin: 0 }}>
                  {itineraryResult.summary}
                </p>
              )}

              {itineraryResult.unmet_hard_constraints.length > 0 && (
                <div
                  className="safeguard warning"
                  role="alert"
                  style={{ margin: 0 }}
                >
                  <AlertTriangle size={18} />
                  <div>
                    <strong>Some required conditions could not be met</strong>
                    {itineraryResult.unmet_hard_constraints.map((msg) => (
                      <p key={msg}>{msg}</p>
                    ))}
                  </div>
                </div>
              )}

              {showItineraryJson ? (
                <pre
                  style={{
                    background: "var(--canvas)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: 14,
                    fontSize: 12,
                    overflowX: "auto",
                    maxHeight: 520,
                    margin: 0,
                  }}
                >
                  {JSON.stringify(itineraryResult, null, 2)}
                </pre>
              ) : (
                <div className="stack" style={{ gap: 14 }}>
                  {itineraryResult.days.map((day) => (
                    <div
                      key={day.day_number}
                      className="draft-day"
                      style={{ marginTop: 0 }}
                    >
                      <h4>
                        Day {day.day_number}: {day.title}
                        {day.date ? <span> · {day.date}</span> : null}
                      </h4>
                      {day.summary && (
                        <p
                          className="muted"
                          style={{ padding: "8px 14px 0" }}
                        >
                          {day.summary}
                        </p>
                      )}
                      {day.activities.length === 0 ? (
                        <p className="muted" style={{ padding: 14 }}>
                          No stops scheduled for this day.
                        </p>
                      ) : (
                        day.activities.map((act, idx) => (
                          <div
                            key={`${day.day_number}-${act.location_id}-${idx}`}
                            className="draft-row"
                            style={{ alignItems: "flex-start" }}
                          >
                            <div
                              style={{
                                minWidth: 96,
                                fontWeight: 700,
                                fontSize: 12,
                                color: "var(--cerulean)",
                              }}
                            >
                              {act.start_time}
                              {act.end_time ? `–${act.end_time}` : ""}
                              {act.duration_minutes != null && (
                                <div
                                  className="muted"
                                  style={{
                                    fontWeight: 400,
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 4,
                                    marginTop: 2,
                                  }}
                                >
                                  <Clock size={11} />
                                  {act.duration_minutes} min
                                </div>
                              )}
                            </div>
                            <div style={{ flex: 1 }}>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  flexWrap: "wrap",
                                }}
                              >
                                <strong>{act.name}</strong>
                                {activityMatchBadge(act.match_type)}
                                {act.is_generic && (
                                  <span className="pill pill-neutral">
                                    <Utensils size={11} /> Generic meal
                                  </span>
                                )}
                                <code
                                  style={{
                                    fontSize: 11,
                                    background: "var(--canvas)",
                                    padding: "2px 6px",
                                    borderRadius: 4,
                                  }}
                                >
                                  {act.location_id}
                                </code>
                                {act.category && (
                                  <span className="pill pill-neutral">
                                    {act.category}
                                  </span>
                                )}
                              </div>
                              {act.description && (
                                <p
                                  className="muted"
                                  style={{ marginTop: 4, fontSize: 13 }}
                                >
                                  {act.description}
                                </p>
                              )}
                              {act.reason && (
                                <p
                                  style={{
                                    marginTop: 4,
                                    fontSize: 12,
                                    color: "var(--cerulean)",
                                  }}
                                >
                                  Reason: {act.reason}
                                </p>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {analyzeResult && (
        <section className="surface">
          <div className="section-title">
            <div>
              <span className="eyebrow">
                PYTHON SCORING &amp; FILTER · {analyzeResult.data_file}
              </span>
              <h2 style={{ marginTop: 4 }}>
                Filtered locations ({analyzeResult.total_matched} /{" "}
                {analyzeResult.total_available})
              </h2>
            </div>
            <span className="pill pill-blue">
              Sorted by preference score (soft preferences retained)
            </span>
          </div>

          {analyzeResult.locations.length === 0 ? (
            <p className="muted">
              No locations remained after applying the hard constraints.
            </p>
          ) : (
            <div className="trip-list">
              {analyzeResult.locations.map((loc) => (
                <article
                  key={loc.id}
                  className="trip-row"
                  style={{ alignItems: "flex-start" }}
                >
                  <div className="trip-info">
                    <div>
                      <strong className="trip-title">{loc.name}</strong>
                      {matchBadge(loc.match_type)}
                      {loc.score > 0 && loc.match_type !== "must_visit" && (
                        <span className="pill pill-neutral">
                          Score: {loc.score}
                        </span>
                      )}
                      {loc.category && (
                        <span className="pill pill-neutral">
                          {loc.category}
                        </span>
                      )}
                      <span className="pill pill-neutral">
                        {formatPrice(loc.price_level)}
                      </span>
                    </div>

                    <p style={{ marginTop: 8 }}>
                      <code
                        style={{
                          fontSize: 11,
                          background: "var(--canvas)",
                          padding: "2px 6px",
                          borderRadius: 4,
                        }}
                      >
                        {loc.id}
                      </code>
                      {loc.rating != null && (
                        <span>
                          {" "}
                          · <Star size={12} style={{ display: "inline" }} />{" "}
                          {loc.rating}
                        </span>
                      )}
                      {loc.estimated_visit_duration?.recommended_minutes !=
                        null && (
                        <span>
                          {" "}
                          · <Clock size={12} style={{ display: "inline" }} />{" "}
                          {loc.estimated_visit_duration.recommended_minutes} min
                        </span>
                      )}
                      {loc.latitude != null && loc.longitude != null && (
                        <span>
                          {" "}
                          · <MapPin size={12} style={{ display: "inline" }} />{" "}
                          {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                        </span>
                      )}
                    </p>

                    {loc.description && (
                      <p style={{ color: "var(--text)", marginTop: 6 }}>
                        {loc.description}
                      </p>
                    )}

                    {loc.opening_hours && loc.opening_hours.length > 0 && (
                      <small
                        className="muted"
                        style={{ display: "block", marginTop: 4 }}
                      >
                        Opening hours: {loc.opening_hours.join(" | ")}
                      </small>
                    )}

                    {loc.match_reasons.length > 0 && (
                      <div className="focus-tags" style={{ margin: "8px 0 0" }}>
                        {loc.match_reasons.map((reason) => (
                          <span key={reason} className="pill pill-blue">
                            {reason}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {showAdvancedModal && (
        <AdvancedPreferencesModal
          value={advancedPrefs}
          onApply={(next) => {
            setAdvancedPrefs(next)
            setShowAdvancedModal(false)
          }}
          onClose={() => setShowAdvancedModal(false)}
        />
      )}
    </div>
  )
}
