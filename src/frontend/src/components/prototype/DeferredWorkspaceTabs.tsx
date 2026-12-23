/**
 * Preserved PA4 Figma prototype views for deferred Workstream A (Shared Expenses,
 * UC 2.4/2.6/2.11/2.24/2.25 — Trần Viết Bảo) and Workstream B (Travel Buddies,
 * Members & Leave Trip, UC 2.5/2.14/2.23 — Hoàng Đức Thịnh).
 *
 * See docs/agents/TEAM_HANDOFF.md for step-by-step instructions to wire these
 * screens to real FastAPI endpoints and remove them from prototype/.
 */

import { useEffect, useRef, useState, type ReactNode } from "react"
import { QRCodeSVG } from "qrcode.react"
import { ExpenseLedgerView } from "@/components/expenses/ExpenseLedgerView"

const initialMembers = [
  {
    name: "Alex Morgan",
    initials: "AM",
    role: "Trip Leader",
    tags: "Culture lover · Early riser",
  },
  {
    name: "Jamie Lin",
    initials: "JL",
    role: "Trip Member",
    tags: "Vegetarian · Slow travel",
  },
  {
    name: "Sarah Kim",
    initials: "SK",
    role: "Trip Member",
    tags: "Coffee enthusiast · Nature",
  },
  {
    name: "Max Ross",
    initials: "MR",
    role: "Trip Member",
    tags: "Food explorer · Photography",
  },
]

type Expense = {
  id: number
  name: string
  category: string
  payer: string
  amount: number
  date: string
  receipt: string
  currency: string
  shares: number[]
  note?: string
}

const initialExpenses: Expense[] = [
  {
    id: 1,
    name: "Higashiyama guesthouse",
    category: "Accommodation",
    payer: "Alex Morgan",
    amount: 840,
    date: "2024-10-10",
    receipt: "guesthouse.jpg",
    currency: "USD",
    shares: [210, 210, 210, 210],
  },
  {
    id: 2,
    name: "Welcome dinner at Gion",
    category: "Food & drinks",
    payer: "Jamie Lin",
    amount: 128,
    date: "2024-10-12",
    receipt: "gion_dinner.jpg",
    currency: "USD",
    shares: [32, 32, 32, 32],
  },
  {
    id: 3,
    name: "JR train & local passes",
    category: "Transport",
    payer: "Max Ross",
    amount: 160,
    date: "2024-10-12",
    receipt: "",
    currency: "USD",
    shares: [40, 40, 40, 40],
  },
  {
    id: 4,
    name: "Matcha & market discoveries",
    category: "Food & drinks",
    payer: "Sarah Kim",
    amount: 152,
    date: "2024-10-13",
    receipt: "matcha.jpg",
    currency: "USD",
    shares: [38, 38, 38, 38],
  },
]

type Payment = {
  id: number
  from: string
  to: string
  amount: number
  method: string
  date: string
  reference: string
  receipt: string
}

type Transfer = {
  from: string
  to: string
  amount: number
}

const money = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(n)
const cents = (n: number) => Math.round(n * 100)

function splitEqual(total: number, included: boolean[]) {
  const count = included.filter(Boolean).length
  let remainder = cents(total) % count
  return included.map((on) =>
    on && count
      ? (Math.floor(cents(total) / count) + (remainder-- > 0 ? 1 : 0)) / 100
      : 0,
  )
}

function splitPercentages(total: number, weights: number[]) {
  if (!Number.isFinite(total) || weights.some((w) => !Number.isFinite(w) || w < 0))
    return weights.map(() => 0)
  const raw = weights.map((w) => (cents(total) * w) / 100)
  const result = raw.map(Math.floor)
  if (Math.abs(weights.reduce((s, w) => s + w, 0) - 100) < 0.001) {
    const order = raw
      .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
      .sort((a, b) => b.fraction - a.fraction)
    const remaining = cents(total) - result.reduce((s, n) => s + n, 0)
    for (let i = 0; i < Math.min(remaining, order.length); i++)
      result[order[i].index]++
  }
  return result.map((n) => n / 100)
}

export function calculateSettlement(
  expenses: Expense[],
  payments: Payment[] = [],
) {
  const invalid = expenses.some(
    (e) =>
      !initialMembers.some((m) => m.name === e.payer) ||
      !Number.isFinite(e.amount) ||
      e.amount <= 0 ||
      e.shares.length !== 4 ||
      e.shares.some((s) => !Number.isFinite(s) || s < 0) ||
      Math.abs(e.shares.reduce((a, b) => a + cents(b), 0) - cents(e.amount)) > 0,
  )
  if (invalid)
    return {
      error: true,
      balances: initialMembers.map((m) => ({ ...m, paid: 0, net: 0 })),
      transfers: [] as Transfer[],
    }
  const balances = initialMembers.map((m, i) => ({
    ...m,
    paid: expenses
      .filter((e) => e.payer === m.name)
      .reduce((s, e) => s + e.amount, 0),
    net:
      (expenses.reduce(
        (s, e) =>
          s + (e.payer === m.name ? cents(e.amount) : 0) - cents(e.shares[i] || 0),
        0,
      ) +
        payments.reduce(
          (s, p) =>
            s + (p.from === m.name ? cents(p.amount) : 0) - (p.to === m.name ? cents(p.amount) : 0),
          0,
        )) /
      100,
  }))
  const creditors = balances
    .filter((b) => b.net > 0)
    .map((b) => ({ name: b.name, remaining: cents(b.net) }))
    .sort((a, b) => b.remaining - a.remaining)
  const debtors = balances
    .filter((b) => b.net < 0)
    .map((b) => ({ name: b.name, remaining: -cents(b.net) }))
    .sort((a, b) => b.remaining - a.remaining)
  const transfers: Transfer[] = []
  let d = 0,
    c = 0
  while (d < debtors.length && c < creditors.length) {
    const value = Math.min(debtors[d].remaining, creditors[c].remaining)
    transfers.push({
      from: debtors[d].name,
      to: creditors[c].name,
      amount: value / 100,
    })
    debtors[d].remaining -= value
    creditors[c].remaining -= value
    if (!debtors[d].remaining) d++
    if (!creditors[c].remaining) c++
  }
  return { error: invalid, balances, transfers }
}

function downloadJSON(name: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  )
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

function PrototypeModal({
  title,
  eyebrow,
  children,
  onClose,
}: {
  title: string
  eyebrow: string
  children: ReactNode
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => {
      dialog?.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="modal-header">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
        </div>
        <button className="icon-btn" aria-label="Close dialog" onClick={onClose}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function DeferredWorkspaceTabs({
  screen,
  trip,
  onNavigate,
  onNotify,
}: {
  screen: "Expenses" | "Travel Buddies" | "Leave Trip"
  trip: { id: string; title: string }
  onNavigate: (target: string) => void
  onNotify: (msg: string) => void
}) {
  const [members, setMembers] = useState(initialMembers)
  const [expenses, setExpenses] = useState(initialExpenses)
  const [payments, setPayments] = useState<Payment[]>([])
  const [expenseView, setExpenseView] = useState("Shared Ledger")
  const [categories, setCategories] = useState([
    "Food & drinks",
    "Transport",
    "Accommodation",
    "Activities",
  ])
  const [modal, setModal] = useState("")
  const [categoryName, setCategoryName] = useState("")
  const [editingCategory, setEditingCategory] = useState("")
  const [invite, setInvite] = useState("")
  const [invites, setInvites] = useState<string[]>([])
  const [transfer, setTransfer] = useState<Transfer | null>(null)
  const [paymentMethod, setPaymentMethod] = useState("Bank Transfer")
  const [paymentAmount, setPaymentAmount] = useState("")
  const [paymentDate, setPaymentDate] = useState("2024-10-14")
  const [reference, setReference] = useState("")
  const [successor, setSuccessor] = useState("Jamie Lin")
  const [exitMode, setExitMode] = useState("leave")
  const [expenseName, setExpenseName] = useState("")
  const [amount, setAmount] = useState("12500")
  const [currency, setCurrency] = useState("JPY")
  const [category, setCategory] = useState("Food & drinks")
  const [payer, setPayer] = useState("Alex Morgan")
  const [expenseDate, setExpenseDate] = useState("2024-10-12")
  const [splitMode, setSplitMode] = useState("Equal Split")
  const [included, setIncluded] = useState([true, true, true, true])
  const [allocations, setAllocations] = useState(["0", "0", "0", "0"])

  const total = expenses.reduce((s, e) => s + e.amount, 0)
  const settlement = calculateSettlement(expenses, payments)
  const leader = members.find((m) => m.role === "Trip Leader")?.name
  const isLeader = leader === "Alex Morgan"
  const rates: Record<string, number> = {
    USD: 1,
    JPY: 0.00659,
    EUR: 1.08,
    GBP: 1.27,
  }
  const converted = Math.round(Number(amount) * rates[currency] * 100) / 100
  const equalShares = splitEqual(converted, included)
  const shares =
    splitMode === "Equal Split"
      ? equalShares
      : splitMode === "Percentages (%)"
        ? splitPercentages(
            converted,
            allocations.map((v, i) => (included[i] ? Number(v) : 0)),
          )
        : allocations.map((v, i) => (included[i] ? Number(v) : 0))
  const allocated = shares.reduce((s, v) => s + cents(v), 0) / 100
  const allocationValid =
    Number.isFinite(converted) &&
    converted > 0 &&
    included.some(Boolean) &&
    shares.every((v) => Number.isFinite(v) && v >= 0) &&
    cents(allocated) === cents(converted)

  return (
    <>
      {screen === "Expenses" && (
        <>
          <div className="page-heading">
            <div>
              <div className="eyebrow">GOOD TIMES. CLEAR BALANCES.</div>
              <h1>A little clarity for a carefree trip.</h1>
              <p>{trip.title} · Prototype Expense View (Workstream A)</p>
            </div>
            <div className="heading-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  downloadJSON("trip-fellow-settlement.json", {
                    expenses,
                    payments,
                    balances: settlement.balances,
                    transfers: settlement.transfers,
                  })
                }
              >
                Export summary
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setExpenseName("")
                  setModal("expense")
                }}
              >
                + Add Expense
              </button>
            </div>
          </div>

          <div className="expense-subnav">
            <div className="segments">
              {["Shared Ledger", "Optimal Settlement", "Custom Categories"].map(
                (item) => (
                  <button
                    type="button"
                    key={item}
                    className={expenseView === item ? "selected" : ""}
                    onClick={() => setExpenseView(item)}
                  >
                    {item}
                  </button>
                ),
              )}
            </div>
            <span className="pill pill-blue">
              Total: {money(total)} · {settlement.transfers.length} transfers
            </span>
          </div>

          <div hidden={expenseView !== "Shared Ledger"}>
            <ExpenseLedgerView
              key={trip.id}
              baseCurrency={{ code: "USD", fractionDigits: 2 }}
              categories={categories.map((name) => ({ id: name, name }))}
              entries={expenses.map((expense) => ({
                id: String(expense.id),
                description: expense.name,
                expenseDate: expense.date,
                category: { id: expense.category, name: expense.category },
                payer: { id: expense.payer, name: expense.payer },
                originalCurrency: expense.currency,
                originalAmount:
                  expense.currency === "USD" ? String(expense.amount) : undefined,
                baseAmountMinor: BigInt(cents(expense.amount)),
                note: expense.note,
                receiptAttached: Boolean(expense.receipt),
              }))}
              onDeleteExpense={(id) =>
                setExpenses((current) =>
                  current.filter((expense) => String(expense.id) !== id),
                )
              }
            />
          </div>

          {expenseView === "Optimal Settlement" && (
            <div className="two-col settlement-layout">
              <section className="surface">
                <h2>Everyone, in balance.</h2>
                {settlement.balances.map((b) => (
                  <div className="net-member" key={b.name}>
                    <div className="member-row">
                      <strong>{b.name}</strong>
                      <b className={b.net >= 0 ? "credit" : "debit"}>
                        {b.net >= 0 ? "+" : "−"}
                        {money(Math.abs(b.net))}
                      </b>
                    </div>
                  </div>
                ))}
              </section>
              <section className="surface">
                <h2>The simplest way to settle.</h2>
                {settlement.transfers.map((t, i) => (
                  <div className="transfer-card" key={t.from + t.to}>
                    <span className="transfer-number">{i + 1}</span>
                    <strong>
                      {t.from} → {t.to}
                    </strong>
                    <strong className="transfer-amount">
                      {money(t.amount)}
                    </strong>
                    <button
                      type="button"
                      className="settle-button"
                      onClick={() => {
                        setTransfer(t)
                        setPaymentAmount(String(t.amount))
                        setModal("settle")
                      }}
                    >
                      Mark settled
                    </button>
                  </div>
                ))}
              </section>
            </div>
          )}

          {expenseView === "Custom Categories" && (
            <section className="surface">
              <h2>Your trip, your categories.</h2>
              <div className="category-chips">
                {categories.map((c) => (
                  <span key={c}>
                    {c}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCategory(c)
                        setCategoryName(c)
                        setModal("category")
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCategories(categories.filter((v) => v !== c))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setCategoryName("")
                  setEditingCategory("")
                  setModal("category")
                }}
              >
                + New category
              </button>
            </section>
          )}
        </>
      )}

      {screen === "Travel Buddies" && (
        <>
          <div className="page-heading">
            <div>
              <div className="eyebrow">GREAT COMPANY MAKES THE JOURNEY.</div>
              <h1>Your people. One shared adventure.</h1>
              <p>{trip.title} · Prototype Collaboration View (Workstream B)</p>
            </div>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => onNavigate("Leave Trip")}
            >
              Leave trip / Transfer leader
            </button>
          </div>

          <div className="two-col">
            <section className="surface">
              <h2>There’s room for one more.</h2>
              <div className="invite-qr">
                <QRCodeSVG
                  value={`${window.location.origin}/?invite=demo`}
                  size={100}
                  marginSize={4}
                />
                <div>
                  <strong>Shareable invite QR</strong>
                  <p>Wire to POST /api/v1/trips/join/&#123;token&#125; in Workstream B.</p>
                </div>
              </div>
              <form
                className="invite-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!invite.trim()) return
                  setInvites([...invites, invite.trim()])
                  setInvite("")
                  onNotify("Demo invitation added locally.")
                }}
              >
                <label>
                  Invite by email
                  <input
                    type="email"
                    required
                    value={invite}
                    onChange={(e) => setInvite(e.target.value)}
                    placeholder="fellow@traveler.com"
                  />
                </label>
                <button type="submit" className="btn btn-outline">
                  Invite buddy →
                </button>
              </form>
            </section>
            <section className="surface">
              <h2>The travel crew ({members.length})</h2>
              {members.map((m) => (
                <div className="member-row crew-row" key={m.name}>
                  <div>
                    <strong>{m.name}</strong>
                    <p>{m.tags}</p>
                  </div>
                  <span className="pill pill-blue">{m.role}</span>
                </div>
              ))}
            </section>
          </div>
        </>
      )}

      {screen === "Leave Trip" && (
        <>
          <button
            type="button"
            className="back-link"
            onClick={() => onNavigate("Travel Buddies")}
          >
            ← Back to Travel Buddies
          </button>
          <div className="two-col">
            <section className="surface">
              <h2>Transfer leadership</h2>
              <select
                value={successor}
                onChange={(e) => setSuccessor(e.target.value)}
              >
                {members
                  .filter((m) => m.name !== "Alex Morgan")
                  .map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!isLeader}
                onClick={() => {
                  setMembers(
                    members.map((m) => ({
                      ...m,
                      role: m.name === successor ? "Trip Leader" : "Trip Member",
                    })),
                  )
                  onNotify(`Leadership transferred to ${successor}.`)
                }}
              >
                Transfer Leadership
              </button>
            </section>
            <section className="surface">
              <h2>Confirm Exit</h2>
              <select
                value={exitMode}
                onChange={(e) => setExitMode(e.target.value)}
              >
                <option value="stay">Transfer role &amp; stay</option>
                <option value="leave">Transfer role &amp; leave trip</option>
              </select>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isLeader}
                onClick={() => onNavigate("My Trips")}
              >
                Confirm
              </button>
            </section>
          </div>
        </>
      )}

      {modal === "expense" && (
        <PrototypeModal
          title="Add a shared expense"
          eyebrow="SHARED SPENDING · PROTOTYPE"
          onClose={() => setModal("")}
        >
          <form
            className="simple-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!allocationValid) return
              setExpenses([
                ...expenses,
                {
                  id: Date.now(),
                  name: expenseName,
                  category,
                  payer,
                  amount: converted,
                  date: expenseDate,
                  receipt: "",
                  currency,
                  shares,
                },
              ])
              setModal("")
            }}
          >
            <label>
              Description
              <input
                required
                value={expenseName}
                onChange={(e) => setExpenseName(e.target.value)}
              />
            </label>
            <label>
              Amount
              <input
                type="number"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {["USD", "JPY", "EUR", "GBP"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select value={payer} onChange={(e) => setPayer(e.target.value)}>
              {initialMembers.map((m) => (
                <option key={m.name}>{m.name}</option>
              ))}
            </select>
            <input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
            />
            <select value={splitMode} onChange={(e) => setSplitMode(e.target.value)}>
              <option>Equal Split</option>
              <option>Exact Amounts</option>
              <option>Percentages (%)</option>
            </select>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setIncluded([true, true, true, true])
                  setAllocations(["0", "0", "0", "0"])
                  setModal("")
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!allocationValid}
              >
                Add Expense
              </button>
            </div>
          </form>
        </PrototypeModal>
      )}

      {modal === "settle" && transfer && (
        <PrototypeModal
          title="Mark debt as settled"
          eyebrow="SETTLEMENT · PROTOTYPE"
          onClose={() => setModal("")}
        >
          <form
            className="simple-form"
            onSubmit={(e) => {
              e.preventDefault()
              setPayments([
                ...payments,
                {
                  id: Date.now(),
                  ...transfer,
                  method: paymentMethod,
                  date: paymentDate,
                  reference,
                  receipt: "",
                },
              ])
              setModal("")
            }}
          >
            <p>
              {transfer.from} → {transfer.to}: {money(transfer.amount)}
            </p>
            <input
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            />
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
            <input
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
            />
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Reference"
            />
            <button type="submit" className="btn btn-primary">
              Confirm Settlement
            </button>
          </form>
        </PrototypeModal>
      )}

      {modal === "category" && (
        <PrototypeModal
          title={editingCategory ? "Edit category" : "New category"}
          eyebrow="CUSTOM EXPENSE CATEGORIES"
          onClose={() => setModal("")}
        >
          <form
            className="simple-form"
            onSubmit={(e) => {
              e.preventDefault()
              const val = categoryName.trim()
              if (!val) return
              setCategories(
                editingCategory
                  ? categories.map((c) => (c === editingCategory ? val : c))
                  : [...categories, val],
              )
              setModal("")
            }}
          >
            <input
              required
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              Save
            </button>
          </form>
        </PrototypeModal>
      )}
    </>
  )
}
