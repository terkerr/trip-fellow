import { describe, expect, it } from "vitest"
import {
  addDaysIso,
  diffDaysInclusive,
  formatDateRange,
  formatDayHeader,
  formatLabelDisplay,
  formatMoney,
  getCategoryTagClass,
  normalizeImportedItinerary,
  parseIsoDate,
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
})
