import { useEffect, useMemo, useRef, useState } from "react"
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LocateFixed,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Route,
} from "lucide-react"

import type { ActivityItem, TripDetail } from "@/lib/api"
import {
  buildGoogleMapsDirectionsUrl,
  computeRouteMetrics,
  fetchOsrmRouteMetrics,
  formatDistanceKm,
  formatTravelMinutes,
  type RouteMetricsSummary,
} from "@/lib/routeMetrics"
import {
  formatDayHeader,
  getTripTodayIndex,
  toIsoDate,
} from "@/lib/scheduleUtils"

interface TripEmbeddedMapProps {
  trip: TripDetail
  selectedDay: number | "all"
  onSelectDay: (day: number | "all") => void
  selectedActivityId: string | null
  onSelectActivity: (activityId: string) => void
  expanded?: boolean
}

interface PlottedStop {
  activity: ActivityItem
  orderNumber: number
  label: string
  lat: number
  lon: number
  dayColor: string
}

const CITY_FALLBACK_CENTERS: Record<string, [number, number]> = {
  dalat: [11.9404, 108.4383],
  hanoi: [21.0285, 105.848],
  hue: [16.4637, 107.585],
  nhatrang: [12.245, 109.188],
  vungtau: [10.352, 107.084],
}

const DAY_COLORS = [
  "#0f5fa6", // Day 1 - Ocean cobalt
  "#d95d39", // Day 2 - Terracotta
  "#0d9488", // Day 3 - Teal
  "#d97706", // Day 4 - Sunlit amber
  "#7c3aed", // Day 5 - Violet
  "#db2777", // Day 6 - Rose
]

const TILE_SIZE = 256
const MIN_ZOOM = 5
const MAX_ZOOM = 17

function clampLat(lat: number): number {
  return Math.max(-85.0511, Math.min(85.0511, lat))
}

function lonToWorldX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, zoom)
}

function latToWorldY(lat: number, zoom: number): number {
  const clamped = clampLat(lat)
  const rad = (clamped * Math.PI) / 180
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    TILE_SIZE *
    Math.pow(2, zoom)
  )
}

function worldXToLon(x: number, zoom: number): number {
  return (x / (TILE_SIZE * Math.pow(2, zoom))) * 360 - 180
}

function worldYToLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / (TILE_SIZE * Math.pow(2, zoom))
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
}

function computeBestViewport(
  points: Array<{ lat: number; lon: number }>,
  fallbackCenter: [number, number],
  width: number,
  height: number,
): { lat: number; lon: number; zoom: number } {
  if (points.length === 0) {
    return { lat: fallbackCenter[0], lon: fallbackCenter[1], zoom: 13 }
  }
  if (points.length === 1) {
    return { lat: points[0].lat, lon: points[0].lon, zoom: 14 }
  }

  let minLat = points[0].lat
  let maxLat = points[0].lat
  let minLon = points[0].lon
  let maxLon = points[0].lon
  for (const pt of points) {
    if (pt.lat < minLat) minLat = pt.lat
    if (pt.lat > maxLat) maxLat = pt.lat
    if (pt.lon < minLon) minLon = pt.lon
    if (pt.lon > maxLon) maxLon = pt.lon
  }

  const padW = Math.max(width - 90, 140)
  const padH = Math.max(height - 90, 120)

  let chosenZoom = 13
  for (let z = 15; z >= MIN_ZOOM; z--) {
    const dx = Math.abs(lonToWorldX(maxLon, z) - lonToWorldX(minLon, z))
    const dy = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z))
    if (dx <= padW && dy <= padH) {
      chosenZoom = z
      break
    }
  }

  return {
    lat: (minLat + maxLat) / 2,
    lon: (minLon + maxLon) / 2,
    zoom: chosenZoom,
  }
}

export function TripEmbeddedMap({
  trip,
  selectedDay,
  onSelectDay,
  selectedActivityId,
  onSelectActivity,
  expanded = false,
}: TripEmbeddedMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({
    width: expanded ? 760 : 320,
    height: expanded ? 430 : 250,
  })
  const [isDraggingMap, setIsDraggingMap] = useState(false)
  const fallbackCenter = useMemo<[number, number]>(() => {
    if (
      trip.destination_slug &&
      CITY_FALLBACK_CENTERS[trip.destination_slug]
    ) {
      return CITY_FALLBACK_CENTERS[trip.destination_slug]
    }
    return [16.0471, 108.2068] // Central Vietnam default
  }, [trip.destination_slug])

  const filteredActivities = useMemo(() => {
    return trip.activities.filter((act) =>
      selectedDay === "all" ? true : act.day_index === selectedDay,
    )
  }, [trip.activities, selectedDay])

  const { plottedStops, unpinnedActivities } = useMemo(() => {
    const plotted: PlottedStop[] = []
    const unpinned: ActivityItem[] = []
    const perDayCounter: Record<number, number> = {}

    for (const act of filteredActivities) {
      const lat = act.location?.latitude
      const lon = act.location?.longitude
      if (
        typeof lat === "number" &&
        typeof lon === "number" &&
        Number.isFinite(lat) &&
        Number.isFinite(lon)
      ) {
        const daySeq = (perDayCounter[act.day_index] || 0) + 1
        perDayCounter[act.day_index] = daySeq
        const seqNum = plotted.length + 1
        plotted.push({
          activity: act,
          orderNumber: seqNum,
          label:
            selectedDay === "all"
              ? `D${act.day_index + 1}·${daySeq}`
              : String(daySeq),
          lat,
          lon,
          dayColor: DAY_COLORS[act.day_index % DAY_COLORS.length],
        })
      } else {
        unpinned.push(act)
      }
    }
    return { plottedStops: plotted, unpinnedActivities: unpinned }
  }, [filteredActivities, selectedDay])

  const fallbackRouteMetrics = useMemo(
    () => computeRouteMetrics(plottedStops),
    [plottedStops],
  )
  const [liveRouteMetrics, setLiveRouteMetrics] =
    useState<RouteMetricsSummary | null>(null)

  const stopsSignature = useMemo(
    () =>
      plottedStops
        .map((s) => `${s.lat.toFixed(5)},${s.lon.toFixed(5)}`)
        .join(";"),
    [plottedStops],
  )

  useEffect(() => {
    setLiveRouteMetrics(null)
    if (plottedStops.length < 2) return
    const controller = new AbortController()
    let active = true
    void fetchOsrmRouteMetrics(plottedStops, {
      signal: controller.signal,
      profile: "driving",
    }).then((result) => {
      if (active) {
        setLiveRouteMetrics(result)
      }
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [stopsSignature])

  const routeMetrics = liveRouteMetrics ?? fallbackRouteMetrics

  const googleMapsRouteUrl = useMemo(
    () => buildGoogleMapsDirectionsUrl(plottedStops, "driving"),
    [plottedStops],
  )

  const perDayPinCounts = useMemo(() => {
    const counts: Record<number, number> = {}
    for (let d = 0; d < trip.duration_days; d++) counts[d] = 0
    for (const act of trip.activities) {
      if (
        typeof act.location?.latitude === "number" &&
        typeof act.location?.longitude === "number"
      ) {
        counts[act.day_index] = (counts[act.day_index] || 0) + 1
      }
    }
    return counts
  }, [trip.activities, trip.duration_days])

  const totalPinCount = Object.values(perDayPinCounts).reduce(
    (sum, c) => sum + c,
    0,
  )

  const todayDayIndex = useMemo(
    () => getTripTodayIndex(trip.start_date, trip.end_date, toIsoDate(new Date())),
    [trip.start_date, trip.end_date],
  )

  const handleStepDay = (delta: -1 | 1) => {
    if (selectedDay === "all") {
      onSelectDay(delta > 0 ? 0 : trip.duration_days - 1)
      return
    }
    const next = selectedDay + delta
    if (next >= 0 && next < trip.duration_days) {
      onSelectDay(next)
    }
  }

  const [viewport, setViewport] = useState(() =>
    computeBestViewport(
      plottedStops,
      fallbackCenter,
      expanded ? 760 : 320,
      expanded ? 430 : 250,
    ),
  )

  const dragStateRef = useRef<{
    startX: number
    startY: number
    startWorldX: number
    startWorldY: number
  } | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 40 && rect.height > 40) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) })
      }
    }
    updateSize()
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateSize)
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [expanded])

  const fitPinsKey = useMemo(
    () =>
      `${selectedDay}:${plottedStops.map((s) => `${s.activity.activity_id}@${s.lat},${s.lon}`).join("|")}`,
    [selectedDay, plottedStops],
  )

  useEffect(() => {
    setViewport(
      computeBestViewport(
        plottedStops,
        fallbackCenter,
        size.width,
        size.height,
      ),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitPinsKey, fallbackCenter])

  const handleFitBounds = () => {
    setViewport(
      computeBestViewport(
        plottedStops,
        fallbackCenter,
        size.width,
        size.height,
      ),
    )
  }

  const centerWorldX = lonToWorldX(viewport.lon, viewport.zoom)
  const centerWorldY = latToWorldY(viewport.lat, viewport.zoom)
  const topLeftWorldX = centerWorldX - size.width / 2
  const topLeftWorldY = centerWorldY - size.height / 2

  const maxTileIndex = Math.pow(2, viewport.zoom)
  const minTileX = Math.floor(topLeftWorldX / TILE_SIZE)
  const maxTileX = Math.floor((topLeftWorldX + size.width) / TILE_SIZE)
  const minTileY = Math.max(0, Math.floor(topLeftWorldY / TILE_SIZE))
  const maxTileY = Math.min(
    maxTileIndex - 1,
    Math.floor((topLeftWorldY + size.height) / TILE_SIZE),
  )

  const tiles: Array<{
    key: string
    url: string
    left: number
    top: number
  }> = []
  for (let tx = minTileX; tx <= maxTileX; tx++) {
    const wrappedX = ((tx % maxTileIndex) + maxTileIndex) % maxTileIndex
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      tiles.push({
        key: `${viewport.zoom}-${tx}-${ty}`,
        url: `https://tile.openstreetmap.org/${viewport.zoom}/${wrappedX}/${ty}.png`,
        left: Math.round(tx * TILE_SIZE - topLeftWorldX),
        top: Math.round(ty * TILE_SIZE - topLeftWorldY),
      })
    }
  }

  const projectedPins = plottedStops.map((stop) => ({
    ...stop,
    px: lonToWorldX(stop.lon, viewport.zoom) - topLeftWorldX,
    py: latToWorldY(stop.lat, viewport.zoom) - topLeftWorldY,
  }))

  const activePin =
    projectedPins.find((p) => p.activity.activity_id === selectedActivityId) ||
    projectedPins[0] ||
    null

  return (
    <div className="trip-map-wrap">
      {trip.duration_days <= 4 ? (
        <div
          className="filter-tabs trip-map-tabs"
          role="tablist"
          aria-label="Filter map pins by trip day"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedDay === "all"}
            className={selectedDay === "all" ? "selected" : ""}
            onClick={() => onSelectDay("all")}
          >
            All Days ({totalPinCount})
          </button>
          {Array.from({ length: trip.duration_days }, (_, d) => (
            <button
              type="button"
              role="tab"
              aria-selected={selectedDay === d}
              key={d}
              className={`${selectedDay === d ? "selected" : ""} ${
                todayDayIndex === d ? "map-tab-today" : ""
              }`}
              onClick={() => onSelectDay(d)}
            >
              {todayDayIndex === d && (
                <span className="today-dot-inline" aria-hidden="true" />
              )}
              Day {d + 1} ({perDayPinCounts[d] || 0})
            </button>
          ))}
        </div>
      ) : (
        <div
          className="map-day-select-bar"
          data-testid="map-compact-day-bar"
          aria-label="Filter map pins by trip day"
        >
          <button
            type="button"
            aria-pressed={selectedDay === "all"}
            className={`map-all-days-btn ${selectedDay === "all" ? "selected" : ""}`}
            onClick={() => onSelectDay("all")}
          >
            All ({totalPinCount})
          </button>
          <div className="map-day-stepper">
            <button
              type="button"
              className="icon-btn"
              aria-label="Previous map day"
              disabled={selectedDay === 0}
              onClick={() => handleStepDay(-1)}
            >
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <select
              aria-label="Select trip day on map"
              value={selectedDay === "all" ? "all" : String(selectedDay)}
              onChange={(e) => {
                const val = e.target.value
                onSelectDay(val === "all" ? "all" : Number(val))
              }}
            >
              <option value="all">
                All Days ({totalPinCount} {totalPinCount === 1 ? "pin" : "pins"})
              </option>
              {Array.from({ length: trip.duration_days }, (_, d) => {
                const info = formatDayHeader(trip.start_date, d)
                const pins = perDayPinCounts[d] || 0
                return (
                  <option key={d} value={String(d)}>
                    Day {d + 1} · {info.shortDate}
                    {todayDayIndex === d ? " (Today)" : ""} ({pins})
                  </option>
                )
              })}
            </select>
            <button
              type="button"
              className="icon-btn"
              aria-label="Next map day"
              disabled={selectedDay === trip.duration_days - 1}
              onClick={() => handleStepDay(1)}
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div
        ref={containerRef}
        className={`trip-map-canvas ${expanded ? "is-expanded" : ""} ${
          isDraggingMap ? "is-dragging" : ""
        }`}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button, a")) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setIsDraggingMap(true)
          dragStateRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            startWorldX: centerWorldX,
            startWorldY: centerWorldY,
          }
        }}
        onPointerMove={(e) => {
          const drag = dragStateRef.current
          if (!drag) return
          const dx = e.clientX - drag.startX
          const dy = e.clientY - drag.startY
          const nextWorldX = drag.startWorldX - dx
          const nextWorldY = drag.startWorldY - dy
          setViewport((prev) => ({
            ...prev,
            lon: worldXToLon(nextWorldX, prev.zoom),
            lat: clampLat(worldYToLat(nextWorldY, prev.zoom)),
          }))
        }}
        onPointerUp={() => {
          dragStateRef.current = null
          setIsDraggingMap(false)
        }}
        onPointerCancel={() => {
          dragStateRef.current = null
          setIsDraggingMap(false)
        }}
      >
        {tiles.map((tile) => (
          <img
            key={tile.key}
            src={tile.url}
            alt=""
            draggable={false}
            className="trip-map-tile"
            style={{
              left: `${tile.left}px`,
              top: `${tile.top}px`,
              width: `${TILE_SIZE}px`,
              height: `${TILE_SIZE}px`,
            }}
          />
        ))}

        {projectedPins.length >= 2 && (() => {
          const roadPoints =
            routeMetrics.geometry && routeMetrics.geometry.length >= 2
              ? routeMetrics.geometry
                  .map(([lat, lon]) => {
                    const px =
                      size.width / 2 +
                      (lonToWorldX(lon, viewport.zoom) - centerWorldX)
                    const py =
                      size.height / 2 +
                      (latToWorldY(lat, viewport.zoom) - centerWorldY)
                    return `${px.toFixed(1)},${py.toFixed(1)}`
                  })
                  .join(" ")
              : null
          return (
            <svg
              width={size.width}
              height={size.height}
              className="trip-map-route"
              aria-hidden="true"
            >
              <polyline
                data-testid={
                  roadPoints ? "map-osrm-road-polyline" : "map-estimate-polyline"
                }
                fill="none"
                stroke="var(--cerulean)"
                strokeWidth={roadPoints ? "3.5" : "3"}
                strokeDasharray={roadPoints ? undefined : "6 5"}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.88"
                points={
                  roadPoints ??
                  projectedPins
                    .map((p) => `${p.px.toFixed(1)},${p.py.toFixed(1)}`)
                    .join(" ")
                }
              />
            </svg>
          )
        })()}

        {projectedPins.map((pin) => {
          const isSelected =
            activePin?.activity.activity_id === pin.activity.activity_id
          return (
            <button
              key={pin.activity.activity_id}
              type="button"
              aria-pressed={isSelected}
              aria-label={`Day ${pin.activity.day_index + 1}, stop ${pin.label}: ${pin.activity.title}`}
              title={`Day ${pin.activity.day_index + 1} · ${pin.activity.start_time} · ${pin.activity.title} (${pin.lat.toFixed(4)}, ${pin.lon.toFixed(4)})`}
              onClick={() => {
                onSelectActivity(pin.activity.activity_id)
                setViewport((prev) => ({
                  ...prev,
                  lat: pin.lat,
                  lon: pin.lon,
                }))
              }}
              className={`trip-map-pin ${isSelected ? "is-selected" : ""} ${
                selectedDay === "all" ? "is-wide" : ""
              }`}
              style={{
                left: `${pin.px}px`,
                top: `${pin.py}px`,
                background: isSelected ? "var(--terracotta)" : pin.dayColor,
              }}
            >
              {pin.activity.location?.coordinates_estimated ? "≈ " : ""}
              {pin.label}
            </button>
          )
        })}

        <div className="trip-map-controls">
          <button
            type="button"
            className="trip-map-ctrl-btn"
            aria-label="Zoom in map"
            disabled={viewport.zoom >= MAX_ZOOM}
            onClick={() =>
              setViewport((prev) => ({
                ...prev,
                zoom: Math.min(MAX_ZOOM, prev.zoom + 1),
              }))
            }
          >
            <Plus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="trip-map-ctrl-btn"
            aria-label="Zoom out map"
            disabled={viewport.zoom <= MIN_ZOOM}
            onClick={() =>
              setViewport((prev) => ({
                ...prev,
                zoom: Math.max(MIN_ZOOM, prev.zoom - 1),
              }))
            }
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="trip-map-ctrl-btn"
            aria-label="Fit all pins"
            title="Fit pins in view"
            onClick={handleFitBounds}
          >
            <LocateFixed size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="trip-map-badge">
          <MapPin size={12} aria-hidden="true" />
          {selectedDay === "all"
            ? `All Days · ${plottedStops.length} ${plottedStops.length === 1 ? "pin" : "pins"}`
            : `Day ${selectedDay + 1} · ${plottedStops.length} ${plottedStops.length === 1 ? "pin" : "pins"}`}
        </div>

        <div className="trip-map-attribution">© OpenStreetMap</div>
      </div>

      {routeMetrics.legCount >= 1 && (
        <div
          data-testid="map-route-metrics-bar"
          className="trip-map-metrics-bar"
        >
          <div className="trip-map-metrics-summary">
            <Route
              size={14}
              className="trip-map-metrics-icon"
              aria-hidden="true"
            />
            <strong>{formatDistanceKm(routeMetrics.totalDistanceKm)}</strong>
            <span className="muted">·</span>
            <span className="muted">
              ~{formatTravelMinutes(routeMetrics.estimatedDriveMinutes)} drive
            </span>
            <span className="muted">·</span>
            <span className="muted">{routeMetrics.stopCount} stops</span>
            <span
              data-testid="map-route-source-badge"
              className={`trip-map-metrics-badge ${
                routeMetrics.source === "osrm" ? "pill pill-blue" : "pill pill-neutral"
              }`}
            >
              {routeMetrics.source === "osrm" ? "OSM Road" : "Est."}
            </span>
          </div>
          {googleMapsRouteUrl && (
            <a
              href={googleMapsRouteUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="map-open-google-route"
              className="btn btn-outline trip-map-metrics-link"
            >
              <Navigation size={12} aria-hidden="true" /> Open Route in Google
              Maps <ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
        </div>
      )}

      {activePin ? (() => {
        const activeIdx = plottedStops.findIndex(
          (s) => s.activity.activity_id === activePin.activity.activity_id,
        )
        const incomingLeg =
          activeIdx > 0 ? routeMetrics.legs[activeIdx - 1] : null
        return (
        <div className="trip-map-pin-card">
          <div className="trip-map-pin-info">
            <div className="trip-map-pin-meta">
              Pin <strong>{activePin.label}</strong> · Day{" "}
              {activePin.activity.day_index + 1} ·{" "}
              {activePin.activity.start_time}
              {incomingLeg && (
                <>
                  {" · "}
                  <span data-testid="map-active-pin-leg">
                    +{formatDistanceKm(incomingLeg.distanceKm)} (~
                    {formatTravelMinutes(incomingLeg.estimatedDriveMinutes)})
                  </span>
                </>
              )}
            </div>
            <strong className="trip-map-pin-title">
              {activePin.activity.title}
            </strong>
            <div className="trip-map-pin-coords">
              {activePin.activity.location?.coordinates_estimated ? (
                "Estimated location · Check the address before traveling"
              ) : (
                <>
                  Lat {activePin.lat.toFixed(5)}, Lon {activePin.lon.toFixed(5)}
                </>
              )}
              {activePin.activity.location?.address && (
                <div>{activePin.activity.location.address}</div>
              )}
            </div>
          </div>
          <a
            href={
              activePin.activity.location?.google_maps_url ||
              `https://www.google.com/maps?q=${activePin.lat},${activePin.lon}`
            }
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline trip-map-gmaps-btn"
          >
            Google Maps <ExternalLink size={12} aria-hidden="true" />
          </a>
        </div>
        )
      })() : (
        <p className="muted trip-map-empty">
          {filteredActivities.length === 0
            ? `No stops scheduled for ${selectedDay === "all" ? "this trip" : `Day ${selectedDay + 1}`} yet.`
            : "Scheduled activities have no linked coordinates yet. Pick a place from the catalog to plot it on the map."}
        </p>
      )}

      {unpinnedActivities.length > 0 && (
        <small className="muted trip-map-unpinned">
          {unpinnedActivities.length} text-only{" "}
          {unpinnedActivities.length === 1 ? "activity has" : "activities have"}{" "}
          no catalog coordinates (
          {unpinnedActivities.map((a) => a.title).join(", ")}).
        </small>
      )}
    </div>
  )
}
