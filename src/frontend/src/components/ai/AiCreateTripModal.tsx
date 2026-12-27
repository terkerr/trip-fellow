import { useState, type FormEvent } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Clock,
  Info,
  Leaf,
  Loader2,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Utensils,
} from "lucide-react"

import { AdvancedPreferencesModal } from "@/components/ai/AdvancedPreferencesModal"
import { ModalDialog } from "@/components/schedule/ModalDialog"
import {
  aiApi,
  ApiError,
  type AdvancedPreferencesPayload,
  type DestinationSummary,
  type GenerateItineraryResponse,
  type ItineraryActivityPreview,
  type TripDetail,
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

function requestedPlacePill(type: ItineraryActivityPreview["match_type"]) {
  if (type === "must_visit") {
    return <span className="pill pill-coral">Must visit</span>
  }
  if (type === "preferred") {
    return <span className="pill pill-amber">Preferred</span>
  }
  return null
}

function getCityCover(
  city: string,
  destinations: DestinationSummary[],
): string {
  const lower = city.trim().toLowerCase()
  const match = destinations.find((d) => d.city.trim().toLowerCase() === lower)
  if (match?.cover_image) return match.cover_image
  if (lower.includes("hu")) return "/images/hue.svg"
  if (lower.includes("lạt") || lower.includes("lat")) return "/images/dalat.svg"
  if (lower.includes("nội") || lower.includes("noi")) return "/images/hanoi.svg"
  if (lower.includes("nha trang")) return "/images/nhatrang.svg"
  if (lower.includes("vũng tàu") || lower.includes("vung tau")) return "/images/vungtau.svg"
  return "/images/default-trip.svg"
}

interface AiCreateTripModalProps {
  destinations?: DestinationSummary[]
  onBack?: () => void
  onClose: () => void
  onCreated: (trip: TripDetail) => void
}

export function AiCreateTripModal({
  destinations = [],
  onBack,
  onClose,
  onCreated,
}: AiCreateTripModalProps) {
  const [step, setStep] = useState<"form" | "preview">("form")
  const [prompt, setPrompt] = useState("")
  const [city, setCity] = useState("Huế")
  const [startDate, setStartDate] = useState(todayISO())
  const [durationDays, setDurationDays] = useState("3")
  const [budget, setBudget] = useState("5000000")
  const [currency, setCurrency] = useState("VND")
  const [travelersGroup, setTravelersGroup] = useState("families")
  const [interests, setInterests] = useState<string[]>([])
  const [vegetarianOnly, setVegetarianOnly] = useState(false)

  // Advanced preferences edited inside a separate modal
  const [advancedPrefs, setAdvancedPrefs] =
    useState<AdvancedPreferencesPayload>(EMPTY_ADVANCED)
  const [showAdvancedModal, setShowAdvancedModal] = useState(false)

  const [variationCount, setVariationCount] = useState(0)
  const [preview, setPreview] = useState<GenerateItineraryResponse | null>(null)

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

  const buildPayload = (variationSeed: number | null) => ({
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

  const generateMutation = useMutation({
    mutationFn: aiApi.generateItinerary,
    onSuccess: (data) => {
      setPreview(data)
      setStep("preview")
    },
  })

  const confirmMutation = useMutation({
    mutationFn: aiApi.confirmTrip,
    onSuccess: (created) => {
      onCreated(created)
    },
  })

  const toggleInterest = (item: string) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    )
  }

  const handleGenerate = (e: FormEvent) => {
    e.preventDefault()
    if (!prompt.trim()) return
    setVariationCount(0)
    generateMutation.mutate(buildPayload(null))
  }

  const handleGenerateAnother = () => {
    const nextSeed = variationCount + 1
    setVariationCount(nextSeed)
    generateMutation.mutate(buildPayload(nextSeed))
  }

  const handleConfirm = () => {
    if (!preview) return
    confirmMutation.mutate({
      title: preview.title,
      destination: preview.city,
      description: preview.summary || prompt.trim(),
      start_date: preview.start_date || startDate || todayISO(),
      duration_days: preview.duration_days,
      total_budget: Number(preview.budget ?? budget ?? 0),
      base_currency: preview.currency || currency || "VND",
      travel_style: preview.travel_pace || advancedPrefs.travel_pace || null,
      days: preview.days,
    })
  }

  const savedPreferenceChips = getPreferenceChips(advancedPrefs)

  const activeError =
    step === "preview"
      ? confirmMutation.error || generateMutation.error
      : generateMutation.error

  const errorMessage =
    activeError instanceof ApiError
      ? activeError.message
      : activeError
        ? "Something went wrong while processing your request. Please try again."
        : null

  const cityCover = getCityCover(preview?.city || city, destinations)

  return (
    <>
      <ModalDialog
        title={
          step === "preview"
            ? preview?.title || "Itinerary Preview"
            : "Create trip with AI"
        }
        eyebrow={
          step === "preview"
            ? "ITINERARY PREVIEW · NOT SAVED YET"
            : "AI TRIP PLANNER"
        }
        titleId="ai-create-trip-title"
        maxWidth={step === "preview" ? "880px" : "760px"}
        onBack={
          step === "preview"
            ? () => {
                confirmMutation.reset()
                setStep("form")
              }
            : onBack
        }
        backLabel={
          step === "preview"
            ? "Back to trip preferences"
            : "Back to creation options"
        }
        backDisabled={
          step === "preview"
            ? generateMutation.isPending || confirmMutation.isPending
            : generateMutation.isPending
        }
        onClose={onClose}
      >
        <div className="ai-stepper" aria-label="AI trip creation steps">
          <span
            className={`ai-step-pill ${step === "form" ? "active" : "done"}`}
          >
            <span className="ai-step-num">1</span>
            Trip Details
          </span>
          <span className="ai-step-divider" aria-hidden="true" />
          <span
            className={`ai-step-pill ${step === "preview" ? "active" : ""}`}
          >
            <span className="ai-step-num">2</span>
            Preview &amp; Confirm
          </span>
        </div>

        {step === "form" ? (
          <form
            className="simple-form stack modal-relative ai-modal-form"
            onSubmit={handleGenerate}
          >
            {generateMutation.isPending && (
              <div
                className="ai-create-overlay"
                role="status"
                aria-live="polite"
              >
                <div className="ai-orb" aria-hidden="true">
                  <span className="ai-orb-ring" />
                  <span className="ai-orb-ring ring-two" />
                  <Sparkles size={26} className="ai-orb-icon" />
                </div>
                <h3>Crafting your itinerary…</h3>
                <p>
                  Matching top places in {city} with your pace, budget, and
                  preferences.
                </p>
                <div className="ai-progress-track" aria-hidden="true">
                  <div className="ai-progress-fill" />
                </div>
              </div>
            )}

            {status && !status.configured && (
              <div className="safeguard warning ai-notice-flush" role="status">
                <Info size={18} aria-hidden="true" />
                <div>
                  <strong>AI trip planner is not configured yet</strong>
                  <p>
                    The AI planning service is currently unavailable. Ask your
                    workspace administrator to enable it, or use the manual
                    creation flow instead.
                  </p>
                </div>
              </div>
            )}

            <label>
              Describe your trip
              <textarea
                rows={3}
                required
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Example: A family trip with seniors focused on history and local food. Must visit Đại Nội Huế and Chùa Thiên Mụ, and stop by Vỹ Dạ Xưa if convenient."
              />
              <small className="muted ai-field-hint">
                Form values below always take priority if they conflict with
                your prompt. Places marked as <strong>must visit</strong> are
                kept in the plan.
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
                  Only vegetarian restaurants and vegetarian-friendly dining
                  spots will be selected for meals.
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

            {/* Advanced preferences trigger + saved chips */}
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

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={onClose}
                disabled={generateMutation.isPending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={generateMutation.isPending || !prompt.trim()}
              >
                {generateMutation.isPending ? (
                  <>
                    <Loader2 size={15} className="ai-spinner-icon" aria-hidden="true" />
                    Generating itinerary...
                  </>
                ) : (
                  <>
                    <Sparkles size={15} aria-hidden="true" />
                    Generate Itinerary
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="simple-form stack ai-preview-body">
            {preview && (
              <>
                <div className="ai-preview-hero">
                  <img
                    src={cityCover}
                    alt={preview.city}
                    onError={(e) => {
                      e.currentTarget.src = "/images/default-trip.svg"
                    }}
                    className="ai-preview-cover"
                  />
                  <div className="ai-preview-hero-meta">
                    <div className="ai-preview-hero-title">
                      <strong>
                        {preview.city} · {preview.duration_days}{" "}
                        {preview.duration_days === 1 ? "day" : "days"}
                        {preview.budget != null
                          ? ` · ${preview.budget.toLocaleString("en-US")} ${preview.currency}`
                          : ""}
                      </strong>
                      {vegetarianOnly && (
                        <span className="pill pill-coral">
                          <Leaf size={12} aria-hidden="true" />
                          Vegetarian only
                        </span>
                      )}
                    </div>
                    {preview.summary && (
                      <p className="muted ai-preview-summary">
                        {preview.summary}
                      </p>
                    )}
                  </div>
                </div>

                {preview.unmet_hard_constraints.length > 0 && (
                  <div
                    className="safeguard warning ai-notice-flush"
                    role="alert"
                  >
                    <AlertTriangle size={18} aria-hidden="true" />
                    <div>
                      <strong>Some required conditions could not be met</strong>
                      {preview.unmet_hard_constraints.map((msg) => (
                        <p key={msg}>{msg}</p>
                      ))}
                    </div>
                  </div>
                )}

                {generateMutation.isPending && (
                  <div
                    className="info-banner ai-inline-loading"
                    role="status"
                    aria-live="polite"
                  >
                    <Loader2 size={15} className="ai-spinner-icon" aria-hidden="true" />
                    <span>Generating an alternative itinerary...</span>
                  </div>
                )}

                <div className="stack ai-preview-days">
                  {preview.days.map((day) => (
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
                            <div className="ai-preview-icon" aria-hidden="true">
                              {act.is_generic ||
                              act.category === "restaurant" ||
                              act.category === "vegetarian_restaurant" ||
                              act.category === "dining" ? (
                                <Utensils size={18} />
                              ) : (
                                <MapPin size={18} />
                              )}
                            </div>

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
                                {requestedPlacePill(act.match_type)}
                              </div>
                              {act.description && (
                                <small className="ai-preview-desc">
                                  {act.description}
                                </small>
                              )}
                              {act.reason && (
                                <small className="ai-preview-reason">
                                  {act.reason}
                                </small>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {errorMessage && (
              <div className="auth-error ai-error-banner" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="modal-actions ai-preview-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={onClose}
                disabled={
                  generateMutation.isPending || confirmMutation.isPending
                }
              >
                Cancel
              </button>
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    confirmMutation.reset()
                    setStep("form")
                  }}
                  disabled={
                    generateMutation.isPending || confirmMutation.isPending
                  }
                >
                  Regenerate with Changes
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleGenerateAnother}
                  disabled={
                    generateMutation.isPending || confirmMutation.isPending
                  }
                >
                  {generateMutation.isPending ? (
                    <Loader2 size={15} className="ai-spinner-icon" aria-hidden="true" />
                  ) : (
                    <RefreshCw size={15} aria-hidden="true" />
                  )}
                  Generate Another Itinerary
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleConfirm}
                  disabled={
                    !preview ||
                    generateMutation.isPending ||
                    confirmMutation.isPending
                  }
                >
                  {confirmMutation.isPending ? (
                    <>
                      <Loader2 size={15} className="ai-spinner-icon" aria-hidden="true" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Check size={15} aria-hidden="true" />
                      Add to Trip / Confirm
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </ModalDialog>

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
    </>
  )
}
