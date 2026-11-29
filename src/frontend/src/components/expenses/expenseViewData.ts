export interface ExpenseOption {
  id: string
  name: string
}

export interface ExpenseCurrency {
  code: string
  fractionDigits: number
}

export interface ExpenseLedgerEntry {
  id: string
  description: string
  expenseDate: string
  category: ExpenseOption | null
  payer: ExpenseOption
  originalCurrency: string
  originalAmount?: string
  baseAmountMinor: bigint
  note?: string
  receiptAttached?: boolean
}

export function filterExpenseLedger(
  entries: readonly ExpenseLedgerEntry[],
  categoryId: string,
) {
  const matches = categoryId ? entries.filter((entry) => entry.category?.id === categoryId) : entries
  const subtotalMinor = matches.reduce((subtotal, entry) => subtotal + entry.baseAmountMinor, 0n)
  return { matches, subtotalMinor }
}

function expenseAmountDecimal(amountMinor: bigint, fractionDigits: number): string {
  const magnitude = amountMinor < 0n ? -amountMinor : amountMinor
  const scale = 10n ** BigInt(fractionDigits)
  const whole = magnitude / scale
  const fraction = (magnitude % scale).toString().padStart(fractionDigits, "0")
  const sign = amountMinor < 0n ? "-" : ""
  return fractionDigits === 0 ? `${sign}${whole}` : `${sign}${whole}.${fraction}`
}

export function formatExpenseAmount(amountMinor: bigint, currency: ExpenseCurrency): string {
  const decimal = expenseAmountDecimal(amountMinor, currency.fractionDigits)
  const [whole, fraction] = decimal.split(".")
  const integer = whole === "-0" ? -0 : BigInt(whole)
  const formatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.code,
    currencyDisplay: "code",
    minimumFractionDigits: currency.fractionDigits,
    maximumFractionDigits: currency.fractionDigits,
  })
  return formatter.formatToParts(integer).map((part) =>
    part.type === "fraction" ? fraction : part.value,
  ).join("")
}

export function expenseLedgerCsv(
  entries: readonly ExpenseLedgerEntry[],
  baseCurrency: ExpenseCurrency,
): string {
  const headings = [
    "Date", "Description", "Category", "Paid by",
    "Original amount", "Original currency", "Trip amount", "Trip currency",
  ]
  const rows = entries.map((entry) => [
    entry.expenseDate,
    csvText(entry.description),
    csvText(entry.category?.name ?? ""),
    csvText(entry.payer.name),
    entry.originalAmount ?? "",
    entry.originalCurrency,
    expenseAmountDecimal(entry.baseAmountMinor, baseCurrency.fractionDigits),
    baseCurrency.code,
  ])
  return [headings, ...rows].map((row) =>
    row.map((value) => `"${value.replace(/"/g, '""')}"`).join(","),
  ).join("\r\n")
}

function csvText(value: string): string {
  // Keep spreadsheet software from evaluating descriptions or names as formulas.
  return /^\s*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value
}
