import { useMemo, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { Clock, Loader2, MapPin, Plus, Search, Sparkles, Star, Trash2 } from "lucide-react"

import { CustomPlaceInlineForm } from "@/components/schedule/CustomPlaceInlineForm"
import { ModalDialog } from "@/components/schedule/ModalDialog"
import {
  ApiError,
  locationsApi,
  tripsApi,
  type DestinationSummary,
  type InitialActivityPayload,
  type LocationItem,
  type TripDetail,
} from "@/lib/api"
import {
  addDaysIso,
  diffDaysInclusive,
  formatDayHeader,
  formatLabelDisplay,
  formatMoney,
  getCategoryTagClass,
  toIsoDate,
} from "@/lib/scheduleUtils"

interface DraftPick extends InitialActivityPayload {
  localId: string
  placeName: string
  address: string
  rating: number | null
}

interface CreateTripModalProps {
  destinations: DestinationSummary[]
  onBack?: () => void
  onClose: () => void
  onCreated: (trip: TripDetail, openAi?: boolean) => void
}

const DEFAULT_TIME_SLOTS = ["08:30", "11:00", "14:00", "16:30", "19:00"]

export function CreateTripModal({
  destinations,
  onBack,
  onClose,
  onCreated,
}: CreateTripModalProps) {
  const today = toIsoDate(new Date())
  const [createMode, setCreateMode] = useState<"manual" | "catalog">("catalog")
  const [title, setTitle] = useState("")
  const [destination, setDestination] = useState(
    destinations[0]?.city || "Đà Lạt",
  )
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(addDaysIso(today, 2))
  const [totalBudget, setTotalBudget] = useState("5000000")
  const [baseCurrency, setBaseCurrency] = useState("VND")
  const [travelStyle, setTravelStyle] = useState("Slow & local")
  const [description, setDescription] = useState("")
  const [openAiAfterCreate, setOpenAiAfterCreate] = useState(false)

  // Place catalog filtering state
  const [catalogCity, setCatalogCity] = useState<string>(
    destinations[0]?.city_slug || "dalat",
  )
  const [catalogLabel, setCatalogLabel] = useState<string>("all")
  const [catalogSearch, setCatalogSearch] = useState("")
  const [selectedPicks, setSelectedPicks] = useState<DraftPick[]>([])
  const [targetDayForAdd, setTargetDayForAdd] = useState(0)
  const [showCustomPlaceForm, setShowCustomPlaceForm] = useState(false)
  const [sessionCustomPlaces, setSessionCustomPlaces] = useState<LocationItem[]>([])

  const rawDurationDays = useMemo(() => {
    if (!startDate || !endDate || endDate < startDate) return 1
    return diffDaysInclusive(startDate, endDate)
  }, [startDate, endDate])
  const durationDays = Math.min(30, rawDurationDays)

  const {
    data: catalogPlaces = [],
    isLoading: isLoadingCatalog,
    isError: isErrorCatalog,
    refetch: refetchCatalog,
  } = useQuery({
    queryKey: ["locations", "catalog", catalogCity, catalogLabel, catalogSearch],
    queryFn: () =>
      locationsApi.list({
        city: catalogCity === "all" ? undefined : catalogCity,
        label: catalogLabel === "all" ? undefined : catalogLabel,
        q: catalogSearch.trim() || undefined,
        catalog_only: true,
        limit: 100,
      }),
    enabled: createMode === "catalog",
  })

  const displayedPlaces = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase()
    const matchingCustom = sessionCustomPlaces.filter((p) => {
      if (catalogLabel !== "all" && p.label !== catalogLabel) return false
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.address.toLowerCase().includes(q) &&
        !p.label.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
    const seen = new Set(matchingCustom.map((p) => p.location_id))
    return [
      ...matchingCustom,
      ...catalogPlaces.filter((p) => !seen.has(p.location_id)),
    ]
  }, [sessionCustomPlaces, catalogPlaces, catalogLabel, catalogSearch])

  const availableLabels = useMemo(() => {
    const matched = destinations.find((d) => d.city_slug === catalogCity)
    const base = matched
      ? matched.labels
      : Array.from(new Set(destinations.flatMap((d) => d.labels)))
    const extra = sessionCustomPlaces.map((p) => p.label)
    return Array.from(new Set([...extra, ...base])).sort()
  }, [destinations, catalogCity, sessionCustomPlaces])

  const createMutation = useMutation({
    mutationFn: tripsApi.create,
    onSuccess: (created) => {
      onCreated(created, openAiAfterCreate)
    },
  })

  const handleSelectCityPreset = (dest: DestinationSummary) => {
    setDestination(dest.city)
    setCatalogCity(dest.city_slug)
    setCatalogLabel("all")
    if (!title.trim()) {
      setTitle(`Explore ${dest.city}`)
    }
  }

  const handleAddPlace = (place: LocationItem) => {
    const dayIdx = Math.min(targetDayForAdd, durationDays - 1)
    const dayCount = selectedPicks.filter((p) => p.day_index === dayIdx).length
    const defaultTime =
      DEFAULT_TIME_SLOTS[dayCount % DEFAULT_TIME_SLOTS.length] || "09:00"

    setSelectedPicks((prev) => [
      ...prev,
      {
        localId: `${place.location_id}-${Date.now()}-${Math.random()}`,
        location_id: place.location_id,
        title: place.name,
        description: place.description,
        category: place.label,
        location_name: place.name,
        day_index: dayIdx,
        start_time: defaultTime,
        estimated_cost: 0,
        placeName: place.name,
        address: place.address,
        rating: place.rating,
      },
    ])
  }

  const handleRemovePick = (localId: string) => {
    setSelectedPicks((prev) => prev.filter((p) => p.localId !== localId))
  }

  const handleUpdatePick = (
    localId: string,
    patch: Partial<Pick<DraftPick, "day_index" | "start_time" | "estimated_cost">>,
  ) => {
    setSelectedPicks((prev) =>
      prev.map((p) => (p.localId === localId ? { ...p, ...patch } : p)),
    )
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (dateInvalid || durationInvalid) return
    const cleanedActivities: InitialActivityPayload[] =
      createMode === "catalog"
        ? selectedPicks
            .filter((p) => p.day_index < durationDays)
            .map((p) => ({
              location_id: p.location_id,
              title: p.title,
              description: p.description,
              category: p.category,
              location_name: p.location_name,
              day_index: p.day_index,
              start_time: p.start_time,
              estimated_cost: Number(p.estimated_cost || 0),
            }))
        : []

    createMutation.mutate({
      title: title.trim() || `Trip to ${destination.trim()}`,
      destination: destination.trim(),
      description: description.trim() || null,
      start_date: startDate,
      end_date: endDate,
      total_budget: Math.max(0, Number(totalBudget) || 0),
      base_currency: baseCurrency,
      travel_style: travelStyle,
      initial_activities: cleanedActivities,
    })
  }

  const dateInvalid = Boolean(startDate && endDate && endDate < startDate)
  const durationInvalid = !dateInvalid && rawDurationDays > 30
  const estimatedDraftTotal = selectedPicks.reduce(
    (sum, item) => sum + Number(item.estimated_cost || 0),
    0,
  )

  const errorMessage =
    createMutation.error instanceof ApiError
      ? createMutation.error.message
      : createMutation.error
        ? "Could not create trip right now."
        : dateInvalid
          ? "End date must be on or after start date."
          : durationInvalid
            ? "Trip duration cannot exceed 30 days."
            : ""

  return (
    <ModalDialog
      title="Plan a new trip & schedule."
      eyebrow="TRIP FELLOW · SCHEDULE STUDIO"
      titleId="create-trip-title"
      onBack={onBack}
      backLabel="Back to creation options"
      backDisabled={createMutation.isPending}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="modal-relative">
        {createMutation.isPending && (
          <div
            className="ai-create-overlay"
            role="status"
            aria-live="polite"
            data-testid="create-trip-ai-overlay"
          >
            <div className="ai-orb" aria-hidden="true">
              <span className="ai-orb-ring" />
              <span className="ai-orb-ring ring-two" />
              <Sparkles size={26} className="ai-orb-icon" />
            </div>
            <h3>
              {openAiAfterCreate
                ? "Creating trip & launching AI Studio…"
                : "Building your trip workspace…"}
            </h3>
            <p>
              {openAiAfterCreate
                ? `Setting up "${title.trim() || destination.trim()}" and preparing smart itinerary suggestions.`
                : `Setting up your ${durationDays}-day itinerary board for ${destination.trim()}.`}
            </p>
            <div className="ai-progress-track" aria-hidden="true">
              <div className="ai-progress-fill" />
            </div>
          </div>
        )}
        <div className="modal-columns studio-columns">
          <div className="modal-pane">
            <div className="segments">
              <button
                type="button"
                className={createMode === "manual" ? "selected" : ""}
                onClick={() => setCreateMode("manual")}
              >
                Empty Schedule
              </button>
              <button
                type="button"
                className={createMode === "catalog" ? "selected" : ""}
                onClick={() => setCreateMode("catalog")}
              >
                Pick from Place Catalog
              </button>
            </div>

            <label>
              Trip name
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Đà Lạt 3 ngày — Slow Getaway"
              />
            </label>

            <label>
              Destination
              <input
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="e.g. Đà Lạt, Hà Nội, Huế, Nha Trang, Vũng Tàu"
              />
            </label>

            {destinations.length > 0 && (
              <div className="focus-tags" aria-label="Available destinations">
                {destinations.map((dest) => {
                  const isActive =
                    destination.toLowerCase().includes(dest.city.toLowerCase()) ||
                    catalogCity === dest.city_slug
                  return (
                    <button
                      type="button"
                      key={dest.city_slug}
                      className={isActive ? "selected" : ""}
                      onClick={() => handleSelectCityPreset(dest)}
                    >
                      <MapPin size={11} aria-hidden="true" />
                      {dest.city} ({dest.total_places})
                    </button>
                  )
                })}
              </div>
            )}

            <div className="form-two">
              <label>
                Start date
                <input
                  type="date"
                  required
                  aria-invalid={dateInvalid || durationInvalid || undefined}
                  value={startDate}
                  onChange={(e) => {
                    const nextStart = e.target.value
                    setStartDate(nextStart)
                    if (endDate < nextStart) {
                      setEndDate(addDaysIso(nextStart, 2))
                    }
                  }}
                />
              </label>
              <label>
                End date ({rawDurationDays}{" "}
                {rawDurationDays === 1 ? "day" : "days"})
                <input
                  type="date"
                  required
                  min={startDate}
                  aria-invalid={dateInvalid || durationInvalid || undefined}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </label>
            </div>

            <div className="form-two">
              <label>
                Target budget
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={totalBudget}
                  onChange={(e) => setTotalBudget(e.target.value)}
                />
              </label>
              <label>
                Currency
                <select
                  value={baseCurrency}
                  onChange={(e) => setBaseCurrency(e.target.value)}
                >
                  <option value="VND">VND (₫)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="JPY">JPY (¥)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </label>
            </div>

            <label>
              Pace &amp; travel style
              <select
                value={travelStyle}
                onChange={(e) => setTravelStyle(e.target.value)}
              >
                <option value="Slow & local">Slow &amp; local</option>
                <option value="Culture & discovery">Culture &amp; discovery</option>
                <option value="Food & hidden gems">Food &amp; hidden gems</option>
                <option value="Active & outdoors">Active &amp; outdoors</option>
              </select>
            </label>

            <label>
              Trip notes (optional)
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Goals, preferences, or arrival/departure reminders…"
              />
            </label>

            <label
              className={`checkbox-label ai-launch-card ${openAiAfterCreate ? "active" : ""}`}
            >
              <input
                type="checkbox"
                checked={openAiAfterCreate}
                onChange={(e) => setOpenAiAfterCreate(e.target.checked)}
              />
              <Sparkles size={15} aria-hidden="true" />
              <span>
                Open AI Itinerary Studio immediately after creating this trip
              </span>
            </label>

            {errorMessage && (
              <p className="field-error" role="alert">
                {errorMessage}
              </p>
            )}
          </div>

          <div className="modal-pane preview-pane">
            <div className="section-title">
              <div>
                <span className="eyebrow">
                  {createMode === "catalog"
                    ? "CURATED PLACE CATALOG"
                    : "MANUAL BOARD PREVIEW"}
                </span>
                <h3>
                  {createMode === "catalog"
                    ? `Build ${durationDays}-day itinerary from places`
                    : `${durationDays}-day empty schedule`}
                </h3>
              </div>
              <span className="pill pill-blue">
                Est. {formatMoney(estimatedDraftTotal, baseCurrency)}
              </span>
            </div>

            {createMode === "catalog" ? (
              <>
                <div className="catalog-toolbar">
                  <select
                    aria-label="Filter catalog city"
                    value={catalogCity}
                    onChange={(e) => {
                      setCatalogCity(e.target.value)
                      setCatalogLabel("all")
                    }}
                  >
                    <option value="all">All destinations</option>
                    {destinations.map((d) => (
                      <option key={d.city_slug} value={d.city_slug}>
                        {d.city} ({d.total_places})
                      </option>
                    ))}
                  </select>
                  <div className="catalog-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      aria-label="Search catalog places"
                      placeholder="Search places, cafes, food…"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                    />
                  </div>
                </div>

                <div className="catalog-filters">
                  <button
                    type="button"
                    className={catalogLabel === "all" ? "selected" : ""}
                    onClick={() => setCatalogLabel("all")}
                  >
                    All
                  </button>
                  {availableLabels.map((lbl) => (
                    <button
                      type="button"
                      key={lbl}
                      className={catalogLabel === lbl ? "selected" : ""}
                      onClick={() => setCatalogLabel(lbl)}
                    >
                      {formatLabelDisplay(lbl)}
                    </button>
                  ))}
                </div>

                <div className="catalog-day-bar">
                  <span>Assign added places to:</span>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <select
                      aria-label="Target day for added places"
                      value={Math.min(targetDayForAdd, durationDays - 1)}
                      onChange={(e) => setTargetDayForAdd(Number(e.target.value))}
                    >
                      {Array.from({ length: durationDays }, (_, d) => {
                        const info = formatDayHeader(startDate, d)
                        return (
                          <option key={d} value={d}>
                            Day {d + 1} · {info.shortDate}
                          </option>
                        )
                      })}
                    </select>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ fontSize: "12px", padding: "5px 10px" }}
                      data-testid="create-trip-toggle-custom-place"
                      onClick={() => setShowCustomPlaceForm((prev) => !prev)}
                    >
                      <Plus size={13} aria-hidden="true" /> Custom Place
                    </button>
                  </div>
                </div>

                {showCustomPlaceForm && (
                  <CustomPlaceInlineForm
                    defaultCity={destination}
                    initialName={catalogSearch}
                    submitLabel={`Save & Add to Day ${Math.min(targetDayForAdd, durationDays - 1) + 1}`}
                    onCancel={() => setShowCustomPlaceForm(false)}
                    onCreated={(created) => {
                      setSessionCustomPlaces((prev) => [
                        created,
                        ...prev.filter((p) => p.location_id !== created.location_id),
                      ])
                      handleAddPlace(created)
                      setShowCustomPlaceForm(false)
                    }}
                  />
                )}

                <div className="catalog-results">
                  {isLoadingCatalog ? (
                    <div className="catalog-state" role="status" aria-live="polite">
                      <Loader2 size={15} className="ai-spinner-icon" aria-hidden="true" />
                      <span className="muted">Loading curated places…</span>
                    </div>
                  ) : isErrorCatalog ? (
                    <div className="catalog-state" role="alert">
                      <span className="muted">Could not load places right now.</span>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => void refetchCatalog()}
                      >
                        Retry
                      </button>
                    </div>
                  ) : displayedPlaces.length === 0 ? (
                    <div className="catalog-state">
                      <p className="muted">
                        No matching places found in catalog. Add a private custom
                        place for this trip.
                      </p>
                      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center" }}>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => setShowCustomPlaceForm(true)}
                        >
                          <Plus size={13} aria-hidden="true" /> Add Custom Place
                        </button>
                        {(catalogSearch.trim() || catalogLabel !== "all") && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => {
                              setCatalogSearch("")
                              setCatalogLabel("all")
                            }}
                          >
                            Clear search &amp; filters
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    displayedPlaces.map((place) => {
                      const countAdded = selectedPicks.filter(
                        (p) => p.location_id === place.location_id,
                      ).length
                      return (
                        <div className="catalog-card" key={place.location_id}>
                          <div className="catalog-card-head">
                            <strong>
                              {place.name}
                              {!place.is_catalog && (
                                <span
                                  className="pill pill-neutral"
                                  style={{ marginLeft: "6px", fontSize: "10.5px" }}
                                >
                                  Trip Private
                                </span>
                              )}
                            </strong>
                            <span
                              className={`category-tag ${getCategoryTagClass(place.label)}`}
                            >
                              {formatLabelDisplay(place.label)}
                            </span>
                          </div>
                          <div className="catalog-card-meta">
                            {place.rating !== null && (
                              <span className="rating-badge">
                                <Star size={11} fill="currentColor" aria-hidden="true" />
                                {place.rating.toFixed(1)}
                                {place.review_count
                                  ? ` (${place.review_count.toLocaleString()})`
                                  : ""}
                              </span>
                            )}
                          </div>
                          <div className="catalog-highlights">
                            <div className="place-info-chip address">
                              <MapPin size={14} aria-hidden="true" />
                              <span>{place.address}</span>
                            </div>
                            {place.opening_hours?.[0] && (
                              <div className="place-info-chip hours">
                                <Clock size={14} aria-hidden="true" />
                                <span>{place.opening_hours[0]}</span>
                              </div>
                            )}
                          </div>
                          <div className="catalog-card-actions">
                            <button
                              type="button"
                              className="btn btn-outline"
                              onClick={() => handleAddPlace(place)}
                            >
                              <Plus size={13} aria-hidden="true" />
                              {countAdded > 0
                                ? `Add again (${countAdded})`
                                : `Add to Day ${Math.min(targetDayForAdd, durationDays - 1) + 1}`}
                            </button>
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>

                {selectedPicks.length > 0 && (
                  <div className="selected-draft-box">
                    <div className="section-title">
                      <strong>
                        Selected Schedule ({selectedPicks.length}{" "}
                        {selectedPicks.length === 1 ? "activity" : "activities"})
                      </strong>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setSelectedPicks([])}
                      >
                        Clear all
                      </button>
                    </div>
                    <div className="selected-draft-list">
                      {selectedPicks.map((pick) => (
                        <div className="selected-draft-row" key={pick.localId}>
                          <div className="selected-draft-info">
                            <strong>{pick.placeName}</strong>
                            <small>{formatLabelDisplay(pick.category || "")}</small>
                          </div>
                          <select
                            aria-label={`Day for ${pick.placeName}`}
                            value={Math.min(pick.day_index, durationDays - 1)}
                            onChange={(e) =>
                              handleUpdatePick(pick.localId, {
                                day_index: Number(e.target.value),
                              })
                            }
                          >
                            {Array.from({ length: durationDays }, (_, d) => (
                              <option key={d} value={d}>
                                Day {d + 1}
                              </option>
                            ))}
                          </select>
                          <input
                            type="time"
                            aria-label={`Time for ${pick.placeName}`}
                            value={pick.start_time}
                            onChange={(e) =>
                              handleUpdatePick(pick.localId, {
                                start_time: e.target.value,
                              })
                            }
                          />
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Remove ${pick.placeName}`}
                            onClick={() => handleRemovePick(pick.localId)}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="draft-list">
                {Array.from({ length: durationDays }, (_, d) => {
                  const info = formatDayHeader(startDate, d)
                  return (
                    <section className="draft-day" key={d}>
                      <h4>
                        Day {d + 1} · {info.shortDate}{" "}
                        <span>({info.weekday})</span>
                      </h4>
                      <div className="draft-activity">
                        <small>
                          Empty day column ready — add places or custom plans in
                          the interactive Kanban board.
                        </small>
                      </div>
                    </section>
                  )
                })}
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={createMutation.isPending}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={
                  createMutation.isPending || dateInvalid || durationInvalid
                }
              >
                {createMutation.isPending
                  ? "Creating trip…"
                  : createMode === "catalog" && selectedPicks.length > 0
                    ? `Create Trip with ${selectedPicks.length} Activities`
                    : "Create Trip Workspace"}
              </button>
            </div>
          </div>
        </div>
      </form>
    </ModalDialog>
  )
}
