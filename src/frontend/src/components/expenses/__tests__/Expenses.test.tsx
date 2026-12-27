import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ExpenseLedgerView } from "@/components/expenses/ExpenseLedgerView"
import { ExpensesView } from "@/components/expenses/ExpensesView"
import {
  expenseLedgerCsv,
  filterExpenseLedger,
  formatExpenseAmount,
} from "@/components/expenses/expenseViewData"
import { TripExpensesPanel } from "@/components/expenses/TripExpensesPanel"
import {
  ApiError,
  expensesApi,
  notificationsApi,
  tripsApi,
  type AuthUser,
  type TripDetail,
  type TripExpensesOverview,
} from "@/lib/api"

const leaderUser: AuthUser = {
  user_id: "u1",
  email: "alice@example.com",
  full_name: "Alice Leader",
  avatar_url: null,
  bio: null,
  travel_preferences: null,
  notification_preferences: null,
  auth_provider: "local",
  is_verified: true,
  created_at: "2026-10-01T00:00:00Z",
}

const sampleTrip: TripDetail = {
  trip_id: "trip-1",
  trip_code: "12345678",
  title: "Da Lat Group Trip",
  destination: "Đà Lạt",
  destination_slug: "dalat",
  description: "Group trip",
  start_date: "2026-12-24",
  end_date: "2026-12-26",
  total_budget: 2000000,
  base_currency: "VND",
  travel_style: "balanced",
  cover_image: "/images/dalat.svg",
  invite_token: "tok-1",
  link_requires_approval: false,
  version: 1,
  role: "leader",
  my_spent: 150000,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  members: [
    { user_id: "u1", full_name: "Alice Leader", email: "alice@example.com", avatar_url: null, role: "leader", joined_at: "2026-12-01T00:00:00Z" },
    { user_id: "u2", full_name: "Bob Member", email: "bob@example.com", avatar_url: null, role: "member", joined_at: "2026-12-02T00:00:00Z" },
  ],
  activities: [],
} as unknown as TripDetail

const sampleOverview = {
  trip_id: "trip-1",
  trip_code: "12345678",
  base_currency: "VND",
  total_budget: 2000000,
  total_spent: 300000,
  my_spent: 150000,
  member_count: 2,
  expenses: [
    {
      expense_id: "exp-1",
      trip_id: "trip-1",
      description: "BBQ Dinner",
      amount: 300000,
      currency: "VND",
      original_amount: 300000,
      category: "Food & drinks",
      paid_by_user_id: "u1",
      paid_by_name: "Alice Leader",
      created_by_user_id: "u1",
      split_mode: "equal",
      expense_date: "2026-12-24",
      note: "Night market",
      my_share: 150000,
      created_at: "2026-12-24T12:00:00Z",
      splits: [
        { user_id: "u1", full_name: "Alice Leader", email: "alice@example.com", share_amount: 150000 },
        { user_id: "u2", full_name: "Bob Member", email: "bob@example.com", share_amount: 150000 },
      ],
    },
  ],
  balances: [
    { user_id: "u1", full_name: "Alice Leader", email: "alice@example.com", paid: 300000, share: 150000, repayments_net: 0, net: 150000 },
    { user_id: "u2", full_name: "Bob Member", email: "bob@example.com", paid: 0, share: 150000, repayments_net: 0, net: -150000 },
  ],
  suggested_transfers: [
    { from_user_id: "u2", from_name: "Bob Member", to_user_id: "u1", to_name: "Alice Leader", amount: 150000 },
  ],
  settlements: [
    {
      settlement_id: "set-1",
      trip_id: "trip-1",
      from_user_id: "u2",
      from_name: "Bob Member",
      to_user_id: "u1",
      to_name: "Alice Leader",
      amount: 50000,
      payment_method: "Bank Transfer",
      payment_date: "2026-12-24",
      reference: "VCB 123",
      recorded_by_user_id: "u1",
      recorded_by_name: "Alice Leader",
      created_at: "2026-12-24T14:00:00Z",
    },
  ],
} as unknown as TripExpensesOverview

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

describe("TripExpensesPanel, ExpenseLedgerView & expenseViewData (UC 2.4, UC 2.6, UC 2.11, UC 2.23)", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock"),
      revokeObjectURL: vi.fn(),
    })
  })

  it("[normal] renders TripExpensesPanel, logs shared expense, filters categories, settles/undoes debt, and sends Discord balance summary", async () => {
    const user = userEvent.setup()
    const onNotify = vi.fn()

    vi.spyOn(tripsApi, "get").mockResolvedValue(sampleTrip)
    vi.spyOn(expensesApi, "getOverview").mockResolvedValue(sampleOverview)
    vi.spyOn(expensesApi, "create").mockResolvedValue(sampleOverview)
    vi.spyOn(expensesApi, "delete").mockResolvedValue({ ...sampleOverview, expenses: [] })
    vi.spyOn(expensesApi, "recordSettlement").mockResolvedValue(sampleOverview)
    vi.spyOn(expensesApi, "undoSettlement").mockResolvedValue({ ...sampleOverview, settlements: [] })
    vi.spyOn(notificationsApi, "getTripSettings").mockResolvedValue({
      trip_id: "trip-1",
      discord_connected: true,
      discord_webhook_url: "https://discord.com/api/webhooks/1/tok",
      notify_members_trip: true,
      notify_schedule: true,
      notify_expenses: true,
      notify_weather: true,
      weather_briefing_hour: 20,
      timezone: "Asia/Ho_Chi_Minh",
      weather_location_label: "Da Lat",
    })
    vi.spyOn(notificationsApi, "sendBalanceSummary").mockResolvedValue({
      ok: true,
      message: "Sent to Discord.",
    } as unknown as Awaited<ReturnType<typeof notificationsApi.sendBalanceSummary>>)

    renderWithQuery(
      <TripExpensesPanel
        tripRef="12345678"
        currentUser={leaderUser}
        onBackToTrips={vi.fn()}
        onNotify={onNotify}
      />,
    )

    expect(await screen.findByText("BBQ Dinner")).toBeInTheDocument()

    // Filter category pill & export CSV
    await user.click(screen.getByRole("button", { name: /^Food & drinks/i }))
    await user.click(screen.getByRole("button", { name: /^All/i }))
    await user.click(screen.getByRole("button", { name: /Export CSV/i }))
    expect(URL.createObjectURL).toHaveBeenCalled()

    // Send balance summary to Discord
    await user.click(await screen.findByRole("button", { name: /Send Balance Summary to Discord/i }))
    await waitFor(() => expect(notificationsApi.sendBalanceSummary).toHaveBeenCalledWith("trip-1"))

    // Add shared expense via modal (exercise Clear all, Select all, toggle, category, payer, note)
    await user.click(screen.getByRole("button", { name: /Add expense/i }))
    await user.type(screen.getByPlaceholderText(/Group BBQ dinner/i), "Coffee Break")
    await user.type(screen.getByPlaceholderText("100000"), "80000")
    await user.selectOptions(screen.getByLabelText(/^Category$/i), "Transport")
    await user.selectOptions(screen.getByLabelText(/Who paid the bill/i), "u2")
    await user.type(screen.getByPlaceholderText(/Optional note/i), "Taxi split")
    const checkboxes = screen.getAllByRole("checkbox")
    await user.click(checkboxes[0])
    await user.click(checkboxes[0])
    await user.click(screen.getByRole("button", { name: /Save Expense & Update Budgets/i }))
    await waitFor(() => expect(expensesApi.create).toHaveBeenCalled())

    // Delete existing expense (cancel first, then confirm)
    await user.click(screen.getByLabelText(/Delete BBQ Dinner/i))
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }))
    await user.click(screen.getByLabelText(/Delete BBQ Dinner/i))
    await user.click(screen.getByRole("button", { name: /^Delete Expense$/i }))
    await waitFor(() => expect(expensesApi.delete).toHaveBeenCalledWith("trip-1", "exp-1"))

    // Switch to Settlement tab -> Mark settled -> Confirm -> Undo (cancel first, then reverse)
    await user.click(screen.getByRole("tab", { name: /Settlement/i }))
    await user.click(screen.getByRole("button", { name: /Mark settled/i }))
    await user.type(screen.getByPlaceholderText(/Transfer reference/i), "Ref 88")
    await user.click(screen.getByRole("button", { name: /Confirm Settled/i }))
    await waitFor(() => expect(expensesApi.recordSettlement).toHaveBeenCalled())

    await user.click(screen.getByRole("button", { name: /Undo/i }))
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }))
    await user.click(screen.getByRole("button", { name: /Undo/i }))
    await user.click(screen.getByRole("button", { name: /^Reverse Settlement$/i }))
    await waitFor(() => expect(expensesApi.undoSettlement).toHaveBeenCalledWith("trip-1", "set-1"))
  })

  it("[bva] filters ExpenseLedgerView by custom category, calculates exact minor-unit subtotal, and exports CSV", async () => {
    const user = userEvent.setup()
    const entries = [
      {
        id: "e1",
        description: "Museum, \"Special\" Pass",
        expenseDate: "2026-12-24",
        category: { id: "culture", name: "Culture" },
        payer: { id: "u1", name: "Alice" },
        originalCurrency: "USD",
        originalAmount: "15.50",
        baseAmountMinor: 1550n,
        note: "Line 1",
        receiptAttached: true,
      },
      {
        id: "e2",
        description: "Taxi",
        expenseDate: "2026-12-24",
        category: { id: "transport", name: "Transport" },
        payer: { id: "u2", name: "Bob" },
        originalCurrency: "USD",
        originalAmount: "5.00",
        baseAmountMinor: 500n,
      },
    ]
    const filtered = filterExpenseLedger(entries, "culture")
    expect(filtered.matches.length).toBe(1)
    expect(filtered.subtotalMinor).toBe(1550n)
    expect(formatExpenseAmount(1550n, { code: "USD", fractionDigits: 2 })).toContain("15.50")
    expect(formatExpenseAmount(50000n, { code: "VND", fractionDigits: 0 })).toContain("50,000")
    const csv = expenseLedgerCsv(filtered.matches, { code: "USD", fractionDigits: 2 })
    expect(csv).toContain('"Museum, ""Special"" Pass"')

    const rView = render(
      <ExpensesView
        tripId="trip-1"
        entries={entries}
        customCategories={[{ id: "culture", name: "Culture" }]}
        baseCurrency={{ code: "USD", fractionDigits: 2 }}
        settlement={{
          status: "ready",
          balances: [
            {
              member: { id: "u1", name: "Alice" },
              paidMinor: 1550n,
              shareMinor: 1025n,
              netMinor: 525n,
            },
          ],
          transfers: [
            { id: "tr-1", debtor: "Bob", creditor: "Alice", amountMinor: 525n },
          ],
          history: [
            {
              id: "ev-1",
              action: "Confirmed",
              debtor: "Bob",
              creditor: "Alice",
              amountMinor: 525n,
              recordedBy: "Alice",
              recordedAt: "2026-12-24",
            },
          ],
        }}
      />,
    )

    expect(screen.getByText(/Museum/)).toBeInTheDocument()
    const select = screen.getByRole("combobox")
    await user.selectOptions(select, "culture")
    expect(screen.queryByText("Taxi")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Export CSV/i }))
    await user.click(screen.getByRole("button", { name: /Optimal Settlement/i }))
    expect(screen.getAllByText(/Bob/).length).toBeGreaterThan(0)
    await user.click(screen.getByRole("button", { name: /Custom Categories/i }))
    expect(screen.getAllByText("Culture").length).toBeGreaterThan(0)
    rView.unmount()

    const onDelete = vi.fn()
    render(
      <ExpenseLedgerView
        entries={entries}
        categories={[{ id: "culture", name: "Culture" }]}
        baseCurrency={{ code: "USD", fractionDigits: 2 }}
        onDeleteExpense={onDelete}
      />,
    )
    await user.click(screen.getAllByRole("button", { name: /Delete/i })[0])
    expect(onDelete).toHaveBeenCalledWith("e1")
  })

  it("[error] renders 403 restricted expense error state and handles Back to My Trips", async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    vi.spyOn(tripsApi, "get").mockRejectedValue(new ApiError("Forbidden", 403))
    vi.spyOn(expensesApi, "getOverview").mockRejectedValue(new ApiError("Forbidden", 403))

    renderWithQuery(
      <TripExpensesPanel
        tripRef="99999999"
        currentUser={leaderUser}
        onBackToTrips={onBack}
        onNotify={vi.fn()}
      />,
    )
    expect(await screen.findByText(/Access restricted/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Back to My Trips/i }))
    expect(onBack).toHaveBeenCalled()
  })

  it("[bva] edits an expense with FX currency, exercises exact and percentage split modes, and filters ledger", async () => {
    const user = userEvent.setup()
    const onNotify = vi.fn()
    vi.spyOn(tripsApi, "get").mockResolvedValue(sampleTrip)
    vi.spyOn(expensesApi, "getOverview").mockResolvedValue(sampleOverview)
    vi.spyOn(expensesApi, "update").mockResolvedValue(sampleOverview)
    vi.spyOn(expensesApi, "create").mockResolvedValue(sampleOverview)

    renderWithQuery(
      <TripExpensesPanel
        tripRef="12345678"
        currentUser={leaderUser}
        onBackToTrips={vi.fn()}
        onNotify={onNotify}
      />,
    )

    expect(await screen.findByText("BBQ Dinner")).toBeInTheDocument()

    // Search, payer filter, sort, empty filter state, and Clear filters
    await user.type(screen.getByLabelText("Search expenses"), "no-match-xyz")
    expect(await screen.findByText(/No expenses match your current filters/i)).toBeInTheDocument()
    await user.click(screen.getAllByRole("button", { name: /Clear filters/i })[0])
    await user.selectOptions(screen.getByLabelText("Filter by payer"), "u1")
    await user.selectOptions(screen.getByLabelText("Sort expenses"), "amount_desc")
    await user.selectOptions(screen.getByLabelText("Sort expenses"), "amount_asc")
    await user.selectOptions(screen.getByLabelText("Sort expenses"), "oldest")
    await user.click(screen.getAllByRole("button", { name: /Clear filters/i })[0])

    // Edit existing expense via modal, switch FX currency and Exact / Percentage split modes
    await user.click(screen.getByRole("button", { name: /Edit BBQ Dinner/i }))
    expect(await screen.findByRole("heading", { name: /Edit expense/i })).toBeInTheDocument()
    const descInput = screen.getByPlaceholderText(/Group BBQ dinner/i)
    await user.clear(descInput)
    await user.type(descInput, "Updated BBQ")
    await user.selectOptions(screen.getByLabelText(/^Currency$/i), "USD")
    const rateInput = await screen.findByLabelText(/Exchange rate/i)
    await user.type(rateInput, "25000")
    await user.selectOptions(screen.getByLabelText(/^Currency$/i), "VND")

    // Exact split validation & valid submission
    await user.click(screen.getByRole("button", { name: /^Exact$/i }))
    const aliceShare = screen.getByLabelText("Alice Leader share")
    const bobShare = screen.getByLabelText("Bob Member share")
    await user.clear(aliceShare)
    await user.type(aliceShare, "100000")
    await user.clear(bobShare)
    await user.type(bobShare, "50000")
    await user.click(screen.getByRole("button", { name: /^Save Changes$/i }))
    expect(await screen.findByRole("alert")).toBeInTheDocument()

    await user.clear(aliceShare)
    await user.type(aliceShare, "200000")
    await user.clear(bobShare)
    await user.type(bobShare, "100000")
    await user.click(screen.getByRole("button", { name: /^Save Changes$/i }))
    await waitFor(() => expect(expensesApi.update).toHaveBeenCalled())

    // Percentage split flow
    await user.click(screen.getByRole("button", { name: /Add expense/i }))
    await user.type(screen.getByPlaceholderText(/Group BBQ dinner/i), "Taxi Share")
    await user.type(screen.getByPlaceholderText("100000"), "100000")
    await user.click(screen.getByRole("button", { name: /^Percentage$/i }))
    const pAlice = screen.getByLabelText("Alice Leader share")
    const pBob = screen.getByLabelText("Bob Member share")
    await user.clear(pAlice)
    await user.type(pAlice, "60")
    await user.clear(pBob)
    await user.type(pBob, "40")
    await user.click(screen.getByRole("button", { name: /Save Expense & Update Budgets/i }))
    await waitFor(() => expect(expensesApi.create).toHaveBeenCalled())

    // Server error paths for delete and settlement reversal modals
    vi.spyOn(expensesApi, "delete").mockRejectedValueOnce(new ApiError("Cannot delete", 409))
    await user.click(screen.getByLabelText(/Delete BBQ Dinner/i))
    await user.click(screen.getByRole("button", { name: /^Delete Expense$/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Cannot delete/i)
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }))

    vi.spyOn(expensesApi, "undoSettlement").mockRejectedValueOnce(new ApiError("Cannot reverse", 409))
    await user.click(screen.getByRole("tab", { name: /Settlement/i }))
    await user.click(screen.getByRole("button", { name: /Undo/i }))
    await user.click(screen.getByRole("button", { name: /^Reverse Settlement$/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Cannot reverse/i)
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }))
  })
})
