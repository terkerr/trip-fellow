import { expect, test } from "./fixtures/coverage"
import type { APIRequestContext, Page } from "@playwright/test"

function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now()}.${Math.floor(Math.random() * 100000)}@tripfellow.vn`
}

function isoDaysFromNow(offsetDays: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}

async function authenticateFreshUser(
  page: Page,
  prefix: string,
  fullName = "Khánh Tuân",
): Promise<{ email: string; password: string; fullName: string }> {
  const email = uniqueEmail(prefix)
  const password = "Password123!"

  const regRes = await page.request.post("/api/v1/auth/register", {
    data: { full_name: fullName, email, password },
  })
  expect(regRes.status()).toBe(201)

  return { email, password, fullName }
}

async function createTripViaApi(
  request: APIRequestContext,
  overrides: Record<string, unknown> = {},
) {
  const start = isoDaysFromNow(5)
  const end = isoDaysFromNow(7)
  const res = await request.post("/api/v1/trips", {
    data: {
      title: "Đà Lạt Weekend",
      destination: "Đà Lạt",
      start_date: start,
      end_date: end,
      total_budget: 6000000,
      base_currency: "VND",
      travel_style: "Slow & local",
      initial_activities: [],
      ...overrides,
    },
  })
  expect(res.status()).toBe(201)
  return await res.json()
}

async function createSeparateUserContext(
  browser: import("@playwright/test").Browser,
  baseURL: string | undefined,
  prefix: string,
) {
  const ctx = await browser.newContext({ baseURL })
  const page = await ctx.newPage()
  const creds = await authenticateFreshUser(page, prefix, "Other Traveler")
  return { ctx, page, creds }
}

test.describe("UC 2.9 — Create Workspace & Trip", () => {
  test("[E2E-UC2.9-01] Create trip from Place Catalog with curated stops and persist across reload", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc29.catalog")
    await page.goto("/trip")
    await expect(page.getByRole("button", { name: /^Create Trip$/i })).toBeVisible()

    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByRole("button", { name: /Create Manually/i }).click()
    await expect(page.getByRole("heading", { name: /Plan a new trip/i })).toBeVisible()

    // Pick Đà Lạt city preset, set custom title & budget, add 2 catalog stops
    await page.getByRole("button", { name: /Đà Lạt \(\d+\)/i }).click()
    await page.getByLabel(/Trip name/i).fill("Đà Lạt Curated Escape")
    await page.getByLabel(/Target budget/i).fill("7500000")
    await page.getByLabel(/Trip notes/i).fill("Pine forest & coffee spots")

    const addButtons = page.getByRole("button", { name: /Add to Day 1/i })
    await expect(addButtons.first()).toBeVisible()
    await addButtons.nth(0).click()
    await addButtons.nth(1).click()

    await expect(page.getByText(/Selected Schedule \(2 activities\)/i)).toBeVisible()
    await page.getByRole("button", { name: /Create Trip with 2 Activities/i }).click()

    await expect(page).toHaveURL(/\/trip\/\d{8}/)
    await expect(page.getByRole("heading", { name: "Đà Lạt Curated Escape" })).toBeVisible()
    await expect(page.locator(".page-heading p")).toContainText("2 activities")

    // Reload and confirm PostgreSQL/SQLite persistence
    await page.reload()
    await expect(page.getByRole("heading", { name: "Đà Lạt Curated Escape" })).toBeVisible()
    await expect(page.locator(".page-heading p")).toContainText("2 activities")
  })

  test("[E2E-UC2.9-02] Create empty manual trip workspace and filter in My Trips & Dashboard", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc29.manual")
    await page.goto("/trip")
    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByRole("button", { name: /Create Manually/i }).click()

    await page.getByRole("button", { name: /Empty Schedule/i }).click()
    await expect(page.getByText(/MANUAL BOARD PREVIEW/i)).toBeVisible()
    await page.getByLabel(/Trip name/i).fill("Huế Manual Journey")
    await page.getByLabel(/^Destination$/i).fill("Huế")
    await page.getByLabel(/Currency/i).selectOption("USD")
    await page.getByLabel(/Pace & travel style/i).selectOption("Culture & discovery")
    await page.getByRole("button", { name: /Create Trip Workspace/i }).click()

    await expect(page).toHaveURL(/\/trip\/\d{8}/)
    await expect(page.getByRole("heading", { name: "Huế Manual Journey" })).toBeVisible()
    await expect(page.locator(".page-heading p")).toContainText("0 activities")

    // Navigate back to My Trips, search & filter
    await page.getByRole("button", { name: /^My Trips/i }).first().click()
    await expect(page).toHaveURL(/\/trip$/)
    const tripCardTitle = page.getByRole("button", { name: /^Huế Manual Journey$/ })
    await expect(tripCardTitle).toBeVisible()
    await page.getByLabel("Search trips").fill("Huế")
    await expect(tripCardTitle).toBeVisible()
    await page.getByRole("button", { name: /^Past/i }).click()
    await expect(tripCardTitle).toHaveCount(0)
    await page.getByRole("button", { name: /^All/i }).click()
    await expect(tripCardTitle).toBeVisible()
  })

  test("[E2E-UC2.9-03] Search and filter 147 seeded catalog places by city, category, and keyword", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc29.search")

    // Verify backend destinations & locations endpoints directly
    const destRes = await page.request.get("/api/v1/locations/destinations")
    expect(destRes.status()).toBe(200)
    const destinations = await destRes.json()
    expect(destinations.length).toBe(5)
    const totalPlaces = destinations.reduce(
      (sum: number, d: { total_places: number }) => sum + d.total_places,
      0,
    )
    expect(totalPlaces).toBe(147)

    await page.goto("/trip")
    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByRole("button", { name: /Create Manually/i }).click()
    await page.getByLabel("Filter catalog city").selectOption("hanoi")
    await page.getByLabel("Search catalog places").fill("Hồ")
    await expect(page.locator(".catalog-card").first()).toBeVisible()

    // Search with unmatched query shows empty notice
    await page.getByLabel("Search catalog places").fill("zzzz-no-such-place-999")
    await expect(page.getByText(/No matching places found in catalog/i)).toBeVisible()
  })

  test("[E2E-UC2.9-04] Validate inverted date range in UI and BVA (>30 days, negative budget) via API", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc29.dates")
    await page.goto("/trip")
    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByRole("button", { name: /Create Manually/i }).click()

    await page.getByLabel(/Start date/i).fill("2027-06-10")
    await page.getByLabel(/End date/i).fill("2027-06-05")
    await expect(page.getByRole("alert")).toContainText(/End date must be on or after start date/i)
    await expect(page.getByRole("button", { name: /Create Trip Workspace/i })).toBeDisabled()

    // API BVA: > 30 days & negative budget rejected with 422
    const longRes = await page.request.post("/api/v1/trips", {
      data: {
        title: "Too Long Trip",
        destination: "Đà Lạt",
        start_date: "2027-06-01",
        end_date: "2027-07-15",
        total_budget: 1000000,
      },
    })
    expect(longRes.status()).toBe(422)

    const negBudget = await page.request.post("/api/v1/trips", {
      data: {
        title: "Negative Budget",
        destination: "Đà Lạt",
        start_date: "2027-06-01",
        end_date: "2027-06-03",
        total_budget: -100,
      },
    })
    expect(negBudget.status()).toBe(422)
  })

  test("[E2E-UC2.9-05] Enforce unauthenticated 401 guard and blank title/destination 422 validation", async ({
    page,
    request,
  }) => {
    const unauth = await request.post("/api/v1/trips", {
      data: {
        title: "Anon Trip",
        destination: "Đà Lạt",
        start_date: "2027-06-01",
        end_date: "2027-06-02",
      },
    })
    expect(unauth.status()).toBe(401)

    await authenticateFreshUser(page, "uc29.blank")
    const blankTitle = await page.request.post("/api/v1/trips", {
      data: {
        title: "   ",
        destination: "Đà Lạt",
        start_date: "2027-06-01",
        end_date: "2027-06-02",
      },
    })
    expect(blankTitle.status()).toBe(422)

    const blankDest = await page.request.post("/api/v1/trips", {
      data: {
        title: "Valid Title",
        destination: "  ",
        start_date: "2027-06-01",
        end_date: "2027-06-02",
      },
    })
    expect(blankDest.status()).toBe(422)
  })
})

test.describe("UC 2.10 — Manage Interactive Planner", () => {
  test("[E2E-UC2.10-01] Add custom and catalog-linked activities with time-overlap warning", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc210.add")
    const trip = await createTripViaApi(page.request, { title: "Planner Overlap Test" })

    await page.goto(`/trip/${trip.trip_code}`)
    await expect(page.getByRole("heading", { name: "Planner Overlap Test" })).toBeVisible()

    // Add first custom activity 09:00 - 11:00
    await page.getByRole("button", { name: /New Activity/i }).click()
    await page.getByPlaceholder(/Pick from catalog/i).fill("Morning Pine Walk")
    await page.getByLabel(/Start time/i).fill("09:00")
    await page.getByLabel(/End time/i).fill("11:00")
    await page.getByLabel(/Est\. cost/i).fill("120000")
    await page.getByRole("button", { name: /Add to Draft/i }).click()
    await expect(page.getByRole("heading", { name: "Morning Pine Walk" }).first()).toBeVisible()

    // Add second catalog-linked activity overlapping 10:00 - 11:30
    await page.getByRole("button", { name: /New Activity/i }).click()
    const usePlaceBtn = page.getByRole("button", { name: /Use this place/i }).first()
    await expect(usePlaceBtn).toBeVisible()
    await usePlaceBtn.click()
    await page.getByLabel(/Start time/i).fill("10:00")
    await page.getByLabel(/End time/i).fill("11:30")
    await expect(page.getByText(/overlaps with/i)).toBeVisible()
    await page.getByRole("button", { name: /Add to Draft/i }).click()

    await expect(page.locator(".page-heading p")).toContainText("2 activities")
    await expect(page.getByTestId("unsaved-changes-bar")).toBeVisible()
    await page.getByTestId("save-trip-changes-btn").click()
    await expect(page.getByTestId("unsaved-changes-bar")).toBeHidden()
    await page.reload()
    await expect(page.locator(".page-heading p")).toContainText("2 activities")
  })

  test("[E2E-UC2.10-02] Edit activity details, unlink catalog place, and update trip metadata", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc210.edit")
    const locRes = await page.request.get("/api/v1/locations?city=dalat&limit=1")
    const locs = await locRes.json()
    const trip = await createTripViaApi(page.request, {
      title: "Original Trip Title",
      initial_activities: [
        {
          location_id: locs[0].location_id,
          title: locs[0].name,
          category: locs[0].label,
          location_name: locs[0].name,
          day_index: 0,
          start_time: "08:30",
          estimated_cost: 50000,
        },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await expect(page.getByRole("heading", { name: "Original Trip Title" })).toBeVisible()

    // Edit activity & unlink catalog place
    await page.getByRole("button", { name: new RegExp(`Edit ${locs[0].name}`, "i") }).click()
    await page.getByRole("button", { name: /Unlink/i }).click()
    await page.getByPlaceholder(/Pick from catalog/i).fill("Custom Renamed Stop")
    await page.getByRole("button", { name: /Apply to Draft/i }).click()
    await expect(page.getByRole("heading", { name: "Custom Renamed Stop" }).first()).toBeVisible()

    // Edit Trip metadata (including destination, currency, travel style, notes)
    await page.getByRole("button", { name: /Edit Trip/i }).click()
    await page.getByLabel(/Trip title/i).fill("Updated Dalat Trip")
    await page.getByLabel(/Destination/i).fill("Đà Lạt")
    await page.getByLabel(/Budget/i).fill("9000000")
    await page.getByLabel(/Currency/i).selectOption("USD")
    await page.getByLabel(/Currency/i).selectOption("VND")
    await page.getByLabel(/Travel style/i).selectOption("Culture & discovery")
    await page.getByLabel(/Notes/i).fill("Refreshed notes for Dalat")
    await page.getByRole("button", { name: /Apply to Draft/i }).click()
    await expect(page.getByRole("heading", { name: "Updated Dalat Trip" })).toBeVisible()

    // Save staged edits manually
    await page.getByTestId("save-trip-changes-btn").click()
    await expect(page.getByTestId("unsaved-changes-bar")).toBeHidden()

    // Toggle details drawer closed and open
    await page.getByRole("button", { name: /Close drawer/i }).click()
    await page.getByRole("button", { name: /Show details & comments/i }).click()
    await expect(page.getByText(/Route, Details & Notes/i)).toBeVisible()

    await page.reload()
    await expect(page.getByRole("heading", { name: "Updated Dalat Trip" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Custom Renamed Stop" }).first()).toBeVisible()
  })

  test("[E2E-UC2.10-03] Reorder activities within a day and move activity across days", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc210.reorder")
    const trip = await createTripViaApi(page.request, {
      title: "Reorder Test Trip",
      initial_activities: [
        { title: "First Stop", category: "cafe", day_index: 0, start_time: "08:00" },
        { title: "Second Stop", category: "quán ăn", day_index: 0, start_time: "12:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await expect(page.getByRole("heading", { name: "First Stop" }).first()).toBeVisible()

    // Move Second Stop up within Day 1
    await page.getByRole("button", { name: /Move Second Stop up/i }).click()
    await expect(async () => {
      const titles = await page.locator(".kanban-column").first().locator("article h3").allInnerTexts()
      expect(titles[0]).toBe("Second Stop")
    }).toPass()

    // Move First Stop to Day 2
    await page.getByLabel(/Move First Stop to day/i).selectOption("1")
    await expect(async () => {
      const day2Titles = await page.locator(".kanban-column").nth(1).locator("article h3").allInnerTexts()
      expect(day2Titles).toContain("First Stop")
    }).toPass()

    // Verify unsaved banner appears and changes are NOT autosaved yet
    await expect(page.getByTestId("unsaved-changes-bar")).toBeVisible()
    await page.getByTestId("save-trip-changes-btn").click()
    await expect(page.getByTestId("unsaved-changes-bar")).toBeHidden()

    // Confirm persisted across reload
    await page.reload()
    await expect(async () => {
      const day2After = await page.locator(".kanban-column").nth(1).locator("article h3").allInnerTexts()
      expect(day2After).toContain("First Stop")
    }).toPass()

    // Test day strip chips, discard staged change, and expanded route view
    await page.getByTestId("day-strip-chip-1").click()
    await page.getByLabel(/Move First Stop to day/i).selectOption("0")
    await expect(page.getByTestId("unsaved-changes-bar")).toBeVisible()
    await page.getByRole("button", { name: /^Discard$/i }).click()
    await expect(page.getByTestId("unsaved-changes-bar")).toBeHidden()
    await page.getByRole("button", { name: /Embedded Map & Day Stops/i }).click()
    await expect(page.getByTestId("expanded-route-view")).toBeVisible()
    await page.getByRole("button", { name: /Day-by-Day Board/i }).click()
  })

  test("[E2E-UC2.10-04] Validate end_time <= start_time in UI plus 409 version lock & 403 RBAC via API", async ({
    page,
    browser,
    baseURL,
  }) => {
    await authenticateFreshUser(page, "uc210.guard")
    const trip = await createTripViaApi(page.request, {
      title: "Guard Test Trip",
      initial_activities: [
        { title: "Lock Target", category: "cafe", day_index: 0, start_time: "09:00" },
      ],
    })
    const actId = trip.activities[0].activity_id

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByRole("button", { name: /New Activity/i }).click()
    await page.getByPlaceholder(/Pick from catalog/i).fill("Bad Time Stop")
    await page.getByLabel(/Start time/i).fill("14:00")
    await page.getByLabel(/End time/i).fill("13:00")
    await expect(page.getByText(/End time must be after start time/i)).toBeVisible()
    await expect(page.getByRole("button", { name: /Add to Draft/i })).toBeDisabled()

    // Optimistic lock 409 check
    const staleUpdate = await page.request.patch(`/api/v1/trips/${trip.trip_id}/activities/${actId}`, {
      data: { title: "Stale Edit", version: 99 },
    })
    expect(staleUpdate.status()).toBe(409)

    // Non-member 403 RBAC check (API + UI restricted view)
    const { ctx, page: otherPage } = await createSeparateUserContext(browser, baseURL, "uc210.other")
    const forbidden = await otherPage.request.post(`/api/v1/trips/${trip.trip_id}/activities`, {
      data: { title: "Intruder Stop", day_index: 0, start_time: "10:00" },
    })
    expect(forbidden.status()).toBe(403)
    await otherPage.goto(`/trip/${trip.trip_code}`)
    await expect(otherPage.getByText(/Access restricted/i)).toBeVisible()
    await ctx.close()

    // Ongoing trip (today in range) displays Today badge & Jump to Today button + Past trip on Dashboard
    const ongoing = await createTripViaApi(page.request, {
      title: "Ongoing Today Trip",
      start_date: isoDaysFromNow(-1),
      end_date: isoDaysFromNow(1),
      base_currency: "USD",
      initial_activities: [
        { title: "Yesterday Walk", category: "cafe", day_index: 0, start_time: "09:00" },
        { title: "Today Lunch", category: "quán ăn", day_index: 1, start_time: "12:00" },
      ],
    })
    await createTripViaApi(page.request, {
      title: "Completed Past Trip",
      start_date: isoDaysFromNow(-10),
      end_date: isoDaysFromNow(-8),
      base_currency: "JPY",
      initial_activities: [],
    })
    await page.goto("/dashboard")
    await expect(page.getByText("Ongoing Today Trip").first()).toBeVisible()
    await page.goto(`/trip/${ongoing.trip_code}`)
    await expect(page.getByTestId("trip-in-progress-pill")).toBeVisible()
    await page.getByTestId("jump-to-today-btn").click()

    // Test Export PDF / Print button with stubbed window.print
    await page.evaluate(() => {
      window.print = () => {}
    })
    await page.getByRole("button", { name: /Export \/ Import/i }).click()
    await page.getByRole("button", { name: /Export PDF \/ Print/i }).click()
    await page.keyboard.press("Escape")
  })

  test("[E2E-UC2.10-05] Delete single activity and delete entire trip workspace", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc210.delete")
    const trip = await createTripViaApi(page.request, {
      title: "Disposable Trip",
      initial_activities: [
        { title: "Temp Coffee", category: "cafe", day_index: 0, start_time: "09:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await expect(page.getByRole("heading", { name: "Temp Coffee" }).first()).toBeVisible()

    // Remove activity (staged in draft, then saved)
    await page.getByRole("button", { name: /Remove Temp Coffee/i }).click()
    await expect(page.locator(".page-heading p")).toContainText("0 activities")
    await page.getByTestId("save-trip-changes-btn").click()
    await expect(page.getByTestId("unsaved-changes-bar")).toBeHidden()

    // Delete entire trip
    await page.getByRole("button", { name: /^Delete$/i }).click()
    await page.getByRole("button", { name: /Confirm Delete/i }).click()
    await expect(page).toHaveURL(/\/trip$/)
    await expect(page.getByRole("button", { name: /^Disposable Trip$/ })).toHaveCount(0)
  })
})

test.describe("UC 2.17 — Collaborate via In-App Commenting", () => {
  test("[E2E-UC2.17-01] Post comment on scheduled activity and persist across reload", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc217.ok", "Hoàng Đức Thịnh")
    const trip = await createTripViaApi(page.request, {
      title: "Comment Trip",
      initial_activities: [
        { title: "Xuan Huong Lake", category: "địa điểm tham quan", day_index: 0, start_time: "08:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await expect(page.getByText(/No notes yet/i)).toBeVisible()

    await page.getByLabel("Add a comment").fill("Meet at the north pier at 07:45!")
    await page.getByRole("button", { name: /Send comment/i }).click()
    await expect(page.getByText("Meet at the north pier at 07:45!")).toBeVisible()
    await expect(page.locator(".comment strong").first()).toContainText("Hoàng Đức Thịnh")

    await page.reload()
    await expect(page.getByText("Meet at the north pier at 07:45!")).toBeVisible()
  })

  test("[E2E-UC2.17-02] Support Vietnamese UTF-8 diacritics and emoji in comments", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc217.utf8")
    const trip = await createTripViaApi(page.request, {
      title: "UTF8 Comments",
      initial_activities: [
        { title: "Chợ Đêm Đà Lạt", category: "quán ăn", day_index: 0, start_time: "19:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    const msg = "Mang áo ấm nhé mọi người! 🌧️☕ Bánh tráng nướng cực ngon"
    await page.getByLabel("Add a comment").fill(msg)
    await page.getByRole("button", { name: /Send comment/i }).click()
    await expect(page.getByText(msg)).toBeVisible()
  })

  test("[E2E-UC2.17-03] Ignore whitespace-only submission in UI and reject empty comment via API", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc217.empty")
    const trip = await createTripViaApi(page.request, {
      title: "Empty Comment Guard",
      initial_activities: [
        { title: "Cafe Stop", category: "cafe", day_index: 0, start_time: "10:00" },
      ],
    })
    const actId = trip.activities[0].activity_id

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByLabel("Add a comment").fill("     ")
    await page.getByRole("button", { name: /Send comment/i }).click()
    await expect(page.getByText(/No notes yet/i)).toBeVisible()

    const badRes = await page.request.post(
      `/api/v1/trips/${trip.trip_id}/activities/${actId}/comments`,
      { data: { content: "   " } },
    )
    expect(badRes.status()).toBe(422)
  })

  test("[E2E-UC2.17-04] Enforce comment length BVA (1 char, 2000 chars accepted; 2001 rejected)", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc217.bva")
    const trip = await createTripViaApi(page.request, {
      title: "Comment BVA",
      initial_activities: [
        { title: "BVA Stop", category: "cafe", day_index: 0, start_time: "10:00" },
      ],
    })
    const actId = trip.activities[0].activity_id
    const url = `/api/v1/trips/${trip.trip_id}/activities/${actId}/comments`

    expect((await page.request.post(url, { data: { content: "A" } })).status()).toBe(201)
    expect((await page.request.post(url, { data: { content: "x".repeat(2000) } })).status()).toBe(201)
    expect((await page.request.post(url, { data: { content: "x".repeat(2001) } })).status()).toBe(422)
    const missAct = await page.request.patch(
      `/api/v1/trips/${trip.trip_id}/activities/00000000-0000-0000-0000-000000000099`,
      { data: { title: "Missing" } },
    )
    expect(missAct.status()).toBe(404)
    const delMissAct = await page.request.delete(
      `/api/v1/trips/${trip.trip_id}/activities/00000000-0000-0000-0000-000000000099`,
    )
    expect(delMissAct.status()).toBe(404)
  })

  test("[E2E-UC2.17-05] Block non-member comment access (403) and nonexistent activity (404)", async ({
    page,
    browser,
    baseURL,
  }) => {
    await authenticateFreshUser(page, "uc217.rbac")
    const trip = await createTripViaApi(page.request, {
      title: "Private Comments",
      initial_activities: [
        { title: "Private Stop", category: "cafe", day_index: 0, start_time: "10:00" },
      ],
    })
    const actId = trip.activities[0].activity_id

    const notFound = await page.request.post(
      `/api/v1/trips/${trip.trip_id}/activities/00000000-0000-0000-0000-000000000000/comments`,
      { data: { content: "Missing stop" } },
    )
    expect(notFound.status()).toBe(404)

    const { ctx, page: otherPage } = await createSeparateUserContext(browser, baseURL, "uc217.other")
    const forbidden = await otherPage.request.get(
      `/api/v1/trips/${trip.trip_id}/activities/${actId}/comments`,
    )
    expect(forbidden.status()).toBe(403)
    await ctx.close()
  })
})

test.describe("UC 2.18 - Export Trip", () => {
  test("[E2E-UC2.18-01] Export populated trip as valid schema-v1 JSON via Export modal", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc219.json")
    const trip = await createTripViaApi(page.request, {
      title: "Exportable Dalat Trip",
      initial_activities: [
        { title: "Morning Coffee", category: "cafe", day_index: 0, start_time: "08:30", estimated_cost: 65000 },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByRole("button", { name: /Export \/ Import/i }).click()

    const downloadPromise = page.waitForEvent("download")
    await page.getByRole("button", { name: /Export JSON/i }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe("trip-fellow-dalat.json")

    const exportedRes = await page.request.get(`/api/v1/trips/${trip.trip_id}/export`)
    expect(exportedRes.status()).toBe(200)
    const exported = await exportedRes.json()
    expect(exported.version).toBe(1)
    expect(exported.trip.title).toBe("Exportable Dalat Trip")
    expect(exported.activities).toHaveLength(1)
    expect(exported.activities[0].title).toBe("Morning Coffee")
  })

  test("[E2E-UC2.18-02] Trigger Export PDF / Print view from Export modal", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc219.pdf")
    const trip = await createTripViaApi(page.request, {
      title: "Printable Trip",
      initial_activities: [
        { title: "City Museum", category: "Culture", day_index: 0, start_time: "09:00" },
      ],
    })

    await page.addInitScript(() => {
      ;(window as unknown as { __printCalled?: boolean }).__printCalled = false
      window.print = () => {
        ;(window as unknown as { __printCalled?: boolean }).__printCalled = true
      }
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByRole("button", { name: /Export \/ Import/i }).click()
    await page.getByRole("button", { name: /Export PDF \/ Print/i }).click()

    const printCalled = await page.evaluate(
      () => (window as unknown as { __printCalled?: boolean }).__printCalled,
    )
    expect(printCalled).toBe(true)
  })

  test("[E2E-UC2.18-03] Show empty-itinerary warning banner when exporting 0-activity trip", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc219.empty")
    const trip = await createTripViaApi(page.request, { title: "Empty Export Trip" })

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByRole("button", { name: /Export \/ Import/i }).click()
    await expect(page.getByText(/This trip currently has 0 scheduled activities/i)).toBeVisible()

    const downloadPromise = page.waitForEvent("download")
    await page.getByRole("button", { name: /Export JSON/i }).click()
    await downloadPromise
    await expect(page.getByText(/0 scheduled activities/i).first()).toBeVisible()
  })

  test("[E2E-UC2.18-04] Preserve Vietnamese UTF-8 diacritics, costs, and metadata in exported JSON", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc219.utf8")
    const trip = await createTripViaApi(page.request, {
      title: "Hành trình Huế Mộng Mơ",
      destination: "Huế",
      total_budget: 4500000,
      initial_activities: [
        {
          title: "Đại Nội Kinh Thành Huế",
          description: "Tham quan buổi sáng tránh nắng",
          category: "địa điểm tham quan",
          day_index: 0,
          start_time: "08:00",
          end_time: "11:00",
          estimated_cost: 200000,
        },
      ],
    })

    const res = await page.request.get(`/api/v1/trips/${trip.trip_id}/export`)
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.trip.title).toBe("Hành trình Huế Mộng Mơ")
    expect(body.trip.destination).toBe("Huế")
    expect(body.activities[0].title).toBe("Đại Nội Kinh Thành Huế")
    expect(Number(body.activities[0].estimated_cost)).toBe(200000)
  })

  test("[E2E-UC2.18-05] Reject unauthorized non-member export (403) and export custom destination cleanly", async ({
    page,
    browser,
    baseURL,
  }) => {
    await authenticateFreshUser(page, "uc219.rbac")
    const trip = await createTripViaApi(page.request, {
      title: "Sapa Trek",
      destination: "Sa Pa",
    })

    // Custom destination still exports cleanly
    const ownExport = await page.request.get(`/api/v1/trips/${trip.trip_id}/export`)
    expect(ownExport.status()).toBe(200)

    const { ctx, page: otherPage } = await createSeparateUserContext(browser, baseURL, "uc219.other")
    const forbidden = await otherPage.request.get(`/api/v1/trips/${trip.trip_id}/export`)
    expect(forbidden.status()).toBe(403)
    await ctx.close()
  })
})

test.describe("UC 2.19 - Import Trip from JSON File", () => {
  test("[E2E-UC2.19-01] Upload valid Trip Fellow JSON, inspect preview, and confirm import", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc220.ok")
    const trip = await createTripViaApi(page.request, { title: "Import Target Trip" })

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByRole("button", { name: /Export \/ Import/i }).click()

    const payload = JSON.stringify({
      version: 1,
      activities: [
        { day_index: 0, start_time: "09:00", end_time: "10:30", title: "Imported Brunch", category: "quán ăn", estimated_cost: 120000 },
        { day_index: 1, start_time: "14:00", title: "Imported Sunset Hill", category: "Outdoors", estimated_cost: 0 },
      ],
    })

    await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
      name: "dalat-plan.json",
      mimeType: "application/json",
      buffer: Buffer.from(payload, "utf-8"),
    })

    await expect(page.getByText(/Import preview: dalat-plan\.json/i)).toBeVisible()
    await expect(page.getByText(/Imported Brunch/i)).toBeVisible()
    await page.getByRole("button", { name: /Confirm Import/i }).click()

    await expect(page.getByRole("heading", { name: "Imported Brunch" }).first()).toBeVisible()
    await expect(page.getByText(/2 activities/i)).toBeVisible()
  })

  test("[E2E-UC2.19-02] Support Append mode vs Replace mode when importing into populated trip", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc220.modes")
    const trip = await createTripViaApi(page.request, {
      title: "Import Modes Trip",
      initial_activities: [
        { title: "Existing Stop", category: "cafe", day_index: 0, start_time: "08:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByRole("button", { name: /Export \/ Import/i }).click()

    // First import in Append mode (default) -> 2 activities
    await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
      name: "append.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          activities: [{ day_index: 0, start_time: "11:00", title: "Appended Lunch", category: "quán ăn" }],
        }),
      ),
    })
    await expect(page.getByText(/Append to existing itinerary/i)).toBeVisible()
    await page.getByRole("button", { name: /Confirm Import/i }).click()
    await expect(page.getByRole("heading", { name: "Existing Stop" }).first()).toBeVisible()
    await expect(page.getByRole("heading", { name: "Appended Lunch" }).first()).toBeVisible()

    // Second import in Replace mode -> only 1 activity
    await page.getByRole("button", { name: /Export \/ Import/i }).click()
    await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
      name: "replace.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          activities: [{ day_index: 0, start_time: "15:00", title: "Replaced Only Stop", category: "cafe" }],
        }),
      ),
    })
    await page.getByLabel(/Replace existing itinerary/i).click()
    await page.getByRole("button", { name: /Confirm Import/i }).click()
    await expect(page.getByRole("heading", { name: "Replaced Only Stop" }).first()).toBeVisible()
    await expect(page.getByRole("heading", { name: "Existing Stop" })).toBeHidden()
  })

  test("[E2E-UC2.19-03] Reject malformed JSON syntax upload without mutating DB", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc220.corrupt")
    const trip = await createTripViaApi(page.request, {
      title: "Corrupt Guard Trip",
      initial_activities: [
        { title: "Safe Activity", category: "cafe", day_index: 0, start_time: "08:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByRole("button", { name: /Export \/ Import/i }).click()
    await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
      name: "broken.json",
      mimeType: "application/json",
      buffer: Buffer.from("{not valid json!!!", "utf-8"),
    })

    // Preview should not appear and toast reports error
    await expect(page.getByText(/Import preview:/i)).toBeHidden()
    await page.getByRole("button", { name: /Close dialog/i }).click()
    await expect(page.getByRole("heading", { name: "Safe Activity" }).first()).toBeVisible()
  })

  test("[E2E-UC2.19-04] Reject JSON missing activities array or containing out-of-bounds day_index", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc220.schema")
    const trip = await createTripViaApi(page.request, { title: "Schema Check Trip" })

    await page.goto(`/trip/${trip.trip_code}`)
    await page.getByRole("button", { name: /Export \/ Import/i }).click()
    await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
      name: "missing-acts.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ version: 1, trip: { title: "No acts" } })),
    })
    await expect(page.getByText(/Import preview:/i)).toBeHidden()

    // Out-of-bounds day_index=10 on 3-day trip
    await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
      name: "oob.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          activities: [{ day_index: 10, start_time: "09:00", title: "Too Far Day" }],
        }),
      ),
    })
    await expect(page.getByText(/Import preview:/i)).toBeHidden()
  })

  test("[E2E-UC2.19-05] Enforce unsupported schema version (422) and non-member RBAC (403) via API", async ({
    page,
    browser,
    baseURL,
  }) => {
    await authenticateFreshUser(page, "uc220.rbac")
    const trip = await createTripViaApi(page.request, { title: "Import RBAC Trip" })

    const badVersion = await page.request.post(`/api/v1/trips/${trip.trip_id}/import`, {
      data: {
        version: 99,
        replace_existing: false,
        activities: [{ day_index: 0, start_time: "09:00", title: "Future Format" }],
      },
    })
    expect(badVersion.status()).toBe(422)

    const { ctx, page: otherPage } = await createSeparateUserContext(browser, baseURL, "uc220.other")
    const forbidden = await otherPage.request.post(`/api/v1/trips/${trip.trip_id}/import`, {
      data: {
        version: 1,
        replace_existing: false,
        activities: [{ day_index: 0, start_time: "09:00", title: "Intruder Import" }],
      },
    })
    expect(forbidden.status()).toBe(403)
    await ctx.close()
  })

  test("[E2E-UC2.19-06] Create new trip workspace directly from JSON via Create Trip Import flow", async ({
    page,
  }) => {
    await authenticateFreshUser(page, "uc219.importnew")
    await page.goto("/trip")
    await page.getByRole("button", { name: /^Create Trip$/i }).click()
    await page.getByTestId("choice-import-trip").click()

    // Reject malformed JSON before accepting valid file
    await page.getByTestId("import-trip-file-input").setInputFiles({
      name: "bad.json",
      mimeType: "application/json",
      buffer: Buffer.from("{broken"),
    })
    await expect(page.getByRole("alert")).toBeVisible()

    // Upload valid exported JSON schedule
    await page.getByTestId("import-trip-file-input").setInputFiles({
      name: "imported-dalat.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          trip: {
            title: "JSON Import Source",
            destination: "Đà Lạt",
            start_date: "2027-04-10",
            end_date: "2027-04-11",
            total_budget: 2500000,
            base_currency: "VND",
          },
          activities: [
            { day_index: 0, start_time: "08:30", end_time: "10:00", title: "Imported Coffee", category: "cafe", estimated_cost: 60000 },
            { day_index: 1, start_time: "11:30", end_time: "13:00", title: "Imported Lunch", category: "dining", estimated_cost: 150000 },
          ],
        }),
      ),
    })

    await expect(page.getByText(/Loaded: imported-dalat\.json/i)).toBeVisible()
    await page.getByLabel(/Trip name/i).fill("Imported Workspace Trip")
    await page.getByRole("button", { name: /Create Trip \(2 Stops\)/i }).click()

    await expect(page).toHaveURL(/\/trip\/\d{8}/)
    await expect(page.getByRole("heading", { name: "Imported Workspace Trip" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Imported Coffee" }).first()).toBeVisible()
    await expect(page.getByRole("heading", { name: "Imported Lunch" }).first()).toBeVisible()
  })
})
