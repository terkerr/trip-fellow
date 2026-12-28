import { useMemo, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import {
  Check,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  Search,
  Star,
  Unlink,
} from "lucide-react"

import { CustomPlaceInlineForm } from "@/components/schedule/CustomPlaceInlineForm"
import { ModalDialog } from "@/components/schedule/ModalDialog"

import {
  activitiesApi,
  ApiError,
  locationsApi,
  type ActivityCreatePayload,
  type ActivityItem,
  type ActivityUpdatePayload,
  type DestinationSummary,
  type LocationItem,
  type TripDetail,
} from "@/lib/api"
import {
  formatDayHeader,
  formatLabelDisplay,
  getCategoryTagClass,
} from "@/lib/scheduleUtils"

interface ActivityModalProps {
  trip: TripDetail
  destinations: DestinationSummary[]
  initialDayIndex: number
  editingActivity?: ActivityItem | null
  draftMode?: boolean
  onDraftSave?: (
    kind: "create" | "update",
    payload: ActivityCreatePayload | ActivityUpdatePayload,
    selectedLocation: LocationItem | null,
    editing?: ActivityItem | null,
    overlapCount?: number,
  ) => void
  onClose: () => void
  onSaved: (saved: ActivityItem, overlapCount?: number) => void
}

function toMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function timeRangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string | null,
): boolean {
  const s1 = toMinutes(startA)
  const s2 = toMinutes(startB)
  if (s1 === null || s2 === null) return false

  const parsedE1 = endA ? toMinutes(endA) : null
  const e1 = parsedE1 !== null && parsedE1 > s1 ? parsedE1 : s1
  const parsedE2 = endB ? toMinutes(endB) : null
  const e2 = parsedE2 !== null && parsedE2 > s2 ? parsedE2 : s2

  if (e1 > s1 && e2 > s2) return s1 < e2 && s2 < e1
  if (e1 === s1 && e2 > s2) return s2 <= s1 && s1 < e2
  if (e2 === s2 && e1 > s1) return s1 <= s2 && s2 < e1
  return s1 === s2
}

const CATEGORY_OPTIONS = [
  "địa điểm tham quan",
  "quán ăn",
  "cafe",
  "bến xe",
  "công viên giải trí",
  "khu nghỉ dưỡng",
  "địa điểm mua sắm",
  "Explore",
  "Culture",
  "Food & drinks",
  "Outdoors",
  "Transport",
  "Accommodation",
]

export function ActivityModal({
  trip,
  destinations,
  initialDayIndex,
  editingActivity,
  draftMode = false,
  onDraftSave,
  onClose,
  onSaved,
}: ActivityModalProps) {
  const isEditing = Boolean(editingActivity)

  const [title, setTitle] = useState(editingActivity?.title || "")
  const [category, setCategory] = useState(
    editingActivity?.category || "địa điểm tham quan",
  )
  const [locationName, setLocationName] = useState(
    editingActivity?.location_name || "",
  )
  const [selectedLocation, setSelectedLocation] = useState<LocationItem | null>(
    editingActivity?.location || null,
  )
  const [clearLocationFlag, setClearLocationFlag] = useState(false)
  const [dayIndex, setDayIndex] = useState(
    editingActivity
      ? Math.min(Math.max(editingActivity.day_index, 0), trip.duration_days - 1)
      : Math.min(Math.max(initialDayIndex, 0), trip.duration_days - 1),
  )
  const [startTime, setStartTime] = useState(
    editingActivity?.start_time || "09:00",
  )
  const [endTime, setEndTime] = useState(editingActivity?.end_time || "")
  const [estimatedCost, setEstimatedCost] = useState(
    editingActivity ? String(editingActivity.estimated_cost) : "0",
  )
  const [isOutdoor, setIsOutdoor] = useState(
    editingActivity?.is_outdoor ?? false,
  )
  const [description, setDescription] = useState(
    editingActivity?.description || "",
  )

  const [catalogCity, setCatalogCity] = useState<string>(
    trip.destination_slug || destinations[0]?.city_slug || "all",
  )
  const [catalogLabel, setCatalogLabel] = useState<string>("all")
  const [catalogSearch, setCatalogSearch] = useState("")
  const [showCustomPlaceForm, setShowCustomPlaceForm] = useState(false)
  const [sessionCustomPlaces, setSessionCustomPlaces] = useState<LocationItem[]>([])

  const {
    data: catalogPlaces = [],
    isLoading: isLoadingCatalog,
    isError: isErrorCatalog,
    refetch: refetchCatalog,
  } = useQuery({
    queryKey: ["locations", "activity-picker", catalogCity, catalogLabel, catalogSearch],
    queryFn: () =>
      locationsApi.list({
        city: catalogCity === "all" ? undefined : catalogCity,
        label: catalogLabel === "all" ? undefined : catalogLabel,
        q: catalogSearch.trim() || undefined,
        catalog_only: true,
        limit: 100,
      }),
  })

  const tripCustomPlaces = useMemo(() => {
    const byId = new Map<string, LocationItem>()
    for (const p of sessionCustomPlaces) {
      byId.set(p.location_id, p)
    }
    if (selectedLocation && !selectedLocation.is_catalog) {
      byId.set(selectedLocation.location_id, selectedLocation)
    }
    for (const act of trip.activities) {
      if (act.location && !act.location.is_catalog) {
        byId.set(act.location.location_id, act.location)
      }
    }
    return Array.from(byId.values())
  }, [sessionCustomPlaces, selectedLocation, trip.activities])

  const displayedPlaces = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase()
    const matchingCustom = tripCustomPlaces.filter((p) => {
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
  }, [tripCustomPlaces, catalogPlaces, catalogLabel, catalogSearch])

  const availableLabels = useMemo(() => {
    const matched = destinations.find((d) => d.city_slug === catalogCity)
    const base = matched
      ? matched.labels
      : Array.from(new Set(destinations.flatMap((d) => d.labels)))
    const extra = tripCustomPlaces.map((p) => p.label)
    return Array.from(new Set([...extra, ...base])).sort()
  }, [destinations, catalogCity, tripCustomPlaces])

  const invalidEndTime = Boolean(endTime && endTime <= startTime)

  const overlappingActivities = useMemo(() => {
    if (invalidEndTime) return []
    return trip.activities.filter((act) => {
      if (act.day_index !== dayIndex) return false
      if (editingActivity && act.activity_id === editingActivity.activity_id) {
        return false
      }
      return timeRangesOverlap(startTime, endTime, act.start_time, act.end_time)
    })
  }, [trip.activities, dayIndex, editingActivity, startTime, endTime, invalidEndTime])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleanedEnd = endTime.trim() || null
      if (editingActivity) {
        return activitiesApi.update(trip.trip_id, editingActivity.activity_id, {
          title: title.trim(),
          category,
          location_id: selectedLocation ? selectedLocation.location_id : undefined,
          clear_location: clearLocationFlag && !selectedLocation,
          location_name: locationName.trim() || null,
          day_index: dayIndex,
          start_time: startTime,
          end_time: cleanedEnd,
          estimated_cost: Math.max(0, Number(estimatedCost) || 0),
          is_outdoor: isOutdoor,
          description: description.trim() || null,
          version: editingActivity.version,
        })
      }
      return activitiesApi.create(trip.trip_id, {
        title: title.trim(),
        category,
        location_id: selectedLocation ? selectedLocation.location_id : null,
        location_name: locationName.trim() || null,
        day_index: dayIndex,
        start_time: startTime,
        end_time: cleanedEnd,
        estimated_cost: Math.max(0, Number(estimatedCost) || 0),
        is_outdoor: isOutdoor,
        description: description.trim() || null,
      })
    },
    onSuccess: (saved) => {
      onSaved(saved, overlappingActivities.length)
    },
  })

  const handlePickPlace = (place: LocationItem) => {
    setSelectedLocation(place)
    setClearLocationFlag(false)
    setTitle(place.name)
    setLocationName(place.name)
    setCategory(place.label)
    if (place.description) setDescription(place.description)
    setIsOutdoor(
      ["địa điểm tham quan", "công viên giải trí", "khu nghỉ dưỡng"].includes(
        place.label.toLowerCase(),
      ),
    )
  }

  const errorMessage =
    saveMutation.error instanceof ApiError
      ? saveMutation.error.message
      : saveMutation.error
        ? "Could not save activity."
        : invalidEndTime
          ? "End time must be after start time."
          : ""

  return (
    <ModalDialog
      title={
        isEditing
          ? `Update "${editingActivity?.title}"`
          : "Add a stop to your itinerary."
      }
      eyebrow={isEditing ? "EDIT ACTIVITY" : "ADD SCHEDULE ACTIVITY"}
      titleId="activity-modal-title"
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (invalidEndTime) return
          const cleanedEnd = endTime.trim() || null
          if (draftMode && onDraftSave) {
            if (editingActivity) {
              onDraftSave(
                "update",
                {
                  title: title.trim(),
                  category,
                  location_id: selectedLocation ? selectedLocation.location_id : undefined,
                  clear_location: clearLocationFlag && !selectedLocation,
                  location_name: locationName.trim() || null,
                  day_index: dayIndex,
                  start_time: startTime,
                  end_time: cleanedEnd,
                  estimated_cost: Math.max(0, Number(estimatedCost) || 0),
                  is_outdoor: isOutdoor,
                  description: description.trim() || null,
                  version: editingActivity.version,
                },
                selectedLocation,
                editingActivity,
                overlappingActivities.length,
              )
            } else {
              onDraftSave(
                "create",
                {
                  title: title.trim(),
                  category,
                  location_id: selectedLocation ? selectedLocation.location_id : null,
                  location_name: locationName.trim() || null,
                  day_index: dayIndex,
                  start_time: startTime,
                  end_time: cleanedEnd,
                  estimated_cost: Math.max(0, Number(estimatedCost) || 0),
                  is_outdoor: isOutdoor,
                  description: description.trim() || null,
                },
                selectedLocation,
                null,
                overlappingActivities.length,
              )
            }
            return
          }
          saveMutation.mutate()
        }}
      >
        <div className="modal-columns studio-columns">
          <div className="modal-pane">
            {selectedLocation && (
              <div className="linked-place-card">
                <div className="linked-place-head">
                  <div>
                    <span className="eyebrow">
                      {selectedLocation.is_catalog
                        ? "LINKED CATALOG PLACE"
                        : "TRIP CUSTOM PLACE (PRIVATE)"}
                    </span>
                    <strong>{selectedLocation.name}</strong>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setSelectedLocation(null)
                      setClearLocationFlag(true)
                    }}
                  >
                    <Unlink size={12} aria-hidden="true" /> Unlink
                  </button>
                </div>
                <div className="catalog-highlights">
                  <div className="place-info-chip address">
                    <MapPin size={14} aria-hidden="true" />
                    <span>{selectedLocation.address}</span>
                  </div>
                  {selectedLocation.opening_hours?.[0] && (
                    <div className="place-info-chip hours">
                      <Clock size={14} aria-hidden="true" />
                      <span>{selectedLocation.opening_hours[0]}</span>
                    </div>
                  )}
                </div>
                <div className="linked-place-meta">
                  {selectedLocation.rating !== null && (
                    <span className="rating-badge">
                      <Star size={11} fill="currentColor" aria-hidden="true" />
                      {selectedLocation.rating.toFixed(1)} (
                      {selectedLocation.review_count?.toLocaleString() || 0})
                    </span>
                  )}
                  {selectedLocation.google_maps_url && (
                    <a
                      href={selectedLocation.google_maps_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Google Maps <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            )}

            <label>
              Activity title
              <input
                required
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Pick from catalog on right, or enter custom plan…"
              />
            </label>

            <div className="form-two">
              <label>
                Category
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {formatLabelDisplay(opt)}
                    </option>
                  ))}
                  {!CATEGORY_OPTIONS.includes(category) && (
                    <option value={category}>{formatLabelDisplay(category)}</option>
                  )}
                </select>
              </label>

              <label>
                Location label
                <input
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  placeholder="Address or neighborhood"
                />
              </label>
            </div>

            <div className="form-two">
              <label>
                Day
                <select
                  value={dayIndex}
                  onChange={(e) => setDayIndex(Number(e.target.value))}
                >
                  {Array.from({ length: trip.duration_days }, (_, d) => {
                    const info = formatDayHeader(trip.start_date, d)
                    return (
                      <option key={d} value={d}>
                        Day {d + 1} · {info.shortDate} ({info.weekday})
                      </option>
                    )
                  })}
                </select>
              </label>

              <label>
                Est. cost ({trip.base_currency})
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={estimatedCost}
                  onChange={(e) => setEstimatedCost(e.target.value)}
                />
              </label>
            </div>

            <div className="form-two">
              <label>
                Start time
                <input
                  type="time"
                  required
                  aria-invalid={invalidEndTime || undefined}
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </label>
              <label>
                End time (optional)
                <input
                  type="time"
                  aria-invalid={invalidEndTime || undefined}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </label>
            </div>

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={isOutdoor}
                onChange={(e) => setIsOutdoor(e.target.checked)}
              />
              Outdoor activity (mark for weather awareness)
            </label>

            <label className="activity-notes-label">
              Notes / description
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Opening hours, reservation notes, or what to try…"
              />
            </label>

            {overlappingActivities.length > 0 && (
              <div className="safeguard warning" role="status">
                <div>
                  <strong>Schedule overlap on Day {dayIndex + 1}</strong>
                  <p>
                    Overlaps with{" "}
                    {overlappingActivities
                      .slice(0, 2)
                      .map(
                        (a) =>
                          `${a.title} (${a.start_time}${a.end_time ? `–${a.end_time}` : ""})`,
                      )
                      .join(", ")}
                    {overlappingActivities.length > 2
                      ? ` +${overlappingActivities.length - 2} more`
                      : ""}
                    . You can still save if this is intentional.
                  </p>
                </div>
              </div>
            )}

            {errorMessage && (
              <p className="field-error" role="alert">
                {errorMessage}
              </p>
            )}
          </div>

          <div className="modal-pane preview-pane">
            <div className="section-title">
              <div>
                <span className="eyebrow">CURATED PLACE CATALOG</span>
                <h3>Destination Place Catalog</h3>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ fontSize: "12px", padding: "5px 10px" }}
                  data-testid="toggle-custom-place-form"
                  onClick={() => setShowCustomPlaceForm((prev) => !prev)}
                >
                  <Plus size={13} aria-hidden="true" /> Custom Place
                </button>
                <span className="pill pill-neutral">
                  {displayedPlaces.length} {displayedPlaces.length === 1 ? "place" : "places"}
                </span>
              </div>
            </div>

            {showCustomPlaceForm && (
              <CustomPlaceInlineForm
                defaultCity={trip.destination}
                initialName={catalogSearch}
                submitLabel="Save & Use Place"
                onCancel={() => setShowCustomPlaceForm(false)}
                onCreated={(created) => {
                  setSessionCustomPlaces((prev) => [
                    created,
                    ...prev.filter((p) => p.location_id !== created.location_id),
                  ])
                  handlePickPlace(created)
                  setShowCustomPlaceForm(false)
                }}
              />
            )}

            <div className="catalog-toolbar">
              <select
                aria-label="Catalog city"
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
                  aria-label="Search destination places"
                  placeholder="Search name, street, food…"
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

            <div className="catalog-results tall">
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
                    No catalog places match. Add a private custom place for this
                    trip or enter details on the left.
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
                  const isSelected =
                    selectedLocation?.location_id === place.location_id
                  return (
                    <div
                      className={`catalog-card ${isSelected ? "chosen" : ""}`}
                      key={place.location_id}
                    >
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
                      {place.description && (
                        <p className="catalog-desc">{place.description}</p>
                      )}
                      <div className="catalog-card-actions">
                        <button
                          type="button"
                          className={`btn ${isSelected ? "btn-secondary" : "btn-outline"}`}
                          onClick={() => handlePickPlace(place)}
                        >
                          {isSelected ? (
                            <>
                              <Check size={13} aria-hidden="true" /> Selected
                            </>
                          ) : (
                            "Use this place"
                          )}
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {draftMode && (
              <p className="ai-inline-note activity-draft-note">
                Changes are added to your local draft. Click{" "}
                <strong>Save Changes</strong> on the planner board to save them
                to this trip.
              </p>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={saveMutation.isPending}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={
                  saveMutation.isPending || !title.trim() || invalidEndTime
                }
              >
                {saveMutation.isPending
                  ? "Saving…"
                  : draftMode
                    ? isEditing
                      ? "Apply to Draft"
                      : "Add to Draft"
                    : isEditing
                      ? "Save Changes"
                      : "Add to Schedule"}
              </button>
            </div>
          </div>
        </div>
      </form>
    </ModalDialog>
  )
}
