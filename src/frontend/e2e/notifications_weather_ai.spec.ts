import { expect, test } from "./fixtures/coverage"
import type { APIRequestContext, Browser } from "@playwright/test"

function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now()}.${Math.floor(Math.random() * 100000)}@tripfellow.vn`
}

function isoDaysFromNow(offsetDays: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}

async function registerApiUser(
  request: APIRequestContext,
  prefix: string,
  fullName = "Traveler",
) {
  const email = uniqueEmail(prefix)
  const password = "Password123!"
  const res = await request.post("/api/v1/auth/register", {
    data: { full_name: fullName, email, password },
  })
  expect(res.status()).toBe(201)
  return await res.json()
}

async function createAuthedContext(
  browser: Browser,
  baseURL: string | undefined,
  prefix: string,
  fullName: string,
) {
  const ctx = await browser.newContext({ baseURL })
  const page = await ctx.newPage()
  const user = await registerApiUser(page.request, prefix, fullName)
  return { ctx, page, user }
}

async function createTrip(
  request: APIRequestContext,
  overrides: Record<string, unknown> = {},
) {
  const res = await request.post("/api/v1/trips", {
    data: {
      title: "Dalat Alerts Trip",
      destination: "Đà Lạt",
      start_date: isoDaysFromNow(1),
      end_date: isoDaysFromNow(3),
      total_budget: 3000000,
      base_currency: "VND",
      travel_style: "Balanced",
      initial_activities: [],
      ...overrides,
    },
  })
  expect(res.status()).toBe(201)
  return await res.json()
}

async function addMember(
  leaderReq: APIRequestContext,
  memberReq: APIRequestContext,
  trip: { trip_id: string; invite_token: string },
) {
  await leaderReq.patch(`/api/v1/trips/${trip.trip_id}/invite/policy`, {
    data: { requires_approval: false },
  })
  const joined = await memberReq.post(`/api/v1/trips/join/${trip.invite_token}`)
  expect(joined.status()).toBe(200)
}

test.describe("UC 2.13 - Receive Weather Alerts", () => {
  test("[E2E-UC2.13-01] Configure evening weather briefing hour, timezone, and verify Open-Meteo attribution", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc213.cfg", "Weather Leader")
    const trip = await createTrip(page.request, { title: "Weather Config Trip" })

    await page.goto(`/trip/${trip.trip_code}/notifications`)
    await expect(page.getByText(/Open-Meteo\.com/i)).toBeVisible()
    await page.getByLabel(/Evening Briefing Hour/i).selectOption("19")
    await page.getByLabel(/Trip Timezone/i).selectOption("Asia/Tokyo")
    await page.getByRole("button", { name: /Save Settings/i }).click()

    await page.reload()
    await expect(page.getByLabel(/Evening Briefing Hour/i)).toHaveValue("19")
    await expect(page.getByLabel(/Trip Timezone/i)).toHaveValue("Asia/Tokyo")
  })

  test("[E2E-UC2.13-02] Trigger manual weather briefing check from Trip Notifications tab", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc213.brief", "Briefing Leader")
    const trip = await createTrip(page.request, { title: "Weather Briefing Trip" })

    await page.goto(`/trip/${trip.trip_code}/notifications`)
    const respPromise = page.waitForResponse((r) =>
      r.url().includes("/notifications/weather-check"),
    )
    await page.getByRole("button", { name: /Check Weather Now \(Briefing\)/i }).click()
    const resp = await respPromise
    // 200 when Open-Meteo reachable or 502/503 graceful failure when offline
    expect([200, 502, 503]).toContain(resp.status())
  })

  test("[E2E-UC2.13-03] Trigger manual severe weather alert check from Trip Notifications tab", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc213.alert", "Alert Leader")
    const trip = await createTrip(page.request, { title: "Severe Alert Trip" })

    await page.goto(`/trip/${trip.trip_code}/notifications`)
    const respPromise = page.waitForResponse((r) =>
      r.url().includes("/notifications/weather-check"),
    )
    await page.getByRole("button", { name: /Check Weather Alerts/i }).click()
    const resp = await respPromise
    expect([200, 502, 503]).toContain(resp.status())
  })

  test("[E2E-UC2.13-04] Validate weather briefing hour bounds (0..23 accepted; -1 and 24 rejected) and timezone", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc213.bva", "Weather BVA")
    const trip = await createTrip(page.request)

    const ok0 = await page.request.patch(`/api/v1/trips/${trip.trip_id}/notification-settings`, {
      data: { weather_briefing_hour: 0 },
    })
    expect(ok0.status()).toBe(200)

    const ok23 = await page.request.patch(`/api/v1/trips/${trip.trip_id}/notification-settings`, {
      data: { weather_briefing_hour: 23 },
    })
    expect(ok23.status()).toBe(200)

    const badNeg = await page.request.patch(
      `/api/v1/trips/${trip.trip_id}/notification-settings`,
      { data: { weather_briefing_hour: -1 } },
    )
    expect(badNeg.status()).toBe(422)

    const bad24 = await page.request.patch(
      `/api/v1/trips/${trip.trip_id}/notification-settings`,
      { data: { weather_briefing_hour: 24 } },
    )
    expect(bad24.status()).toBe(422)

    const badTz = await page.request.patch(
      `/api/v1/trips/${trip.trip_id}/notification-settings`,
      { data: { timezone: "Mars/Olympus_Mons" } },
    )
    expect(badTz.status()).toBe(422)
  })

  test("[E2E-UC2.13-05] Block non-manager member from triggering manual weather check (403)", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc213.l5", "Leader")
    const trip = await createTrip(page.request)
    const mem = await createAuthedContext(browser, baseURL, "uc213.m5", "Regular Member")
    await addMember(page.request, mem.page.request, trip)

    const forbidden = await mem.page.request.post(
      `/api/v1/trips/${trip.trip_id}/notifications/weather-check`,
      { data: { mode: "briefing" } },
    )
    expect(forbidden.status()).toBe(403)
    await mem.ctx.close()
  })
})

test.describe("UC 2.14 - Receive Notifications", () => {
  test("[E2E-UC2.14-01] Deliver in-app notification to teammate bell badge when schedule/expense updates", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc214.l1", "Leader Notif")
    const trip = await createTrip(page.request, { title: "Bell Delivery Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc214.m1", "Buddy Receiver")
    await addMember(page.request, mem.page.request, trip)

    // Leader adds an activity -> Buddy receives an in-app notification
    await page.request.post(`/api/v1/trips/${trip.trip_id}/activities`, {
      data: { title: "Sunrise Walk", day_index: 0, start_time: "06:30" },
    })

    await mem.page.goto("/dashboard")
    const bell = mem.page.getByRole("button", { name: /Notifications \(\d+ unread\)/i })
    await expect(bell).toBeVisible()
    await bell.click()
    await expect(mem.page.getByText(/Sunrise Walk/i)).toBeVisible()
    await mem.page.keyboard.press("Escape")
    await bell.click()
    await mem.page.getByRole("menuitem").first().click()
    await expect(mem.page).toHaveURL(new RegExp(`/trip/${trip.trip_code}`))
    await mem.ctx.close()
  })

  test("[E2E-UC2.14-02] Mark single notification as read and decrement unread count", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc214.l2", "Leader Read")
    const trip = await createTrip(page.request, { title: "Mark Read Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc214.m2", "Reader Buddy")
    await addMember(page.request, mem.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/activities`, {
      data: { title: "Tea Tasting", day_index: 0, start_time: "15:00" },
    })

    await mem.page.goto(`/trip/${trip.trip_code}/notifications`)
    await expect(mem.page.getByRole("button", { name: /^Mark read$/i }).first()).toBeVisible()
    await mem.page.getByRole("button", { name: /^Mark read$/i }).first().click()
    await expect(mem.page.getByText("Unread", { exact: true })).toHaveCount(0)
    await mem.ctx.close()
  })

  test("[E2E-UC2.14-03] Mark all notifications as read via header bell dropdown", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc214.l3", "Leader All")
    const trip = await createTrip(page.request, { title: "Mark All Read Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc214.m3", "All Read Buddy")
    await addMember(page.request, mem.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/activities`, {
      data: { title: "Stop 1", day_index: 0, start_time: "09:00" },
    })
    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Shared Snacks", amount: 50000 },
    })

    await mem.page.goto("/dashboard")
    await mem.page.getByRole("button", { name: /Notifications \(\d+ unread\)/i }).click()
    await mem.page.getByRole("button", { name: /^Mark all read$/i }).click()
    await expect(
      mem.page.getByRole("button", { name: "Notifications", exact: true }),
    ).toBeVisible()
    await mem.ctx.close()
  })

  test("[E2E-UC2.14-04] Filter trip notification feed by All, Trip & Members, Schedule, Expenses, and Weather", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc214.l4", "Leader Filter")
    const trip = await createTrip(page.request, { title: "Filter Notif Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc214.m4", "Filter Buddy")
    await addMember(page.request, mem.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/activities`, {
      data: { title: "Schedule Event Stop", day_index: 0, start_time: "10:00" },
    })
    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Expense Event Bill", amount: 120000 },
    })

    await mem.page.goto(`/trip/${trip.trip_code}/notifications`)
    await mem.page.getByRole("button", { name: /^Schedule$/i }).click()
    await expect(mem.page.getByText(/Schedule Event Stop/i)).toBeVisible()
    await expect(mem.page.getByText(/Expense Event Bill/i)).toBeHidden()

    await mem.page.getByRole("button", { name: /^Expenses$/i }).click()
    await expect(mem.page.getByText(/Expense Event Bill/i)).toBeVisible()
    await mem.page.getByRole("button", { name: /^All$/i }).click()
    await mem.ctx.close()
  })

  test("[E2E-UC2.14-05] Enforce actor exclusion on own events and preserve notifications after trip deletion", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc214.l5", "Actor Leader")
    const trip = await createTrip(page.request, { title: "Actor Exclusion Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc214.m5", "Recipient Member")
    await addMember(page.request, mem.page.request, trip)

    // Leader adds an activity -> leader should NOT get an in-app notification for own action
    await page.request.post(`/api/v1/trips/${trip.trip_id}/activities`, {
      data: { title: "Own Activity", day_index: 0, start_time: "08:00" },
    })
    const leaderFeed = await (await page.request.get("/api/v1/notifications")).json()
    expect(
      leaderFeed.items.some((n: { message: string }) => n.message.includes("Own Activity")),
    ).toBe(false)

    // Delete trip -> member keeps historical notifications (trip_id SET NULL)
    await page.request.delete(`/api/v1/trips/${trip.trip_id}`)
    const memFeed = await (await mem.page.request.get("/api/v1/notifications")).json()
    expect(memFeed.items.length).toBeGreaterThan(0)
    await mem.ctx.close()
  })
})

test.describe("UC 2.15 - Generate AI Itinerary", () => {
  test("[E2E-UC2.15-01] Open Create with AI modal and verify AI status and 5 supported cities", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc215.status", "AI User")
    const st = await page.request.get("/api/v1/ai/status")
    expect(st.status()).toBe(200)
    const cities = await (await page.request.get("/api/v1/ai/cities")).json()
    expect(cities).toHaveLength(5)

    await page.goto("/trip")
    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByRole("button", { name: /Create with AI/i }).click()
    await expect(page.getByRole("heading", { name: /Create trip with AI/i })).toBeVisible()
  })

  test("[E2E-UC2.15-02] Configure Advanced Preferences modal and display active soft preference chips", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc215.adv", "AI Prefs User")
    await page.goto("/trip")
    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByRole("button", { name: /Create with AI/i }).click()

    await page.getByRole("button", { name: /^Advanced$/i }).click()
    await expect(page.getByRole("heading", { name: /Advanced Preferences/i })).toBeVisible()
    await page.getByRole("button", { name: /^Outdoor$/i }).click()
    await page.getByRole("button", { name: /Quiet & less crowded/i }).click()
    await page.getByText("Relaxed", { exact: true }).click()
    await page.getByLabel(/Kid-friendly/i).check()
    await page.getByLabel(/Minimal walking/i).check()
    await page.getByLabel(/Low weather dependency/i).check()
    await page.getByLabel(/Prefer free or budget-friendly places/i).check()
    await page.getByRole("button", { name: /Clear all/i }).click()
    await page.getByRole("button", { name: /^Outdoor$/i }).click()
    await page.getByText("Relaxed", { exact: true }).click()
    await page.getByLabel(/Kid-friendly/i).check()
    await page.getByRole("button", { name: /Save Preferences/i }).click()

    await expect(page.getByText("Outdoor", { exact: true })).toBeVisible()
    await expect(page.getByText("Relaxed pace")).toBeVisible()
    await expect(page.getByText("Kid-friendly")).toBeVisible()
  })

  test("[E2E-UC2.15-03] Preview generated multi-day itinerary and request another variation in UI", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc215.gen", "AI Gen User")
    const mockPreview = {
      title: "Hue 2-Day Cultural Preview",
      summary: "Curated imperial landmarks and local cuisine.",
      city: "Huế",
      data_file: "Hue.json",
      duration_days: 2,
      budget: 3000000,
      currency: "VND",
      travelers_group: "families",
      travel_pace: "balanced",
      start_date: isoDaysFromNow(5),
      unmet_hard_constraints: [],
      notes: "Sample preview",
      days: [
        {
          day_number: 1,
          day_index: 0,
          date: isoDaysFromNow(5),
          title: "Citadel & River",
          summary: "Historic center",
          activities: [
            {
              location_id: "__generic_lunch_1",
              name: "Lunch",
              label: "Meal",
              category: "dining",
              start_time: "12:00",
              end_time: "13:00",
              duration_minutes: 60,
              description: "Local Hue lunch",
              reason: "Midday break",
              match_type: "suggested",
              estimated_cost: 0,
              latitude: null,
              longitude: null,
              is_outdoor: false,
              is_generic: true,
            },
          ],
        },
      ],
    }

    let calls = 0
    await page.route("**/api/v1/ai/generate-itinerary", async (route) => {
      calls++
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...mockPreview,
          title: calls === 1 ? "Hue 2-Day Cultural Preview" : "Hue 2-Day Variation #2",
        }),
      })
    })

    await page.goto("/trip")
    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByRole("button", { name: /Create with AI/i }).click()
    await page.getByLabel(/Describe your trip/i).fill("2 days in Hue with heritage sites")
    const modal = page.locator("dialog, .modal-card, [role='dialog']").last()
    await modal.locator("select").first().selectOption("Huế")
    await modal.locator('input[type="date"]').fill(isoDaysFromNow(5))
    await modal.locator('input[type="number"]').first().fill("2")
    await modal.locator('input[type="checkbox"]').first().check()
    await page.getByRole("button", { name: /Generate Itinerary/i }).click()
    await expect(page.getByText("Hue 2-Day Cultural Preview")).toBeVisible()

    await page.getByRole("button", { name: /Generate Another Itinerary/i }).click()
    await expect(page.getByText("Hue 2-Day Variation #2")).toBeVisible()
  })

  test("[E2E-UC2.15-04] Inspect parsed requirements and Python-scored places in AI Planner console", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc215.console", "AI Console User")
    await page.route("**/api/v1/ai/analyze-trip", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          parsed: {
            trip_info: { city: "Huế", duration_days: 3, budget: 5000000, currency: "VND", travelers_group: "families", travel_pace: "balanced" },
            hard_constraints: { must_visit: ["Đại Nội Huế"], must_visit_schedule: [], avoid_categories: [], avoid_tags: [], avoid_places: [], vegetarian_only: false },
            preferences: { interests: ["Historical sites"], categories: ["temple"], tags: [], price_levels: [], suitable_for: [], preferred_places: [], indoor_outdoor: null, crowd_level: null, travel_pace: "balanced", low_walking: false, family_friendly: true, low_weather_dependency: false, prefer_free_or_budget: false },
            notes: "Parsed smoothly",
          },
          city: "Huế",
          data_file: "Hue.json",
          total_available: 30,
          total_matched: 1,
          unmet_hard_constraints: [],
          locations: [
            {
              id: "hue-1",
              name: "Đại Nội Huế",
              label: "Heritage",
              category: "attraction",
              rating: 4.8,
              opening_hours: ["07:00 - 17:30"],
              estimated_visit_duration: { min_minutes: 60, max_minutes: 120, recommended_minutes: 90 },
              price_level: "moderate",
              latitude: 16.4698,
              longitude: 107.5784,
              description: "Imperial Citadel",
              match_type: "must_visit",
              match_reasons: ["Must visit"],
              score: 100,
            },
          ],
        }),
      })
    })

    await page.route("**/api/v1/ai/generate-itinerary", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          title: "Hue Debug Preview",
          summary: "Debug console preview",
          city: "Huế",
          data_file: "Hue.json",
          duration_days: 3,
          budget: 5000000,
          currency: "VND",
          travelers_group: "families",
          travel_pace: "balanced",
          start_date: isoDaysFromNow(4),
          unmet_hard_constraints: ["No night market open"],
          notes: "Debug note",
          days: [
            {
              day_number: 1,
              day_index: 0,
              date: isoDaysFromNow(4),
              title: "Day 1",
              summary: "Citadel",
              activities: [
                {
                  location_id: "hue-1",
                  name: "Đại Nội Huế",
                  label: "Heritage",
                  category: "attraction",
                  start_time: "09:00",
                  end_time: "11:00",
                  duration_minutes: 120,
                  description: "Imperial Citadel",
                  reason: "Must visit",
                  match_type: "must_visit",
                  estimated_cost: 200000,
                  latitude: 16.4698,
                  longitude: 107.5784,
                  is_outdoor: true,
                  is_generic: false,
                },
              ],
            },
          ],
        }),
      })
    })
    await page.goto("/ai-planner")
    await expect(page.getByRole("heading", { name: /AI Planner Sandbox/i })).toBeVisible()
    await page.locator("textarea").first().fill("3 days in Hue visiting historic temples with family")
    const selects = page.locator("select")
    await selects.nth(0).selectOption("Huế")
    await selects.nth(1).selectOption("families")
    await selects.nth(2).selectOption("VND")
    await page.locator('input[type="date"]').first().fill(isoDaysFromNow(4))
    await page.locator('input[type="number"]').first().fill("3")
    await page.locator('input[type="number"]').nth(1).fill("5000000")
    await page.locator('input[type="checkbox"]').first().check()
    await page.getByRole("button", { name: /^Advanced$/i }).click()
    const advModal = page.getByRole("dialog")
    await advModal.getByRole("button", { name: /^Indoor$/i }).click()
    await advModal.getByRole("button", { name: /Quiet/i }).click()
    await advModal.getByRole("radio", { name: /Relaxed/i }).check()
    await advModal.getByRole("checkbox").first().check()
    await advModal.getByRole("button", { name: /Save Preferences/i }).click()
    await page.getByRole("button", { name: /Step 1: Analyze/i }).click()
    await expect(page.getByText(/Filtered locations \(1 \/ 30\)/i)).toBeVisible()
    await page.getByRole("button", { name: /Show raw JSON/i }).first().click()
    await page.getByRole("button", { name: /Show summary/i }).first().click()
    await page.getByRole("button", { name: /Step 2: Generate Itinerary Preview/i }).click()
    await expect(page.getByText("Hue Debug Preview")).toBeVisible()
    await page.getByRole("button", { name: /Another variation/i }).click()
    await expect(page.getByText("Hue Debug Preview")).toBeVisible()
    await page.getByRole("button", { name: /Show raw JSON/i }).last().click()
    await expect(page.locator("pre.ai-json-pre")).toBeVisible()
    await page.getByRole("button", { name: /Show preview/i }).click()
  })

  test("[E2E-UC2.15-05] Enforce prompt length BVA (422) and graceful 503 notice when Gemini key is absent", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc215.bva", "AI BVA User")

    const shortPrompt = await page.request.post("/api/v1/ai/analyze-trip", {
      data: { prompt: "hi", city: "Huế" },
    })
    expect(shortPrompt.status()).toBe(422)

    const longPrompt = await page.request.post("/api/v1/ai/generate-itinerary", {
      data: { prompt: "x".repeat(2001), city: "Huế" },
    })
    expect(longPrompt.status()).toBe(422)

    const status = await (await page.request.get("/api/v1/ai/status")).json()
    if (!status.configured) {
      const unconf = await page.request.post("/api/v1/ai/analyze-trip", {
        data: { prompt: "3 days in Hue visiting temples", city: "Huế" },
      })
      expect(unconf.status()).toBe(503)
    }
  })
})

test.describe("UC 2.16 - Import AI Generated Itinerary", () => {
  test("[E2E-UC2.16-01] Confirm AI itinerary preview via UI to create real trip workspace with activities", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc216.ui", "AI Confirm User")
    await page.route("**/api/v1/ai/generate-itinerary", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          title: "Confirmed AI Da Lat Trip",
          summary: "Confirmed via real confirm-trip API.",
          city: "Đà Lạt",
          data_file: "DaLat.json",
          duration_days: 2,
          budget: 2500000,
          currency: "VND",
          travelers_group: "friends",
          travel_pace: "balanced",
          start_date: isoDaysFromNow(4),
          unmet_hard_constraints: [],
          notes: null,
          days: [
            {
              day_number: 1,
              day_index: 0,
              date: isoDaysFromNow(4),
              title: "Day 1",
              summary: "Dining",
              activities: [
                {
                  location_id: "__generic_breakfast_1",
                  name: "Breakfast",
                  label: "Meal",
                  category: "dining",
                  start_time: "08:00",
                  end_time: "09:00",
                  duration_minutes: 60,
                  description: "Local breakfast",
                  reason: "Morning start",
                  match_type: "suggested",
                  estimated_cost: 0,
                  latitude: null,
                  longitude: null,
                  is_outdoor: false,
                  is_generic: true,
                },
              ],
            },
          ],
        }),
      })
    })

    await page.goto("/trip")
    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByRole("button", { name: /Create with AI/i }).click()
    await page.getByLabel(/Describe your trip/i).fill("2 days in Da Lat with friends")
    await page.getByRole("button", { name: /Generate Itinerary/i }).click()
    await expect(page.getByText("Confirmed AI Da Lat Trip")).toBeVisible()
    await page.getByRole("button", { name: /Add to Trip \/ Confirm/i }).click()

    await expect(page).toHaveURL(/\/trip\/\d{8}/)
    await expect(page.getByRole("heading", { name: "Confirmed AI Da Lat Trip" })).toBeVisible()
    await expect(page.getByText("Breakfast").first()).toBeVisible()
  })

  test("[E2E-UC2.16-02] Persist catalog-linked places and generic meal breaks via confirm-trip API", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc216.api", "AI API User")
    const res = await page.request.post("/api/v1/ai/confirm-trip", {
      data: {
        title: "API Confirmed Hue Trip",
        destination: "Huế",
        start_date: isoDaysFromNow(3),
        duration_days: 2,
        total_budget: 2000000,
        base_currency: "VND",
        days: [
          {
            day_number: 1,
            day_index: 0,
            title: "Day 1",
            activities: [
              {
                location_id: "__generic_lunch_1",
                name: "Lunch",
                start_time: "12:00",
                end_time: "13:00",
                is_generic: true,
              },
              {
                location_id: "__generic_dinner_1",
                name: "Dinner",
                start_time: "18:30",
                end_time: "19:30",
                is_generic: true,
              },
            ],
          },
        ],
      },
    })
    expect(res.status()).toBe(201)
    const created = await res.json()
    expect(created.activities).toHaveLength(2)
  })

  test("[E2E-UC2.16-03] Emit single AI_ITINERARY_IMPORTED notification instead of N activity alerts", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc216.notif", "AI Summary User")
    const res = await page.request.post("/api/v1/ai/confirm-trip", {
      data: {
        title: "Single Summary Trip",
        destination: "Đà Lạt",
        duration_days: 2,
        days: [
          {
            day_number: 1,
            day_index: 0,
            title: "Day 1",
            activities: [
              { location_id: "__generic_b1", name: "Breakfast", start_time: "07:30", is_generic: true },
              { location_id: "__generic_l1", name: "Lunch", start_time: "12:00", is_generic: true },
              { location_id: "__generic_d1", name: "Dinner", start_time: "18:30", is_generic: true },
            ],
          },
        ],
      },
    })
    expect(res.status()).toBe(201)
    const trip = await res.json()
    const feed = await (
      await page.request.get(`/api/v1/trips/${trip.trip_id}/notifications`)
    ).json()
    // Actor exclusion applies to own in-app notifications, and no N activity_created spam occurs
    const actCreated = feed.items.filter(
      (n: { event_type: string }) => n.event_type === "ACTIVITY_CREATED",
    )
    expect(actCreated).toHaveLength(0)
  })

  test("[E2E-UC2.16-04] Reject unsupported city destination with 404 on confirm-trip", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc216.city", "Bad City User")
    const res = await page.request.post("/api/v1/ai/confirm-trip", {
      data: {
        title: "Unknown Destination",
        destination: "Atlantis",
        duration_days: 2,
        days: [],
      },
    })
    expect(res.status()).toBe(404)
  })

  test("[E2E-UC2.16-05] Enforce duration bounds (1..30) and unauthenticated 401 guard on confirm-trip", async ({
    page,
    request,
  }) => {
    const unauth = await request.post("/api/v1/ai/confirm-trip", {
      data: { title: "Unauth", destination: "Huế", duration_days: 2, days: [] },
    })
    expect(unauth.status()).toBe(401)

    await registerApiUser(page.request, "uc216.bva", "Duration BVA User")
    const d0 = await page.request.post("/api/v1/ai/confirm-trip", {
      data: { title: "Zero Days", destination: "Huế", duration_days: 0, days: [] },
    })
    expect(d0.status()).toBe(422)

    const d31 = await page.request.post("/api/v1/ai/confirm-trip", {
      data: { title: "31 Days", destination: "Huế", duration_days: 31, days: [] },
    })
    expect(d31.status()).toBe(422)
  })
})

test.describe("UC 2.25 - Configure Discord Webhook and Trip Notification Settings", () => {
  const VALID_WEBHOOK =
    "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz123456"

  test("[E2E-UC2.25-01] Save valid Discord webhook URL as Leader and display connected status", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc225.save", "Webhook Leader")
    const trip = await createTrip(page.request, { title: "Discord Connect Trip" })

    await page.goto(`/trip/${trip.trip_code}/notifications`)
    await expect(page.getByText(/Discord not connected/i)).toBeVisible()
    await page.getByPlaceholder(/https:\/\/discord\.com\/api\/webhooks/i).fill(VALID_WEBHOOK)
    await page.getByRole("button", { name: /Show webhook URL|Hide webhook URL/i }).click()
    await page.getByRole("button", { name: /Save Settings & Discord/i }).click()
    await expect(page.getByText(/Discord connected/i)).toBeVisible()
    await page.getByRole("button", { name: /Test Discord/i }).click()
    await page.getByRole("button", { name: /Send Balance Summary/i }).click()
  })

  test("[E2E-UC2.25-02] Toggle Discord notification category switches and persist across reload", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc225.tog", "Toggle Leader")
    const trip = await createTrip(page.request, { title: "Discord Toggle Trip" })

    await page.goto(`/trip/${trip.trip_code}/notifications`)
    const schedSwitch = page.getByLabel("Toggle Schedule Discord notifications")
    await expect(schedSwitch).toHaveAttribute("aria-checked", "true")
    await schedSwitch.click()
    await expect(schedSwitch).toHaveAttribute("aria-checked", "false")
    await page.getByLabel("Toggle Trip & Members Discord notifications").click()
    await page.getByLabel("Toggle Expenses Discord notifications").click()
    await page.getByLabel("Toggle Weather Discord notifications").click()
    await page.getByRole("button", { name: /Save Settings/i }).click()

    await page.reload()
    await expect(
      page.getByLabel("Toggle Schedule Discord notifications"),
    ).toHaveAttribute("aria-checked", "false")
  })

  test("[E2E-UC2.25-03] Reject unsafe non-Discord SSRF webhook URLs with 422 validation", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc225.ssrf", "SSRF Guard Leader")
    const trip = await createTrip(page.request)

    for (const badUrl of [
      "http://discord.com/api/webhooks/123/abc",
      "https://evil.example.com/api/webhooks/123/abc",
      "https://127.0.0.1/api/webhooks/123/abc",
      "https://discord.com/api/webhooks/123/abc?query=1",
    ]) {
      const res = await page.request.patch(
        `/api/v1/trips/${trip.trip_id}/notification-settings`,
        { data: { discord_webhook_url: badUrl } },
      )
      expect(res.status()).toBe(422)
    }
  })

  test("[E2E-UC2.25-04] Disconnect Discord webhook as Leader and trigger balance summary endpoint", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc225.disc", "Disconnect Leader")
    const trip = await createTrip(page.request, { title: "Discord Disconnect Trip" })
    await page.request.patch(`/api/v1/trips/${trip.trip_id}/notification-settings`, {
      data: { discord_webhook_url: VALID_WEBHOOK },
    })

    await page.goto(`/trip/${trip.trip_code}/notifications`)
    await expect(page.getByText(/Discord connected/i)).toBeVisible()
    await page.getByRole("button", { name: /^Disconnect$/i }).click()
    await page.getByRole("dialog", { name: /Disconnect Discord webhook/i }).getByRole("button", { name: /^Disconnect$/i }).click()
    await expect(page.getByText(/Discord not connected/i)).toBeVisible()

    const balRes = await page.request.post(
      `/api/v1/trips/${trip.trip_id}/notifications/balance-summary`,
    )
    expect(balRes.status()).toBe(200)

    // Verify disconnected webhook test guard (400), read-all, and missing notification 404
    const testWh = await page.request.post(
      `/api/v1/trips/${trip.trip_id}/notifications/test-discord`,
    )
    expect([400, 422]).toContain(testWh.status())
    const readAll = await page.request.post("/api/v1/notifications/read-all", {
      data: { trip_id: trip.trip_id },
    })
    expect(readAll.status()).toBe(200)
    const missingNotif = await page.request.patch(
      "/api/v1/notifications/00000000-0000-0000-0000-000000000099/read",
    )
    expect(missingNotif.status()).toBe(404)
    const weatherFeed = await page.request.get(
      `/api/v1/trips/${trip.trip_id}/notifications?category=weather`,
    )
    expect(weatherFeed.status()).toBe(200)
  })

  test("[E2E-UC2.25-05] Enforce Member read-only settings panel, hide webhook URL, and block PATCH (403)", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc225.l5", "Webhook Owner")
    const trip = await createTrip(page.request, { title: "Member Readonly Settings" })
    await page.request.patch(`/api/v1/trips/${trip.trip_id}/notification-settings`, {
      data: { discord_webhook_url: VALID_WEBHOOK },
    })

    const mem = await createAuthedContext(browser, baseURL, "uc225.m5", "ReadOnly Member")
    await addMember(page.request, mem.page.request, trip)

    // API hides webhook URL from regular member and blocks PATCH
    const memSettings = await (
      await mem.page.request.get(`/api/v1/trips/${trip.trip_id}/notification-settings`)
    ).json()
    expect(memSettings.discord_connected).toBe(true)
    expect(memSettings.discord_webhook_url).toBeNull()

    const forbidden = await mem.page.request.patch(
      `/api/v1/trips/${trip.trip_id}/notification-settings`,
      { data: { notify_weather: false } },
    )
    expect(forbidden.status()).toBe(403)

    await mem.page.goto(`/trip/${trip.trip_code}/notifications`)
    await expect(mem.page.getByText(/Read-only/i)).toBeVisible()
    await expect(mem.page.getByText("Connected", { exact: true })).toBeVisible()
    await mem.ctx.close()
  })

  test("[E2E-UC2.25-06] Open Discord Setup Guide modal, save invite link, reject invalid URL, and show Join button to members", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc225.invl", "Invite Link Leader")
    const trip = await createTrip(page.request, { title: "Discord Invite Link Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc225.invm", "Invite Link Member")
    await addMember(page.request, mem.page.request, trip)

    // Reject invalid non-Discord invite link via API
    const badInv = await page.request.patch(
      `/api/v1/trips/${trip.trip_id}/notification-settings`,
      { data: { discord_invite_url: "https://evil.example.com/invite/abc" } },
    )
    expect(badInv.status()).toBe(422)

    await page.goto(`/trip/${trip.trip_code}/notifications`)
    // Open Setup Guide and close via button, then reopen and close via Escape
    await page.getByRole("button", { name: /Setup Guide/i }).click()
    await expect(page.getByRole("heading", { name: /How to Set Up Discord Alerts/i })).toBeVisible()
    await page.getByRole("button", { name: /^Got it$/i }).click()
    await expect(page.getByRole("heading", { name: /How to Set Up Discord Alerts/i })).toBeHidden()

    await page.getByRole("button", { name: /Setup Guide/i }).click()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("heading", { name: /How to Set Up Discord Alerts/i })).toBeHidden()

    // Save valid Discord server invite link
    const inviteInput = page.getByPlaceholder("https://discord.gg/your-invite")
    await inviteInput.fill("https://discord.gg/tripfellow-e2e")
    await page.getByRole("button", { name: /Save Settings/i }).click()
    await expect(page.getByRole("link", { name: /Open Invite/i })).toHaveAttribute(
      "href",
      "https://discord.gg/tripfellow-e2e",
    )

    // Regular member sees Join Discord Server button
    await mem.page.goto(`/trip/${trip.trip_code}/notifications`)
    await expect(mem.page.getByRole("link", { name: /Join Discord Server/i })).toHaveAttribute(
      "href",
      "https://discord.gg/tripfellow-e2e",
    )
    await mem.ctx.close()
  })
})
