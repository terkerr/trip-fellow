import { useEffect, useRef, useState } from "react"
import { X } from "lucide-react"

import { isDialogBackdropEvent } from "@/components/schedule/ModalDialog"
import type { AdvancedPreferencesPayload } from "@/lib/api"

const INDOOR_OUTDOOR_OPTIONS = [
  { value: "", label: "No preference" },
  { value: "indoor", label: "Indoor" },
  { value: "outdoor", label: "Outdoor" },
  { value: "mixed", label: "Both" },
] as const

const CROWD_OPTIONS = [
  { value: "", label: "No preference" },
  { value: "low", label: "Quiet & less crowded" },
  { value: "high", label: "Lively & bustling" },
] as const

const PACE_OPTIONS = [
  {
    value: "relaxed",
    label: "Relaxed",
    desc: "Fewer stops with more time to rest",
  },
  {
    value: "balanced",
    label: "Balanced",
    desc: "Mix of sightseeing and downtime",
  },
  {
    value: "explore",
    label: "Fast-paced",
    desc: "Cover many highlights each day",
  },
] as const

interface AdvancedPreferencesModalProps {
  value: AdvancedPreferencesPayload
  onApply: (next: AdvancedPreferencesPayload) => void
  onClose: () => void
}

export function AdvancedPreferencesModal({
  value,
  onApply,
  onClose,
}: AdvancedPreferencesModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const mouseDownOnBackdropRef = useRef<boolean | null>(null)
  const [draft, setDraft] = useState<AdvancedPreferencesPayload>({
    indoor_outdoor: value.indoor_outdoor ?? null,
    crowd_level: value.crowd_level ?? null,
    travel_pace: value.travel_pace ?? null,
    low_walking: Boolean(value.low_walking),
    family_friendly: Boolean(value.family_friendly),
    low_weather_dependency: Boolean(value.low_weather_dependency),
    prefer_free_or_budget: Boolean(value.prefer_free_or_budget),
  })

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) {
      dialog.showModal()
    }
    return () => {
      if (dialog?.open) {
        dialog.close()
      }
    }
  }, [])

  const handleReset = () => {
    setDraft({
      indoor_outdoor: null,
      crowd_level: null,
      travel_pace: null,
      low_walking: false,
      family_friendly: false,
      low_weather_dependency: false,
      prefer_free_or_budget: false,
    })
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-label="Advanced Preferences"
      style={{ width: "min(540px, calc(100% - 32px))" }}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = isDialogBackdropEvent(
          dialogRef.current,
          e,
        )
      }}
      onClick={(e) => {
        const startedInside = mouseDownOnBackdropRef.current === false
        mouseDownOnBackdropRef.current = null
        if (!startedInside && isDialogBackdropEvent(dialogRef.current, e)) {
          onClose()
        }
      }}
    >
      <div
        data-testid="modal-surface"
        style={{ width: "100%", minHeight: "100%" }}
      >
      <div className="modal-header" style={{ padding: "18px 22px" }}>
        <div>
          <span className="eyebrow">OPTIONAL · PREFERRED, NOT REQUIRED</span>
          <h2 style={{ fontSize: 18, marginTop: 4 }}>Advanced Preferences</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close advanced preferences"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>

      <div className="stack" style={{ padding: "18px 22px", gap: 16 }}>
        <p className="muted" style={{ margin: 0 }}>
          These options guide prioritization and are never strict filters.
          Closing without saving will keep your previous selections.
        </p>

        <div>
          <label style={{ marginBottom: 8 }}>
            Setting preference{" "}
            <span className="pill pill-amber" style={{ marginLeft: 6 }}>
              Preferred, optional
            </span>
          </label>
          <div className="focus-tags" style={{ margin: 0 }}>
            {INDOOR_OUTDOOR_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={
                  (draft.indoor_outdoor || "") === opt.value ? "selected" : ""
                }
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    indoor_outdoor: opt.value || null,
                  }))
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label style={{ marginBottom: 8 }}>
            Desired atmosphere{" "}
            <span className="pill pill-amber" style={{ marginLeft: 6 }}>
              Preferred, optional
            </span>
          </label>
          <div className="focus-tags" style={{ margin: 0 }}>
            {CROWD_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={
                  (draft.crowd_level || "") === opt.value ? "selected" : ""
                }
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    crowd_level: opt.value || null,
                  }))
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label style={{ marginBottom: 8 }}>
            Trip pace{" "}
            <span className="pill pill-amber" style={{ marginLeft: 6 }}>
              Preferred, optional
            </span>
          </label>
          <div className="stack" style={{ gap: 8 }}>
            {PACE_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className={`choice-card ${draft.travel_pace === opt.value ? "chosen" : ""}`}
                style={{ margin: 0, padding: "10px 12px" }}
              >
                <input
                  type="radio"
                  name="advanced_travel_pace"
                  checked={draft.travel_pace === opt.value}
                  onChange={() =>
                    setDraft((prev) => ({
                      ...prev,
                      travel_pace:
                        prev.travel_pace === opt.value ? null : opt.value,
                    }))
                  }
                />
                <div>
                  <strong>{opt.label}</strong>
                  <small>{opt.desc}</small>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label style={{ marginBottom: 8 }}>
            Other preferences{" "}
            <span className="pill pill-amber" style={{ marginLeft: 6 }}>
              Preferred, optional
            </span>
          </label>
          <div className="stack" style={{ gap: 8 }}>
            <label className="checkbox-label" style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={Boolean(draft.low_walking)}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    low_walking: e.target.checked,
                  }))
                }
              />
              <span>Minimal walking</span>
            </label>
            <label className="checkbox-label" style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={Boolean(draft.family_friendly)}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    family_friendly: e.target.checked,
                  }))
                }
              />
              <span>Kid-friendly</span>
            </label>
            <label className="checkbox-label" style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={Boolean(draft.low_weather_dependency)}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    low_weather_dependency: e.target.checked,
                  }))
                }
              />
              <span>Low weather dependency</span>
            </label>
            <label className="checkbox-label" style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={Boolean(draft.prefer_free_or_budget)}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    prefer_free_or_budget: e.target.checked,
                  }))
                }
              />
              <span>Prefer free or budget-friendly places</span>
            </label>
          </div>
        </div>

        <div
          className="modal-actions"
          style={{
            marginTop: 6,
            paddingTop: 14,
            borderTop: "1px solid var(--border)",
            justifyContent: "space-between",
          }}
        >
          <button
            type="button"
            className="text-button"
            onClick={handleReset}
          >
            Clear all
          </button>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-outline"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onApply(draft)}
            >
              Save Preferences
            </button>
          </div>
        </div>
      </div>
      </div>
    </dialog>
  )
}
