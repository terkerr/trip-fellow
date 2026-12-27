import { useState } from "react"
import { useMutation } from "@tanstack/react-query"

import { ModalDialog } from "@/components/schedule/ModalDialog"
import {
  ApiError,
  tripsApi,
  type TripDetail,
  type TripUpdatePayload,
} from "@/lib/api"

interface EditTripModalProps {
  trip: TripDetail
  draftMode?: boolean
  onDraftSave?: (payload: TripUpdatePayload) => void
  onClose: () => void
  onUpdated: (trip: TripDetail) => void
}

export function EditTripModal({
  trip,
  draftMode = false,
  onDraftSave,
  onClose,
  onUpdated,
}: EditTripModalProps) {
  const [title, setTitle] = useState(trip.title)
  const [destination, setDestination] = useState(trip.destination)
  const [startDate, setStartDate] = useState(trip.start_date)
  const [endDate, setEndDate] = useState(trip.end_date)
  const [totalBudget, setTotalBudget] = useState(String(trip.total_budget))
  const [baseCurrency, setBaseCurrency] = useState(trip.base_currency)
  const [travelStyle, setTravelStyle] = useState(
    trip.travel_style || "Slow & local",
  )
  const [description, setDescription] = useState(trip.description || "")

  const updateMutation = useMutation({
    mutationFn: () =>
      tripsApi.update(trip.trip_id, {
        title: title.trim(),
        destination: destination.trim(),
        start_date: startDate,
        end_date: endDate,
        total_budget: Math.max(0, Number(totalBudget) || 0),
        base_currency: baseCurrency,
        travel_style: travelStyle,
        description: description.trim() || null,
        version: trip.version,
      }),
    onSuccess: (updated) => onUpdated(updated),
  })

  const dateInvalid = Boolean(startDate && endDate && endDate < startDate)
  const errorMessage =
    updateMutation.error instanceof ApiError
      ? updateMutation.error.message
      : updateMutation.error
        ? "Unable to update trip details."
        : dateInvalid
          ? "End date must be on or after start date."
          : ""

  return (
    <ModalDialog
      title="Edit trip details & dates"
      eyebrow="UPDATE TRIP SETTINGS"
      titleId="edit-trip-title"
      onClose={onClose}
    >
      <form
        className="simple-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (dateInvalid) return
          if (draftMode && onDraftSave) {
            onDraftSave({
              title: title.trim(),
              destination: destination.trim(),
              start_date: startDate,
              end_date: endDate,
              total_budget: Math.max(0, Number(totalBudget) || 0),
              base_currency: baseCurrency,
              travel_style: travelStyle,
              description: description.trim() || null,
              version: trip.version,
            })
            return
          }
          updateMutation.mutate()
        }}
      >
        <label>
          Trip title
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Destination
          <input
            required
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          />
        </label>
        <div className="form-two">
          <label>
            Start date
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </label>
          <label>
            End date
            <input
              type="date"
              required
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </label>
        </div>
        <div className="form-two">
          <label>
            Budget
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
          Travel style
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
          Notes
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>

        {errorMessage && (
          <p className="field-error" role="alert">
            {errorMessage}
          </p>
        )}

        {draftMode && (
          <p className="ai-inline-note">
            Changes are staged in your local draft. Click{" "}
            <strong>Save Changes</strong> on the planner board to persist to the
            database.
          </p>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={updateMutation.isPending || dateInvalid}
          >
            {updateMutation.isPending
              ? "Saving…"
              : draftMode
                ? "Apply to Draft"
                : "Save Trip Changes"}
          </button>
        </div>
      </form>
    </ModalDialog>
  )
}
