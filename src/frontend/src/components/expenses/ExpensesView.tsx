import { useState } from "react"
import { ArrowRight } from "lucide-react"
import { ExpenseLedgerView } from "./ExpenseLedgerView"
import {
  formatExpenseAmount,
  type ExpenseCurrency,
  type ExpenseLedgerEntry,
  type ExpenseOption,
} from "./expenseViewData"
import "./expenseViews.css"

interface MemberBalance {
  member: ExpenseOption
  paidMinor: bigint
  shareMinor: bigint
  netMinor: bigint
}

interface SettlementTransfer {
  id: string
  debtor: string
  creditor: string
  amountMinor: bigint
}

interface SettlementEvent {
  id: string
  action: "Confirmed" | "Reversed"
  debtor: string
  creditor: string
  amountMinor: bigint
  recordedBy: string
  recordedAt: string
}

export type ExpenseSettlement =
  | {
      status: "ready"
      balances: readonly MemberBalance[]
      transfers: readonly SettlementTransfer[]
      history: readonly SettlementEvent[]
    }
  | { status: "unavailable" | "invalid" }

interface ExpensesViewProps {
  tripId: string
  baseCurrency: ExpenseCurrency
  entries: readonly ExpenseLedgerEntry[]
  customCategories: readonly ExpenseOption[]
  settlement: ExpenseSettlement
}

const expenseViews = [
  { id: "ledger", label: "Shared Ledger" },
  { id: "settlement", label: "Optimal Settlement" },
  { id: "categories", label: "Custom Categories" },
] as const
type ExpenseView = typeof expenseViews[number]["id"]

export function ExpensesView({
  tripId,
  baseCurrency,
  entries,
  customCategories,
  settlement,
}: ExpensesViewProps) {
  const [view, setView] = useState<ExpenseView>("ledger")

  return (
    <div className="expenses-view">
      <div className="expense-view-switcher" role="group" aria-label="Expense views">
        {expenseViews.map(({ id, label }) => (
          <button
            className="expense-control"
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div hidden={view !== "ledger"}>
        <ExpenseLedgerView
          key={tripId}
          entries={entries}
          categories={customCategories}
          baseCurrency={baseCurrency}
        />
      </div>
      {view === "settlement" && <SettlementView settlement={settlement} currency={baseCurrency} />}
      {view === "categories" && (
        <section className="surface expense-panel" aria-label="Custom categories">
          <h2>Custom categories</h2>
          {customCategories.length > 0 ? (
            <ul className="expense-detail-list">
              {customCategories.map(({ id, name }) => <li key={id}>{name}</li>)}
            </ul>
          ) : <p className="expense-empty">No custom categories yet.</p>}
        </section>
      )}
    </div>
  )
}

function SettlementView({
  settlement,
  currency,
}: {
  settlement: ExpenseSettlement
  currency: ExpenseCurrency
}) {
  if (settlement.status !== "ready") {
    return (
      <section className="surface expense-panel" aria-label="Optimal settlement">
        <h2>Optimal settlement</h2>
        <p className="expense-empty">
          {settlement.status === "invalid"
            ? "Settlement cannot be calculated until the expense data is corrected."
            : "Settlement data is unavailable."}
        </p>
      </section>
    )
  }

  const largestBalance = settlement.balances.reduce((largest, { netMinor }) => {
    const magnitude = netMinor < 0n ? -netMinor : netMinor
    return magnitude > largest ? magnitude : largest
  }, 0n)

  return (
    <div className="expense-settlement-grid">
      <section className="surface expense-panel" aria-label="Member balances">
        <h2>Member balances</h2>
        {settlement.balances.length > 0 ? (
          <ul className="expense-detail-list">
            {settlement.balances.map(({ member, paidMinor, shareMinor, netMinor }) => {
              const magnitude = netMinor < 0n ? -netMinor : netMinor
              const proportion = largestBalance === 0n ? 0 : Number(magnitude * 1000n / largestBalance)
              return (
                <li key={member.id} className={netMinor < 0n ? "expense-debit" : undefined}>
                  <strong>{member.name}</strong>
                  <span>Paid {formatExpenseAmount(paidMinor, currency)}</span>
                  <span>Share {formatExpenseAmount(shareMinor, currency)}</span>
                  <span className="expense-net">Net {formatExpenseAmount(netMinor, currency)}</span>
                  <progress className="expense-balance-bar" value={proportion} max={1000} aria-hidden="true" />
                </li>
              )
            })}
          </ul>
        ) : <p className="expense-empty">No member balances yet.</p>}
      </section>
      <section className="surface expense-panel" aria-label="Suggested transfers">
        <h2>Suggested transfers</h2>
        {settlement.transfers.length > 0 ? (
          <ul className="expense-detail-list">
            {settlement.transfers.map(({ id, debtor, creditor, amountMinor }) => (
              <li key={id} className="expense-transfer">
                <span>{debtor}</span>
                <ArrowRight size={16} aria-label="pays" role="img" />
                <span>{creditor}</span>
                <strong>{formatExpenseAmount(amountMinor, currency)}</strong>
              </li>
            ))}
          </ul>
        ) : <p className="expense-empty">All settled. No transfers required.</p>}
        {settlement.history.length > 0 && (
          <>
            <h3>Settlement history</h3>
            <ul className="expense-detail-list">
              {settlement.history.map((event) => (
                <li key={event.id}>
                  <strong>{event.action} · {formatExpenseAmount(event.amountMinor, currency)}</strong>
                  <span>{event.debtor} to {event.creditor}</span>
                  <span>{event.recordedBy}</span>
                  <time dateTime={event.recordedAt}>{new Date(event.recordedAt).toLocaleString()}</time>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
