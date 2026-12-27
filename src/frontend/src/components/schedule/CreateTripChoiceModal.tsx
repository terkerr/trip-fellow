import { CalendarPlus, FileJson, Sparkles } from "lucide-react"

import { ModalDialog } from "@/components/schedule/ModalDialog"

interface CreateTripChoiceModalProps {
  onClose: () => void
  onSelectAi: () => void
  onSelectManual: () => void
  onSelectImport?: () => void
}

export function CreateTripChoiceModal({
  onClose,
  onSelectAi,
  onSelectManual,
  onSelectImport,
}: CreateTripChoiceModalProps) {
  return (
    <ModalDialog
      title="Create a new trip"
      eyebrow="NEW TRIP WORKSPACE"
      titleId="create-trip-choice-title"
      maxWidth="860px"
      onClose={onClose}
    >
      <div className="simple-form choice-modal-body">
        <p className="muted choice-modal-intro">
          Choose how you want to start planning your next journey.
        </p>

        <div className="choice-option-grid">
          <button
            type="button"
            className="choice-card chosen choice-option-card"
            onClick={onSelectAi}
          >
            <span className="note-icon choice-option-icon is-featured">
              <Sparkles size={20} aria-hidden="true" />
            </span>
            <div className="choice-option-copy">
              <strong>Create with AI</strong>
              <p>
                Describe your trip in natural language, set optional
                preferences, and preview a ready-made day-by-day itinerary.
              </p>
            </div>
            <span className="pill pill-blue">Recommended</span>
          </button>

          <button
            type="button"
            className="choice-card choice-option-card"
            onClick={onSelectManual}
          >
            <span className="note-icon choice-option-icon">
              <CalendarPlus size={20} aria-hidden="true" />
            </span>
            <div className="choice-option-copy">
              <strong>Create Manually</strong>
              <p>
                Pick your destination, dates, and activities directly from the
                curated place catalog or start with an empty schedule.
              </p>
            </div>
            <span className="pill pill-neutral">Classic flow</span>
          </button>

          {onSelectImport && (
            <button
              type="button"
              className="choice-card choice-option-card"
              onClick={onSelectImport}
              data-testid="choice-import-trip"
            >
              <span className="note-icon choice-option-icon">
                <FileJson size={20} aria-hidden="true" />
              </span>
              <div className="choice-option-copy">
                <strong>Import Trip</strong>
                <p>
                  Upload an exported trip JSON file to load its daily schedule.
                </p>
              </div>
              <span className="pill pill-amber">From JSON file</span>
            </button>
          )}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </ModalDialog>
  )
}
