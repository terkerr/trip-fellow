import type { TripImportNewPayload, TripImportPayload } from "@/lib/api"

export function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export function parseIsoDate(isoDate: string): Date {
  const [year, month, day] = isoDate.split("-").map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

export function addDaysIso(isoDate: string, days: number): string {
  const dt = parseIsoDate(isoDate)
  dt.setDate(dt.getDate() + days)
  return toIsoDate(dt)
}

export function diffDaysInclusive(startIso: string, endIso: string): number {
  const start = parseIsoDate(startIso)
  const end = parseIsoDate(endIso)
  const msPerDay = 86_400_000
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / msPerDay) + 1)
}

export function formatMoney(amount: number | string, currency = "VND"): string {
  const code = (currency || "VND").toUpperCase()
  // Decimal fields from the API may arrive as strings. Convert only for display.
  const numeric = Number(amount)
  const value = Number.isFinite(numeric) ? numeric : 0
  if (code === "VND") {
    return `${new Intl.NumberFormat("vi-VN").format(Math.round(value))} ₫`
  }
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: code === "JPY" || code === "KRW" ? 0 : 2,
    }).format(value)
  } catch {
    return `${value.toLocaleString()} ${code}`
  }
}

export function formatDateRange(startIso: string, endIso: string): string {
  const start = parseIsoDate(startIso)
  const end = parseIsoDate(endIso)
  const fmtMonthDay = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  })
  const fmtFull = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
  if (start.getFullYear() === end.getFullYear()) {
    return `${fmtMonthDay.format(start)} – ${fmtFull.format(end)}`
  }
  return `${fmtFull.format(start)} – ${fmtFull.format(end)}`
}

export function formatDayHeader(
  startIso: string,
  dayIndex: number,
): { isoDate: string; shortDate: string; weekday: string } {
  const isoDate = addDaysIso(startIso, dayIndex)
  const dt = parseIsoDate(isoDate)
  return {
    isoDate,
    shortDate: new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(dt),
    weekday: new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(dt),
  }
}

export type DayTemporalStatus = "past" | "today" | "future"

export function getDayTemporalStatus(
  dayIsoDate: string,
  todayIso: string = toIsoDate(new Date()),
): DayTemporalStatus {
  if (dayIsoDate < todayIso) return "past"
  if (dayIsoDate > todayIso) return "future"
  return "today"
}

export function getTripTodayIndex(
  startIso: string,
  endIso: string,
  todayIso: string = toIsoDate(new Date()),
): number | null {
  if (!startIso || !endIso || todayIso < startIso || todayIso > endIso) {
    return null
  }
  const idx = diffDaysInclusive(startIso, todayIso) - 1
  const totalDays = diffDaysInclusive(startIso, endIso)
  return idx >= 0 && idx < totalDays ? idx : null
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.floor(totalMinutes)))
  const hours = String(Math.floor(clamped / 60)).padStart(2, "0")
  const mins = String(clamped % 60).padStart(2, "0")
  return `${hours}:${mins}`
}

export function computeNowLineIndex(
  activities: ReadonlyArray<{ start_time: string }>,
  nowMinutes: number,
): number {
  for (let i = 0; i < activities.length; i++) {
    const startMins = parseTimeToMinutes(activities[i].start_time)
    if (startMins !== null && startMins > nowMinutes) {
      return i
    }
  }
  return activities.length
}

export function computeEdgeAutoScrollVelocity(
  pointerX: number,
  rectLeft: number,
  rectRight: number,
  edgeThreshold = 88,
  maxSpeed = 18,
): number {
  const width = rectRight - rectLeft
  if (width <= 0 || edgeThreshold <= 0 || maxSpeed <= 0) return 0
  const effectiveThreshold = Math.min(edgeThreshold, width / 3)
  if (effectiveThreshold <= 0) return 0

  if (pointerX < rectLeft + effectiveThreshold) {
    const distanceIntoEdge = rectLeft + effectiveThreshold - pointerX
    const ratio = Math.min(1, Math.max(0, distanceIntoEdge / effectiveThreshold))
    return -maxSpeed * (0.25 + 0.75 * ratio * ratio)
  }

  if (pointerX > rectRight - effectiveThreshold) {
    const distanceIntoEdge = pointerX - (rectRight - effectiveThreshold)
    const ratio = Math.min(1, Math.max(0, distanceIntoEdge / effectiveThreshold))
    return maxSpeed * (0.25 + 0.75 * ratio * ratio)
  }

  return 0
}

export function getCategoryTagClass(category: string): string {
  const normalized = category.trim().toLowerCase()
  if (normalized.includes("cafe") || normalized.includes("cà phê")) {
    return "category-cafe"
  }
  if (normalized.includes("quán ăn") || normalized.includes("food")) {
    return "category-food"
  }
  if (normalized.includes("tham quan") || normalized.includes("culture")) {
    return "category-culture"
  }
  if (
    normalized.includes("giải trí") ||
    normalized.includes("nghỉ dưỡng") ||
    normalized.includes("outdoors")
  ) {
    return "category-outdoors"
  }
  return "category-explore"
}

export function formatLabelDisplay(label: string): string {
  const map: Record<string, string> = {
    "địa điểm tham quan": "Địa điểm tham quan",
    "quán ăn": "Quán ăn",
    cafe: "Cafe",
    "công viên giải trí": "Công viên giải trí",
    "khu nghỉ dưỡng": "Khu nghỉ dưỡng",
    "địa điểm mua sắm": "Địa điểm mua sắm",
  }
  return map[label] || label
}

export function normalizeImportedItinerary(
  raw: unknown,
  durationDays: number,
): TripImportPayload {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid JSON structure.")
  }
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.activities) || obj.activities.length > 200) {
    throw new Error("JSON must contain an activities array (max 200 items).")
  }

  const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/
  const activities = obj.activities.map((entry) => {
    if (!entry || typeof entry !== "object") {
      throw new Error("Invalid activity entry.")
    }
    const item = entry as Record<string, unknown>
    const rawDay =
      typeof item.day_index === "number"
        ? item.day_index
        : typeof item.day === "number"
          ? item.day
          : null
    const rawDate =
      typeof item.activity_date === "string" ? item.activity_date : null

    if (rawDay === null && !rawDate) {
      throw new Error("Each activity must specify day_index (or day) or activity_date.")
    }
    if (rawDay !== null && (!Number.isInteger(rawDay) || rawDay < 0 || rawDay >= durationDays)) {
      throw new Error(`Activity day ${rawDay + 1} is outside this trip's ${durationDays}-day range.`)
    }

    const startTime =
      typeof item.start_time === "string"
        ? item.start_time
        : typeof item.time === "string"
          ? item.time
          : "09:00"
    if (!timeRegex.test(startTime)) {
      throw new Error(`Invalid start time "${startTime}". Expected HH:MM.`)
    }

    const endTime = typeof item.end_time === "string" ? item.end_time : null
    if (endTime && !timeRegex.test(endTime)) {
      throw new Error(`Invalid end time "${endTime}". Expected HH:MM.`)
    }

    const title = typeof item.title === "string" ? item.title.trim() : ""
    if (!title) {
      throw new Error("Each imported activity must have a title.")
    }

    const rawCost =
      typeof item.estimated_cost === "number"
        ? item.estimated_cost
        : typeof item.cost === "number"
          ? item.cost
          : 0
    if (!Number.isFinite(rawCost) || rawCost < 0) {
      throw new Error(`Invalid cost on activity "${title}".`)
    }

    const locationName =
      typeof item.location_name === "string"
        ? item.location_name
        : typeof item.location === "string"
          ? item.location
          : null

    const category =
      typeof item.category === "string" && item.category.trim()
        ? item.category.trim()
        : "địa điểm tham quan"

    return {
      day_index: rawDay,
      activity_date: rawDate,
      start_time: startTime,
      end_time: endTime,
      title,
      location_id: typeof item.location_id === "string" ? item.location_id : null,
      location_name: locationName,
      category,
      estimated_cost: rawCost,
      description: typeof item.description === "string" ? item.description : null,
      is_outdoor: Boolean(item.is_outdoor ?? item.rain ?? false),
    }
  })

  return {
    version: typeof obj.version === "number" ? obj.version : 1,
    replace_existing: true,
    activities,
  }
}

export interface ParsedExportedTrip extends TripImportNewPayload {
  duration_days: number
}

export function parseExportedTripJson(
  raw: unknown,
  fallbackStartIso: string = toIsoDate(new Date()),
): ParsedExportedTrip {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid Trip Fellow JSON file.")
  }
  const obj = raw as Record<string, unknown>
  const tripMeta =
    obj.trip && typeof obj.trip === "object"
      ? (obj.trip as Record<string, unknown>)
      : {}

  const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/
  const rawStart =
    typeof tripMeta.start_date === "string" && isoDateRegex.test(tripMeta.start_date)
      ? tripMeta.start_date
      : fallbackStartIso
  const rawEnd =
    typeof tripMeta.end_date === "string" && isoDateRegex.test(tripMeta.end_date)
      ? tripMeta.end_date
      : null

  let durationDays =
    rawEnd && rawEnd >= rawStart ? diffDaysInclusive(rawStart, rawEnd) : 1

  if (!Array.isArray(obj.activities) || obj.activities.length > 200) {
    throw new Error("JSON must contain an activities array (max 200 items).")
  }

  for (const entry of obj.activities) {
    if (entry && typeof entry === "object") {
      const item = entry as Record<string, unknown>
      const dIdx =
        typeof item.day_index === "number"
          ? item.day_index
          : typeof item.day === "number"
            ? item.day
            : typeof item.activity_date === "string" &&
                isoDateRegex.test(item.activity_date) &&
                item.activity_date >= rawStart
              ? diffDaysInclusive(rawStart, item.activity_date) - 1
              : null
      if (dIdx !== null && Number.isInteger(dIdx) && dIdx >= 0) {
        durationDays = Math.max(durationDays, dIdx + 1)
      }
    }
  }

  if (durationDays > 30) {
    throw new Error("Imported trip duration cannot exceed 30 days.")
  }

  const normalized = normalizeImportedItinerary(raw, durationDays)
  const resolvedActivities = normalized.activities
    .map((act) => {
      let dayIdx = typeof act.day_index === "number" ? act.day_index : null
      if (dayIdx === null && act.activity_date) {
        if (!isoDateRegex.test(act.activity_date)) {
          throw new Error(`Invalid activity_date "${act.activity_date}".`)
        }
        dayIdx = diffDaysInclusive(rawStart, act.activity_date) - 1
      }
      if (dayIdx === null || dayIdx < 0 || dayIdx >= durationDays) {
        throw new Error(
          `Activity "${act.title}" falls outside the ${durationDays}-day schedule.`,
        )
      }
      return {
        ...act,
        day_index: dayIdx,
        activity_date: null,
      }
    })
    .sort(
      (a, b) =>
        (a.day_index ?? 0) - (b.day_index ?? 0) ||
        a.start_time.localeCompare(b.start_time),
    )

  const title =
    typeof tripMeta.title === "string" && tripMeta.title.trim()
      ? tripMeta.title.trim()
      : "Imported Trip"
  const destination =
    typeof tripMeta.destination === "string" && tripMeta.destination.trim()
      ? tripMeta.destination.trim()
      : "Đà Lạt"
  const description =
    typeof tripMeta.description === "string" && tripMeta.description.trim()
      ? tripMeta.description.trim()
      : null
  const totalBudget =
    typeof tripMeta.total_budget === "number" &&
    Number.isFinite(tripMeta.total_budget) &&
    tripMeta.total_budget >= 0
      ? tripMeta.total_budget
      : 0
  const baseCurrency =
    typeof tripMeta.base_currency === "string" && tripMeta.base_currency.trim()
      ? tripMeta.base_currency.trim().toUpperCase()
      : "VND"
  const travelStyle =
    typeof tripMeta.travel_style === "string" && tripMeta.travel_style.trim()
      ? tripMeta.travel_style.trim()
      : null

  return {
    title,
    destination,
    description,
    start_date: rawStart,
    end_date: addDaysIso(rawStart, durationDays - 1),
    duration_days: durationDays,
    total_budget: totalBudget,
    base_currency: baseCurrency,
    travel_style: travelStyle,
    activities: resolvedActivities,
  }
}
