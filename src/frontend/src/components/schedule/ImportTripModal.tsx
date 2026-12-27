import { useMemo, useRef, useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { Calendar, Clock, FileJson, MapPin, Upload } from "lucide-react"

import { ModalDialog } from "@/components/schedule/ModalDialog"
import { ApiError, tripsApi, type TripDetail } from "@/lib/api"
import {
  addDaysIso,
  diffDaysInclusive,
  formatDayHeader,
  formatLabelDisplay,
  formatMoney,
  getCategoryTagClass,
  parseExportedTripJson,
  toIsoDate,
  type ParsedExportedTrip,
} from "@/lib/scheduleUtils"

interface ImportTripModalProps {
  onBack?: () => void
  onClose: () => void
  onCreated: (trip: TripDetail) => void
}

const CURRENCY_OPTIONS = ["VND", "USD", "EUR", "JPY", "GBP"]

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text()
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ""))
    reader.onerror = () => reject(new Error("Could not read file."))
    reader.readAsText(file)
  })
}

export function ImportTripModal({
  onBack,
  onClose,
  onCreated,
}: ImportTripModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState("")
  const [parsedTrip, setParsedTrip] = useState<ParsedExportedTrip | null>(null)
  const [parseError, setParseError] = useState("")

  const [title, setTitle] = useState("")
  const [destination, setDestination] = useState("Đà Lạt")
  const [startDate, setStartDate] = useState(() => toIsoDate(new Date()))
  const [endDate, setEndDate] = useState(() => toIsoDate(new Date()))
  const [totalBudget, setTotalBudget] = useState("0")
  const [baseCurrency, setBaseCurrency] = useState("VND")
  const [travelStyle, setTravelStyle] = useState("")
  const [description, setDescription] = useState("")

  const applyParsedFile = (name: string, parsed: ParsedExportedTrip) => {
    setFileName(name)
    setParsedTrip(parsed)
    setParseError("")
    setTitle(parsed.title)
    setDestination(parsed.destination)
    setStartDate(parsed.start_date)
    setEndDate(parsed.end_date)
    setTotalBudget(String(parsed.total_budget ?? 0))
    setBaseCurrency(parsed.base_currency || "VND")
    setTravelStyle(parsed.travel_style || "")
    setDescription(parsed.description || "")
  }

  const handleFileLoad = async (file: File) => {
    setParseError("")
    try {
      const text = await readFileAsText(file)
      const raw = JSON.parse(text)
      const normalized = parseExportedTripJson(raw)
      applyParsedFile(file.name, normalized)
    } catch (err) {
      setParsedTrip(null)
      setFileName("")
      setParseError(
        err instanceof Error
          ? err.message
          : "Could not parse this Trip Fellow JSON file.",
      )
    }
  }

  const minRequiredDays = useMemo(() => {
    if (!parsedTrip || parsedTrip.activities.length === 0) return 1
    return (
      Math.max(...parsedTrip.activities.map((a) => a.day_index ?? 0)) + 1
    )
  }, [parsedTrip])

  const currentDurationDays = useMemo(() => {
    if (!startDate || !endDate || endDate < startDate) return 0
    return diffDaysInclusive(startDate, endDate)
  }, [startDate, endDate])

  const dateRangeError = useMemo(() => {
    if (!parsedTrip) return ""
    if (!startDate || !endDate || endDate < startDate) {
      return "End date must be on or after start date."
    }
    if (currentDurationDays > 30) {
      return "Trip duration cannot exceed 30 days."
    }
    if (currentDurationDays < minRequiredDays) {
      return `Schedule has stops up to Day ${minRequiredDays}. Keep at least ${minRequiredDays} days.`
    }
    return ""
  }, [parsedTrip, startDate, endDate, currentDurationDays, minRequiredDays])

  const activitiesByDay = useMemo(() => {
    const grouped: Record<number, NonNullable<ParsedExportedTrip["activities"]>> = {}
    if (!parsedTrip) return grouped
    const daysCount = Math.max(currentDurationDays, minRequiredDays, 1)
    for (let d = 0; d < daysCount; d++) grouped[d] = []
    for (const act of parsedTrip.activities) {
      const idx = act.day_index ?? 0
      if (!grouped[idx]) grouped[idx] = []
      grouped[idx].push(act)
    }
    return grouped
  }, [parsedTrip, currentDurationDays, minRequiredDays])

  const importCreateMutation = useMutation({
    mutationFn: () =>
      tripsApi.createFromImport({
        title: title.trim() || parsedTrip?.title || "Imported Trip",
        destination: destination.trim() || parsedTrip?.destination || "Đà Lạt",
        description: description.trim() || null,
        start_date: startDate,
        end_date: endDate,
        total_budget: Math.max(0, Number(totalBudget) || 0),
        base_currency: baseCurrency,
        travel_style: travelStyle.trim() || null,
        activities: parsedTrip?.activities || [],
      }),
    onSuccess: (created) => {
      onCreated(created)
    },
  })

  const serverError =
    importCreateMutation.error instanceof ApiError
      ? importCreateMutation.error.message
      : importCreateMutation.error
        ? "Unable to create trip from imported JSON."
        : ""

  const handleStartDateChange = (nextStart: string) => {
    const span = Math.max(currentDurationDays, parsedTrip?.duration_days || 1, 1)
    setStartDate(nextStart)
    if (nextStart) {
      setEndDate(addDaysIso(nextStart, span - 1))
    }
  }

  return (
    <ModalDialog
      title="Import a trip from JSON"
      eyebrow="IMPORT TRIP WORKSPACE"
      maxWidth={parsedTrip ? "940px" : "580px"}
      onBack={onBack}
      backLabel="Back to create options"
      backDisabled={importCreateMutation.isPending}
      onClose={onClose}
    >
      <input
        hidden
        ref={fileInputRef}
        type="file"
        data-testid="import-trip-file-input"
        accept=".json,application/json"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (file) {
            await handleFileLoad(file)
          }
          e.target.value = ""
        }}
      />

      {!parsedTrip ? (
        <div className="simple-form">
          <div
            onDragOver={(e) => {
              e.preventDefault()
            }}
            onDrop={async (e) => {
              e.preventDefault()
              const dropped = e.dataTransfer.files?.[0]
              if (dropped) {
                await handleFileLoad(dropped)
              }
            }}
            style={{
              border: "2px dashed var(--border)",
              borderRadius: 14,
              padding: "32px 20px",
              textAlign: "center",
              background: "var(--canvas)",
              display: "grid",
              gap: 10,
              justifyItems: "center",
            }}
          >
            <span
              className="note-icon"
              style={{ width: 46, height: 46, borderRadius: 12 }}
            >
              <FileJson size={22} />
            </span>
            <div>
              <strong>Drop your trip JSON file here</strong>
              <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
                Upload an exported <code>.json</code> schedule to create a new
                trip.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} /> Choose JSON File
            </button>
          </div>

          {parseError && (
            <div className="auth-error" role="alert" style={{ marginTop: 12 }}>
              {parseError}
            </div>
          )}

          <div className="modal-actions" style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (dateRangeError || !title.trim() || !destination.trim()) return
            importCreateMutation.mutate()
          }}
        >
          <div className="modal-columns">
            <div className="modal-pane">
              <div
                className="safeguard"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <div>
                  <strong>Loaded: {fileName}</strong>
                  <p>
                    {parsedTrip.activities.length}{" "}
                    {parsedTrip.activities.length === 1 ? "stop" : "stops"}{" "}
                    across {parsedTrip.duration_days}{" "}
                    {parsedTrip.duration_days === 1 ? "day" : "days"}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ fontSize: 12, padding: "6px 10px", flexShrink: 0 }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Change file
                </button>
              </div>

              <label>
                Trip name
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Imported trip title"
                />
              </label>

              <label>
                Destination
                <input
                  required
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="e.g. Đà Lạt"
                />
              </label>

              <div className="form-two">
                <label>
                  Start date
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                  />
                </label>
                <label>
                  End date ({currentDurationDays || 1}{" "}
                  {currentDurationDays === 1 ? "day" : "days"})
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
                  Target budget
                  <input
                    type="number"
                    min="0"
                    step="any"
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
                    {CURRENCY_OPTIONS.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label>
                Notes (optional)
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional trip notes…"
                />
              </label>

              {(dateRangeError || parseError || serverError) && (
                <div className="auth-error" role="alert">
                  {dateRangeError || parseError || serverError}
                </div>
              )}
            </div>

            <div className="modal-pane">
              <div className="section-title">
                <h3>Day-by-day schedule preview</h3>
                <span className="pill pill-blue">
                  {parsedTrip.activities.length} activities
                </span>
              </div>

              <div
                style={{
                  maxHeight: 360,
                  overflowY: "auto",
                  display: "grid",
                  gap: 12,
                  paddingRight: 4,
                }}
              >
                {Object.entries(activitiesByDay).map(([dayStr, dayActs]) => {
                  const d = Number(dayStr)
                  const dayHeader = startDate
                    ? formatDayHeader(startDate, d)
                    : null
                  return (
                    <div
                      key={d}
                      style={{
                        border: "1px solid var(--border)",
                        borderRadius: 12,
                        padding: "10px 12px",
                        background: "var(--surface)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          marginBottom: dayActs.length > 0 ? 8 : 0,
                        }}
                      >
                        <strong
                          style={{
                            fontSize: 13,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <Calendar size={13} /> Day {d + 1}
                          {dayHeader
                            ? ` · ${dayHeader.shortDate} (${dayHeader.weekday})`
                            : ""}
                        </strong>
                        <span className="muted" style={{ fontSize: 12 }}>
                          {dayActs.length}{" "}
                          {dayActs.length === 1 ? "stop" : "stops"}
                        </span>
                      </div>

                      {dayActs.length === 0 ? (
                        <small className="muted">No stops scheduled</small>
                      ) : (
                        <div style={{ display: "grid", gap: 6 }}>
                          {dayActs.map((act, idx) => (
                            <div
                              key={`${d}-${idx}-${act.title}`}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 8,
                                fontSize: 13,
                                padding: "6px 8px",
                                borderRadius: 8,
                                background: "var(--canvas)",
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 6,
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <span
                                    style={{
                                      fontSize: 12,
                                      color: "var(--muted)",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 3,
                                    }}
                                  >
                                    <Clock size={11} />
                                    {act.start_time}
                                    {act.end_time ? `–${act.end_time}` : ""}
                                  </span>
                                  <strong>{act.title}</strong>
                                  <span
                                    className={`tag ${getCategoryTagClass(act.category)}`}
                                  >
                                    {formatLabelDisplay(act.category)}
                                  </span>
                                </div>
                                {act.location_name &&
                                  act.location_name !== act.title && (
                                    <small
                                      className="muted"
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 4,
                                      }}
                                    >
                                      <MapPin size={11} /> {act.location_name}
                                    </small>
                                  )}
                              </div>
                              {Number(act.estimated_cost || 0) > 0 && (
                                <span
                                  style={{
                                    fontSize: 12,
                                    fontWeight: 600,
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {formatMoney(
                                    Number(act.estimated_cost || 0),
                                    baseCurrency,
                                  )}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="modal-actions" style={{ marginTop: 18 }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={
                importCreateMutation.isPending ||
                Boolean(dateRangeError) ||
                !title.trim() ||
                !destination.trim()
              }
            >
              {importCreateMutation.isPending
                ? "Importing trip…"
                : `Create Trip (${parsedTrip.activities.length} Stops)`}
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  )
}
