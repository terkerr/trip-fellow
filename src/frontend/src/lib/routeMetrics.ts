export interface RouteCoordinateStop {
  lat: number
  lon: number
  label?: string
  title?: string
}

export interface RouteLegMetric {
  fromIndex: number
  toIndex: number
  distanceKm: number
  estimatedDriveMinutes: number
  estimatedWalkMinutes: number
}

export interface RouteMetricsSummary {
  stopCount: number
  legCount: number
  totalDistanceKm: number
  estimatedDriveMinutes: number
  estimatedWalkMinutes: number
  legs: RouteLegMetric[]
  source: "osrm" | "estimate"
  /** Road-following [lat, lon] polyline vertices from OSRM, or null when using estimate fallback. */
  geometry: Array<[number, number]> | null
}

const EARTH_RADIUS_KM = 6371
const URBAN_ROAD_FACTOR = 1.25
const URBAN_DRIVE_SPEED_KMH = 25
const WALK_SPEED_KMH = 4.5
const MAX_GOOGLE_MAPS_WAYPOINTS = 9
const OSRM_BASE_URL = "https://router.project-osrm.org/route/v1"

const osrmCache = new Map<string, RouteMetricsSummary>()

export function clearOsrmRouteCache(): void {
  osrmCache.clear()
}

export function isValidCoordinate(lat: number, lon: number): boolean {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  )
}

/**
 * Great-circle distance in kilometers between two WGS84 coordinates.
 * Returns 0 for invalid or identical coordinates.
 */
export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) {
    return 0
  }
  if (lat1 === lat2 && lon1 === lon2) {
    return 0
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return EARTH_RADIUS_KM * c
}

/**
 * Compute consecutive leg distances and estimated driving/walking times
 * using Haversine + urban road factor (used as instant initial value & offline fallback).
 */
export function computeRouteMetrics(
  stops: RouteCoordinateStop[],
): RouteMetricsSummary {
  const validStops = stops.filter((s) => isValidCoordinate(s.lat, s.lon))
  if (validStops.length < 2) {
    return {
      stopCount: validStops.length,
      legCount: 0,
      totalDistanceKm: 0,
      estimatedDriveMinutes: 0,
      estimatedWalkMinutes: 0,
      legs: [],
      source: "estimate",
      geometry: null,
    }
  }

  const legs: RouteLegMetric[] = []
  let totalDistanceKm = 0
  let totalDriveMin = 0
  let totalWalkMin = 0

  for (let i = 0; i < validStops.length - 1; i++) {
    const a = validStops[i]
    const b = validStops[i + 1]
    const straightKm = haversineDistanceKm(a.lat, a.lon, b.lat, b.lon)
    const roadKm = Math.round(straightKm * URBAN_ROAD_FACTOR * 100) / 100
    const driveMin =
      roadKm > 0
        ? Math.max(1, Math.round((roadKm / URBAN_DRIVE_SPEED_KMH) * 60))
        : 0
    const walkMin =
      roadKm > 0 ? Math.max(1, Math.round((roadKm / WALK_SPEED_KMH) * 60)) : 0

    legs.push({
      fromIndex: i,
      toIndex: i + 1,
      distanceKm: roadKm,
      estimatedDriveMinutes: driveMin,
      estimatedWalkMinutes: walkMin,
    })
    totalDistanceKm += roadKm
    totalDriveMin += driveMin
    totalWalkMin += walkMin
  }

  return {
    stopCount: validStops.length,
    legCount: legs.length,
    totalDistanceKm: Math.round(totalDistanceKm * 100) / 100,
    estimatedDriveMinutes: totalDriveMin,
    estimatedWalkMinutes: totalWalkMin,
    legs,
    source: "estimate",
    geometry: null,
  }
}

/**
 * Build a keyless OpenStreetMap OSRM route request URL (lon,lat order per OSRM spec).
 */
export function buildOsrmRouteUrl(
  stops: RouteCoordinateStop[],
  profile: "driving" | "foot" = "driving",
): string | null {
  const validStops = stops.filter((s) => isValidCoordinate(s.lat, s.lon))
  if (validStops.length < 2) return null
  const coords = validStops
    .map((s) => `${s.lon.toFixed(6)},${s.lat.toFixed(6)}`)
    .join(";")
  return `${OSRM_BASE_URL}/${profile}/${coords}?overview=full&geometries=geojson&steps=false`
}

interface OsrmRouteResponse {
  code?: string
  routes?: Array<{
    distance: number
    duration: number
    geometry?: {
      type?: string
      coordinates?: Array<[number, number]>
    }
    legs?: Array<{
      distance: number
      duration: number
    }>
  }>
}

/**
 * Fetch real road-network distance, duration, and street-following polyline from
 * OpenStreetMap OSRM. Automatically falls back to Haversine estimate on any error.
 */
export async function fetchOsrmRouteMetrics(
  stops: RouteCoordinateStop[],
  options?: {
    signal?: AbortSignal
    profile?: "driving" | "foot"
  },
): Promise<RouteMetricsSummary> {
  const fallback = computeRouteMetrics(stops)
  if (fallback.legCount < 1) {
    return fallback
  }

  const profile = options?.profile ?? "driving"
  const url = buildOsrmRouteUrl(stops, profile)
  if (!url) return fallback

  const cached = osrmCache.get(url)
  if (cached) return cached

  try {
    const res = await fetch(url, {
      signal: options?.signal,
      headers: { Accept: "application/json" },
    })
    if (!res.ok) return fallback
    const data = (await res.json()) as OsrmRouteResponse
    const route = data.routes?.[0]
    if (
      data.code !== "Ok" ||
      !route ||
      !Number.isFinite(route.distance) ||
      !Number.isFinite(route.duration)
    ) {
      return fallback
    }

    const osrmLegs: RouteLegMetric[] = (route.legs ?? []).map((leg, i) => {
      const distKm = Math.round((leg.distance / 1000) * 100) / 100
      const driveMin =
        distKm > 0 ? Math.max(1, Math.round(leg.duration / 60)) : 0
      const walkMin =
        distKm > 0 ? Math.max(1, Math.round((distKm / WALK_SPEED_KMH) * 60)) : 0
      return {
        fromIndex: i,
        toIndex: i + 1,
        distanceKm: distKm,
        estimatedDriveMinutes: driveMin,
        estimatedWalkMinutes: walkMin,
      }
    })

    const rawCoords = route.geometry?.coordinates ?? []
    const geometry: Array<[number, number]> | null =
      rawCoords.length >= 2
        ? rawCoords
            .filter(
              (pt) =>
                Array.isArray(pt) &&
                pt.length >= 2 &&
                isValidCoordinate(pt[1], pt[0]),
            )
            .map((pt) => [pt[1], pt[0]])
        : null

    const totalDistanceKm = Math.round((route.distance / 1000) * 100) / 100
    const estimatedDriveMinutes =
      totalDistanceKm > 0 ? Math.max(1, Math.round(route.duration / 60)) : 0
    const estimatedWalkMinutes =
      totalDistanceKm > 0
        ? Math.max(1, Math.round((totalDistanceKm / WALK_SPEED_KMH) * 60))
        : 0

    const result: RouteMetricsSummary = {
      stopCount: fallback.stopCount,
      legCount: osrmLegs.length || fallback.legCount,
      totalDistanceKm,
      estimatedDriveMinutes,
      estimatedWalkMinutes,
      legs: osrmLegs.length > 0 ? osrmLegs : fallback.legs,
      source: "osrm",
      geometry: geometry && geometry.length >= 2 ? geometry : null,
    }
    osrmCache.set(url, result)
    return result
  } catch {
    return fallback
  }
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return "0 m"
  if (km < 1) {
    return `${Math.round(km * 1000)} m`
  }
  return `${km.toFixed(1)} km`
}

export function formatTravelMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 min"
  const rounded = Math.round(minutes)
  if (rounded < 60) {
    return `${rounded} min`
  }
  const hours = Math.floor(rounded / 60)
  const rem = rounded % 60
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`
}

/**
 * Build a multi-stop Google Maps Directions URL for 2+ valid stops.
 * Returns null if fewer than 2 valid coordinates are provided.
 */
export function buildGoogleMapsDirectionsUrl(
  stops: RouteCoordinateStop[],
  travelMode: "driving" | "walking" = "driving",
): string | null {
  const validStops = stops.filter((s) => isValidCoordinate(s.lat, s.lon))
  if (validStops.length < 2) {
    return null
  }

  const fmt = (s: RouteCoordinateStop) =>
    `${s.lat.toFixed(6)},${s.lon.toFixed(6)}`
  const origin = fmt(validStops[0])
  const destination = fmt(validStops[validStops.length - 1])
  const intermediate = validStops
    .slice(1, -1)
    .slice(0, MAX_GOOGLE_MAPS_WAYPOINTS)

  const params = new URLSearchParams({
    api: "1",
    origin,
    destination,
    travelmode: travelMode,
  })
  if (intermediate.length > 0) {
    params.set("waypoints", intermediate.map(fmt).join("|"))
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`
}
