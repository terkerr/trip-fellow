import { useState } from "react"

import { ModalDialog } from "@/components/schedule/ModalDialog"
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
  const [draft, setDraft] = useState<AdvancedPreferencesPayload>({
    indoor_outdoor: value.indoor_outdoor ?? null,
    crowd_level: value.crowd_level ?? null,
    travel_pace: value.travel_pace ?? null,
    low_walking: Boolean(value.low_walking),
    family_friendly: Boolean(value.family_friendly),
    low_weather_dependency: Boolean(value.low_weather_dependency),
    prefer_free_or_budget: Boolean(value.prefer_free_or_budget),
  })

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
    <ModalDialog
      title="Advanced Preferences"
      eyebrow="OPTIONAL · PREFERRED, NOT REQUIRED"
      titleId="advanced-prefs-title"
      maxWidth="560px"
      onClose={onClose}
    >
      <div className="stack ai-adv-body">
        <p className="muted ai-adv-intro">
          These options guide prioritization and are never strict filters.
          Closing without saving will keep your previous selections.
        </p>

        <div className="ai-adv-group">
          <div className="ai-adv-label-row">
            <label>Setting preference</label>
            <span className="pill pill-amber">Preferred, optional</span>
          </div>
          <div className="focus-tags ai-tags-flush">
            {INDOOR_OUTDOOR_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                aria-pressed={(draft.indoor_outdoor || "") === opt.value}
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

        <div className="ai-adv-group">
          <div className="ai-adv-label-row">
            <label>Desired atmosphere</label>
            <span className="pill pill-amber">Preferred, optional</span>
          </div>
          <div className="focus-tags ai-tags-flush">
            {CROWD_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                aria-pressed={(draft.crowd_level || "") === opt.value}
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

        <div className="ai-adv-group">
          <div className="ai-adv-label-row">
            <label>Trip pace</label>
            <span className="pill pill-amber">Preferred, optional</span>
            {draft.travel_pace && (
              <button
                type="button"
                className="text-button ai-adv-clear-inline"
                onClick={() =>
                  setDraft((prev) => ({ ...prev, travel_pace: null }))
                }
              >
                Clear
              </button>
            )}
          </div>
          <div className="stack ai-adv-options">
            {PACE_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className={`choice-card ai-adv-choice ${draft.travel_pace === opt.value ? "chosen" : ""}`}
              >
                <input
                  type="radio"
                  name="advanced_travel_pace"
                  checked={draft.travel_pace === opt.value}
                  onChange={() =>
                    setDraft((prev) => ({
                      ...prev,
                      travel_pace: opt.value,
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

        <div className="ai-adv-group">
          <div className="ai-adv-label-row">
            <label>Other preferences</label>
            <span className="pill pill-amber">Preferred, optional</span>
          </div>
          <div className="stack ai-adv-options">
            <label className="checkbox-label ai-adv-checkbox">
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
            <label className="checkbox-label ai-adv-checkbox">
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
            <label className="checkbox-label ai-adv-checkbox">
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
            <label className="checkbox-label ai-adv-checkbox">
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

        <div className="modal-actions ai-adv-footer">
          <button type="button" className="text-button" onClick={handleReset}>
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
    </ModalDialog>
  )
}
