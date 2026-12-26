import { useEffect, useMemo, useState, type CSSProperties } from "react"
import { useMutation } from "@tanstack/react-query"
import { Check, RefreshCw, Sparkles } from "lucide-react"

import { ModalDialog } from "@/components/schedule/ModalDialog"
import {
  ApiError,
  plannerExtensionsApi,
  type AiGenerateResponse,
  type TripDetail,
} from "@/lib/api"
import { formatMoney, getCategoryTagClass } from "@/lib/scheduleUtils"

const AI_GENERATION_STEPS = [
  "Analyzing destination & travel vibe…",
  "Curating top local stops & hidden gems…",
  "Balancing daily timing & target budget…",
  "Finalizing your draft itinerary…",
]

interface AiItineraryModalProps {
  trip: TripDetail
  onClose: () => void
  onImported: (updated: TripDetail) => void
}

export function AiItineraryModal({
  trip,
  onClose,
  onImported,
}: AiItineraryModalProps) {
  const [destination, setDestination] = useState(trip.destination)
  const [durationDays, setDurationDays] = useState(String(trip.duration_days))
  const [budget, setBudget] = useState(String(trip.total_budget || 5000000))
  const [travelStyle, setTravelStyle] = useState(
    trip.travel_style || "Slow & local",
  )
  const [promptText, setPromptText] = useState("")
  const [draft, setDraft] = useState<AiGenerateResponse | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [importMode, setImportMode] = useState<"append" | "replace">("append")
  const [clientError, setClientError] = useState("")
  const [stepIndex, setStepIndex] = useState(0)

  const generateMutation = useMutation({
    mutationFn: () =>
      plannerExtensionsApi.aiGenerate(trip.trip_id, {
        destination: destination.trim(),
        duration_days: Number(durationDays),
        budget: Math.max(0, Number(budget) || 0),
        travel_style: travelStyle,
        prompt_text: promptText.trim(),
      }),
    onSuccess: (res) => {
      setClientError("")
      setDraft(res)
      setSelectedIds(new Set(res.items.map((item) => item.draft_id)))
    },
  })

  useEffect(() => {
    if (!generateMutation.isPending) {
      setStepIndex(0)
      return
    }
    const id = window.setInterval(() => {
      setStepIndex((prev) => (prev + 1) % AI_GENERATION_STEPS.length)
    }, 900)
    return () => window.clearInterval(id)
  }, [generateMutation.isPending])

  const importMutation = useMutation({
    mutationFn: () => {
      if (!draft) throw new Error("Generate an itinerary draft first.")
      const chosen = draft.items.filter((item) =>
        selectedIds.has(item.draft_id),
      )
      return plannerExtensionsApi.aiImport(trip.trip_id, {
        prompt_id: draft.prompt_id,
        mode: importMode,
        items: chosen.map((item) => ({
          day_index: item.day_index,
          start_time: item.start_time,
          end_time: item.end_time,
          title: item.title,
          location_id: item.location_id,
          location_name: item.location_name,
          category: item.category,
          estimated_cost: Number(item.estimated_cost || 0),
          description: item.description,
          is_outdoor: item.is_outdoor,
        })),
      })
    },
    onSuccess: (updated) => {
      onImported(updated)
    },
  })

  const selectedItems = useMemo(
    () =>
      draft ? draft.items.filter((item) => selectedIds.has(item.draft_id)) : [],
    [draft, selectedIds],
  )

  const selectedTotalCost = useMemo(
    () =>
      selectedItems.reduce(
        (sum, item) => sum + Number(item.estimated_cost || 0),
        0,
      ),
    [selectedItems],
  )

  const toggleItem = (draftId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(draftId)) next.delete(draftId)
      else next.add(draftId)
      return next
    })
  }

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault()
    const daysNum = Number(durationDays)
    if (!destination.trim()) {
      setClientError("Please enter a destination.")
      return
    }
    if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 30) {
      setClientError("Duration must be between 1 and 30 days.")
      return
    }
    if (promptText.trim().length > 1000) {
      setClientError("Custom prompt must be 1000 characters or fewer.")
      return
    }
    setClientError("")
    generateMutation.mutate()
  }

  const apiError =
    generateMutation.error instanceof ApiError
      ? generateMutation.error.message
      : importMutation.error instanceof ApiError
        ? importMutation.error.message
        : clientError

  return (
    <ModalDialog
      title="AI Itinerary Studio"
      eyebrow="SMART PLANNER · GENERATE & SELECTIVE IMPORT"
      titleId="ai-itinerary-title"
      onClose={onClose}
    >
      <div className="modal-columns studio-columns">
        <form className="modal-pane" onSubmit={handleGenerate} noValidate>
          <label>
            Destination
            <input
              required
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="e.g. Đà Lạt, Hà Nội, Huế"
            />
          </label>

          <div className="form-two">
            <label>
              Days (trip has {trip.duration_days})
              <input
                type="number"
                min={1}
                max={30}
                required
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
              />
            </label>
            <label>
              Target budget ({trip.base_currency})
              <input
                type="number"
                min={0}
                step="any"
                required
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </label>
          </div>

          <label>
            Travel vibe &amp; style
            <select
              value={travelStyle}
              onChange={(e) => setTravelStyle(e.target.value)}
            >
              <option value="Slow & local">Slow &amp; local</option>
              <option value="Culture & discovery">
                Culture &amp; discovery
              </option>
              <option value="Food & hidden gems">Food &amp; hidden gems</option>
              <option value="Active & outdoors">Active &amp; outdoors</option>
            </select>
          </label>

          <label>
            Custom preferences (optional, {promptText.length}/1000)
            <textarea
              rows={3}
              maxLength={1000}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="e.g. Morning coffee views, family-friendly lunch spots, sunset viewpoints..."
            />
          </label>

          {apiError && (
            <div className="auth-error" role="alert">
              {apiError}
            </div>
          )}

          <div className="button-row" style={{ marginTop: "12px" }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={generateMutation.isPending}
            >
              {generateMutation.isPending ? (
                <>
                  <Sparkles size={14} className="ai-sparkle-spin" />
                  Generating draft...
                </>
              ) : draft ? (
                <>
                  <RefreshCw size={14} /> Regenerate Draft
                </>
              ) : (
                <>
                  <Sparkles size={14} /> Generate AI Itinerary
                </>
              )}
            </button>
          </div>
        </form>

        <div className="modal-pane preview-pane">
          <div className="section-title">
            <div>
              <span
                className={`eyebrow ${generateMutation.isPending || draft ? "ai-eyebrow-shimmer" : ""}`}
              >
                {generateMutation.isPending
                  ? "AI PLANNER · THINKING"
                  : draft
                    ? `PREVIEW · ${draft.provider.toUpperCase()}`
                    : "PREVIEW PANEL"}
              </span>
              <h3>
                {generateMutation.isPending
                  ? "Crafting your itinerary…"
                  : draft
                    ? `${selectedItems.length} of ${draft.items.length} stops selected`
                    : "Review before importing"}
              </h3>
            </div>
            {draft && !generateMutation.isPending && (
              <span className="pill pill-blue">
                Est. {formatMoney(selectedTotalCost, trip.base_currency)}
              </span>
            )}
          </div>

          {generateMutation.isPending ? (
            <div
              className="ai-loading-stage"
              role="status"
              aria-live="polite"
              data-testid="ai-loading-stage"
            >
              <div className="ai-orb" aria-hidden="true">
                <span className="ai-orb-ring" />
                <span className="ai-orb-ring ring-two" />
                <Sparkles size={28} className="ai-orb-icon" />
              </div>
              <p className="ai-step-text" key={stepIndex}>
                {AI_GENERATION_STEPS[stepIndex]}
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
          ) : !draft ? (
            <div className="safeguard">
              <div>
                <strong>Nothing saved until you approve</strong>
                <p>
                  Generate a structured multi-day draft, toggle individual stops,
                  and choose Append or Replace before writing to your planner.
                </p>
              </div>
            </div>
          ) : (
            <>
              <p className="muted" style={{ marginBottom: "10px" }}>
                {draft.summary}
              </p>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginBottom: "8px",
                  fontSize: "12px",
                }}
              >
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    setSelectedIds(new Set(draft.items.map((i) => i.draft_id)))
                  }
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Uncheck all
                </button>
              </div>

              <div className="catalog-results" style={{ maxHeight: "230px" }}>
                {draft.items.map((item, idx) => {
                  const checked = selectedIds.has(item.draft_id)
                  return (
                    <label
                      key={item.draft_id}
                      className={`catalog-card ai-draft-enter ${checked ? "chosen" : ""}`}
                      style={
                        {
                          cursor: "pointer",
                          "--stagger-idx": idx,
                        } as CSSProperties
                      }
                    >
                      <div className="catalog-card-head">
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItem(item.draft_id)}
                          />
                          <strong>
                            Day {item.day_index + 1} · {item.start_time} — {item.title}
                          </strong>
                        </div>
                        <span
                          className={`category-tag ${getCategoryTagClass(item.category)}`}
                        >
                          {item.category}
                        </span>
                      </div>
                      <div className="catalog-card-meta">
                        <span>
                          Est. {formatMoney(Number(item.estimated_cost), trip.base_currency)}
                        </span>
                        {item.is_outdoor && <span>· Outdoor</span>}
                      </div>
                    </label>
                  )
                })}
              </div>

              <div style={{ marginTop: "12px" }}>
                <label
                  className={`choice-card ${importMode === "append" ? "chosen" : ""}`}
                >
                  <input
                    type="radio"
                    name="aiImportMode"
                    checked={importMode === "append"}
                    onChange={() => setImportMode("append")}
                  />
                  <div>
                    <strong>Append to existing itinerary</strong>
                    <small>
                      Keep your {trip.activity_count} existing activities and
                      add selected AI stops.
                    </small>
                  </div>
                </label>
                <label
                  className={`choice-card ${importMode === "replace" ? "chosen" : ""}`}
                >
                  <input
                    type="radio"
                    name="aiImportMode"
                    checked={importMode === "replace"}
                    onChange={() => setImportMode("replace")}
                  />
                  <div>
                    <strong>Replace existing itinerary</strong>
                    <small>
                      Overwrite all {trip.activity_count} existing activities
                      with the selected AI plan.
                    </small>
                  </div>
                </label>
              </div>

              {selectedItems.length === 0 && (
                <p className="field-error" style={{ marginTop: "6px" }}>
                  Select at least 1 activity to import.
                </p>
              )}
            </>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                !draft ||
                selectedItems.length === 0 ||
                importMutation.isPending
              }
              onClick={() => importMutation.mutate()}
            >
              <Check size={14} />{" "}
              {importMutation.isPending
                ? "Importing..."
                : `Import ${selectedItems.length} Selected`}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  )
}
