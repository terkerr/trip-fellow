import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildGoogleMapsDirectionsUrl,
  buildOsrmRouteUrl,
  clearOsrmRouteCache,
  computeRouteMetrics,
  fetchOsrmRouteMetrics,
  formatDistanceKm,
  formatTravelMinutes,
  haversineDistanceKm,
  isValidCoordinate,
} from "@/lib/routeMetrics"

describe("routeMetrics utilities", () => {
  afterEach(() => {
    clearOsrmRouteCache()
    vi.restoreAllMocks()
  })

  it("[normal] computes multi-stop distance, travel time, OSRM URL, and Google Maps directions URL", async () => {
    const dalatStops = [
      { lat: 11.9404, lon: 108.4383, title: "Chợ Đà Lạt" },
      { lat: 11.9482, lon: 108.4551, title: "Tiệm Cà Phê Túi Mơ To" },
      { lat: 11.9035, lon: 108.4496, title: "Thác Datanla" },
    ]

    const straight = haversineDistanceKm(11.9404, 108.4383, 11.9482, 108.4551)
    expect(straight).toBeGreaterThan(1.5)
    expect(straight).toBeLessThan(2.5)

    const summary = computeRouteMetrics(dalatStops)
    expect(summary.stopCount).toBe(3)
    expect(summary.legCount).toBe(2)
    expect(summary.source).toBe("estimate")
    expect(summary.geometry).toBeNull()

    const osrmUrl = buildOsrmRouteUrl(dalatStops)
    expect(osrmUrl).toContain("https://router.project-osrm.org/route/v1/driving/")
    expect(osrmUrl).toContain("108.438300,11.940400;108.455100,11.948200;108.449600,11.903500")

    // Mock real OSRM road response
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "Ok",
          routes: [
            {
              distance: 8420,
              duration: 1080,
              geometry: {
                type: "LineString",
                coordinates: [
                  [108.4383, 11.9404],
                  [108.445, 11.944],
                  [108.4551, 11.9482],
                  [108.4496, 11.9035],
                ],
              },
              legs: [
                { distance: 2600, duration: 360 },
                { distance: 5820, duration: 720 },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    )

    const osrm = await fetchOsrmRouteMetrics(dalatStops)
    expect(osrm.source).toBe("osrm")
    expect(osrm.totalDistanceKm).toBe(8.42)
    expect(osrm.estimatedDriveMinutes).toBe(18)
    expect(osrm.legs).toHaveLength(2)
    expect(osrm.legs[0].distanceKm).toBe(2.6)
    expect(osrm.geometry).toEqual([
      [11.9404, 108.4383],
      [11.944, 108.445],
      [11.9482, 108.4551],
      [11.9035, 108.4496],
    ])

    const url = buildGoogleMapsDirectionsUrl(dalatStops)
    expect(url).not.toBeNull()
    expect(url).toContain("https://www.google.com/maps/dir/?")
    expect(url).toContain("origin=11.940400%2C108.438300")
    expect(url).toContain("destination=11.903500%2C108.449600")
    expect(url).toContain("waypoints=11.948200%2C108.455100")
    expect(url).toContain("travelmode=driving")
  })

  it("[bva] handles 0, 1, identical stops, formatting thresholds, and caps Google Maps waypoints at 9", async () => {
    expect(computeRouteMetrics([]).legCount).toBe(0)
    expect(computeRouteMetrics([{ lat: 11.94, lon: 108.44 }]).stopCount).toBe(1)
    expect(buildOsrmRouteUrl([{ lat: 11.94, lon: 108.44 }])).toBeNull()
    expect(buildGoogleMapsDirectionsUrl([])).toBeNull()
    expect(buildGoogleMapsDirectionsUrl([{ lat: 11.94, lon: 108.44 }])).toBeNull()

    const singleOsrm = await fetchOsrmRouteMetrics([{ lat: 11.94, lon: 108.44 }])
    expect(singleOsrm.source).toBe("estimate")
    expect(singleOsrm.legCount).toBe(0)

    const same = computeRouteMetrics([
      { lat: 11.94, lon: 108.44 },
      { lat: 11.94, lon: 108.44 },
    ])
    expect(same.totalDistanceKm).toBe(0)
    expect(same.estimatedDriveMinutes).toBe(0)

    expect(formatDistanceKm(0)).toBe("0 m")
    expect(formatDistanceKm(0.45)).toBe("450 m")
    expect(formatDistanceKm(1.0)).toBe("1.0 km")
    expect(formatDistanceKm(12.34)).toBe("12.3 km")
    expect(formatTravelMinutes(0)).toBe("0 min")
    expect(formatTravelMinutes(59)).toBe("59 min")
    expect(formatTravelMinutes(60)).toBe("1h")
    expect(formatTravelMinutes(125)).toBe("2h 5m")

    const manyStops = Array.from({ length: 13 }, (_, i) => ({
      lat: 11.9 + i * 0.01,
      lon: 108.4 + i * 0.01,
    }))
    const url = buildGoogleMapsDirectionsUrl(manyStops, "walking")
    expect(url).not.toBeNull()
    const parsed = new URL(url!)
    expect(parsed.searchParams.get("travelmode")).toBe("walking")
    const waypoints = parsed.searchParams.get("waypoints")?.split("|") ?? []
    expect(waypoints).toHaveLength(9)
  })

  it("[error] rejects invalid coordinates and falls back cleanly when OSRM fails", async () => {
    expect(isValidCoordinate(91, 108)).toBe(false)
    expect(isValidCoordinate(11, -181)).toBe(false)
    expect(isValidCoordinate(Number.NaN, 108)).toBe(false)
    expect(haversineDistanceKm(95, 108, 11, 108)).toBe(0)
    expect(formatDistanceKm(-5)).toBe("0 m")
    expect(formatTravelMinutes(-10)).toBe("0 min")

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Network down"))
    const fallback = await fetchOsrmRouteMetrics([
      { lat: 11.9404, lon: 108.4383 },
      { lat: 11.9482, lon: 108.4551 },
    ])
    expect(fallback.source).toBe("estimate")
    expect(fallback.geometry).toBeNull()
    expect(fallback.totalDistanceKm).toBeGreaterThan(0)
  })
})
