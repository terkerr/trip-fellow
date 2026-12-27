import { describe, expect, it } from "vitest"
import {
  addDaysIso,
  computeEdgeAutoScrollVelocity,
  computeNowLineIndex,
  diffDaysInclusive,
  formatDateRange,
  formatDayHeader,
  formatLabelDisplay,
  formatMinutesToTime,
  formatMoney,
  getCategoryTagClass,
  getDayTemporalStatus,
  getTripTodayIndex,
  normalizeImportedItinerary,
  parseExportedTripJson,
  parseIsoDate,
  parseTimeToMinutes,
  toIsoDate,
} from "@/lib/scheduleUtils"

describe("Schedule & Itinerary Domain Utilities (scheduleUtils)", () => {
  it("[normal] formats dates, money, day headers, categories, and valid imported JSON", () => {
    const dt = parseIsoDate("2026-12-01")
    expect(toIsoDate(dt)).toBe("2026-12-01")
    expect(addDaysIso("2026-12-01", 2)).toBe("2026-12-03")
    expect(diffDaysInclusive("2026-12-01", "2026-12-03")).toBe(3)

    expect(formatMoney(150000, "VND")).toContain("150")
    expect(formatMoney(45.5, "USD")).toContain("$45.50")
    expect(formatMoney(1500, "JPY")).toContain("1,500")
    expect(formatMoney(99, "INVALID_CUR")).toContain("INVALID_CUR")

    expect(formatDateRange("2026-12-01", "2026-12-03")).toContain("2026")
    expect(formatDateRange("2026-12-30", "2027-01-02")).toContain("2027")

    const header = formatDayHeader("2026-12-01", 1)
    expect(header.isoDate).toBe("2026-12-02")
    expect(header.weekday.length).toBeGreaterThan(0)

    expect(getCategoryTagClass("cafe")).toBe("category-cafe")
    expect(getCategoryTagClass("quán ăn")).toBe("category-food")
    expect(getCategoryTagClass("địa điểm tham quan")).toBe("category-culture")
    expect(getCategoryTagClass("khu nghỉ dưỡng")).toBe("category-outdoors")
    expect(getCategoryTagClass("Other")).toBe("category-explore")

    expect(formatLabelDisplay("cafe")).toBe("Cafe")
    expect(formatLabelDisplay("Custom Label")).toBe("Custom Label")

    const normalized = normalizeImportedItinerary(
      {
        version: 1,
        activities: [
          {
            day: 0,
            time: "08:30",
            end_time: "10:00",
            title: "Morning Coffee",
            location: "Dalat Center",
            category: "cafe",
            cost: 50000,
            rain: true,
          },
        ],
      },
      3,
    )
    expect(normalized.activities).toHaveLength(1)
    expect(normalized.activities[0].day_index).toBe(0)
    expect(normalized.activities[0].is_outdoor).toBe(true)
  })

  it("[bva] enforces inclusive 1-day floor, non-finite money fallback, and 200-item / day bounds", () => {
    expect(diffDaysInclusive("2026-12-05", "2026-12-01")).toBe(1)
    expect(formatMoney(Number.NaN, "VND")).toContain("0")

    const exactly200 = Array.from({ length: 200 }, (_, i) => ({
      day_index: 0,
      start_time: "09:00",
      title: `Stop ${i + 1}`,
    }))
    expect(normalizeImportedItinerary({ activities: exactly200 }, 1).activities).toHaveLength(200)

    const tooMany201 = [...exactly200, { day_index: 0, start_time: "09:00", title: "Overflow" }]
    expect(() => normalizeImportedItinerary({ activities: tooMany201 }, 1)).toThrow(
      /max 200 items/i,
    )

    expect(() =>
      normalizeImportedItinerary(
        { activities: [{ day_index: 3, start_time: "09:00", title: "Out of bounds" }] },
        3,
      ),
    ).toThrow(/outside this trip/i)
  })

  it("[error] rejects malformed structures, missing titles/days, bad times, and negative costs", () => {
    expect(() => normalizeImportedItinerary(null, 3)).toThrow(/Invalid JSON/i)
    expect(() => normalizeImportedItinerary({}, 3)).toThrow(/activities array/i)
    expect(() => normalizeImportedItinerary({ activities: ["bad"] }, 3)).toThrow(
      /Invalid activity entry/i,
    )
    expect(() =>
      normalizeImportedItinerary({ activities: [{ title: "No day" }] }, 3),
    ).toThrow(/must specify day_index/i)
    expect(() =>
      normalizeImportedItinerary(
        { activities: [{ day_index: 0, start_time: "99:99", title: "Bad start" }] },
        3,
      ),
    ).toThrow(/Invalid start time/i)
    expect(() =>
      normalizeImportedItinerary(
        {
          activities: [
            { day_index: 0, start_time: "09:00", end_time: "25:00", title: "Bad end" },
          ],
        },
        3,
      ),
    ).toThrow(/Invalid end time/i)
    expect(() =>
      normalizeImportedItinerary(
        { activities: [{ day_index: 0, start_time: "09:00", title: "   " }] },
        3,
      ),
    ).toThrow(/must have a title/i)
    expect(() =>
      normalizeImportedItinerary(
        {
          activities: [
            { day_index: 0, start_time: "09:00", title: "Neg", estimated_cost: -10 },
          ],
        },
        3,
      ),
    ).toThrow(/Invalid cost/i)
  })

  it("[normal] resolves Today temporal status, Now line index, and drag edge auto-scroll velocity", () => {
    expect(getDayTemporalStatus("2026-12-26", "2026-12-27")).toBe("past")
    expect(getDayTemporalStatus("2026-12-27", "2026-12-27")).toBe("today")
    expect(getDayTemporalStatus("2026-12-28", "2026-12-27")).toBe("future")

    expect(getTripTodayIndex("2026-12-25", "2026-12-30", "2026-12-27")).toBe(2)
    expect(parseTimeToMinutes("09:30")).toBe(570)
    expect(formatMinutesToTime(17 * 60 + 10)).toBe("17:10")

    const stops = [
      { start_time: "08:30" },
      { start_time: "13:00" },
      { start_time: "19:00" },
    ]
    expect(computeNowLineIndex(stops, 8 * 60)).toBe(0)
    expect(computeNowLineIndex(stops, 15 * 60)).toBe(2)
    expect(computeNowLineIndex(stops, 21 * 60)).toBe(3)

    // Center returns 0; left/right edges accelerate closer to boundary
    expect(computeEdgeAutoScrollVelocity(500, 100, 900, 80, 16)).toBe(0)
    const gentleRight = computeEdgeAutoScrollVelocity(840, 100, 900, 80, 16)
    const strongRight = computeEdgeAutoScrollVelocity(896, 100, 900, 80, 16)
    expect(gentleRight).toBeGreaterThan(0)
    expect(strongRight).toBeGreaterThan(gentleRight)

    const gentleLeft = computeEdgeAutoScrollVelocity(160, 100, 900, 80, 16)
    const strongLeft = computeEdgeAutoScrollVelocity(104, 100, 900, 80, 16)
    expect(gentleLeft).toBeLessThan(0)
    expect(strongLeft).toBeLessThan(gentleLeft)
  })

  it("[bva] handles trip date boundaries, midnight/end-of-day clamps, and edge threshold limits", () => {
    // Inclusive first & last day match; 1 day before/after returns null
    expect(getTripTodayIndex("2026-12-27", "2026-12-29", "2026-12-27")).toBe(0)
    expect(getTripTodayIndex("2026-12-27", "2026-12-29", "2026-12-29")).toBe(2)
    expect(getTripTodayIndex("2026-12-27", "2026-12-29", "2026-12-26")).toBeNull()
    expect(getTripTodayIndex("2026-12-27", "2026-12-29", "2026-12-30")).toBeNull()

    expect(formatMinutesToTime(-50)).toBe("00:00")
    expect(formatMinutesToTime(9999)).toBe("23:59")
    expect(computeNowLineIndex([], 600)).toBe(0)

    // Pointer beyond viewport boundary clamps to +/- maxSpeed
    expect(computeEdgeAutoScrollVelocity(50, 100, 900, 80, 16)).toBe(-16)
    expect(computeEdgeAutoScrollVelocity(950, 100, 900, 80, 16)).toBe(16)
  })

  it("[error] handles invalid time formats and degenerate auto-scroll bounds safely", () => {
    expect(parseTimeToMinutes("invalid")).toBeNull()
    expect(parseTimeToMinutes("25:00")).toBeNull()
    expect(getTripTodayIndex("", "", "2026-12-27")).toBeNull()
    expect(computeNowLineIndex([{ start_time: "bad" }], 500)).toBe(1)
    expect(computeEdgeAutoScrollVelocity(100, 500, 500, 80, 16)).toBe(0)
    expect(computeEdgeAutoScrollVelocity(100, 100, 900, 0, 16)).toBe(0)
    expect(computeEdgeAutoScrollVelocity(100, 100, 900, 80, 0)).toBe(0)
  })

  it("[normal] parses full exported Trip Fellow JSON into a new-trip import payload", () => {
    const parsed = parseExportedTripJson({
      version: 1,
      trip: {
        title: "Đà Lạt 2 Ngày",
        destination: "Đà Lạt",
        description: "Chuyến đi nhóm",
        start_date: "2027-03-10",
        end_date: "2027-03-11",
        total_budget: 2000000,
        base_currency: "vnd",
        travel_style: "Food & chill",
      },
      activities: [
        {
          day_index: 1,
          start_time: "14:00",
          title: "Day 2 Afternoon",
          category: "cafe",
        },
        {
          activity_date: "2027-03-10",
          start_time: "08:30",
          title: "Day 1 Morning",
          category: "quán ăn",
          estimated_cost: 75000,
        },
      ],
    })
    expect(parsed.title).toBe("Đà Lạt 2 Ngày")
    expect(parsed.destination).toBe("Đà Lạt")
    expect(parsed.description).toBe("Chuyến đi nhóm")
    expect(parsed.duration_days).toBe(2)
    expect(parsed.base_currency).toBe("VND")
    expect(parsed.activities).toHaveLength(2)
    expect(parsed.activities[0].title).toBe("Day 1 Morning")
    expect(parsed.activities[0].day_index).toBe(0)
    expect(parsed.activities[1].day_index).toBe(1)
  })

  it("[error] rejects invalid or >30-day exported Trip Fellow JSON files", () => {
    expect(() => parseExportedTripJson("bad")).toThrow(/Invalid Trip Fellow JSON/i)
    expect(() =>
      parseExportedTripJson({
        trip: { start_date: "2027-01-01", end_date: "2027-02-15" },
        activities: [],
      }),
    ).toThrow(/cannot exceed 30 days/i)
  })
})
