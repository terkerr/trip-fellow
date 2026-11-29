import { useId, useState } from "react"
import { Download, Trash2 } from "lucide-react"
import {
  expenseLedgerCsv,
  filterExpenseLedger,
  formatExpenseAmount,
  type ExpenseCurrency,
  type ExpenseLedgerEntry,
  type ExpenseOption,
} from "./expenseViewData"
import "./expenseViews.css"

interface ExpenseLedgerViewProps {
  entries: readonly ExpenseLedgerEntry[]
  categories: readonly ExpenseOption[]
  baseCurrency: ExpenseCurrency
  onDeleteExpense?: (id: string) => void
}

export function ExpenseLedgerView({
  entries,
  categories,
  baseCurrency,
  onDeleteExpense,
}: ExpenseLedgerViewProps) {
  const filterId = useId()
  const [categoryId, setCategoryId] = useState("")
  const { matches, subtotalMinor } = filterExpenseLedger(entries, categoryId)
  const categoryOptions = new Map(categories.map((category) => [category.id, category]))
  for (const entry of entries) {
    if (entry.category && !categoryOptions.has(entry.category.id)) {
      categoryOptions.set(entry.category.id, entry.category)
    }
  }
  const sortedCategories = Array.from(categoryOptions.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  )

  function exportMatches() {
    const csv = ["\uFEFF", expenseLedgerCsv(matches, baseCurrency)]
    const url = URL.createObjectURL(new Blob(csv, { type: "text/csv;charset=utf-8" }))
    const link = document.createElement("a")
    link.href = url
    link.download = "trip-fellow-expenses.csv"
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  return (
    <section className="surface expenses-view expense-panel" aria-label="Shared ledger">
      <div className="expense-panel-heading">
        <h2>Shared ledger</h2>
        <button className="expense-control" type="button" onClick={exportMatches} disabled={!matches.length}>
          <Download size={16} aria-hidden="true" /> Export CSV
        </button>
      </div>
      <div className="expense-filters" role="group" aria-label="Filter expenses">
        <div className="expense-filter">
          <label htmlFor={filterId}>Category</label>
          <select id={filterId} value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">All categories</option>
            {sortedCategories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            {categoryId && !categoryOptions.has(categoryId) && (
              <option value={categoryId}>Selection unavailable</option>
            )}
          </select>
        </div>
        <button
          className="expense-control"
          type="button"
          onClick={() => setCategoryId("")}
          disabled={!categoryId}
        >
          Clear filter
        </button>
      </div>
      <div className="expense-result" role="status">
        <span>{matches.length} of {entries.length} expenses</span>
        <span>
          {categoryId ? "Filtered subtotal" : "Total spending"}{" "}
          <strong>{formatExpenseAmount(subtotalMinor, baseCurrency)}</strong>
        </span>
      </div>
      {matches.length > 0 ? (
        <div className="expense-table-scroll" role="region" aria-label="Expense records" tabIndex={0}>
          <table className="expense-table">
            <thead>
              <tr>
                <th scope="col">Expense</th>
                <th scope="col">Date</th>
                <th scope="col">Category</th>
                <th scope="col">Paid by</th>
                <th scope="col">Amount ({baseCurrency.code})</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((entry) => (
                <tr key={entry.id}>
                  <th scope="row">
                    {entry.description}
                    {entry.receiptAttached && <small>Receipt attached</small>}
                    {entry.note && <small>{entry.note}</small>}
                    {onDeleteExpense && (
                      <button
                        className="expense-delete"
                        type="button"
                        aria-label={`Delete ${entry.description}`}
                        onClick={() => onDeleteExpense(entry.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </th>
                  <td><time dateTime={entry.expenseDate}>{entry.expenseDate}</time></td>
                  <td>{entry.category?.name ?? "Uncategorized"}</td>
                  <td>{entry.payer.name}</td>
                  <td>
                    <strong>{formatExpenseAmount(entry.baseAmountMinor, baseCurrency)}</strong>
                    {entry.originalCurrency !== baseCurrency.code && (
                      <small>
                        {entry.originalAmount && `${entry.originalAmount} `}{entry.originalCurrency}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="expense-empty">
          {entries.length ? "No expenses match this category." : "No expenses recorded yet."}
        </p>
      )}
    </section>
  )
}
