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
      maxWidth="860px"
      onClose={onClose}
    >
      <div className="simple-form" style={{ maxWidth: 820 }}>
        <p className="muted" style={{ marginBottom: 18 }}>
          Choose how you want to start planning your next journey.
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 16,
          }}
        >
          <button
            type="button"
            className="choice-card chosen"
            onClick={onSelectAi}
            style={{
              flexDirection: "column",
              alignItems: "flex-start",
              textAlign: "left",
              padding: 20,
              margin: 0,
              gap: 10,
            }}
          >
            <span
              className="note-icon"
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: "var(--white)",
              }}
            >
              <Sparkles size={20} />
            </span>
            <div>
              <strong style={{ fontSize: 14 }}>Create with AI</strong>
              <p style={{ marginTop: 6 }}>
                Describe your trip in natural language, set optional
                preferences, and preview a ready-made day-by-day itinerary.
              </p>
            </div>
            <span className="pill pill-blue">Recommended</span>
          </button>

          <button
            type="button"
            className="choice-card"
            onClick={onSelectManual}
            style={{
              flexDirection: "column",
              alignItems: "flex-start",
              textAlign: "left",
              padding: 20,
              margin: 0,
              gap: 10,
            }}
          >
            <span
              className="note-icon"
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
              }}
            >
              <CalendarPlus size={20} />
            </span>
            <div>
              <strong style={{ fontSize: 14 }}>Create Manually</strong>
              <p style={{ marginTop: 6 }}>
                Pick your destination, dates, and activities directly from the
                curated place catalog or start with an empty schedule.
              </p>
            </div>
            <span className="pill pill-neutral">Classic flow</span>
          </button>

          {onSelectImport && (
            <button
              type="button"
              className="choice-card"
              onClick={onSelectImport}
              data-testid="choice-import-trip"
              style={{
                flexDirection: "column",
                alignItems: "flex-start",
                textAlign: "left",
                padding: 20,
                margin: 0,
                gap: 10,
              }}
            >
              <span
                className="note-icon"
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                }}
              >
                <FileJson size={20} />
              </span>
              <div>
                <strong style={{ fontSize: 14 }}>Import Trip</strong>
                <p style={{ marginTop: 6 }}>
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
