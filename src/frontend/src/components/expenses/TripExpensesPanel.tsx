import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight,
  Check,
  Download,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  Wallet,
} from "lucide-react"

import { ModalDialog } from "@/components/schedule/ModalDialog"
import {
  ApiError,
  expensesApi,
  notificationsApi,
  canManageTrip,
  tripsApi,
  type AuthUser,
  type SuggestedTransfer,
} from "@/lib/api"
import { formatMoney } from "@/lib/scheduleUtils"

interface TripExpensesPanelProps {
  tripRef: string
  currentUser?: AuthUser | null
  onBackToTrips: () => void
  onNotify: (message: string) => void
}

const DEFAULT_CATEGORIES = [
  "Food & drinks",
  "Transport",
  "Accommodation",
  "Activities",
  "Shopping",
  "Other",
]

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0] || "")
      .join("")
      .slice(0, 2)
      .toUpperCase() || "TF"
  )
}

export function TripExpensesPanel({
  tripRef,
  currentUser,
  onBackToTrips,
  onNotify,
}: TripExpensesPanelProps) {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<"ledger" | "settlement">("ledger")
  const [categoryFilter, setCategoryFilter] = useState<string>("all")

  const [showAddModal, setShowAddModal] = useState(false)
  const [description, setDescription] = useState("")
  const [amountInput, setAmountInput] = useState("")
  const [category, setCategory] = useState(DEFAULT_CATEGORIES[0])
  const [paidByUserId, setPaidByUserId] = useState("")
  const [participantIds, setParticipantIds] = useState<string[]>([])
  const [expenseDate, setExpenseDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )
  const [note, setNote] = useState("")

  const [settlingTransfer, setSettlingTransfer] =
    useState<SuggestedTransfer | null>(null)
  const [paymentMethod, setPaymentMethod] = useState("Bank Transfer")
  const [paymentReference, setPaymentReference] = useState("")

  const {
    data: trip,
    isLoading: isLoadingTrip,
    error: tripError,
  } = useQuery({
    queryKey: ["trip", tripRef],
    queryFn: () => tripsApi.get(tripRef),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
    enabled: Boolean(tripRef),
  })

  const {
    data: overview,
    isLoading: isLoadingOverview,
    error: overviewError,
  } = useQuery({
    queryKey: ["trip-expenses", trip?.trip_id || tripRef],
    queryFn: () => expensesApi.getOverview(trip?.trip_id || tripRef),
    enabled: Boolean(trip?.trip_id || tripRef),
  })

  const { data: notificationSettings } = useQuery({
    queryKey: ["trip-notification-settings", trip?.trip_id || "", trip?.role],
    queryFn: () => notificationsApi.getTripSettings(trip!.trip_id),
    gcTime: 0,
    enabled: Boolean(trip?.trip_id && canManageTrip(trip.role)),
  })

  const sendBalanceSummaryMutation = useMutation({
    mutationFn: () => notificationsApi.sendBalanceSummary(trip!.trip_id),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["notifications", "global"] })
      if (trip?.trip_id) {
        queryClient.invalidateQueries({
          queryKey: ["trip-notifications", trip.trip_id],
        })
      }
      onNotify(res.message || "Balance summary sent to Discord.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError
          ? err.message
          : "Could not send balance summary.",
      )
    },
  })

  useEffect(() => {
    if (!trip) return
    if (!paidByUserId || !trip.members.some((m) => m.user_id === paidByUserId)) {
      const selfMember = trip.members.find(
        (m) => m.user_id === currentUser?.user_id,
      )
      setPaidByUserId(selfMember?.user_id || trip.members[0]?.user_id || "")
    }
    if (participantIds.length === 0) {
      setParticipantIds(trip.members.map((m) => m.user_id))
    }
  }, [trip, currentUser?.user_id, paidByUserId, participantIds.length])

  const refreshAllExpenseAndBudgetQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["trips"] })
    queryClient.invalidateQueries({ queryKey: ["trip", tripRef] })
    if (trip) {
      queryClient.invalidateQueries({ queryKey: ["trip", trip.trip_id] })
      queryClient.invalidateQueries({ queryKey: ["trip", trip.trip_code] })
      queryClient.invalidateQueries({
        queryKey: ["trip-expenses", trip.trip_id],
      })
    }
  }

  const createExpenseMutation = useMutation({
    mutationFn: () =>
      expensesApi.create(trip!.trip_id, {
        description: description.trim(),
        amount: Number(amountInput),
        currency: trip!.base_currency,
        category,
        paid_by_user_id: paidByUserId,
        participant_user_ids: participantIds,
        split_mode: "equal",
        expense_date: expenseDate,
        note: note.trim() || null,
      }),
    onSuccess: (updatedOverview) => {
      queryClient.setQueryData(
        ["trip-expenses", trip!.trip_id],
        updatedOverview,
      )
      refreshAllExpenseAndBudgetQueries()
      setShowAddModal(false)
      setDescription("")
      setAmountInput("")
      setNote("")
      onNotify(
        `Expense added & split equally! Your trip budget is now ${formatMoney(updatedOverview.my_spent, updatedOverview.base_currency)} / ${formatMoney(updatedOverview.total_budget, updatedOverview.base_currency)}.`,
      )
    },
    onError: (err) => {
      onNotify(err instanceof ApiError ? err.message : "Could not add expense.")
    },
  })

  const deleteExpenseMutation = useMutation({
    mutationFn: (expenseId: string) =>
      expensesApi.delete(trip!.trip_id, expenseId),
    onSuccess: (updatedOverview) => {
      queryClient.setQueryData(
        ["trip-expenses", trip!.trip_id],
        updatedOverview,
      )
      refreshAllExpenseAndBudgetQueries()
      onNotify("Expense removed and personal budgets updated.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not delete expense.",
      )
    },
  })

  const settleMutation = useMutation({
    mutationFn: (tr: SuggestedTransfer) =>
      expensesApi.recordSettlement(trip!.trip_id, {
        from_user_id: tr.from_user_id,
        to_user_id: tr.to_user_id,
        amount: tr.amount,
        payment_method: paymentMethod,
        reference: paymentReference.trim() || null,
      }),
    onSuccess: (updatedOverview) => {
      queryClient.setQueryData(
        ["trip-expenses", trip!.trip_id],
        updatedOverview,
      )
      setSettlingTransfer(null)
      setPaymentReference("")
      onNotify("Settlement recorded in PostgreSQL.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not record settlement.",
      )
    },
  })

  const undoSettlementMutation = useMutation({
    mutationFn: (settlementId: string) =>
      expensesApi.undoSettlement(trip!.trip_id, settlementId),
    onSuccess: (updatedOverview) => {
      queryClient.setQueryData(
        ["trip-expenses", trip!.trip_id],
        updatedOverview,
      )
      onNotify("Settlement undone.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not undo settlement.",
      )
    },
  })

  const filteredExpenses = useMemo(() => {
    const list = overview?.expenses || []
    if (categoryFilter === "all") return list
    return list.filter((item) => item.category === categoryFilter)
  }, [overview?.expenses, categoryFilter])

  if (isLoadingTrip || isLoadingOverview) {
    return (
      <div className="surface" style={{ marginTop: "12px" }}>
        <p className="muted">Loading shared expenses &amp; personal budget…</p>
      </div>
    )
  }

  const activeError = tripError || overviewError
  if (activeError || !trip || !overview) {
    const isForbidden =
      activeError instanceof ApiError && activeError.status === 403
    return (
      <div className="surface" style={{ marginTop: "12px" }}>
        <h2 style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <ShieldAlert size={20} />
          {isForbidden
            ? "Access restricted — Invitation required"
            : "Unable to load trip expenses"}
        </h2>
        <p className="muted" style={{ marginTop: "6px" }}>
          {activeError instanceof ApiError
            ? activeError.message
            : "This trip workspace could not be loaded."}
        </p>
        <button
          type="button"
          className="btn btn-outline"
          style={{ marginTop: "14px" }}
          onClick={onBackToTrips}
        >
          ← Back to My Trips
        </button>
      </div>
    )
  }

  const canSettle = (transfer: SuggestedTransfer) =>
    canManageTrip(trip.role) ||
    transfer.from_user_id === currentUser?.user_id ||
    transfer.to_user_id === currentUser?.user_id

  const baseCurrency = overview.base_currency
  const mySpent = Number(overview.my_spent || 0)
  const totalBudget = Number(overview.total_budget || 0)
  const totalSpent = Number(overview.total_spent || 0)
  const myBalanceEntry = overview.balances.find(
    (b) => b.user_id === currentUser?.user_id,
  )
  const myNet = Number(myBalanceEntry?.net || 0)
  const budgetPct =
    totalBudget > 0 ? Math.round((mySpent / totalBudget) * 100) : 0

  const openAddExpenseDialog = () => {
    const selfMember = trip.members.find(
      (m) => m.user_id === currentUser?.user_id,
    )
    setPaidByUserId(selfMember?.user_id || trip.members[0]?.user_id || "")
    setParticipantIds(trip.members.map((m) => m.user_id))
    setDescription("")
    setAmountInput("")
    setNote("")
    setExpenseDate(new Date().toISOString().slice(0, 10))
    setShowAddModal(true)
  }

  const toggleParticipant = (userId: string) => {
    setParticipantIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    )
  }

  const parsedAmount = Number(amountInput)
  const perPersonPreview =
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    participantIds.length > 0
      ? parsedAmount / participantIds.length
      : 0

  const exportExpensesJson = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(overview, null, 2)], {
        type: "application/json",
      }),
    )
    const a = document.createElement("a")
    a.href = url
    a.download = `trip-fellow-expenses-${trip.trip_code}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">GOOD TIMES · CLEAR BALANCES</div>
          <h1>Shared expenses &amp; personal budget.</h1>
          <p>
            {trip.title} · {trip.members.length} collaborators · Default equal
            split in <strong>{baseCurrency}</strong>
          </p>
        </div>
        <div className="heading-actions">
          {canManageTrip(trip.role) && notificationSettings?.discord_connected && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={sendBalanceSummaryMutation.isPending}
              onClick={() => sendBalanceSummaryMutation.mutate()}
            >
              <Send size={14} />{" "}
              {sendBalanceSummaryMutation.isPending
                ? "Sending…"
                : "Send Balance Summary to Discord"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline"
            onClick={exportExpensesJson}
          >
            <Download size={14} /> Export Summary
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={openAddExpenseDialog}
          >
            <Plus size={15} /> Add Expense
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi">
          <div className="kpi-top">
            <span>MY TRIP BUDGET USAGE</span>
            <Wallet size={17} />
          </div>
          <h2>
            {formatMoney(mySpent, baseCurrency)}{" "}
            <span
              style={{
                fontSize: "14px",
                fontWeight: 500,
                color: "var(--muted)",
              }}
            >
              / {formatMoney(totalBudget, baseCurrency)}
            </span>
          </h2>
          <progress
            max={Math.max(totalBudget, 1)}
            value={Math.min(mySpent, Math.max(totalBudget, mySpent, 1))}
            style={{ width: "100%", margin: "6px 0" }}
          />
          <p>
            {totalBudget > 0
              ? `${budgetPct}% of budget (${mySpent > totalBudget ? "Over budget" : `${formatMoney(Math.max(totalBudget - mySpent, 0), baseCurrency)} remaining`})`
              : "Your share of expenses you joined"}
          </p>
        </div>

        <div className="kpi">
          <div className="kpi-top">
            <span>TOTAL GROUP SPENDING</span>
            <Users size={17} />
          </div>
          <h2>{formatMoney(totalSpent, baseCurrency)}</h2>
          <p>
            Across {overview.expenses.length} recorded{" "}
            {overview.expenses.length === 1 ? "expense" : "expenses"}
          </p>
        </div>

        <div className="kpi info">
          <div className="kpi-top">
            <span>YOUR NET BALANCE</span>
            <Wallet size={17} />
          </div>
          <h2 className={myNet >= 0 ? "credit" : "debit"}>
            {myNet >= 0 ? "+" : "−"}
            {formatMoney(Math.abs(myNet), baseCurrency)}
          </h2>
          <p>
            {myNet > 0
              ? "Owed back to you by buddies"
              : myNet < 0
                ? "Your remaining amount to pay back"
                : "All square — nothing owed"}
          </p>
        </div>

        <div className="kpi">
          <div className="kpi-top">
            <span>TRANSFERS TO SETTLE</span>
            <ArrowRight size={17} />
          </div>
          <h2>{overview.suggested_transfers.length}</h2>
          <p>Minimum transfers needed to settle everyone</p>
        </div>
      </div>

      <div className="expense-subnav" style={{ marginTop: "18px" }}>
        <div className="segments">
          <button
            type="button"
            className={activeTab === "ledger" ? "selected" : ""}
            onClick={() => setActiveTab("ledger")}
          >
            Shared Ledger ({overview.expenses.length})
          </button>
          <button
            type="button"
            className={activeTab === "settlement" ? "selected" : ""}
            onClick={() => setActiveTab("settlement")}
          >
            Balances &amp; Settlement ({overview.suggested_transfers.length})
          </button>
        </div>

        {activeTab === "ledger" && (
          <div className="filter-tabs">
            <button
              type="button"
              className={categoryFilter === "all" ? "selected" : ""}
              onClick={() => setCategoryFilter("all")}
            >
              All
            </button>
            {DEFAULT_CATEGORIES.map((cat) => (
              <button
                type="button"
                key={cat}
                className={categoryFilter === cat ? "selected" : ""}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {activeTab === "ledger" && (
        <section className="surface" style={{ marginTop: "14px" }}>
          <div className="section-title">
            <h2>Shared Expense Ledger</h2>
            <span className="pill pill-blue">Equal split · Live DB</span>
          </div>

          {filteredExpenses.length === 0 ? (
            <div className="empty-state" style={{ padding: "28px 16px" }}>
              <h3>No shared expenses recorded yet</h3>
              <p>
                Add a meal, taxi, or ticket and select the buddies who joined.
                Each included member’s trip budget updates automatically.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={openAddExpenseDialog}
              >
                <Plus size={15} /> Add First Expense
              </button>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
              {filteredExpenses.map((exp) => {
                const canDelete =
                  canManageTrip(trip.role) ||
                  exp.paid_by_user_id === currentUser?.user_id ||
                  exp.created_by_user_id === currentUser?.user_id
                const includedInThis = Number(exp.my_share) > 0

                return (
                  <article
                    key={exp.expense_id}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "14px",
                      padding: "14px 16px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "14px",
                      flexWrap: "wrap",
                      background: "var(--surface)",
                    }}
                  >
                    <div style={{ minWidth: "220px", flex: 1 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <strong style={{ fontSize: "15px" }}>
                          {exp.description}
                        </strong>
                        <span className="pill">{exp.category}</span>
                        <span
                          className={`pill ${includedInThis ? "pill-amber" : ""}`}
                        >
                          {includedInThis
                            ? `Your share: ${formatMoney(exp.my_share, baseCurrency)}`
                            : "Not in this split (0)"}
                        </span>
                      </div>
                      <p
                        className="muted"
                        style={{ margin: "4px 0 0", fontSize: "13px" }}
                      >
                        Paid by <strong>{exp.paid_by_name}</strong> ·{" "}
                        {exp.expense_date} · Split equally among{" "}
                        <strong>{exp.splits.length}</strong>{" "}
                        {exp.splits.length === 1 ? "person" : "people"} (
                        {exp.splits.map((s) => s.full_name).join(", ")})
                      </p>
                      {exp.note && (
                        <small className="muted">Note: {exp.note}</small>
                      )}
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "12px",
                      }}
                    >
                      <div style={{ textAlign: "right" }}>
                        <strong style={{ fontSize: "16px" }}>
                          {formatMoney(exp.amount, baseCurrency)}
                        </strong>
                        {exp.splits.length > 0 && (
                          <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                            {formatMoney(
                              exp.splits[0].share_amount,
                              baseCurrency,
                            )}{" "}
                            / person
                          </div>
                        )}
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Delete ${exp.description}`}
                          disabled={deleteExpenseMutation.isPending}
                          onClick={() =>
                            deleteExpenseMutation.mutate(exp.expense_id)
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === "settlement" && (
        <div className="two-col settlement-layout" style={{ marginTop: "14px" }}>
          <section className="surface">
            <div className="section-title">
              <h2>Member balances</h2>
              <span className="pill">{overview.balances.length} members</span>
            </div>
            <p className="muted">
              Who paid vs. each buddy’s equal share of joined expenses.
            </p>

            {overview.balances.map((b) => {
              const netVal = Number(b.net)
              const maxAbs = Math.max(
                ...overview.balances.map((x) => Math.abs(Number(x.net))),
                1,
              )
              return (
                <div className="net-member" key={b.user_id}>
                  <div className="member-row">
                    <span className="avatar">{initialsOf(b.full_name)}</span>
                    <div>
                      <strong>
                        {b.full_name}
                        {b.user_id === currentUser?.user_id ? " (you)" : ""}
                      </strong>
                      <p>
                        Paid {formatMoney(b.paid, baseCurrency)} · Share{" "}
                        {formatMoney(b.share, baseCurrency)}
                      </p>
                    </div>
                    <b className={netVal >= 0 ? "credit" : "debit"}>
                      {netVal >= 0 ? "+" : "−"}
                      {formatMoney(Math.abs(netVal), baseCurrency)}
                    </b>
                  </div>
                  <div className="balance-bar">
                    <i
                      className={netVal >= 0 ? "credit-bg" : "debit-bg"}
                      style={{
                        width: `${Math.max(2, (Math.abs(netVal) / maxAbs) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </section>

          <section className="surface">
            <div className="section-title">
              <h2>Optimal debt settlement</h2>
              <span className="muted">
                {overview.suggested_transfers.length} transfers
              </span>
            </div>

            {overview.suggested_transfers.length === 0 ? (
              <div className="safeguard">
                <Check size={16} />
                <div>
                  <strong>All Settled — No Outstanding Debt</strong>
                  <p>Everyone is all square for this trip.</p>
                </div>
              </div>
            ) : (
              overview.suggested_transfers.map((tr, idx) => (
                <div
                  className="transfer-card"
                  key={`${tr.from_user_id}-${tr.to_user_id}`}
                >
                  <span className="transfer-number">{idx + 1}</span>
                  <div>
                    <div className="transfer-names">
                      <strong>{tr.from_name}</strong>
                      <ArrowRight size={14} />
                      <strong>{tr.to_name}</strong>
                    </div>
                    <small>Suggested repayment</small>
                  </div>
                  <strong className="transfer-amount">
                    {formatMoney(tr.amount, baseCurrency)}
                  </strong>
                  {canSettle(tr) && <button
                    type="button"
                    className="settle-button"
                    onClick={() => setSettlingTransfer(tr)}
                  >
                    Mark settled
                  </button>}
                </div>
              ))
            )}

            {overview.settlements.length > 0 && (
              <div className="audit-list" style={{ marginTop: "16px" }}>
                <h3>Recorded settlements</h3>
                {overview.settlements.map((st) => (
                  <div key={st.settlement_id}>
                    <span>
                      <Check size={14} />
                      {st.from_name} → {st.to_name} ·{" "}
                      {formatMoney(st.amount, baseCurrency)}
                      <small>
                        {" "}
                        ({st.payment_method} · {st.payment_date})
                      </small>
                    </span>
                    {(canManageTrip(trip.role) || st.from_user_id === currentUser?.user_id ||
                      st.to_user_id === currentUser?.user_id || st.recorded_by_user_id === currentUser?.user_id) && <button
                      type="button"
                      disabled={undoSettlementMutation.isPending}
                      onClick={() =>
                        undoSettlementMutation.mutate(st.settlement_id)
                      }
                    >
                      Undo
                    </button>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {showAddModal && (
        <ModalDialog
          eyebrow="SHARED SPENDING · EQUAL SPLIT BY DEFAULT"
          title="Add a shared expense"
          onClose={() => setShowAddModal(false)}
          maxWidth="760px"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (
                !description.trim() ||
                !Number.isFinite(parsedAmount) ||
                parsedAmount <= 0 ||
                participantIds.length === 0
              ) {
                return
              }
              createExpenseMutation.mutate()
            }}
          >
            <div className="modal-columns">
              <div className="modal-pane">
                <label>
                  What was it for?
                  <input
                    autoFocus
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. Đi ăn nướng tối Đà Lạt"
                  />
                </label>

                <div className="form-two">
                  <label>
                    Total amount ({baseCurrency})
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder={baseCurrency === "VND" ? "100000" : "100"}
                    />
                  </label>
                  <label>
                    Category
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                    >
                      {DEFAULT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label>
                  Who paid the bill?
                  <select
                    value={paidByUserId}
                    onChange={(e) => setPaidByUserId(e.target.value)}
                  >
                    {trip.members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.full_name}
                        {m.user_id === currentUser?.user_id ? " (you)" : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="form-two">
                  <label>
                    Date
                    <input
                      type="date"
                      required
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                    />
                  </label>
                  <label>
                    Optional note
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Optional note…"
                    />
                  </label>
                </div>
              </div>

              <div className="modal-pane">
                <div className="section-title">
                  <h3>Who joined? (Chia đều mặc định)</h3>
                  <span className="pill pill-blue">
                    {participantIds.length} / {trip.members.length} selected
                  </span>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "8px",
                    fontSize: "13px",
                  }}
                >
                  <span className="muted">
                    Everyone checked splits the bill equally:
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      setParticipantIds(
                        participantIds.length === trip.members.length
                          ? []
                          : trip.members.map((m) => m.user_id),
                      )
                    }
                  >
                    {participantIds.length === trip.members.length
                      ? "Clear all"
                      : "Select all"}
                  </button>
                </div>

                <div className="split-members">
                  {trip.members.map((m) => {
                    const checked = participantIds.includes(m.user_id)
                    return (
                      <label
                        key={m.user_id}
                        className={`split-member ${!checked ? "excluded" : ""}`}
                        style={{ cursor: "pointer" }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleParticipant(m.user_id)}
                        />
                        <span className="avatar">
                          {initialsOf(m.full_name)}
                        </span>
                        <div style={{ flex: 1 }}>
                          <strong>
                            {m.full_name}
                            {m.user_id === currentUser?.user_id ? " (you)" : ""}
                          </strong>
                          <small style={{ display: "block" }}>
                            {checked ? "Equal share" : "Not included (0)"}
                          </small>
                        </div>
                        <strong>
                          {checked && perPersonPreview > 0
                            ? formatMoney(perPersonPreview, baseCurrency)
                            : formatMoney(0, baseCurrency)}
                        </strong>
                      </label>
                    )
                  })}
                </div>

                <div className="safeguard" style={{ marginTop: "12px" }}>
                  <Wallet size={16} />
                  <div>
                    <strong>
                      {perPersonPreview > 0
                        ? `${formatMoney(parsedAmount, baseCurrency)} ÷ ${participantIds.length} = ${formatMoney(perPersonPreview, baseCurrency)} / person`
                        : "Enter an amount & select participants"}
                    </strong>
                    <p>
                      Each checked member’s trip budget increases by their equal
                      share out of{" "}
                      {formatMoney(overview.total_budget, baseCurrency)}.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="modal-actions" style={{ marginTop: "18px" }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowAddModal(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={
                  createExpenseMutation.isPending ||
                  !description.trim() ||
                  !(parsedAmount > 0) ||
                  participantIds.length === 0
                }
              >
                {createExpenseMutation.isPending
                  ? "Saving…"
                  : "Save Expense & Update Budgets"}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {settlingTransfer && canSettle(settlingTransfer) && (
        <ModalDialog
          eyebrow="RECORD DEBT REPAYMENT"
          title={`Settle ${formatMoney(settlingTransfer.amount, baseCurrency)}`}
          onClose={() => setSettlingTransfer(null)}
          maxWidth="460px"
        >
          <p className="muted">
            Confirm that <strong>{settlingTransfer.from_name}</strong> paid{" "}
            <strong>{settlingTransfer.to_name}</strong>{" "}
            <strong>{formatMoney(settlingTransfer.amount, baseCurrency)}</strong>
            .
          </p>
          <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
            <label>
              Payment method
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                <option>Bank Transfer</option>
                <option>Cash</option>
                <option>MoMo / ZaloPay</option>
              </select>
            </label>
            <label>
              Reference note (optional)
              <input
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="e.g. Vietcombank transfer"
              />
            </label>
          </div>
          <div className="modal-actions" style={{ marginTop: "18px" }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setSettlingTransfer(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={settleMutation.isPending}
              onClick={() => settleMutation.mutate(settlingTransfer)}
            >
              {settleMutation.isPending ? "Recording…" : "Confirm Settled"}
            </button>
          </div>
        </ModalDialog>
      )}
    </>
  )
}
