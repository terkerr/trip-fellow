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
          <span className="eyebrow">AI ITINERARY SANDBOX</span>
          <h1>AI Planner Sandbox</h1>
          <p>
            Test prompts, inspect extracted trip constraints and ranked
            locations, and preview generated day-by-day plans.{" "}
            <strong>
              Preview only — nothing here is saved to your trips.
            </strong>
          </p>
        </div>
        <span className="pill pill-blue">
          <Sparkles size={13} aria-hidden="true" /> AI Assistant
          {status?.configured === false ? " · Offline" : " · Ready"}
        </span>
      </div>

      {status && !status.configured && (
        <div className="safeguard warning ai-notice-flush" role="status">
          <Info size={18} aria-hidden="true" />
          <div>
            <strong>AI trip planner is not configured yet</strong>
            <p>
              The AI planning service is currently unavailable. Ask your
              workspace administrator to enable it.
            </p>
          </div>
        </div>
      )}

      <div className="two-col ai-sandbox-grid">
        <form className="surface stack" onSubmit={handleAnalyze}>
          <div className="section-title ai-section-flush">
            <h2>Trip input</h2>
            <span className="pill pill-neutral">Preview only</span>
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
            <small className="muted ai-field-hint">
              Form values below always take priority if they conflict with your
              prompt. Places marked as <strong>must visit</strong> are treated
              as required stops.
            </small>
          </label>

          <div className="form-two ai-form-two-flush">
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

          <div className="form-two ai-form-two-flush">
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

          <div className="form-two ai-form-two-flush">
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
                <option value="VND">VND (₫)</option>
                <option value="USD">USD ($)</option>
              </select>
            </label>
          </div>

          {/* Highlighted hard dietary constraint */}
          <label className={`ai-diet-card ${vegetarianOnly ? "active" : ""}`}>
            <input
              type="checkbox"
              checked={vegetarianOnly}
              onChange={(e) => setVegetarianOnly(e.target.checked)}
            />
            <div className="ai-diet-copy">
              <div className="ai-diet-heading">
                <Leaf size={15} className="ai-leaf-icon" aria-hidden="true" />
                <strong>Vegetarian only</strong>
                <span className="pill pill-coral">Required</span>
              </div>
              <span className="muted ai-diet-desc">
                Only vegetarian restaurants and vegetarian-friendly dining spots
                will be selected for meals.
              </span>
            </div>
          </label>

          <div className="ai-adv-group">
            <div className="ai-adv-label-row">
              <label>Interests</label>
              <span className="pill pill-neutral">Preferred, optional</span>
            </div>
            <div className="focus-tags ai-tags-flush">
              {INTEREST_OPTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={interests.includes(item)}
                  className={interests.includes(item) ? "selected" : ""}
                  onClick={() => toggleInterest(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          {/* Advanced preferences modal trigger + saved chips */}
          <div className="stack ai-advanced-block">
            <div className="ai-advanced-row">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowAdvancedModal(true)}
              >
                <SlidersHorizontal size={15} aria-hidden="true" />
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
              <div className="focus-tags ai-tags-flush">
                {savedPreferenceChips.map((chip) => (
                  <span key={chip} className="pill pill-blue">
                    {chip}
                  </span>
                ))}
              </div>
            )}
          </div>

          {errorMessage && (
            <div className="auth-error ai-error-banner" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="stack ai-sandbox-actions">
            <button
              className="btn btn-outline ai-full-btn"
              type="submit"
              disabled={isBusy || !prompt.trim()}
            >
              {analyzeMutation.isPending ? (
                <>
                  <Loader2 size={16} className="ai-spinner-icon" aria-hidden="true" />
                  Analyzing &amp; scoring locations...
                </>
              ) : (
                <>
                  <SlidersHorizontal size={16} aria-hidden="true" />
                  Step 1: Analyze &amp; Filter Locations
                </>
              )}
            </button>

            <button
              className="btn btn-primary ai-full-btn"
              type="button"
              onClick={handleGenerate}
              disabled={isBusy || !prompt.trim()}
            >
              {generateMutation.isPending ? (
                <>
                  <Loader2 size={16} className="ai-spinner-icon" aria-hidden="true" />
                  Generating itinerary preview...
                </>
              ) : (
                <>
                  <Sparkles size={16} aria-hidden="true" />
                  Step 2: Generate Itinerary Preview
                </>
              )}
            </button>
          </div>
        </form>

        <div className="stack">
          {isBusy && !analyzeResult && !itineraryResult && (
            <div
              className="surface ai-loading-stage"
              role="status"
              aria-live="polite"
            >
              <div className="ai-orb" aria-hidden="true">
                <span className="ai-orb-ring" />
                <span className="ai-orb-ring ring-two" />
                <Sparkles size={26} className="ai-orb-icon" />
              </div>
              <p className="ai-step-text">
                {analyzeMutation.isPending
                  ? "Analyzing your requirements and ranking places…"
                  : "Generating your day-by-day itinerary preview…"}
              </p>
              <div className="ai-progress-track" aria-hidden="true">
                <div className="ai-progress-fill" />
              </div>
              <div className="ai-skeleton-list" aria-hidden="true">
                <div className="ai-skeleton-card" />
                <div className="ai-skeleton-card" />
                <div className="ai-skeleton-card" />
              </div>
            </div>
          )}

          {!analyzeResult && !itineraryResult && !isBusy && (
            <div className="surface empty-state ai-empty-panel">
              <Sparkles size={28} aria-hidden="true" />
              <h3>Ready to preview AI plans</h3>
              <p>
                Run <strong>Step 1: Analyze &amp; Filter Locations</strong> to
                review extracted requirements and ranked places, or{" "}
                <strong>Step 2: Generate Itinerary Preview</strong> to test a
                full day-by-day plan without saving.
              </p>
            </div>
          )}

          {analyzeResult && (
            <div className="surface stack">
              <div className="section-title ai-section-flush">
                <div>
                  <span className="eyebrow">
                    STEP 1 · EXTRACTED REQUIREMENTS
                  </span>
                  <h2 className="ai-section-heading">Parsed Preferences</h2>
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
                <div className="safeguard warning ai-notice-flush" role="alert">
                  <AlertTriangle size={18} aria-hidden="true" />
                  <div>
                    <strong>Unmet required constraints</strong>
                    {analyzeResult.unmet_hard_constraints.map((msg) => (
                      <p key={msg}>{msg}</p>
                    ))}
                  </div>
                </div>
              )}

              {showAnalyzeJson ? (
                <pre className="ai-json-pre">
                  {JSON.stringify(analyzeResult.parsed, null, 2)}
                </pre>
              ) : (
                <div className="stack ai-preview-days">
                  <div className="form-two ai-form-two-flush">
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
                          : "Not specified"}{" "}
                        ·{" "}
                        {analyzeResult.parsed.trip_info.travelers_group ||
                          "Not specified"}
                      </p>
                    </div>
                  </div>

                  {/* A. Hard Constraints */}
                  <div className="ai-constraint-box is-required">
                    <strong className="ai-constraint-title">
                      Required constraints
                    </strong>
                    <div className="focus-tags ai-constraint-tags">
                      {analyzeResult.parsed.hard_constraints
                        .vegetarian_only && (
                        <span className="pill pill-coral">
                          <Leaf size={12} aria-hidden="true" /> Vegetarian only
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
                      {(
                        analyzeResult.parsed.hard_constraints.avoid_tags || []
                      ).map((t) => (
                        <span key={`avoid-tag-${t}`} className="pill pill-coral">
                          Exclude tag: {t}
                        </span>
                      ))}
                      {(
                        analyzeResult.parsed.hard_constraints.avoid_places || []
                      ).map((p) => (
                        <span
                          key={`avoid-place-${p}`}
                          className="pill pill-coral"
                        >
                          Exclude place: {p}
                        </span>
                      ))}
                      {!analyzeResult.parsed.hard_constraints.vegetarian_only &&
                        analyzeResult.parsed.hard_constraints.must_visit
                          .length === 0 &&
                        analyzeResult.parsed.hard_constraints
                          .must_visit_schedule.length === 0 &&
                        analyzeResult.parsed.hard_constraints.avoid_categories
                          .length === 0 &&
                        (analyzeResult.parsed.hard_constraints.avoid_tags || [])
                          .length === 0 &&
                        (
                          analyzeResult.parsed.hard_constraints.avoid_places ||
                          []
                        ).length === 0 && (
                          <span className="muted">No required constraints</span>
                        )}
                    </div>
                  </div>

                  {/* B. Soft Preferences */}
                  <div className="ai-constraint-box is-preferred">
                    <strong className="ai-constraint-title">
                      Preferred criteria (optional)
                    </strong>
                    <div className="focus-tags ai-constraint-tags">
                      {analyzeResult.parsed.preferences.preferred_places.map(
                        (p) => (
                          <span key={`pref-${p}`} className="pill pill-amber">
                            Preferred: {p}
                          </span>
                        ),
                      )}
                      {analyzeResult.parsed.preferences.indoor_outdoor && (
                        <span className="pill pill-blue">
                          Setting:{" "}
                          {analyzeResult.parsed.preferences.indoor_outdoor}
                        </span>
                      )}
                      {analyzeResult.parsed.preferences.crowd_level && (
                        <span className="pill pill-blue">
                          Atmosphere:{" "}
                          {analyzeResult.parsed.preferences.crowd_level}
                        </span>
                      )}
                      {analyzeResult.parsed.preferences.travel_pace && (
                        <span className="pill pill-blue">
                          Pace: {analyzeResult.parsed.preferences.travel_pace}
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
                    <p className="muted ai-adv-intro">
                      Notes: {analyzeResult.parsed.notes}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {itineraryResult && (
            <div className="surface stack">
              <div className="section-title ai-section-flush">
                <div>
                  <span className="eyebrow">STEP 2 · GENERATED ITINERARY</span>
                  <h2 className="ai-section-heading">{itineraryResult.title}</h2>
                </div>
                <div className="button-row">
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleGenerateAnother}
                    disabled={isBusy}
                  >
                    {generateMutation.isPending ? (
                      <Loader2 size={14} className="ai-spinner-icon" aria-hidden="true" />
                    ) : (
                      <RefreshCw size={14} aria-hidden="true" />
                    )}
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

              <div className="ai-meta-pills">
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
                    Pace: {itineraryResult.travel_pace}
                  </span>
                )}
                {vegetarianOnly && (
                  <span className="pill pill-coral">
                    <Leaf size={12} aria-hidden="true" /> Vegetarian only
                  </span>
                )}
                {variationCount > 0 && (
                  <span className="pill pill-amber">
                    Variation #{variationCount + 1}
                  </span>
                )}
              </div>

              {itineraryResult.summary && (
                <p className="muted ai-adv-intro">{itineraryResult.summary}</p>
              )}

              {itineraryResult.unmet_hard_constraints.length > 0 && (
                <div className="safeguard warning ai-notice-flush" role="alert">
                  <AlertTriangle size={18} aria-hidden="true" />
                  <div>
                    <strong>Some required conditions could not be met</strong>
                    {itineraryResult.unmet_hard_constraints.map((msg) => (
                      <p key={msg}>{msg}</p>
                    ))}
                  </div>
                </div>
              )}

              {showItineraryJson ? (
                <pre className="ai-json-pre is-tall">
                  {JSON.stringify(itineraryResult, null, 2)}
                </pre>
              ) : (
                <div className="stack ai-preview-days">
                  {itineraryResult.days.map((day) => (
                    <div key={day.day_number} className="draft-day ai-draft-day">
                      <h4>
                        Day {day.day_number}: {day.title}
                        {day.date ? <span> · {day.date}</span> : null}
                      </h4>
                      {day.summary && (
                        <p className="muted ai-day-summary">{day.summary}</p>
                      )}
                      {day.activities.length === 0 ? (
                        <p className="muted ai-day-empty">
                          No stops scheduled for this day.
                        </p>
                      ) : (
                        day.activities.map((act, idx) => (
                          <div
                            key={`${day.day_number}-${act.location_id}-${idx}`}
                            className="draft-activity ai-preview-activity"
                          >
                            <div className="ai-preview-time">
                              <time>
                                <Clock size={12} aria-hidden="true" />{" "}
                                {act.start_time}
                                {act.end_time ? `–${act.end_time}` : ""}
                              </time>
                              {act.duration_minutes != null && (
                                <small>{act.duration_minutes} min</small>
                              )}
                            </div>
                            <div className="ai-preview-activity-info">
                              <div className="ai-preview-activity-head">
                                <strong>{act.name}</strong>
                                {activityMatchBadge(act.match_type)}
                                {act.is_generic && (
                                  <span className="pill pill-neutral">
                                    <Utensils size={11} aria-hidden="true" />{" "}
                                    Generic meal
                                  </span>
                                )}
                                {act.category && (
                                  <span className="pill pill-neutral">
                                    {act.category}
                                  </span>
                                )}
                              </div>
                              {act.description && (
                                <small className="ai-preview-desc">
                                  {act.description}
                                </small>
                              )}
                              {act.reason && (
                                <small className="ai-preview-reason">
                                  Reason: {act.reason}
                                </small>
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
              <span className="eyebrow">LOCATION MATCHING &amp; SCORING</span>
              <h2 className="ai-section-heading">
                Filtered locations ({analyzeResult.total_matched} /{" "}
                {analyzeResult.total_available})
              </h2>
            </div>
            <span className="pill pill-blue">Sorted by match score</span>
          </div>

          {analyzeResult.locations.length === 0 ? (
            <p className="muted">
              No locations remained after applying the required constraints.
            </p>
          ) : (
            <div className="trip-list">
              {analyzeResult.locations.map((loc) => (
                <article key={loc.id} className="ai-location-card">
                  <div className="ai-location-head">
                    <strong className="trip-title">{loc.name}</strong>
                    {matchBadge(loc.match_type)}
                    {loc.score > 0 && loc.match_type !== "must_visit" && (
                      <span className="pill pill-neutral">
                        Score: {loc.score}
                      </span>
                    )}
                    {loc.category && (
                      <span className="pill pill-neutral">{loc.category}</span>
                    )}
                    <span className="pill pill-neutral">
                      {formatPrice(loc.price_level)}
                    </span>
                  </div>

                  <p className="ai-location-meta">
                    {loc.rating != null && (
                      <span className="ai-meta-item">
                        <Star size={12} aria-hidden="true" /> {loc.rating}
                      </span>
                    )}
                    {loc.estimated_visit_duration?.recommended_minutes !=
                      null && (
                      <span className="ai-meta-item">
                        <Clock size={12} aria-hidden="true" />{" "}
                        {loc.estimated_visit_duration.recommended_minutes} min
                      </span>
                    )}
                    {loc.latitude != null && loc.longitude != null && (
                      <span className="ai-meta-item">
                        <MapPin size={12} aria-hidden="true" />{" "}
                        {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                      </span>
                    )}
                  </p>

                  {loc.description && (
                    <p className="ai-location-desc">{loc.description}</p>
                  )}

                  {loc.opening_hours && loc.opening_hours.length > 0 && (
                    <small className="muted ai-location-hours">
                      Opening hours: {loc.opening_hours.join(" | ")}
                    </small>
                  )}

                  {loc.match_reasons.length > 0 && (
                    <div className="focus-tags ai-constraint-tags">
                      {loc.match_reasons.map((reason) => (
                        <span key={reason} className="pill pill-blue">
                          {reason}
                        </span>
                      ))}
                    </div>
                  )}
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
