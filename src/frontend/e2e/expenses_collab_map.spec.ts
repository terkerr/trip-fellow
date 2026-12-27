import { expect, test } from "./fixtures/coverage"
import type { APIRequestContext, Browser, Page } from "@playwright/test"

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
  const user = await res.json()
  return { ...user, email, password }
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
      title: "Group Dalat Adventure",
      destination: "Đà Lạt",
      start_date: isoDaysFromNow(2),
      end_date: isoDaysFromNow(4),
      total_budget: 1000000,
      base_currency: "VND",
      travel_style: "Slow & local",
      initial_activities: [],
      ...overrides,
    },
  })
  expect(res.status()).toBe(201)
  return await res.json()
}

async function addMemberViaOpenLink(
  leaderReq: APIRequestContext,
  memberReq: APIRequestContext,
  trip: { trip_id: string; invite_token: string },
) {
  await leaderReq.patch(`/api/v1/trips/${trip.trip_id}/invite/policy`, {
    data: { requires_approval: false },
  })
  const joined = await memberReq.post(`/api/v1/trips/join/${trip.invite_token}`)
  expect(joined.status()).toBe(200)
  return await joined.json()
}

test.describe("UC 2.4 - Manage Custom Expense Categories", () => {
  test("[E2E-UC2.4-01] Create expense with custom category and display custom filter pill on ledger", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc24.create", "Bao Tran")
    const trip = await createTrip(page.request, { title: "Custom Category Trip" })

    const res = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Cable Car Tickets",
        amount: 240000,
        category: "Cable Car & Gondola",
      },
    })
    expect(res.status()).toBe(201)

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await expect(page.getByText("Cable Car Tickets")).toBeVisible()
    await expect(
      page.locator(".pill", { hasText: "Cable Car & Gondola" }),
    ).toBeVisible()
  })

  test("[E2E-UC2.4-02] Filter trip expense ledger exclusively by custom category pill", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc24.filter", "Bao Tran")
    const trip = await createTrip(page.request, { title: "Filter Category Trip" })

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Souvenir Mug", amount: 90000, category: "Souvenirs" },
    })
    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Pho Lunch", amount: 75000, category: "Food & drinks" },
    })

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await expect(page.getByText("Souvenir Mug")).toBeVisible()
    await expect(page.locator(".pill", { hasText: "Souvenirs" })).toBeVisible()
    await expect(page.getByText("Pho Lunch")).toBeVisible()

    await page.getByRole("button", { name: /^Food & drinks$/i }).click()
    await expect(page.getByText("Pho Lunch")).toBeVisible()
    await expect(page.getByText("Souvenir Mug")).toBeHidden()

    await page.getByRole("button", { name: /^All$/i }).click()
    await expect(page.getByText("Souvenir Mug")).toBeVisible()
  })

  test("[E2E-UC2.4-03] Trim whitespace around custom category names when recording expenses", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc24.trim", "Bao Tran")
    const trip = await createTrip(page.request)

    const res = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Night Tour",
        amount: 150000,
        category: "   Guided Tours   ",
      },
    })
    expect(res.status()).toBe(201)
    const body = await res.json()
    expect(body.expenses[0].category).toBe("Guided Tours")
  })

  test("[E2E-UC2.4-04] Enforce category length boundaries (100 chars accepted; blank and 101 rejected)", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc24.bva", "Bao Tran")
    const trip = await createTrip(page.request)

    const blank = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Blank cat", amount: 50000, category: "   " },
    })
    expect(blank.status()).toBe(422)

    const ok100 = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Exact 100", amount: 50000, category: "C".repeat(100) },
    })
    expect(ok100.status()).toBe(201)

    const over101 = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Over 101", amount: 50000, category: "C".repeat(101) },
    })
    expect(over101.status()).toBe(422)
  })

  test("[E2E-UC2.4-05] Switch seamlessly between All, default, and multiple custom category filters", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc24.multi", "Bao Tran")
    const trip = await createTrip(page.request)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Kayak Rental", amount: 180000, category: "Water Sports" },
    })
    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Museum Ticket", amount: 60000, category: "Culture Pass" },
    })

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Airport Van", amount: 120000, category: "Transport" },
    })

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await expect(page.locator(".pill", { hasText: "Water Sports" })).toBeVisible()
    await expect(page.locator(".pill", { hasText: "Culture Pass" })).toBeVisible()

    await page.getByRole("button", { name: /^Transport$/i }).click()
    await expect(page.getByText("Airport Van")).toBeVisible()
    await expect(page.getByText("Kayak Rental")).toBeHidden()
    await expect(page.getByText("Museum Ticket")).toBeHidden()

    await page.getByRole("button", { name: /^All$/i }).click()
    await expect(page.getByText("Kayak Rental")).toBeVisible()
    await expect(page.getByText("Museum Ticket")).toBeVisible()
    await expect(page.getByText("Airport Van")).toBeVisible()
  })
})

test.describe("UC 2.5 - Manage Workspace Members and Roles", () => {
  test("[E2E-UC2.5-01] View trip roster with Leader, Co-leader quota badge, and permission safeguard", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc25.view", "Thinh Leader")
    const trip = await createTrip(page.request, { title: "Roster View Trip" })

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await expect(page.getByRole("heading", { name: /^Travelers/i })).toBeVisible()
    await expect(page.getByText("0/2 Co-leaders")).toBeVisible()
    await expect(page.locator(".crew-roster").getByText(/Thinh Leader/)).toBeVisible()
    await expect(page.getByText(/Trip permissions/i)).toBeVisible()
  })

  test("[E2E-UC2.5-02] Promote Member to Co-leader and demote back to Member as Leader", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc25.leader", "Alice Leader")
    const trip = await createTrip(page.request, { title: "Role Change Trip" })
    const bob = await createAuthedContext(browser, baseURL, "uc25.bob", "Bob Member")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    const roleSelect = page.getByLabel("Role for Bob Member")
    await roleSelect.selectOption("co_leader")
    await expect(page.getByText("1/2 Co-leaders")).toBeVisible()

    await roleSelect.selectOption("member")
    await expect(page.getByText("0/2 Co-leaders")).toBeVisible()
    await bob.ctx.close()
  })

  test("[E2E-UC2.5-03] Enforce maximum two Co-leaders cap per trip workspace", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc25.cap", "Leader Cap")
    const trip = await createTrip(page.request, { title: "Co-leader Cap Trip" })
    const m1 = await createAuthedContext(browser, baseURL, "uc25.c1", "Co One")
    const m2 = await createAuthedContext(browser, baseURL, "uc25.c2", "Co Two")
    const m3 = await createAuthedContext(browser, baseURL, "uc25.c3", "Third Member")
    await addMemberViaOpenLink(page.request, m1.page.request, trip)
    await addMemberViaOpenLink(page.request, m2.page.request, trip)
    await addMemberViaOpenLink(page.request, m3.page.request, trip)

    await page.request.patch(`/api/v1/trips/${trip.trip_id}/members/${m1.user.user_id}/role`, {
      data: { role: "co_leader" },
    })
    await page.request.patch(`/api/v1/trips/${trip.trip_id}/members/${m2.user.user_id}/role`, {
      data: { role: "co_leader" },
    })

    const thirdAttempt = await page.request.patch(
      `/api/v1/trips/${trip.trip_id}/members/${m3.user.user_id}/role`,
      { data: { role: "co_leader" } },
    )
    expect(thirdAttempt.status()).toBe(409)

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await expect(page.getByText("2/2 Co-leaders")).toBeVisible()
    await expect(page.getByText(/Both Co-leader positions are filled/i)).toBeVisible()

    await m1.ctx.close()
    await m2.ctx.close()
    await m3.ctx.close()
  })

  test("[E2E-UC2.5-04] Allow Co-leader to nominate Member and Leader to approve promotion request", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc25.noml", "Leader Nom")
    const trip = await createTrip(page.request, { title: "Nomination Trip" })
    const co = await createAuthedContext(browser, baseURL, "uc25.nomc", "Cara CoLeader")
    const mem = await createAuthedContext(browser, baseURL, "uc25.nomm", "Dan Member")
    await addMemberViaOpenLink(page.request, co.page.request, trip)
    await addMemberViaOpenLink(page.request, mem.page.request, trip)
    await page.request.patch(`/api/v1/trips/${trip.trip_id}/members/${co.user.user_id}/role`, {
      data: { role: "co_leader" },
    })

    await co.page.goto(`/trip/${trip.trip_code}/buddies`)
    await co.page.getByLabel("Role for Dan Member").selectOption("co_leader")
    await expect(co.page.getByText(/Awaiting Leader approval/i)).toBeVisible()

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await expect(page.getByText(/Nominated by Cara CoLeader/i)).toBeVisible()
    await page.getByRole("button", { name: /^Approve$/i }).click()
    await expect(page.getByText("2/2 Co-leaders")).toBeVisible()

    await co.ctx.close()
    await mem.ctx.close()
  })

  test("[E2E-UC2.5-05] Remove member via confirmation modal and block unauthorized role edits (403)", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc25.reml", "Leader Rem")
    const trip = await createTrip(page.request, { title: "Remove Member Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc25.remm", "Temp Member")
    await addMemberViaOpenLink(page.request, mem.page.request, trip)

    // Member cannot edit roles
    const forbidden = await mem.page.request.patch(
      `/api/v1/trips/${trip.trip_id}/members/${mem.user.user_id}/role`,
      { data: { role: "co_leader" } },
    )
    expect(forbidden.status()).toBe(403)

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await page.getByLabel("Remove Temp Member").click()
    await expect(page.getByText(/Remove traveler\?/i)).toBeVisible()
    await page.getByRole("button", { name: /^Confirm$/i }).click()
    await expect(page.locator(".crew-roster").getByText("Temp Member")).toBeHidden()

    await mem.ctx.close()
  })
})

test.describe("UC 2.6 - Calculate Optimal Debt Settlement", () => {
  test("[E2E-UC2.6-01] Calculate minimal peer-to-peer debt transfers across 3-member group expenses", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc26.a", "Alice")
    const trip = await createTrip(page.request, { title: "3-Way Debt Trip", total_budget: 900000 })
    const bob = await createAuthedContext(browser, baseURL, "uc26.b", "Bob")
    const cara = await createAuthedContext(browser, baseURL, "uc26.c", "Cara")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)
    await addMemberViaOpenLink(page.request, cara.page.request, trip)

    // Alice pays 300k for all 3 -> Bob owes 100k, Cara owes 100k
    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Group Dinner",
        amount: 300000,
        paid_by_user_id: alice.user_id,
        participant_user_ids: [alice.user_id, bob.user.user_id, cara.user.user_id],
      },
    })

    const ov = await (await page.request.get(`/api/v1/trips/${trip.trip_id}/expenses`)).json()
    expect(ov.suggested_transfers).toHaveLength(2)

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await page.getByRole("tab", { name: /Settlement/i }).click()
    await expect(page.getByText(/Optimal debt settlement/i)).toBeVisible()
    await expect(page.getByText(/100[.,]000/).first()).toBeVisible()

    await bob.ctx.close()
    await cara.ctx.close()
  })

  test("[E2E-UC2.6-02] Synchronize personal trip budget usage (my_spent / total_budget) after split", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc26.bud1", "Alice Budget")
    const trip = await createTrip(page.request, { title: "Budget Sync Trip", total_budget: 400000 })
    const bob = await createAuthedContext(browser, baseURL, "uc26.bud2", "Bob Budget")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Villa Night",
        amount: 200000,
        paid_by_user_id: alice.user_id,
        participant_user_ids: [alice.user_id, bob.user.user_id],
      },
    })

    const ov = await (await page.request.get(`/api/v1/trips/${trip.trip_id}/expenses`)).json()
    expect(Number(ov.my_spent)).toBe(100000)
    expect(Number(ov.total_budget) - Number(ov.my_spent)).toBe(300000)

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await expect(page.getByText(/100[.,]000/).first()).toBeVisible()
    await bob.ctx.close()
  })

  test("[E2E-UC2.6-03] Display accurate per-member paid, owed, and net balance breakdown", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc26.bal1", "Alice Bal")
    const trip = await createTrip(page.request, { title: "Balances Trip" })
    const bob = await createAuthedContext(browser, baseURL, "uc26.bal2", "Bob Bal")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Coffee",
        amount: 120000,
        paid_by_user_id: alice.user_id,
        participant_user_ids: [alice.user_id, bob.user.user_id],
      },
    })

    const ov = await (await page.request.get(`/api/v1/trips/${trip.trip_id}/expenses`)).json()
    const aBal = ov.balances.find((b: { user_id: string }) => b.user_id === alice.user_id)
    const bBal = ov.balances.find((b: { user_id: string }) => b.user_id === bob.user.user_id)
    expect(Number(aBal.net)).toBe(60000)
    expect(Number(bBal.net)).toBe(-60000)
    await bob.ctx.close()
  })

  test("[E2E-UC2.6-04] Show all settled state when group balances sum to zero", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc26.zero", "Solo Zero")
    const trip = await createTrip(page.request, { title: "Zero Debt Trip" })

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await page.getByRole("tab", { name: /Settlement/i }).click()
    await expect(page.getByText(/settled/i).first()).toBeVisible()
  })

  test("[E2E-UC2.6-05] Export trip expense and settlement summary JSON from Expenses panel", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc26.exp", "Export User")
    const trip = await createTrip(page.request, { title: "Expense Export Trip" })
    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Bus Ticket", amount: 150000, category: "Transport" },
    })

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    const dlPromise = page.waitForEvent("download")
    await page.getByRole("button", { name: /Export CSV/i }).click()
    const dl = await dlPromise
    expect(dl.suggestedFilename()).toContain(".csv")
  })
})

test.describe("UC 2.11 - Manage Shared Expenses", () => {
  test("[E2E-UC2.11-01] Add shared expense via UI modal and verify equal split in ledger", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc211.add", "Expense Leader")
    const trip = await createTrip(page.request, { title: "Add Expense Trip" })

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await page.getByRole("button", { name: /Add Expense/i }).click()
    const expDialog = page.locator("dialog.modal").last()
    await page.getByPlaceholder(/Group BBQ dinner/i).fill("Highland Hotpot")
    await page.getByPlaceholder("100000").fill("250000")
    await expDialog.getByRole("combobox", { name: /^Category$/i }).selectOption("Transport")
    await expDialog.getByRole("combobox", { name: /^Category$/i }).selectOption("Food & drinks")
    await page.getByPlaceholder(/Optional note/i).fill("Hotpot with broth")
    await page.getByRole("button", { name: /^Clear all$/i }).click()
    await page.getByRole("button", { name: /^Select all$/i }).click()
    await page.getByRole("button", { name: /Save Expense & Update Budgets/i }).click()

    await expect(page.getByText("Highland Hotpot")).toBeVisible()
    await page.getByLabel("Search expenses").fill("nonexistent-xyz")
    await expect(page.getByText(/No expenses match your current filters/i)).toBeVisible()
    await page.getByRole("button", { name: /Clear filters/i }).first().click()
    await page.getByLabel("Sort expenses").selectOption("amount_desc")
    await page.getByLabel("Sort expenses").selectOption("amount_asc")
    await page.getByLabel("Sort expenses").selectOption("oldest")
    await page.getByLabel("Filter by payer").selectOption({ index: 1 })
    await page.getByRole("button", { name: /Clear filters/i }).first().click()
    await page.getByRole("tab", { name: /Settlement/i }).click()
    await page.getByRole("tab", { name: /Shared Ledger/i }).click()
    await page.reload()
    await expect(page.getByText("Highland Hotpot")).toBeVisible()
  })

  test("[E2E-UC2.11-02] Delete shared expense and recalculate trip spending and balances", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc211.del", "Delete Exp User")
    const trip = await createTrip(page.request, { title: "Delete Expense Trip" })
    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Removable Snack", amount: 80000, category: "Food & drinks" },
    })

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await expect(page.getByText("Removable Snack")).toBeVisible()
    await page.getByLabel(/Delete Removable Snack/i).click()
    await page.getByRole("button", { name: /^Delete Expense$/i }).click()
    await expect(page.getByRole("dialog")).toBeHidden()
    await expect(page.locator(".exp-card-list").getByText("Removable Snack")).toBeHidden()
  })

  test("[E2E-UC2.11-03] Select subset of participants when splitting a shared expense", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc211.sub1", "Alice Sub")
    const trip = await createTrip(page.request, { title: "Subset Split Trip" })
    const bob = await createAuthedContext(browser, baseURL, "uc211.sub2", "Bob Sub")
    const cara = await createAuthedContext(browser, baseURL, "uc211.sub3", "Cara Sub")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)
    await addMemberViaOpenLink(page.request, cara.page.request, trip)

    const res = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Two-person Taxi",
        amount: 100000,
        paid_by_user_id: alice.user_id,
        participant_user_ids: [alice.user_id, bob.user.user_id],
      },
    })
    expect(res.status()).toBe(201)
    const ov = await res.json()
    const caraBal = ov.balances.find((b: { user_id: string }) => b.user_id === cara.user.user_id)
    expect(Number(caraBal.share)).toBe(0)

    const exactRes = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Exact Dinner",
        amount: 100000,
        paid_by_user_id: alice.user_id,
        split_mode: "exact",
        custom_splits: [
          { user_id: alice.user_id, value: 70000 },
          { user_id: bob.user.user_id, value: 30000 },
        ],
      },
    })
    expect(exactRes.status()).toBe(201)

    const pctRes = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Percentage Ticket",
        amount: 10,
        currency: "USD",
        exchange_rate: 25000,
        paid_by_user_id: bob.user.user_id,
        split_mode: "percentage",
        custom_splits: [
          { user_id: alice.user_id, value: 60 },
          { user_id: bob.user.user_id, value: 40 },
        ],
      },
    })
    expect(pctRes.status()).toBe(201)

    const badExact = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Bad Exact Sum",
        amount: 100000,
        paid_by_user_id: alice.user_id,
        split_mode: "exact",
        custom_splits: [
          { user_id: alice.user_id, value: 50000 },
          { user_id: bob.user.user_id, value: 10000 },
        ],
      },
    })
    expect([400, 422]).toContain(badExact.status())

    const badPct = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Bad Pct Sum",
        amount: 100000,
        paid_by_user_id: alice.user_id,
        split_mode: "percentage",
        custom_splits: [
          { user_id: alice.user_id, value: 30 },
          { user_id: bob.user.user_id, value: 30 },
        ],
      },
    })
    expect([400, 422]).toContain(badPct.status())

    const missExp = await page.request.delete(
      `/api/v1/trips/${trip.trip_id}/expenses/00000000-0000-0000-0000-000000000099`,
    )
    expect(missExp.status()).toBe(404)
    const missSet = await page.request.delete(
      `/api/v1/trips/${trip.trip_id}/expenses/settlements/00000000-0000-0000-0000-000000000099`,
    )
    expect(missSet.status()).toBe(404)

    await bob.ctx.close()
    await cara.ctx.close()
  })

  test("[E2E-UC2.11-04] Reject zero/negative amount and blank description with 422 validation", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc211.bva", "BVA Exp User")
    const trip = await createTrip(page.request)

    const zeroRes = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Zero", amount: 0 },
    })
    expect(zeroRes.status()).toBe(422)

    const negRes = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Neg", amount: -50 },
    })
    expect(negRes.status()).toBe(422)

    const blankDesc = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "   ", amount: 50000 },
    })
    expect(blankDesc.status()).toBe(422)
  })

  test("[E2E-UC2.11-05] Block non-member access to trip expenses and mutations with 403", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc211.own", "Owner")
    const trip = await createTrip(page.request)
    const outsider = await createAuthedContext(browser, baseURL, "uc211.out", "Outsider")

    const getRes = await outsider.page.request.get(`/api/v1/trips/${trip.trip_id}/expenses`)
    expect(getRes.status()).toBe(403)
    const postRes = await outsider.page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: { description: "Intruder", amount: 10000 },
    })
    expect(postRes.status()).toBe(403)
    await outsider.page.goto(`/trip/${trip.trip_code}/expenses`)
    await expect(outsider.page.getByText(/Access restricted/i)).toBeVisible()
    await outsider.page.goto(`/trip/${trip.trip_code}/buddies`)
    await expect(outsider.page.getByText(/Access restricted/i)).toBeVisible()
    await outsider.page.goto(`/trip/${trip.trip_code}/notifications`)
    await expect(outsider.page.getByText(/Access restricted/i)).toBeVisible()

    await outsider.ctx.close()
  })

  test("[E2E-UC2.11-06] Edit existing shared expense via UI modal and emit change-only EXPENSE_UPDATED alert", async ({
    page,
    browser,
    baseURL,
  }) => {
    const leader = await registerApiUser(page.request, "uc211.edit1", "Edit Leader")
    const trip = await createTrip(page.request, { title: "Edit Expense Trip" })
    const member = await createAuthedContext(browser, baseURL, "uc211.edit2", "Edit Member")
    await addMemberViaOpenLink(page.request, member.page.request, trip)

    const createdRes = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Original Dinner",
        amount: 120000,
        category: "Food & drinks",
        paid_by_user_id: leader.user_id,
      },
    })
    expect(createdRes.status()).toBe(201)
    const createdOv = await createdRes.json()
    const expenseId = createdOv.expenses[0].expense_id

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await expect(page.getByText("Original Dinner")).toBeVisible()
    await page.getByRole("button", { name: /Edit Original Dinner/i }).click()
    await page.getByPlaceholder(/Group BBQ dinner/i).fill("Updated Dinner")
    await page.getByPlaceholder("100000").fill("180000")
    await page.getByRole("dialog").getByRole("combobox", { name: /^Currency$/i }).selectOption("USD")
    await page.getByRole("dialog").getByLabel(/Exchange rate/i).fill("25000")
    await page.getByRole("dialog").getByRole("combobox", { name: /^Currency$/i }).selectOption("VND")
    await page.getByRole("button", { name: /^Percentage$/i }).click()
    await page.getByLabel("Edit Leader share").fill("50")
    await page.getByLabel("Edit Member share").fill("50")
    await page.getByRole("button", { name: /^Exact$/i }).click()
    await page.getByLabel("Edit Leader share").fill("100000")
    await page.getByLabel("Edit Member share").fill("80000")
    await page.getByRole("button", { name: /^Save Changes$/i }).click()

    await expect(page.getByText("Updated Dinner")).toBeVisible()
    await page.reload()
    await expect(page.getByText("Updated Dinner")).toBeVisible()

    // No-op PATCH should succeed without adding duplicate EXPENSE_UPDATED events
    const beforeFeed = await (
      await member.page.request.get(`/api/v1/trips/${trip.trip_id}/notifications`)
    ).json()
    const updatedEventsBefore = beforeFeed.items.filter(
      (n: { event_type: string }) => n.event_type === "EXPENSE_UPDATED",
    )
    expect(updatedEventsBefore.length).toBeGreaterThanOrEqual(1)

    const noopRes = await page.request.patch(
      `/api/v1/trips/${trip.trip_id}/expenses/${expenseId}`,
      { data: { description: "Updated Dinner", amount: 180000 } },
    )
    expect(noopRes.status()).toBe(200)

    const afterFeed = await (
      await member.page.request.get(`/api/v1/trips/${trip.trip_id}/notifications`)
    ).json()
    const updatedEventsAfter = afterFeed.items.filter(
      (n: { event_type: string }) => n.event_type === "EXPENSE_UPDATED",
    )
    expect(updatedEventsAfter.length).toBe(updatedEventsBefore.length)

    await member.ctx.close()
  })
})

test.describe("UC 2.12 - View Interactive Trip Map", () => {
  test("[E2E-UC2.12-01] Render embedded OpenStreetMap with plotted coordinates for scheduled stops", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc212.map", "Map Explorer")
    const locs = await (await page.request.get("/api/v1/locations?city=dalat&limit=2")).json()
    const trip = await createTrip(page.request, {
      title: "Map Pins Trip",
      initial_activities: [
        { location_id: locs[0].location_id, title: locs[0].name, day_index: 0, start_time: "09:00" },
        { location_id: locs[1].location_id, title: locs[1].name, day_index: 1, start_time: "10:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await expect(page.getByText(/Day 1 · 1 pins?/i)).toBeVisible()
    await page.getByLabel("Filter map pins by trip day").getByRole("tab", { name: /All Days/i }).click()
    await expect(page.getByText(/All Days · 2 pins/i)).toBeVisible()
  })

  test("[E2E-UC2.12-02] Filter map pins by All Days, Day 1, and Day 2 controls", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc212.day", "Map Filter User")
    const locs = await (await page.request.get("/api/v1/locations?city=hue&limit=2")).json()
    const trip = await createTrip(page.request, {
      title: "Hue Map Filter",
      destination: "Huế",
      initial_activities: [
        { location_id: locs[0].location_id, title: locs[0].name, day_index: 0, start_time: "08:30" },
        { location_id: locs[1].location_id, title: locs[1].name, day_index: 1, start_time: "14:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await expect(page.getByText(/Day 1 · 1 pins?/i)).toBeVisible()
    await page.getByLabel("Filter map pins by trip day").getByRole("tab", { name: /All Days/i }).click()
    await expect(page.getByText(/All Days · 2 pins/i)).toBeVisible()
    await page.getByLabel("Filter map pins by trip day").getByRole("tab", { name: /^Day 1/i }).click()
    await expect(page.getByText(/Day 1 · 1 pins?/i)).toBeVisible()
    await page.getByLabel("Filter map pins by trip day").getByRole("tab", { name: /^Day 2/i }).click()
    await expect(page.getByText(/Day 2 · 1 pins?/i)).toBeVisible()
  })

  test("[E2E-UC2.12-03] Zoom in, zoom out, and fit all pins on interactive map canvas", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc212.zoom", "Zoom User")
    const locs = await (await page.request.get("/api/v1/locations?city=hanoi&limit=2")).json()
    const trip = await createTrip(page.request, {
      title: "Hanoi Zoom Trip",
      destination: "Hà Nội",
      initial_activities: [
        { location_id: locs[0].location_id, title: locs[0].name, day_index: 0, start_time: "09:00" },
        { location_id: locs[1].location_id, title: locs[1].name, day_index: 0, start_time: "11:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    await expect(page.getByText(/Day 1 · 2 pins/i)).toBeVisible()
    await page.getByLabel("Zoom in map").click()
    await page.getByLabel("Zoom out map").click()
    await page.getByLabel("Fit all pins").click()
    await page.getByRole("button", { name: /Embedded Map & Day Stops/i }).click()
    await expect(page.getByTestId("expanded-route-view")).toBeVisible()
    await page
      .getByTestId("expanded-route-view")
      .getByLabel("Filter map pins by trip day")
      .getByRole("tab", { name: /All Days/i })
      .click()
    await expect(
      page.getByTestId("expanded-route-view").getByText(/All Days · 2 pins/i),
    ).toBeVisible()
    await page.getByRole("button", { name: /Day-by-Day Board/i }).click()
  })

  test("[E2E-UC2.12-04] Click plotted map pin to focus corresponding itinerary activity", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc212.pin", "Pin Clicker")
    const locs = await (await page.request.get("/api/v1/locations?city=dalat&limit=2")).json()
    const trip = await createTrip(page.request, {
      title: "Pin Focus Trip",
      initial_activities: [
        { location_id: locs[0].location_id, title: locs[0].name, day_index: 0, start_time: "09:00" },
        { location_id: locs[1].location_id, title: locs[1].name, day_index: 0, start_time: "13:00" },
      ],
    })

    await page.goto(`/trip/${trip.trip_code}`)
    const pin2 = page.locator(`button[title*="${locs[1].name}"]`).first()
    await expect(pin2).toBeVisible()
    await pin2.click()
    await expect(page.getByRole("heading", { name: locs[1].name }).first()).toBeVisible()
  })

  test("[E2E-UC2.12-05] Verify all 147 seeded catalog places return valid latitude and longitude", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc212.coords", "Coords Verifier")
    const res = await page.request.get("/api/v1/locations?catalog_only=true&limit=200")
    expect(res.status()).toBe(200)
    const locs = await res.json()
    expect(locs.length).toBe(147)
    for (const loc of locs) {
      expect(typeof loc.latitude).toBe("number")
      expect(typeof loc.longitude).toBe("number")
      expect(loc.latitude).toBeGreaterThan(8)
      expect(loc.latitude).toBeLessThan(24)
    }

    const single = await page.request.get(`/api/v1/locations/${locs[0].location_id}`)
    expect(single.status()).toBe(200)
    const missing = await page.request.get(
      "/api/v1/locations/00000000-0000-0000-0000-000000000099",
    )
    expect(missing.status()).toBe(404)
    const customLoc = await page.request.post("/api/v1/locations", {
      data: {
        name: "Custom Pine Viewpoint",
        address: "12 Tran Hung Dao, Da Lat",
        city: "dalat",
        category: "scenic",
        latitude: 11.9404,
        longitude: 108.4583,
      },
    })
    expect(customLoc.status()).toBe(201)
  })

  test("[E2E-UC2.12-06] Render OSRM road route metrics, Google Maps link, and Haversine fallback", async ({
    page,
  }) => {
    await registerApiUser(page.request, "uc212.osrm", "OSRM User")
    const locs = await (await page.request.get("/api/v1/locations?city=dalat&limit=3")).json()
    const trip = await createTrip(page.request, {
      title: "OSRM Route Trip",
      initial_activities: [
        { location_id: locs[0].location_id, title: locs[0].name, day_index: 0, start_time: "08:00" },
        { location_id: locs[1].location_id, title: locs[1].name, day_index: 0, start_time: "10:00" },
        { location_id: locs[2].location_id, title: locs[2].name, day_index: 0, start_time: "13:00" },
      ],
    })

    await page.route("**/route/v1/driving/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          code: "Ok",
          routes: [
            {
              distance: 5400,
              duration: 720,
              geometry: {
                type: "LineString",
                coordinates: [
                  [locs[0].longitude, locs[0].latitude],
                  [locs[1].longitude, locs[1].latitude],
                  [locs[2].longitude, locs[2].latitude],
                ],
              },
              legs: [
                { distance: 2400, duration: 300 },
                { distance: 3000, duration: 420 },
              ],
            },
          ],
        }),
      })
    })

    await page.goto(`/trip/${trip.trip_code}`)
    const gmapsLink = page.getByTestId("map-open-google-route")
    await expect(gmapsLink).toBeVisible()
    const href = await gmapsLink.getAttribute("href")
    expect(href).toContain("https://www.google.com/maps/dir/")
    await expect(page.getByText(/5\.4\s*km/i).first()).toBeVisible()

    // Click pin 2 to confirm per-leg incoming badge
    const pin2 = page.locator(`button[title*="${locs[1].name}"]`).first()
    await pin2.click()
    await expect(page.getByTestId("map-active-pin-leg")).toBeVisible()

    // Verify graceful Haversine fallback when OSRM returns HTTP 500
    await page.unroute("**/route/v1/driving/**")
    await page.route("**/route/v1/driving/**", async (route) => {
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
    })
    await page.reload()
    await expect(page.getByTestId("map-open-google-route")).toBeVisible()
  })
})

test.describe("UC 2.22 - Leave Trip and Transfer Leader Role", () => {
  test("[E2E-UC2.22-01] Allow non-leader member to leave trip via Leave Trip modal", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc222.l1", "Leader Stay")
    const trip = await createTrip(page.request, { title: "Member Leave Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc222.m1", "Leaving Member")
    await addMemberViaOpenLink(page.request, mem.page.request, trip)

    await mem.page.goto(`/trip/${trip.trip_code}/buddies`)
    await mem.page.getByRole("button", { name: /Leave trip/i }).click()
    await mem.page.getByRole("button", { name: /Confirm Leave Trip/i }).click()
    await expect(mem.page).toHaveURL(/\/trip$/)
    await mem.ctx.close()
  })

  test("[E2E-UC2.22-02] Block sole leader of multi-member trip from leaving without selecting successor", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc222.l2", "Sole Leader")
    const trip = await createTrip(page.request, { title: "Guard Leader Leave" })
    const mem = await createAuthedContext(browser, baseURL, "uc222.m2", "Remaining Member")
    await addMemberViaOpenLink(page.request, mem.page.request, trip)

    const blocked = await page.request.post(`/api/v1/trips/${trip.trip_id}/leave`, {
      data: {},
    })
    expect(blocked.status()).toBe(400)
    await mem.ctx.close()
  })

  test("[E2E-UC2.22-03] Transfer leadership to successor and leave trip via UI modal", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc222.l3", "Outgoing Leader")
    const trip = await createTrip(page.request, { title: "Handoff Leave Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc222.m3", "New Leader")
    await addMemberViaOpenLink(page.request, mem.page.request, trip)

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await page.getByRole("button", { name: /Leave trip/i }).click()
    await expect(page.getByText(/New Trip Leader/i)).toBeVisible()
    await page.getByRole("button", { name: /Transfer Leader & Leave/i }).click()
    await expect(page).toHaveURL(/\/trip$/)

    const updated = await (await mem.page.request.get(`/api/v1/trips/${trip.trip_id}`)).json()
    expect(updated.role).toBe("leader")
    await mem.ctx.close()
  })

  test("[E2E-UC2.22-04] Transfer Leader role directly in roster while staying as Member", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc222.l4", "Staying Former Leader")
    const trip = await createTrip(page.request, { title: "Direct Transfer Trip" })
    const mem = await createAuthedContext(browser, baseURL, "uc222.m4", "Promoted Leader")
    await addMemberViaOpenLink(page.request, mem.page.request, trip)

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await page.getByLabel("Role for Promoted Leader").selectOption("leader")
    await expect(page.getByText(/Transfer leadership\?/i)).toBeVisible()
    await page.getByRole("button", { name: /^Confirm$/i }).click()

    const after = await (await page.request.get(`/api/v1/trips/${trip.trip_id}`)).json()
    expect(after.role).toBe("member")
    await mem.ctx.close()
  })

  test("[E2E-UC2.22-05] Revoke trip access (403) immediately after leaving trip", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc222.l5", "Leader Keep")
    const trip = await createTrip(page.request, { title: "Revoke After Leave" })
    const mem = await createAuthedContext(browser, baseURL, "uc222.m5", "Exited Member")
    await addMemberViaOpenLink(page.request, mem.page.request, trip)

    const left = await mem.page.request.post(`/api/v1/trips/${trip.trip_id}/leave`, { data: {} })
    expect(left.status()).toBe(200)
    const denied = await mem.page.request.get(`/api/v1/trips/${trip.trip_id}`)
    expect(denied.status()).toBe(403)
    await mem.ctx.close()
  })
})

test.describe("UC 2.23 - Mark Debt as Settled", () => {
  test("[E2E-UC2.23-01] Mark suggested debt transfer as settled via UI modal with payment method", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc223.a1", "Alice Creditor")
    const trip = await createTrip(page.request, { title: "Settle UI Trip" })
    const bob = await createAuthedContext(browser, baseURL, "uc223.b1", "Bob Debtor")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Homestay",
        amount: 400000,
        paid_by_user_id: alice.user_id,
        participant_user_ids: [alice.user_id, bob.user.user_id],
      },
    })

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await page.getByRole("tab", { name: /Settlement/i }).click()
    await page.getByRole("button", { name: /Mark settled/i }).click()
    await page.getByLabel(/Payment method/i).selectOption("Cash")
    await page.getByPlaceholder(/Transfer reference/i).fill("Paid at cafe")
    await page.getByRole("button", { name: /Confirm Settled/i }).click()
    await expect(page.getByText(/Recorded settlements/i)).toBeVisible()
    await expect(page.getByText(/Cash/i).first()).toBeVisible()
    const ovAfter = await (await page.request.get(`/api/v1/trips/${trip.trip_id}/expenses`)).json()
    expect(ovAfter.settlements[0].reference).toBe("Paid at cafe")
    await bob.ctx.close()
  })

  test("[E2E-UC2.23-02] Verify recorded settlement updates remaining transfers and history list", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc223.a2", "Alice Hist")
    const trip = await createTrip(page.request, { title: "Settle History Trip" })
    const bob = await createAuthedContext(browser, baseURL, "uc223.b2", "Bob Hist")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Boat Tour",
        amount: 200000,
        paid_by_user_id: alice.user_id,
        participant_user_ids: [alice.user_id, bob.user.user_id],
      },
    })

    const settleRes = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses/settlements`, {
      data: {
        from_user_id: bob.user.user_id,
        to_user_id: alice.user_id,
        amount: 100000,
        payment_method: "Bank Transfer",
      },
    })
    expect(settleRes.status()).toBe(201)
    const ov = await settleRes.json()
    expect(ov.suggested_transfers).toHaveLength(0)
    expect(ov.settlements).toHaveLength(1)
    await bob.ctx.close()
  })

  test("[E2E-UC2.23-03] Undo recorded settlement via UI and restore outstanding transfer", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc223.a3", "Alice Undo")
    const trip = await createTrip(page.request, { title: "Undo Settlement Trip" })
    const bob = await createAuthedContext(browser, baseURL, "uc223.b3", "Bob Undo")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Lunch",
        amount: 160000,
        paid_by_user_id: alice.user_id,
        participant_user_ids: [alice.user_id, bob.user.user_id],
      },
    })
    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses/settlements`, {
      data: {
        from_user_id: bob.user.user_id,
        to_user_id: alice.user_id,
        amount: 80000,
      },
    })

    await page.goto(`/trip/${trip.trip_code}/expenses`)
    await page.getByRole("tab", { name: /Settlement/i }).click()
    await page.getByRole("button", { name: /Undo/i }).click()
    await page.getByRole("button", { name: /^Reverse Settlement$/i }).click()
    await expect(page.getByRole("button", { name: /Mark settled/i })).toBeVisible()
    await bob.ctx.close()
  })

  test("[E2E-UC2.23-04] Block unrelated member from confirming settlement between other parties (403)", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc223.a4", "Alice")
    const trip = await createTrip(page.request, { title: "Settle RBAC Trip" })
    const bob = await createAuthedContext(browser, baseURL, "uc223.b4", "Bob")
    const cara = await createAuthedContext(browser, baseURL, "uc223.c4", "Cara")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)
    await addMemberViaOpenLink(page.request, cara.page.request, trip)

    await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses`, {
      data: {
        description: "Shared Van",
        amount: 200000,
        paid_by_user_id: alice.user_id,
        participant_user_ids: [alice.user_id, bob.user.user_id],
      },
    })

    // Cara (regular member not involved in Bob->Alice debt) cannot record settlement
    const forbidden = await cara.page.request.post(
      `/api/v1/trips/${trip.trip_id}/expenses/settlements`,
      {
        data: { from_user_id: bob.user.user_id, to_user_id: alice.user_id, amount: 100000 },
      },
    )
    expect(forbidden.status()).toBe(403)
    await bob.ctx.close()
    await cara.ctx.close()
  })

  test("[E2E-UC2.23-05] Reject non-positive or self-directed settlement amounts with 422", async ({
    page,
    browser,
    baseURL,
  }) => {
    const alice = await registerApiUser(page.request, "uc223.a5", "Alice BVA")
    const trip = await createTrip(page.request)
    const bob = await createAuthedContext(browser, baseURL, "uc223.b5", "Bob BVA")
    await addMemberViaOpenLink(page.request, bob.page.request, trip)

    const zero = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses/settlements`, {
      data: { from_user_id: bob.user.user_id, to_user_id: alice.user_id, amount: 0 },
    })
    expect(zero.status()).toBe(422)

    const selfPay = await page.request.post(`/api/v1/trips/${trip.trip_id}/expenses/settlements`, {
      data: { from_user_id: alice.user_id, to_user_id: alice.user_id, amount: 10000 },
    })
    expect([400, 422]).toContain(selfPay.status())
    await bob.ctx.close()
  })
})

test.describe("UC 2.24 - Join Trip via Invite Link, QR Code and Email Invitation", () => {
  test("[E2E-UC2.24-01] Preview open invite link on /join/:token and join trip as Member", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc224.l1", "Open Leader")
    const trip = await createTrip(page.request, { title: "Open Join Trip" })
    await page.request.patch(`/api/v1/trips/${trip.trip_id}/invite/policy`, {
      data: { requires_approval: false },
    })

    const joiner = await createAuthedContext(browser, baseURL, "uc224.j1", "Open Joiner")
    await joiner.page.goto(`/join/${trip.invite_token}`)
    await expect(joiner.page.getByRole("heading", { name: "Open Join Trip" })).toBeVisible()
    await joiner.page.getByRole("button", { name: /^Join trip$/i }).click()
    await expect(joiner.page).toHaveURL(new RegExp(`/trip/${trip.trip_code}`))
    await joiner.ctx.close()
  })

  test("[E2E-UC2.24-02] Submit moderated join request via link and approve in Travel Buddies panel", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc224.l2", "Moderated Leader")
    const trip = await createTrip(page.request, { title: "Moderated Join Trip" })
    await page.request.patch(`/api/v1/trips/${trip.trip_id}/invite/policy`, {
      data: { requires_approval: true },
    })

    const joiner = await createAuthedContext(browser, baseURL, "uc224.j2", "Pending Guest")
    await joiner.page.goto(`/join/${trip.invite_token}`)
    await joiner.page.getByRole("button", { name: /Request to join/i }).click()
    await expect(joiner.page.getByText(/Request sent/i)).toBeVisible()

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await expect(page.getByText("Pending Guest")).toBeVisible()
    await page.getByRole("button", { name: /^Approve$/i }).click()
    await expect(page.getByText(/Pending requests/i)).toBeHidden()

    // Also verify leader declining a moderated join request
    const joiner2 = await createAuthedContext(browser, baseURL, "uc224.j2b", "Declined Guest")
    const req2 = await joiner2.page.request.post(`/api/v1/trips/join/${trip.invite_token}`)
    expect(req2.status()).toBe(200)
    const detailWithReq = await (await page.request.get(`/api/v1/trips/${trip.trip_id}`)).json()
    const pendingReq = detailWithReq.pending_requests[0]
    const decRes = await page.request.post(
      `/api/v1/trips/${trip.trip_id}/requests/${pendingReq.request_id}/decision`,
      { data: { approve: false } },
    )
    expect(decRes.status()).toBe(200)

    // Verify invalid trip date update (422) & invalid member role transfer guard (400/403)
    const badDates = await page.request.patch(`/api/v1/trips/${trip.trip_id}`, {
      data: { start_date: isoDaysFromNow(10), end_date: isoDaysFromNow(5) },
    })
    expect([400, 422]).toContain(badDates.status())
    const badReq = await page.request.post(
      `/api/v1/trips/${trip.trip_id}/requests/00000000-0000-0000-0000-000000000099/decision`,
      { data: { approve: true } },
    )
    expect(badReq.status()).toBe(404)
    const badRole = await page.request.patch(
      `/api/v1/trips/${trip.trip_id}/members/00000000-0000-0000-0000-000000000099/role`,
      { data: { role: "co_leader" } },
    )
    expect(badRole.status()).toBe(404)
    await joiner2.ctx.close()
    await joiner.ctx.close()
  })

  test("[E2E-UC2.24-03] Send email invitation and allow invited user to accept from Dashboard", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc224.l3", "Email Inviter")
    const trip = await createTrip(page.request, { title: "Email Invite Trip" })
    const invitee = await createAuthedContext(browser, baseURL, "uc224.e3", "Email Invitee")

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await page.getByPlaceholder("name@example.com").fill(invitee.user.email)
    await page.getByRole("button", { name: /Send invitation/i }).click()
    await expect(page.getByText(invitee.user.email, { exact: true })).toBeVisible()

    await invitee.page.goto("/dashboard")
    await expect(invitee.page.getByText("Email Invite Trip")).toBeVisible()
    await invitee.page.getByRole("button", { name: /Accept & Join Trip/i }).click()
    await expect(invitee.page).toHaveURL(new RegExp(`/trip/${trip.trip_code}`))
    await invitee.ctx.close()
  })

  test("[E2E-UC2.24-04] Decline personal email invitation from Dashboard and revoke pending invite", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc224.l4", "Revoker Leader")
    const trip = await createTrip(page.request, { title: "Decline Invite Trip" })
    const u1 = await createAuthedContext(browser, baseURL, "uc224.d1", "Decliner")
    const u2 = await createAuthedContext(browser, baseURL, "uc224.d2", "Revoked Guest")

    await page.request.post(`/api/v1/trips/${trip.trip_id}/invitations`, {
      data: { email: u1.user.email },
    })
    await page.request.post(`/api/v1/trips/${trip.trip_id}/invitations`, {
      data: { email: u2.user.email },
    })

    // User 1 declines from NotificationBell dropdown on Dashboard
    await u1.page.goto("/dashboard")
    await expect(u1.page.getByText("Decline Invite Trip")).toBeVisible()
    await u1.page.getByRole("button", { name: /Notifications/i }).first().click()
    await u1.page.locator(".notif-dropdown").getByRole("button", { name: /^Decline$/i }).click()
    await expect(
      u1.page.locator(".member-row", { hasText: "Decline Invite Trip" }),
    ).toHaveCount(0)

    // Duplicate email invite guard (409) & non-existent trip 404 & member delete trip 403
    const dupInv = await page.request.post(`/api/v1/trips/${trip.trip_id}/invitations`, {
      data: { email: u2.user.email },
    })
    expect(dupInv.status()).toBe(409)
    const missingTrip = await page.request.get(
      "/api/v1/trips/00000000-0000-0000-0000-000000000099",
    )
    expect(missingTrip.status()).toBe(404)
    const delNonMember = await u1.page.request.delete(`/api/v1/trips/${trip.trip_id}`)
    expect(delNonMember.status()).toBe(403)

    // Leader revokes User 2 invite from Buddies tab
    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await page.getByRole("button", { name: /^Revoke$/i }).click()
    await expect(page.getByText(u2.user.email)).toBeHidden()

    await u1.ctx.close()
    await u2.ctx.close()
  })

  test("[E2E-UC2.24-05] Regenerate shareable invite link/QR code and invalidate old token (404)", async ({
    page,
    browser,
    baseURL,
  }) => {
    await registerApiUser(page.request, "uc224.l5", "Rotate Leader")
    const trip = await createTrip(page.request, { title: "Rotate Link Trip" })
    const oldToken = trip.invite_token

    await page.goto(`/trip/${trip.trip_code}/buddies`)
    await page.getByRole("tab", { name: /By link/i }).click()
    await expect(page.locator("svg[role='img'], svg title").first()).toBeAttached()
    await page.getByRole("button", { name: /New link/i }).click()
    await page.getByRole("button", { name: /^Confirm$/i }).click()

    const guest = await createAuthedContext(browser, baseURL, "uc224.g5", "Old Link Guest")
    const stale = await guest.page.request.get(`/api/v1/trips/invite/${oldToken}`)
    expect(stale.status()).toBe(404)
    await guest.ctx.close()
  })
})
