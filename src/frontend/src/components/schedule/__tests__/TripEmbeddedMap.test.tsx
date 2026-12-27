import { afterEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"

import { TripEmbeddedMap } from "@/components/schedule/TripEmbeddedMap"
import type { ActivityItem, TripDetail } from "@/lib/api"
import { clearOsrmRouteCache } from "@/lib/routeMetrics"

function makeActivity(
  id: string,
  dayIndex: number,
  title: string,
  lat: number | null,
  lon: number | null,
): ActivityItem {
  return {
    activity_id: id,
    trip_id: "trip-1",
    location_id: lat !== null ? `loc-${id}` : null,
    title,
    description: null,
    category: "cafe",
    location_name: title,
    activity_date: `2027-04-0${dayIndex + 1}`,
    day_index: dayIndex,
    start_time: "09:00",
    end_time: "10:30",
    order_index: 0,
    estimated_cost: 0,
    is_outdoor: false,
    transit_distance_km: null,
    transit_duration_mins: null,
    version: 1,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    comments_count: 0,
    location:
      lat !== null && lon !== null
        ? {
            location_id: `loc-${id}`,
            city: "Đà Lạt",
            city_slug: "dalat",
            label: "cafe",
            name: title,
            rating: 4.8,
            review_count: 100,
            address: "Đà Lạt, Lâm Đồng",
            opening_hours: null,
            phone_number: null,
            website: null,
            menu_url: null,
            booking_url: null,
            booking_time: null,
            google_maps_url: null,
            description: null,
            latitude: lat,
            longitude: lon,
            coordinates_estimated: false,
            is_catalog: true,
            created_at: "2027-01-01T00:00:00Z",
          }
        : null,
  }
}

function makeTrip(activities: ActivityItem[]): TripDetail {
  return {
    trip_id: "trip-1",
    trip_code: "12345678",
    created_by: "user-1",
    title: "Đà Lạt Route Test",
    destination: "Đà Lạt",
    destination_slug: "dalat",
    description: null,
    start_date: "2027-04-01",
    end_date: "2027-04-02",
    duration_days: 2,
    total_budget: 2000000,
    base_currency: "VND",
    travel_style: "Slow & local",
    cover_image: "/images/dalat.svg",
    invite_token: "tok",
    link_requires_approval: true,
    is_public: false,
    version: 1,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    status: "Upcoming",
    role: "leader",
    member_count: 1,
    activity_count: activities.length,
    estimated_activities_cost: 0,
    my_spent: 0,
    total_spent: 0,
    expense_count: 0,
    members: [],
    pending_requests: [],
    activities,
  }
}

describe("TripEmbeddedMap Route Metrics & Directions", () => {
  afterEach(() => {
    clearOsrmRouteCache()
    vi.restoreAllMocks()
  })

  it("[normal] renders real OSRM road distance, street polyline, per-leg badge, and Google Maps multi-stop link", async () => {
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

    const trip = makeTrip([
      makeActivity("a1", 0, "Chợ Đà Lạt", 11.9404, 108.4383),
      makeActivity("a2", 0, "Túi Mơ To", 11.9482, 108.4551),
      makeActivity("a3", 0, "Thác Datanla", 11.9035, 108.4496),
    ])

    render(
      <TripEmbeddedMap
        trip={trip}
        selectedDay={0}
        onSelectDay={vi.fn()}
        selectedActivityId="a2"
        onSelectActivity={vi.fn()}
      />,
    )

    const bar = screen.getByTestId("map-route-metrics-bar")
    expect(bar).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId("map-route-source-badge")).toHaveTextContent(
        "OSM Road",
      )
    })
    expect(bar).toHaveTextContent("8.4 km")
    expect(bar).toHaveTextContent("~18 min drive")
    expect(bar).toHaveTextContent(/3 stops/i)
    expect(screen.getByTestId("map-osrm-road-polyline")).toBeInTheDocument()

    const routeLink = screen.getByTestId("map-open-google-route")
    expect(routeLink).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/dir/?"),
    )
    expect(routeLink).toHaveAttribute("target", "_blank")
    expect(screen.getByTestId("map-active-pin-leg")).toHaveTextContent("+2.6 km")
  })

  it("[bva] hides route metrics bar when fewer than 2 pinned stops exist on the selected day", () => {
    const trip = makeTrip([
      makeActivity("a1", 0, "Chợ Đà Lạt", 11.9404, 108.4383),
      makeActivity("a2", 1, "Thác Datanla", 11.9035, 108.4496),
    ])

    render(
      <TripEmbeddedMap
        trip={trip}
        selectedDay={0}
        onSelectDay={vi.fn()}
        selectedActivityId="a1"
        onSelectActivity={vi.fn()}
      />,
    )

    expect(screen.queryByTestId("map-route-metrics-bar")).not.toBeInTheDocument()
    expect(screen.queryByTestId("map-open-google-route")).not.toBeInTheDocument()
    expect(screen.queryByTestId("map-active-pin-leg")).not.toBeInTheDocument()
  })

  it("[error] handles text-only activities without coordinates cleanly without rendering route metrics", () => {
    const trip = makeTrip([
      makeActivity("a1", 0, "Free text dinner", null, null),
      makeActivity("a2", 0, "Night walk", null, null),
    ])

    render(
      <TripEmbeddedMap
        trip={trip}
        selectedDay={0}
        onSelectDay={vi.fn()}
        selectedActivityId={null}
        onSelectActivity={vi.fn()}
      />,
    )

    expect(screen.queryByTestId("map-route-metrics-bar")).not.toBeInTheDocument()
    expect(screen.getByText(/no linked coordinates yet/i)).toBeInTheDocument()
  })
})
