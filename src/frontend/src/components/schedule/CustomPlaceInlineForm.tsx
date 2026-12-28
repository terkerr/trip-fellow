import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { MapPin, Plus, X } from "lucide-react"

import { ApiError, locationsApi, type LocationItem } from "@/lib/api"
import { formatLabelDisplay } from "@/lib/scheduleUtils"

export const CUSTOM_PLACE_CATEGORY_OPTIONS = [
  "địa điểm tham quan",
  "quán ăn",
  "cafe",
  "bến xe",
  "công viên giải trí",
  "khu nghỉ dưỡng",
  "địa điểm mua sắm",
  "Transport",
  "Accommodation",
] as const

interface CustomPlaceInlineFormProps {
  defaultCity: string
  initialName?: string
  submitLabel?: string
  onCancel: () => void
  onCreated: (place: LocationItem) => void
}

export function CustomPlaceInlineForm({
  defaultCity,
  initialName = "",
  submitLabel = "Save & Use Place",
  onCancel,
  onCreated,
}: CustomPlaceInlineFormProps) {
  const [name, setName] = useState(initialName.trim())
  const [label, setLabel] = useState<string>("địa điểm tham quan")
  const [address, setAddress] = useState("")
  const [googleMapsUrl, setGoogleMapsUrl] = useState("")
  const [validationError, setValidationError] = useState("")

  const createMutation = useMutation({
    mutationFn: () =>
      locationsApi.create({
        city: defaultCity.trim() || "Custom",
        label,
        name: name.trim(),
        address: address.trim(),
        google_maps_url: googleMapsUrl.trim() || null,
      }),
    onSuccess: (created) => {
      onCreated(created)
    },
  })

  const handleSave = () => {
    setValidationError("")
    if (!name.trim()) {
      setValidationError("Place name is required.")
      return
    }
    if (!address.trim()) {
      setValidationError("Address is required.")
      return
    }
    createMutation.mutate()
  }

  const errorText =
    validationError ||
    (createMutation.error instanceof ApiError
      ? createMutation.error.message
      : createMutation.error
        ? "Could not save custom place right now."
        : "")

  return (
    <div
      role="region"
      aria-label="Add trip custom place"
      data-testid="custom-place-inline-form"
      style={{
        border: "1px solid var(--border)",
        borderRadius: "12px",
        padding: "12px 14px",
        background: "var(--canvas)",
        display: "grid",
        gap: "10px",
        marginBottom: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          <MapPin size={14} style={{ color: "var(--ocean)" }} aria-hidden="true" />
          <strong style={{ fontSize: "13.5px" }}>New Custom Place</strong>
          <span className="pill pill-neutral" style={{ fontSize: "11px" }}>
            Trip-only · Private
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close custom place form"
          onClick={onCancel}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <small className="muted" style={{ marginTop: "-4px" }}>
        Saved only for this trip — never added to the shared destination catalog.
      </small>

      <div className="form-two">
        <label>
          Place name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Bến xe Liên tỉnh Đà Lạt"
            aria-label="Custom place name"
          />
        </label>
        <label>
          Category
          <select
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            aria-label="Custom place category"
          >
            {CUSTOM_PLACE_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {formatLabelDisplay(opt)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label>
        Address
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="e.g. 01 Tô Hiến Thành, Phường 3, Đà Lạt"
          aria-label="Custom place address"
        />
      </label>

      <label>
        Google Maps link (optional)
        <input
          value={googleMapsUrl}
          onChange={(e) => setGoogleMapsUrl(e.target.value)}
          placeholder="https://maps.google.com/..."
          aria-label="Custom place Google Maps link"
        />
      </label>

      {errorText && (
        <p className="field-error" role="alert" style={{ margin: 0 }}>
          {errorText}
        </p>
      )}

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
        <button
          type="button"
          className="btn btn-outline"
          disabled={createMutation.isPending}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={createMutation.isPending}
          onClick={handleSave}
          data-testid="custom-place-submit-btn"
        >
          <Plus size={13} aria-hidden="true" />
          {createMutation.isPending ? "Saving…" : submitLabel}
        </button>
      </div>
    </div>
  )
}
