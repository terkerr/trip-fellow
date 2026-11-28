import { useEffect, useRef, useState, type ReactNode } from "react"
import { QRCodeSVG } from "qrcode.react"
import type { AuthUser } from "@/lib/api"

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
const initialTrips = [
  {
    id: 1,
    title: "Kyoto, a little slower",
    place: "Kyoto, Japan",
    dates: "Oct 12 – 17, 2024",
    budget: 2400,
    spent: 1280,
    status: "Upcoming",
    badge: "Offline ready",
    image: "/images/kyoto.jpg",
    count: 4,
  },
  {
    id: 2,
    title: "A summer in Lisbon",
    place: "Lisbon, Portugal",
    dates: "Jul 8 – 14, 2025",
    budget: 1800,
    spent: 420,
    status: "Upcoming",
    badge: "Weather alert",
    image: "/images/lisbon.jpg",
    count: 2,
  },
  {
    id: 3,
    title: "Postcards from Portugal",
    place: "Porto & Lisbon, Portugal",
    dates: "May 4 – 9, 2024",
    budget: 1650,
    spent: 1650,
    status: "Past",
    badge: "Past memory",
    image: "/images/lisbon.jpg",
    count: 4,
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
type Activity = {
  id: number
  day: number
  time: string
  title: string
  location: string
  category: string
  cost: number
  rain?: boolean
  comments: number
}
const initialActivities: Activity[] = [
  {
    id: 1,
    day: 0,
    time: "09:00",
    title: "Kiyomizu-dera Temple",
    location: "Higashiyama, Kyoto",
    category: "Culture",
    cost: 5,
    comments: 2,
  },
  {
    id: 2,
    day: 0,
    time: "11:30",
    title: "Wander through Ninenzaka",
    location: "Ninenzaka, Kyoto",
    category: "Explore",
    cost: 0,
    comments: 1,
  },
  {
    id: 3,
    day: 0,
    time: "14:15",
    title: "Maruyama Park Stroll",
    location: "Maruyama Park, Kyoto",
    category: "Outdoors",
    cost: 0,
    rain: true,
    comments: 3,
  },
  {
    id: 4,
    day: 1,
    time: "08:30",
    title: "Fushimi Inari, before the crowds",
    location: "Fushimi Ward, Kyoto",
    category: "Culture",
    cost: 0,
    comments: 2,
  },
  {
    id: 5,
    day: 1,
    time: "12:00",
    title: "Lunch at Nishiki Market",
    location: "Nakagyo Ward, Kyoto",
    category: "Food & drinks",
    cost: 22,
    comments: 0,
  },
  {
    id: 6,
    day: 1,
    time: "15:00",
    title: "A little matcha moment",
    location: "Gion, Kyoto",
    category: "Food & drinks",
    cost: 12,
    comments: 1,
  },
  {
    id: 7,
    day: 2,
    time: "09:00",
    title: "Arashiyama Bamboo Grove",
    location: "Arashiyama, Kyoto",
    category: "Outdoors",
    cost: 0,
    comments: 2,
  },
  {
    id: 8,
    day: 2,
    time: "12:30",
    title: "Riverside lunch at Katsura",
    location: "Katsura River, Kyoto",
    category: "Food & drinks",
    cost: 28,
    comments: 0,
  },
  {
    id: 9,
    day: 2,
    time: "15:00",
    title: "A quiet afternoon at Tenryū-ji",
    location: "Saga, Kyoto",
    category: "Culture",
    cost: 8,
    comments: 1,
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
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n,
  )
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
  if (!Number.isFinite(total) || weights.some(w => !Number.isFinite(w) || w < 0)) return weights.map(() => 0)
  const raw = weights.map(w => cents(total) * w / 100)
  const result = raw.map(Math.floor)
  if (Math.abs(weights.reduce((s,w) => s+w,0)-100) < .001) {
    const order = raw.map((value,index) => ({index,fraction:value-Math.floor(value)})).sort((a,b) => b.fraction-a.fraction)
    const remaining = cents(total)-result.reduce((s,n) => s+n,0)
    for (let i=0;i<Math.min(remaining,order.length);i++) result[order[i].index]++
  }
  return result.map(n => n/100)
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
      Math.abs(e.shares.reduce((a, b) => a + cents(b), 0) - cents(e.amount)) >
        0,
  )
  if (invalid) return {
    error: true,
    balances: initialMembers.map(m => ({ ...m, paid: 0, net: 0 })),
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
          s +
          (e.payer === m.name ? cents(e.amount) : 0) -
          cents(e.shares[i] || 0),
        0,
      ) +
        payments.reduce(
          (s, p) =>
            s +
            (p.from === m.name ? cents(p.amount) : 0) -
            (p.to === m.name ? cents(p.amount) : 0),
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
function Icon({ name, size = 18 }: {
  name: string
  size?: number
}) {
  const paths: Record<string, ReactNode> = {
    pin: (
      <>
        <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" />
        <circle cx="12" cy="10" r="2.5" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    plus: <path d="M12 5v14M5 12h14" />,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M7 3v4m10-4v4M3 11h18" />
      </>
    ),
    wallet: (
      <>
        <rect x="3" y="5" width="18" height="15" rx="3" />
        <path d="M16 11h5v5h-5zM5 5V3h13" />
      </>
    ),
    people: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m3 10v-3a6 6 0 0 0-2-4" />
      </>
    ),
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 5 5" />
      </>
    ),
    cloud: (
      <>
        <path d="M6 17a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5 5 0 0 1 0 11Z" />
        <path d="m8 21 1-2m5 2 1-2" />
      </>
    ),
    spark: (
      <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" />
    ),
    download: (
      <>
        <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
      </>
    ),
    bell: (
      <>
        <path d="M5 17h14l-2-4V9A5 5 0 0 0 7 9v4l-2 4Zm5 3h4" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
    logout: <path d="M9 4H4v16h5m4-13 5 5-5 5M8 12h12" />,
    shield: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    chat: <path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-6a8 8 0 1 1 17-5Z" />,
    route: (
      <>
        <circle cx="5" cy="5" r="2" />
        <circle cx="19" cy="19" r="2" />
        <path d="M7 5h8a4 4 0 0 1 0 8H9a3 3 0 0 0 0 6h8" />
      </>
    ),
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.grid}
    </svg>
  )
}
function Button({
  children,
  variant = "primary",
  icon,
  onClick,
  type = "button",
  disabled = false,
}: {
  children: ReactNode
  variant?: string
  icon?: string
  onClick?: () => void
  type?: "button" | "submit"
  disabled?: boolean
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`btn btn-${variant}`}
      onClick={onClick}
    >
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  )
}
function Pill({
  children,
  tone = "blue",
}: {
  children: ReactNode
  tone?: string
}) {
  return (
    <span className={`pill pill-${tone}`}>
      <span className="status-dot" />
      {children}
    </span>
  )
}
function Avatar({
  name = "Alex Morgan",
  small = false,
}: {
  name?: string
  small?: boolean
}) {
  const index = initialMembers.findIndex((m) => m.name === name)
  return (
    <span
      title={name}
      className={`avatar avatar-${Math.max(index, 0)} ${
        small ? "avatar-small" : ""
      }`}
    >
      {name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)}
    </span>
  )
}
function KPI({
  label,
  value,
  detail,
  icon,
  tone = "",
}: {
  label: string
  value: string
  detail: string
  icon: string
  tone?: string
}) {
  return (
    <section className={`kpi ${tone}`}>
      <div className="kpi-top">
        <span>{label}</span>
        <Icon name={icon} />
      </div>
      <h2>{value}</h2>
      <p>{detail}</p>
    </section>
  )
}
function Safeguard({
  children,
  tone = "info",
  title,
}: {
  children: ReactNode
  tone?: string
  title: string
}) {
  return (
    <div className={`safeguard ${tone}`}>
      <Icon name={tone === "warning" ? "bell" : "shield"} size={19} />
      <div>
        <strong>{title}</strong>
        <div>{children}</div>
      </div>
    </div>
  )
}
function Modal({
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
    const previous = document.activeElement as HTMLElement
    dialog?.showModal()
    return () => {
      dialog?.close()
      previous?.focus()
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
        <button
          className="icon-btn"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  )
}
function Upload({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (s: string) => void
}) {
  return (
    <label className="upload">
      <Icon name={value ? "check" : "download"} size={23} />
      <strong>{value || label}</strong>
      <small>
        {value
          ? "Attached locally · Click to replace"
          : "JPG, PNG or HEIC · Optional"}
      </small>
      <input
        type="file"
        accept="image/*"
        onChange={(e) => onChange(e.target.files?.[0]?.name || "")}
      />
    </label>
  )
}
function Tabs({
  items,
  value,
  onChange,
}: {
  items: string[]
  value: string
  onChange: (s: string) => void
}) {
  return (
    <div className="segments">
      {items.map((item) => (
        <button
          type="button"
          key={item}
          className={value === item ? "selected" : ""}
          onClick={() => onChange(item)}
        >
          {item}
        </button>
      ))}
    </div>
  )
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

export function WorkspaceScreen({
  user,
  onSignOut,
}: {
  user?: AuthUser | null
  onSignOut: () => void
}) {
  const [screen, setScreen] = useState("My Trips"),
    [menu, setMenu] = useState(false),
    [modal, setModal] = useState(""),
    [notice, setNotice] = useState("")
  const [trips, setTrips] = useState(initialTrips),
    [tripId, setTripId] = useState(1),
    [members, setMembers] = useState(initialMembers),
    [expenses, setExpenses] = useState(initialExpenses),
    [payments, setPayments] = useState<Payment[]>([]),
    [activities, setActivities] = useState(initialActivities)
  const [filter, setFilter] = useState("All"),
    [search, setSearch] = useState(""),
    [expenseView, setExpenseView] = useState("Optimal Settlement"),
    [categories, setCategories] = useState([
      "Food & drinks",
      "Transport",
      "Accommodation",
      "Activities",
    ]),
    [categoryName, setCategoryName] = useState(""),
    [editingCategory, setEditingCategory] = useState("")
  const [profile, setProfile] = useState({
      name: user?.full_name || "Alex Morgan",
      email: user?.email || "alex@tripfellow.com",
    }),
    [preferences, setPreferences] = useState([true, true, false]),
    [invite, setInvite] = useState(""),
    [invites, setInvites] = useState<string[]>([])
  const [drawer, setDrawer] = useState(true),
    [mapFull, setMapFull] = useState(false),
    [drag, setDrag] = useState<number | null>(null),
    [comment, setComment] = useState(""),
    [comments, setComments] = useState([
      {
        name: "Jamie Lin",
        text: "Shall we stop for matcha after the temple?",
        time: "12 minutes ago",
      },
    ]),
    [selectedActivity, setSelectedActivity] = useState(1)
  const [activityTitle, setActivityTitle] = useState(""),
    [activityLocation, setActivityLocation] = useState(""),
    [activityDay, setActivityDay] = useState(0),
    [activityTime, setActivityTime] = useState("09:00")
  const [transfer, setTransfer] = useState<Transfer | null>(null),
    [paymentMethod, setPaymentMethod] = useState("Bank Transfer"),
    [paymentAmount, setPaymentAmount] = useState(""),
    [paymentDate, setPaymentDate] = useState("2024-10-14"),
    [reference, setReference] = useState(""),
    [proof, setProof] = useState("")
  const [successor, setSuccessor] = useState("Jamie Lin"),
    [exitMode, setExitMode] = useState("leave"),
    [notifyCrew, setNotifyCrew] = useState(true),
    [deletePassword, setDeletePassword] = useState(""),
    [deletePhrase, setDeletePhrase] = useState(""),
    [deleteConfirm, setDeleteConfirm] = useState(false),
    [showDeletePassword, setShowDeletePassword] = useState(false),
    [deleteReason, setDeleteReason] = useState(""),
    [logoutScope, setLogoutScope] = useState("device"),
    [clearCache, setClearCache] = useState(false)
  const [syncDone, setSyncDone] = useState(false),
    [syncPaused, setSyncPaused] = useState(false),
    [conflictChoice, setConflictChoice] = useState("remote")
  const [createMode, setCreateMode] = useState("AI Planning Assistant"),
    [tripName, setTripName] = useState("Kyoto, a little slower"),
    [destination, setDestination] = useState("Kyoto, Japan"),
    [duration, setDuration] = useState("3"),
    [budget, setBudget] = useState("600"),
    [style, setStyle] = useState("Slow & local"),
    [focus, setFocus] = useState(["Cultural Temples", "Hidden Cafés"]),
    [prompt, setPrompt] = useState(
      "A little culture, a lot of matcha. Leave room for the unexpected.",
    ),
    [draft, setDraft] = useState(initialActivities),
    [selectedDraft, setSelectedDraft] = useState(
      initialActivities.map((a) => a.id),
    )
  const [expenseName, setExpenseName] = useState(""),
    [amount, setAmount] = useState("12500"),
    [currency, setCurrency] = useState("JPY"),
    [category, setCategory] = useState("Food & drinks"),
    [payer, setPayer] = useState("Alex Morgan"),
    [expenseDate, setExpenseDate] = useState("2024-10-12"),
    [expenseNote, setExpenseNote] = useState(""),
    [receipt, setReceipt] = useState(""),
    [splitMode, setSplitMode] = useState("Equal Split"),
    [included, setIncluded] = useState([true, true, true, true]),
    [allocations, setAllocations] = useState(["0", "0", "0", "0"])
  const importRef = useRef<HTMLInputElement>(null)
  const notify = (s: string) => setNotice(s)
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(""), 5000)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    setMenu(false)
  }, [screen])
  const trip = trips.find((t) => t.id === tripId) || trips[0] || initialTrips[0]
  const total = expenses.reduce((s, e) => s + e.amount, 0),
    settlement = calculateSettlement(expenses, payments)
  const myBalance = settlement.balances[0]?.net || 0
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
        ? splitPercentages(converted, allocations.map((v,i) => included[i] ? Number(v) : 0))
        : allocations.map((v,i) => included[i] ? Number(v) : 0)
  const allocated = shares.reduce((s, v) => s + cents(v), 0) / 100
  const allocationValid =
    Number.isFinite(converted) &&
    converted > 0 &&
    included.some(Boolean) &&
    shares.every((v) => Number.isFinite(v) && v >= 0) &&
    cents(allocated) === cents(converted) &&
    (splitMode !== "Percentages (%)" ||
      Math.abs(
        allocations.reduce((s, v, i) => s + (included[i] ? Number(v) : 0), 0) -
          100,
      ) < 0.001)
  const navigate = (s: string) => {
    setScreen(s)
    setSearch("")
  }
  const openTrip = (id: number) => {
    setTripId(id)
    navigate("Planner")
  }
  const changeSplit = (mode: string) => {
    setSplitMode(mode)
    setAllocations(
      mode === "Percentages (%)"
        ? included.map((v, i) =>
            v
              ? String(
                  i === included.lastIndexOf(true)
                    ? 100 -
                        (Math.floor(10000 / included.filter(Boolean).length) /
                          100) *
                          (included.filter(Boolean).length - 1)
                    : Math.floor(10000 / included.filter(Boolean).length) / 100,
                )
              : "0",
          )
        : equalShares.map(String),
    )
  }
  const autoBalance = () => {
    const last = included.lastIndexOf(true)
    if (last < 0) return
    const target = splitMode === "Percentages (%)" ? 100 : converted
    const sum = allocations.reduce(
      (s, v, i) => s + (included[i] && i !== last ? Number(v) : 0),
      0,
    )
    setAllocations(
      allocations.map((v, i) =>
        i === last ? Math.max(0, target - sum).toFixed(2) : v,
      ),
    )
  }
  const exportTrip = () =>
    downloadJSON("trip-fellow-itinerary.json", {
      version: 1,
      trip: trip.title,
      activities,
    })
  const print = () => window.print()
  const openExpense = () => {
    setExpenseName("")
    setModal("expense")
  }
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/?invite=kyoto-demo`,
      )
      notify("Demo invitation link copied. No live invitations are sent.")
    } catch {
      notify("Clipboard unavailable. Select and copy the invitation link.")
    }
  }
  const heading = (
    eyebrow: string,
    title: string,
    description: string,
    action?: ReactNode,
  ) => (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  )
  const categoryControls = (
    <>
      <div className="category-chips">
        {categories.map((c) => (
          <span key={c}>
            {c}
            <button
              aria-label={`Edit ${c}`}
              onClick={() => {
                setEditingCategory(c)
                setCategoryName(c)
                setModal("category")
              }}
            >
              Edit
            </button>
            <button
              aria-label={`Delete ${c}`}
              onClick={() => {
                setCategories(categories.filter((v) => v !== c))
                if (category === c)
                  setCategory(categories.find((v) => v !== c) || "")
                notify(
                  "Category removed. Existing expenses retain their category.",
                )
              }}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <Button
        variant="secondary"
        icon="plus"
        onClick={() => {
          setCategoryName("")
          setEditingCategory("")
          setModal("category")
        }}
      >
        New category
      </Button>
    </>
  )
  const routeMap = (
    <div className={`route-map ${mapFull ? "full-map" : ""}`}>
      <div className="map-river" />
      <div className="map-road road-one" />
      <div className="map-road road-two" />
      <div className="map-road road-three" />
      <div className="map-park">HIGASHIYAMA</div>
      <svg className="map-path" viewBox="0 0 300 210">
        <path d="M65 157Q38 110 102 109T160 62Q230 30 242 107" />
      </svg>
      {[
        [21, 73],
        [35, 52],
        [53, 29],
        [80, 50],
      ].map(([x, y], i) => (
        <span
          key={i}
          className="waypoint"
          style={{ left: `${x}%`, top: `${y}%` }}
        >
          {i + 1}
        </span>
      ))}
      <span className="map-label">GION</span>
      <span className="map-metric">
        <Icon name="route" size={14} /> 4.8 km · 18m
      </span>
      <span className="map-sample">Illustrative route · Not live map data</span>
    </div>
  )
  return (
    <div className="app">
      <header className="top-navbar">
        <button className="brand" onClick={() => navigate("My Trips")}>
          <span className="brand-mark">
            <Icon name="pin" size={24} />
          </span>
          trip fellow.
        </button>
        <nav aria-label="Main navigation">
          {[
            ["Overview", "grid"],
            ["My Trips", "calendar"],
            ["Expenses", "wallet"],
            ["Travel Buddies", "people"],
            ["Profile", "user"],
          ].map(([item, icon]) => (
            <button
              key={item}
              className={
                screen === item ||
                (screen === "Planner" && item === "My Trips") ||
                (screen === "Delete Account" && item === "Profile") ||
                (screen === "Leave Trip" && item === "Travel Buddies")
                  ? "active"
                  : ""
              }
              onClick={() => navigate(item)}
            >
              <Icon name={icon} size={15} />
              <span>
                {item}
                {item === "My Trips" && <small>{trips.length}</small>}
              </span>
            </button>
          ))}
        </nav>
        <div className="nav-actions">
          <Button icon="plus" onClick={() => setModal("studio")}>
            Create Trip <span className="desktop-only">/ AI Plan</span>
          </Button>
          <div className="avatar-menu">
            <button
              className="avatar-trigger"
              aria-label="Open account menu"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <Avatar />
            </button>
            {menu && (
              <>
                <button
                  className="menu-scrim"
                  aria-label="Close account menu"
                  onClick={() => setMenu(false)}
                />
                <div className="account-menu">
                  <div>
                    <strong>{profile.name}</strong>
                    <small>{profile.email}</small>
                  </div>
                  <button onClick={() => navigate("Profile")}>
                    <Icon name="user" />
                    Profile & Preferences
                  </button>
                  <button
                    onClick={() => {
                      setMenu(false)
                      setModal("logout")
                    }}
                  >
                    <Icon name="shield" />
                    Active Sessions <b>3</b>
                  </button>
                  <button
                    className="danger-text"
                    onClick={() => {
                      setMenu(false)
                      setModal("logout")
                    }}
                  >
                    <Icon name="logout" />
                    Sign Out
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>
      <main className={screen === "Planner" ? "main planner-main" : "main"}>
        {(screen === "My Trips" || screen === "Overview") && (
          <>
            {heading(
              "A LITTLE LESS PLANNING. A LOT MORE LIVING.",
              screen === "My Trips"
                ? "Your next chapter starts here."
                : "The whole adventure, at a glance.",
              "A shared space for your people, your plans, and everything in between.",
              <div className="search-field">
                <Icon name="search" size={17} />
                <input
                  aria-label="Search trips"
                  placeholder="Search destinations, trips…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <kbd>⌘ K</kbd>
              </div>,
            )}
            <div className="kpi-grid">
              <KPI
                label="ACTIVE TRIPS"
                value={String(trips.length)}
                detail={`${trips.filter((t) => t.status === "Upcoming").length} upcoming · ${trips.filter((t) => t.status === "Past").length} completed`}
                icon="calendar"
              />
              <KPI
                label="COMBINED BUDGETS"
                value={money(trips.reduce((s, t) => s + t.budget, 0)).replace(
                  ".00",
                  "",
                )}
                detail={`Across ${trips.length} shared adventures`}
                icon="wallet"
              />
              <KPI
                label="NET GROUP BALANCE"
                value={`${
                  myBalance >= 0 ? "+" : "−"
                }${money(Math.abs(myBalance))}`}
                detail={
                  myBalance >= 0
                    ? "Owed to you on your Kyoto trip"
                    : "Your outstanding trip balance"
                }
                icon="people"
                tone="info"
              />
              <button
                className="kpi kpi-button warning"
                onClick={() => {
                  openTrip(1)
                  setDrawer(true)
                }}
              >
                <div className="kpi-top">
                  <span>WEATHER & TRIP ALERTS</span>
                  <Icon name="cloud" />
                </div>
                <h2>1 Alert</h2>
                <p>
                  Rain on the horizon · View forecast <span>→</span>
                </p>
              </button>
            </div>
            <div className="list-toolbar">
              <div className="filter-tabs">
                {["All", "Upcoming", "Past"].map((f) => (
                  <button
                    className={f === filter ? "selected" : ""}
                    key={f}
                    onClick={() => setFilter(f)}
                  >
                    {f}
                    <span>
                      {f === "All"
                        ? trips.length
                        : trips.filter((t) => t.status === f).length}
                    </span>
                  </button>
                ))}
              </div>
              <span>
                Sorted by nearest departure date{" "}
                <span className="sort-icon">↓</span>
              </span>
            </div>
            <div className="trip-list">
              {trips
                .filter(
                  (t) =>
                    (filter === "All" || filter === t.status) &&
                    `${t.title} ${t.place}`
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                )
                .map((t) => (
                  <article className="trip-row" key={t.id}>
                    <button
                      className="trip-image-button"
                      aria-label={`Open ${t.title}`}
                      onClick={() => openTrip(t.id)}
                    >
                      <img src={t.image} alt={t.place} />
                    </button>
                    <div className="trip-info">
                      <div>
                        <button
                          className="trip-title"
                          onClick={() => openTrip(t.id)}
                        >
                          {t.title}
                        </button>
                        <Pill
                          tone={
                            t.status === "Past"
                              ? "neutral"
                              : t.badge === "Weather alert"
                                ? "amber"
                                : "blue"
                          }
                        >
                          {t.badge}
                        </Pill>
                      </div>
                      <p>
                        <Icon name="pin" size={12} />
                        {t.place}
                        <span>·</span>
                        {t.dates}
                      </p>
                      <span className="trip-duration">
                        <Icon name="calendar" size={12} /> 6 days, countless
                        little moments
                      </span>
                    </div>
                    <div className="trip-crew">
                      <small>{t.count} collaborators</small>
                      <div className="avatar-stack">
                        {initialMembers.slice(0, t.count).map((m) => (
                          <Avatar key={m.name} name={m.name} small />
                        ))}
                      </div>
                    </div>
                    <div className="trip-budget">
                      <strong>
                        {money(t.id === 1 ? total : t.spent).replace(".00", "")}{" "}
                        <span>/ {money(t.budget).replace(".00", "")}</span>
                      </strong>
                      <progress
                        max={t.budget}
                        value={t.id === 1 ? total : t.spent}
                      />
                      <small>
                        {t.status === "Past"
                          ? "A beautifully completed chapter"
                          : `${Math.round(((t.id === 1 ? total : t.spent) / t.budget) * 100)}% of trip budget`}
                      </small>
                    </div>
                    <div className="trip-actions">
                      {t.status === "Past" ? (
                        <>
                          <Button
                            variant="outline"
                            icon="download"
                            onClick={print}
                          >
                            Export PDF
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => openTrip(t.id)}
                          >
                            View archive
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            variant="outline"
                            onClick={() => {
                              setTripId(t.id)
                              navigate("Expenses")
                            }}
                          >
                            Expenses
                          </Button>
                          <Button
                            variant="secondary"
                            onClick={() => openTrip(t.id)}
                          >
                            Open Planner <Icon name="arrow" size={14} />
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
            </div>
            {!trips.some(
              (t) =>
                (filter === "All" || filter === t.status) &&
                `${t.title} ${t.place}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
            ) && (
              <div className="empty-state">
                <Icon name="search" size={28} />
                <h3>No trips found</h3>
                <p>Try a different search or start a new adventure.</p>
                <Button onClick={() => setModal("studio")}>
                  Create a trip
                </Button>
              </div>
            )}
            <div className="journey-note">
              <span className="note-icon">
                <Icon name="spark" size={22} />
              </span>
              <div>
                <strong>A little inspiration goes a long way.</strong>
                <p>
                  Have a destination in mind? Let your next adventure take shape
                  with the AI planning studio.
                </p>
              </div>
              <button onClick={() => setModal("studio")}>
                Explore the studio <Icon name="arrow" size={16} />
              </button>
            </div>
            {screen === "Overview" && (
              <section className="surface activity-feed">
                <div className="section-title">
                  <h2>A little teamwork</h2>
                  <Pill>Recent activity</Pill>
                </div>
                {initialMembers.slice(1).map((m, i) => (
                  <div className="member-row" key={m.name}>
                    <Avatar name={m.name} />
                    <div>
                      <strong>{m.name}</strong>
                      <p>
                        {
                          [
                            "Added a hidden café to Day 2",
                            "Shared a weather-friendly alternative",
                            "Logged the group’s train passes",
                          ][i]
                        }
                      </p>
                    </div>
                    <small>{12 + i * 15} minutes ago</small>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
        {screen === "Planner" && (
          <>
            <div className="planner-breadcrumb">
              <button onClick={() => navigate("My Trips")}>My Trips</button>
              <span>/</span>
              {trip.title}
              <button
                className="sync-pill"
                onClick={() => navigate("Sync Center")}
              >
                <Pill tone={syncDone ? "blue" : "amber"}>
                  {syncDone ? "Workspace synced" : "Offline cached"}
                </Pill>
              </button>
            </div>
            {heading(
              "YOUR PEOPLE. YOUR PACE. YOUR KYOTO.",
              trip.title,
              "October 12 – 14, 2024 · Kyoto, Japan · 4 collaborators",
              <div className="heading-actions">
                <Button
                  variant="warning"
                  icon="cloud"
                  onClick={() => setDrawer(true)}
                >
                  1 Weather Warning
                </Button>
                <Button
                  variant="outline"
                  icon="download"
                  onClick={() => setModal("export")}
                >
                  Export / Import
                </Button>
                <Button icon="plus" onClick={() => setModal("activity")}>
                  New Activity
                </Button>
              </div>,
            )}
            <div className="planner-controls">
              <div>
                <Tabs
                  items={["Itinerary", "Route & map"]}
                  value={mapFull ? "Route & map" : "Itinerary"}
                  onChange={(v) => setMapFull(v === "Route & map")}
                />
                <span className="muted desktop-only">
                  A little structure. A lot of possibility.
                </span>
              </div>
              <button
                className="text-button"
                onClick={() => setDrawer(!drawer)}
              >
                <Icon name="route" size={16} />
                {drawer ? "Hide" : "Show"} route & weather
              </button>
            </div>
            <div className={`planner-layout ${drawer ? "" : "drawer-hidden"}`}>
              <div className="kanban">
                {[0, 1, 2].map((d) => (
                  <section
                    key={d}
                    className="kanban-column"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (drag !== null)
                        setActivities(
                          activities.map((a) =>
                            a.id === drag ? { ...a, day: d } : a,
                          ),
                        )
                      setDrag(null)
                    }}
                  >
                    <div className="column-title">
                      <div>
                        <h2>
                          Day {d + 1} <span>· Oct {12 + d}</span>
                        </h2>
                        <small>
                          {["Saturday", "Sunday", "Monday"][d]} ·{" "}
                          {activities.filter((a) => a.day === d).length}{" "}
                          activities
                        </small>
                      </div>
                      <Pill tone="neutral">{[4.8, 6.2, 5.4][d]} km</Pill>
                    </div>
                    <div className="column-cards">
                      {activities
                        .filter((a) => a.day === d)
                        .map((a) => (
                          <article
                            className={`activity-card ${
                              a.rain ? "rain-risk" : ""
                            }`}
                            draggable
                            onDragStart={() => setDrag(a.id)}
                            onDragEnd={() => setDrag(null)}
                            key={a.id}
                          >
                            <div className="activity-card-top">
                              <span className="drag-handle" aria-hidden="true">
                                ⠿
                              </span>
                              <time>{a.time}</time>
                              <span
                                className={`category-tag category-${a.category.split(" ")[0].toLowerCase()}`}
                              >
                                {a.category}
                              </span>
                              <button
                                className="delete-activity"
                                aria-label={`Remove ${a.title}`}
                                onClick={() =>
                                  setActivities(
                                    activities.filter((v) => v.id !== a.id),
                                  )
                                }
                              >
                                ×
                              </button>
                            </div>
                            <h3>{a.title}</h3>
                            <p>
                              <Icon name="pin" size={12} />
                              {a.location}
                            </p>
                            {a.rain && (
                              <div className="rain-label">
                                <Icon name="cloud" size={13} />
                                Rain risk · Indoor alternative suggested
                              </div>
                            )}
                            <div className="activity-card-bottom">
                              <span>
                                {a.cost
                                  ? `Est. ${money(a.cost)}`
                                  : "A little moment, on the house"}
                              </span>
                              <button
                                aria-label={`Comments on ${a.title}`}
                                onClick={() => {
                                  setSelectedActivity(a.id)
                                  setDrawer(true)
                                }}
                              >
                                <Icon name="chat" size={13} />
                                {a.comments}
                              </button>
                            </div>
                            <select
                              aria-label={`Move ${a.title} to day`}
                              className="move-day"
                              value={a.day}
                              onChange={(e) =>
                                setActivities(
                                  activities.map((v) =>
                                    v.id === a.id
                                      ? { ...v, day: Number(e.target.value) }
                                      : v,
                                  ),
                                )
                              }
                            >
                              {[0, 1, 2].map((v) => (
                                <option key={v} value={v}>
                                  Move to Day {v + 1}
                                </option>
                              ))}
                            </select>
                          </article>
                        ))}
                      <button
                        className="dropzone"
                        onClick={() => {
                          setActivityDay(d)
                          setModal("activity")
                        }}
                      >
                        <Icon name="plus" size={16} />
                        Drop activity here or add a little moment
                      </button>
                    </div>
                    <div className="column-footer">
                      <Icon name="route" size={13} />
                      Designed for an unhurried day.
                    </div>
                  </section>
                ))}
              </div>
              {drawer && (
                <aside className="route-drawer">
                  <div className="drawer-heading">
                    <h2>Route & Weather</h2>
                    <button
                      className="icon-btn"
                      aria-label="Close route drawer"
                      onClick={() => setDrawer(false)}
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </div>
                  {routeMap}
                  <Safeguard tone="warning" title="Rain Alert · Day 1, 14:00">
                    <p>
                      Light rain is expected near Maruyama Park. An indoor tea
                      ceremony could be a lovely swap.
                    </p>
                    <button
                      className="text-button"
                      onClick={() => {
                        setActivities(
                          activities.map((a) =>
                            a.rain
                              ? {
                                  ...a,
                                  title: "A traditional tea ceremony",
                                  location: "Gion Tea House, Kyoto",
                                  category: "Culture",
                                  rain: false,
                                }
                              : a,
                          ),
                        )
                        notify("Indoor alternative added to Day 1.")
                      }}
                    >
                      Use indoor alternative →
                    </button>
                  </Safeguard>
                  <div className="drawer-comments">
                    <div className="section-title">
                      <h3>Latest comments</h3>
                      <Icon name="chat" size={16} />
                    </div>
                    <small>
                      On{" "}
                      {activities.find((a) => a.id === selectedActivity)
                        ?.title || "your itinerary"}
                    </small>
                    {comments.map((c, i) => (
                      <div className="comment" key={i}>
                        <Avatar name={c.name} small />
                        <div>
                          <strong>
                            {c.name}
                            <small>{c.time}</small>
                          </strong>
                          <p>{c.text}</p>
                        </div>
                      </div>
                    ))}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (!comment.trim()) return
                        setComments([
                          ...comments,
                          {
                            name: profile.name,
                            text: comment.trim(),
                            time: "Just now",
                          },
                        ])
                        setActivities(
                          activities.map((a) =>
                            a.id === selectedActivity
                              ? { ...a, comments: a.comments + 1 }
                              : a,
                          ),
                        )
                        setComment("")
                      }}
                    >
                      <input
                        required
                        aria-label="Add a comment"
                        placeholder="Leave a little note…"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                      />
                      <button aria-label="Send comment">
                        <Icon name="arrow" size={16} />
                      </button>
                    </form>
                  </div>
                  <Button
                    variant="secondary"
                    icon="route"
                    onClick={() => setModal("map")}
                  >
                    Open full map view
                  </Button>
                </aside>
              )}
            </div>
            {mapFull && (
              <section className="surface expanded-map">
                {routeMap}
                <p>
                  Sample walking route · 4 waypoints · 4.8 km · 18 minutes
                  transit. Route metrics are illustrative.
                </p>
              </section>
            )}
          </>
        )}
        {screen === "Expenses" && (
          <>
            {heading(
              "GOOD TIMES. CLEAR BALANCES.",
              "A little clarity for a carefree trip.",
              `${trip.title} · All amounts shown in USD`,
              <div className="heading-actions">
                <Button
                  variant="outline"
                  icon="download"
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
                </Button>
                <Button icon="plus" onClick={openExpense}>
                  Add Expense
                </Button>
              </div>,
            )}
            <div className="expense-subnav">
              <Tabs
                items={[
                  "Shared Ledger",
                  "Optimal Settlement",
                  "Custom Categories",
                ]}
                value={expenseView}
                onChange={setExpenseView}
              />
              <Pill>Optimized · Largest balance first</Pill>
            </div>
            <div className="kpi-grid three">
              <KPI
                label="TOTAL GROUP SPENDING"
                value={money(total)}
                detail={`${expenses.length} shared expenses · Base currency USD`}
                icon="wallet"
              />
              <KPI
                label="AVERAGE SPENDING PER MEMBER"
                value={money(total / 4)}
                detail="Actual shares reflect your split selections"
                icon="people"
                tone="info"
              />
              <KPI
                label="TRANSFERS SIMPLIFIED"
                value={`${settlement.transfers.length} transactions`}
                detail="Largest-balance-first debt simplification"
                icon="route"
              />
            </div>
            {expenseView === "Optimal Settlement" ? (
              <div className="two-col settlement-layout">
                <section className="surface">
                  <div className="section-title">
                    <h2>Everyone, in balance.</h2>
                    <Pill tone="neutral">4 members</Pill>
                  </div>
                  <p className="muted">
                    A shared view of who’s paid and who’s owed.
                  </p>
                  {settlement.balances.map((b) => (
                    <div className="net-member" key={b.name}>
                      <div className="member-row">
                        <Avatar name={b.name} />
                        <div>
                          <strong>
                            {b.name}
                            {b.name === "Alex Morgan" && <small> (you)</small>}
                          </strong>
                          <p>Paid {money(b.paid)}</p>
                        </div>
                        <b className={b.net >= 0 ? "credit" : "debit"}>
                          {b.net >= 0 ? "+" : "−"}
                          {money(Math.abs(b.net))}
                        </b>
                      </div>
                      <div className="balance-bar">
                        <i
                          className={b.net >= 0 ? "credit-bg" : "debit-bg"}
                          style={{
                            width: `${Math.max(2, (Math.abs(b.net) / Math.max(...settlement.balances.map((v) => Math.abs(v.net)), 1)) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                  <div className="balance-legend">
                    <span>
                      <i className="credit-bg" />
                      To receive
                    </span>
                    <span>
                      <i className="debit-bg" />
                      To pay
                    </span>
                  </div>
                  <Safeguard title="Fair shares, less back-and-forth">
                    <p>
                      Balances use each expense’s actual allocations, including
                      unequal splits and recorded payments.
                    </p>
                  </Safeguard>
                </section>
                <section className="surface">
                  <div className="section-title">
                    <h2>The simplest way to settle.</h2>
                    <span className="muted">
                      {settlement.transfers.length} transfers
                    </span>
                  </div>
                  <p className="muted">
                    A few small transfers. One less thing to think about.
                  </p>
                  {settlement.error ? (
                    <Safeguard
                      tone="warning"
                      title="We couldn’t calculate balances"
                    >
                      <p>
                        Check expense amounts, payers, and member allocations.
                      </p>
                    </Safeguard>
                  ) : settlement.transfers.length === 0 ? (
                    <Safeguard
                      tone="warning"
                      title="All Settled — No Outstanding Debt"
                    >
                      <p>
                        You’re all square. Here’s to the next adventure
                        together.
                      </p>
                    </Safeguard>
                  ) : (
                    settlement.transfers.map((t, i) => (
                      <div className="transfer-card" key={t.from + t.to}>
                        <span className="transfer-number">{i + 1}</span>
                        <div>
                          <div className="transfer-names">
                            <strong>{t.from}</strong>
                            <Icon name="arrow" size={14} />
                            <strong>{t.to}</strong>
                          </div>
                          <small>One simple transfer</small>
                        </div>
                        <strong className="transfer-amount">
                          {money(t.amount)}
                        </strong>
                        <button
                          className="settle-button"
                          onClick={() => {
                            setTransfer(t)
                            setPaymentAmount(String(t.amount))
                            setReference("")
                            setProof("")
                            setModal("settle")
                          }}
                        >
                          Mark settled
                        </button>
                      </div>
                    ))
                  )}
                  {payments.length > 0 && (
                    <div className="audit-list">
                      <h3>Settlement audit history</h3>
                      {payments.map((p) => (
                        <div key={p.id}>
                          <span>
                            <Icon name="check" size={14} />
                            {p.from} · {money(p.amount)}
                            <small>
                              {p.method} · {p.date}
                              {p.reference && ` · ${p.reference}`}
                            </small>
                          </span>
                          <button
                            onClick={() =>
                              setPayments(payments.filter((v) => v.id !== p.id))
                            }
                          >
                            Settled · Undo
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="settlement-footnote">
                    <Icon name="shield" size={16} />
                    <p>
                      Record a payment only after it’s been received. No money
                      moves through this prototype.
                    </p>
                  </div>
                </section>
              </div>
            ) : expenseView === "Shared Ledger" ? (
              <section className="surface">
                <div className="section-title">
                  <h2>The shared expense book</h2>
                  <Pill>{expenses.length} transactions</Pill>
                </div>
                <div className="ledger-table">
                  <div className="ledger-row ledger-head">
                    <span>EXPENSE</span>
                    <span>PAID BY</span>
                    <span>DATE</span>
                    <span>AMOUNT</span>
                    <span />
                  </div>
                  {expenses.map((e) => (
                    <div className="ledger-row" key={e.id}>
                      <div>
                        <strong>{e.name}</strong>
                        <small>
                          {e.category} · {e.currency}
                          {e.receipt && " · Receipt attached"}
                        </small>
                        {e.note && <small>{e.note}</small>}
                      </div>
                      <span>{e.payer}</span>
                      <span>{e.date}</span>
                      <strong>{money(e.amount)}</strong>
                      <button
                        aria-label={`Delete ${e.name}`}
                        onClick={() =>
                          setExpenses(expenses.filter((v) => v.id !== e.id))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                {!expenses.length && (
                  <div className="empty-state">
                    <h3>A fresh expense book</h3>
                    <p>Add your first shared expense to calculate balances.</p>
                  </div>
                )}
                <div className="ledger-total">
                  Total shared spending<strong>{money(total)}</strong>
                </div>
              </section>
            ) : (
              <section className="surface">
                <h2>Your trip, your categories.</h2>
                <p className="muted">
                  Make room for the things your group loves.
                </p>
                {categoryControls}
              </section>
            )}
          </>
        )}
        {screen === "Travel Buddies" && (
          <>
            {heading(
              "GREAT COMPANY MAKES THE JOURNEY.",
              "Your people. One shared adventure.",
              `${trip.title} · ${members.length} collaborators`,
              <Button variant="outline" onClick={() => navigate("Leave Trip")}>
                Leave trip / Transfer leader
              </Button>,
            )}
            <div className="two-col">
              <section className="surface">
                <div className="section-title">
                  <h2>There’s room for one more.</h2>
                  <Icon name="people" />
                </div>
                <p className="muted">
                  Share the planning. Share the adventure.
                </p>
                <label>
                  Shareable demo invite link
                  <div className="input-action">
                    <input
                      readOnly
                      value={`${window.location.origin}/?invite=kyoto-demo`}
                      aria-label="Invitation link"
                    />
                    <Button variant="secondary" onClick={copyLink}>
                      Copy Link
                    </Button>
                  </div>
                </label>
                <div className="invite-qr">
                  <QRCodeSVG value={`${window.location.origin}/?invite=kyoto-demo`} size={100} marginSize={4} title="Scan the demo invitation link" />
                  <div><strong>A little easier to share.</strong><p>Scan to open this prototype on another device.</p><small>Demo link only · Does not grant workspace access</small></div>
                </div>
                <form
                  className="invite-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (invites.includes(invite)) {
                      notify("This address already has a pending demo invite.")
                      return
                    }
                    setInvites([...invites, invite])
                    setInvite("")
                    notify("Invitation added locally. No email is sent.")
                  }}
                >
                  <label>
                    Or invite by email
                    <input
                      type="email"
                      required
                      value={invite}
                      onChange={(e) => setInvite(e.target.value)}
                      placeholder="fellow@traveler.com"
                    />
                  </label>
                  <Button type="submit" variant="outline">
                    Invite buddy →
                  </Button>
                </form>
                {invites.map((email) => (
                  <div className="pending-invite" key={email}>
                    {email}
                    <Pill tone="amber">Pending · Demo</Pill>
                    <button
                      aria-label={`Remove invite ${email}`}
                      onClick={() =>
                        setInvites(invites.filter((v) => v !== email))
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
                <Safeguard title="A shared space, thoughtfully managed">
                  <p>
                    Invites and roles are illustrative. A live invitation
                    service and server-enforced permissions are not connected.
                  </p>
                </Safeguard>
              </section>
              <section className="surface">
                <div className="section-title">
                  <h2>The travel crew</h2>
                  <Pill>{members.length} collaborators</Pill>
                </div>
                {members.map((m) => (
                  <div className="member-row crew-row" key={m.name}>
                    <Avatar name={m.name} />
                    <div>
                      <strong>
                        {m.name}
                        {m.name === "Alex Morgan" ? " (you)" : ""}
                      </strong>
                      <p>{m.tags}</p>
                    </div>
                    {m.role === "Trip Leader" ? (
                      <Pill>Trip Leader (Admin)</Pill>
                    ) : (
                      <>
                        <select
                          aria-label={`Role for ${m.name}`}
                          value={m.role}
                          disabled={!isLeader}
                          onChange={() => {
                            setSuccessor(m.name)
                            navigate("Leave Trip")
                          }}
                        >
                          <option>Trip Member</option>
                          <option>Trip Leader</option>
                        </select>
                        <button
                          className="danger-text"
                          disabled={!isLeader}
                          onClick={() => {
                            if (
                              expenses.some((e) => e.payer === m.name) ||
                              settlement.balances.find((b) => b.name === m.name)
                                ?.net
                            ) {
                              notify(
                                "This member has shared expense history. Keep them in the ledger to preserve balances.",
                              )
                              return
                            }
                            setMembers(members.filter((v) => v.name !== m.name))
                          }}
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                ))}
                <Button
                  variant="outline"
                  onClick={() => navigate("Leave Trip")}
                >
                  Manage leadership & exit <Icon name="arrow" size={15} />
                </Button>
              </section>
            </div>
          </>
        )}
        {screen === "Profile" && (
          <>
            {heading(
              "A SPACE THAT FEELS LIKE YOU.",
              "Account & preferences.",
              "The little details that make every journey yours.",
            )}
            <div className="two-col">
              <div className="stack">
                <section className="surface">
                  <div className="profile-summary">
                    <Avatar />
                    <div>
                      <h2>{profile.name}</h2>
                      <p>{profile.email}</p>
                      <small>Fellow traveler since October 2024</small>
                    </div>
                    <Pill>Verified</Pill>
                  </div>
                  <div className="button-row">
                    <Button
                      variant="outline"
                      icon="user"
                      onClick={() => setModal("profile")}
                    >
                      Edit Profile
                    </Button>
                    <Button
                      variant="outline"
                      icon="shield"
                      onClick={() => setModal("password")}
                    >
                      Password
                    </Button>
                  </div>
                </section>
                <section className="surface">
                  <div className="section-title">
                    <h2>Custom expense categories</h2>
                    <Icon name="wallet" />
                  </div>
                  <p className="muted">A place for every little discovery.</p>
                  {categoryControls}
                </section>
                <section className="surface danger-zone">
                  <h2>Danger zone</h2>
                  <p className="muted">
                    Your account, your choice. Review the safeguards before you
                    go.
                  </p>
                  <Button
                    variant="danger-outline"
                    onClick={() => navigate("Delete Account")}
                  >
                    Delete account
                  </Button>
                </section>
              </div>
              <section className="surface preferences">
                <h2>Stay in the loop.</h2>
                <p className="muted">
                  Only the updates that matter to your adventure.
                </p>
                {[
                  "Trip updates & comments",
                  "Weather & route alerts",
                  "Email inspiration & new features",
                ].map((label, i) => (
                  <div className="preference-row" key={label}>
                    <div>
                      <strong>{label}</strong>
                      <p>
                        {
                          [
                            "When your people add plans or leave a note.",
                            "A little heads-up when the forecast changes.",
                            "Occasional ideas for your next chapter.",
                          ][i]
                        }
                      </p>
                    </div>
                    <button
                      className={`toggle ${preferences[i] ? "on" : ""}`}
                      role="switch"
                      aria-checked={preferences[i]}
                      aria-label={label}
                      onClick={() =>
                        setPreferences(
                          preferences.map((v, j) => (i === j ? !v : v)),
                        )
                      }
                    >
                      <span />
                    </button>
                  </div>
                ))}
                <label>
                  Home currency
                  <select defaultValue="USD">
                    <option>USD</option>
                    <option>EUR</option>
                    <option>GBP</option>
                    <option>JPY</option>
                  </select>
                </label>
                <label>
                  Timezone
                  <select defaultValue="Asia/Tokyo">
                    <option>Asia/Tokyo</option>
                    <option>Europe/London</option>
                    <option>America/New_York</option>
                  </select>
                </label>
                <Button
                  onClick={() =>
                    notify(
                      "Preferences applied in this preview. Changes reset on refresh.",
                    )
                  }
                >
                  Save Preferences <Icon name="check" size={16} />
                </Button>
                <p className="prototype-note">
                  Preferences are local to this prototype.
                </p>
              </section>
            </div>
          </>
        )}
        {screen === "Delete Account" && (
          <>
            <button className="back-link" onClick={() => navigate("Profile")}>
              ← Back to Profile
            </button>
            {heading(
              "DANGER ZONE · PERMANENT",
              "A thoughtful goodbye.",
              "Before you go, let’s make sure your people and shared plans are taken care of.",
            )}
            <div className="two-col">
              <section className="surface">
                <h2>Pre-deletion safeguards</h2>
                <div className="member-row">
                  <Avatar />
                  <div>
                    <strong>{profile.name}</strong>
                    <p>{profile.email}</p>
                  </div>
                </div>
                {isLeader ? (
                  <Safeguard
                    tone="warning"
                    title="1 owned workspace requires transfer"
                  >
                    <p>
                      Your Kyoto group needs a trip leader before you can delete
                      your account.
                    </p>
                    <button
                      className="text-button"
                      onClick={() => navigate("Leave Trip")}
                    >
                      Transfer Leader →
                    </button>
                  </Safeguard>
                ) : (
                  <Safeguard title="Leadership safeguard satisfied">
                    <p>Your shared workspace has a new leader.</p>
                  </Safeguard>
                )}
                <Safeguard title="Shared expense & settlement integrity">
                  <p>
                    Shared ledger entries remain as “Former Traveler” so your
                    group’s balances stay accurate.
                  </p>
                </Safeguard>
                <h3>What will be permanently removed</h3>
                <ul className="detail-list">
                  <li>Your personal profile and preferences</li>
                  <li>Your private trips and personal saved content</li>
                  <li>Access to workspaces and active sessions</li>
                </ul>
                <p className="prototype-note">
                  Prototype only: confirms the flow and returns to sign-in. No
                  real account exists.
                </p>
              </section>
              <form
                className="surface verification-panel"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (
                    !isLeader &&
                    deletePassword &&
                    deletePhrase === "DELETE MY ACCOUNT" &&
                    deleteConfirm
                  ) {
                    onSignOut()
                  }
                }}
              >
                <h2>Verify identity & confirm</h2>
                <p className="muted">This action cannot be undone.</p>
                <label>
                  Current password
                  <div className="password-input">
                    <input
                      type={showDeletePassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowDeletePassword(!showDeletePassword)}
                    >
                      {showDeletePassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </label>
                <label>
                  Type DELETE MY ACCOUNT
                  <input
                    required
                    value={deletePhrase}
                    onChange={(e) => setDeletePhrase(e.target.value)}
                    placeholder="DELETE MY ACCOUNT"
                  />
                </label>
                <label>
                  What made you decide to leave? (optional)
                  <select
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                  >
                    <option value="">Select a reason</option>
                    <option>I no longer need my account</option>
                    <option>Privacy concerns</option>
                    <option>Something else</option>
                  </select>
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={deleteConfirm}
                    onChange={(e) => setDeleteConfirm(e.target.checked)}
                  />
                  I understand this action is permanent and irreversible.
                </label>
                {isLeader && (
                  <p className="field-error">
                    Transfer workspace leadership before continuing.
                  </p>
                )}
                <div className="modal-actions">
                  <Button variant="outline" onClick={() => navigate("Profile")}>
                    Keep my account
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      isLeader ||
                      !deleteConfirm ||
                      deletePhrase !== "DELETE MY ACCOUNT" ||
                      deletePassword.length < 8
                    }
                  >
                    Delete Account Permanently
                  </Button>
                </div>
              </form>
            </div>
          </>
        )}
        {screen === "Leave Trip" && (
          <>
            <button
              className="back-link"
              onClick={() => navigate("Travel Buddies")}
            >
              ← Back to Travel Buddies
            </button>
            {heading(
              "ROLE GUARD ACTIVE",
              "A smooth handoff. A new chapter.",
              `${trip.title} · ${members.length} collaborators`,
            )}
            <div className="two-col">
              <section className="surface">
                <span className="step-label">STEP 1</span>
                <h2>Transfer leadership</h2>
                <p className="muted">Keep the adventure in good hands.</p>
                <Pill>Current: {leader}</Pill>
                <div className="successor-list">
                  {members
                    .filter((m) => m.name !== "Alex Morgan")
                    .map((m) => (
                      <label
                        className={`choice-card ${
                          successor === m.name ? "chosen" : ""
                        }`}
                        key={m.name}
                      >
                        <input
                          type="radio"
                          name="successor"
                          checked={successor === m.name}
                          onChange={() => setSuccessor(m.name)}
                        />
                        <Avatar name={m.name} />
                        <div>
                          <strong>{m.name}</strong>
                          <small>
                            {successor === m.name
                              ? "Selected leader"
                              : "Trip member"}
                          </small>
                        </div>
                      </label>
                    ))}
                </div>
                <Safeguard title="Role transition summary">
                  <p>
                    {successor} becomes Trip Leader. Alex keeps access as a
                    member until choosing to leave.
                  </p>
                </Safeguard>
                <Button
                  variant="secondary"
                  disabled={!isLeader}
                  onClick={() => {
                    setMembers(
                      members.map((m) => ({
                        ...m,
                        role:
                          m.name === successor ? "Trip Leader" : "Trip Member",
                      })),
                    )
                    notify(`Leadership transferred to ${successor}.`)
                  }}
                >
                  {isLeader
                    ? `Transfer Leadership to ${successor}`
                    : "Leadership transferred"}
                  <Icon name="check" size={15} />
                </Button>
              </section>
              <section className="surface">
                <span className="step-label">STEP 2</span>
                <h2>Your next step</h2>
                <Safeguard
                  title={
                    isLeader
                      ? "Leadership guard · Transfer required"
                      : "Leadership guard satisfied"
                  }
                  tone={isLeader ? "warning" : "info"}
                >
                  <p>
                    {isLeader
                      ? "Choose a new leader to enable your exit."
                      : "Your crew has a new leader. You’re free to stay or leave."}
                  </p>
                </Safeguard>
                {Math.abs(myBalance) > 0.005 && (
                  <Safeguard
                    tone="warning"
                    title={`Outstanding group balance: ${money(Math.abs(myBalance))}`}
                  >
                    <p>
                      {myBalance > 0
                        ? "This amount is still owed to you."
                        : "You still owe this amount."}{" "}
                      Your shared expense history remains after leaving.
                    </p>
                  </Safeguard>
                )}
                {[
                  ["stay", "Transfer role & stay as member"],
                  ["leave", "Transfer role & leave trip"],
                ].map(([value, label]) => (
                  <label
                    className={`choice-card ${
                      exitMode === value ? "chosen" : ""
                    }`}
                    key={value}
                  >
                    <input
                      type="radio"
                      name="exit-mode"
                      checked={exitMode === value}
                      onChange={() => setExitMode(value)}
                    />
                    <strong>{label}</strong>
                  </label>
                ))}
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={notifyCrew}
                    onChange={(e) => setNotifyCrew(e.target.checked)}
                  />
                  Notify collaborators about this change
                </label>
                <div className="modal-actions">
                  <Button
                    variant="outline"
                    onClick={() => navigate("Travel Buddies")}
                  >
                    Cancel
                  </Button>
                  <Button
                    disabled={isLeader}
                    onClick={() => {
                      if (exitMode === "leave") {
                        setTrips(trips.filter((t) => t.id !== tripId))
                        setMembers(
                          members.filter((m) => m.name !== "Alex Morgan"),
                        )
                        navigate("My Trips")
                        notify(
                          "You left the demo trip. Shared ledger history is retained.",
                        )
                      } else {
                        navigate("Travel Buddies")
                        notify("You’re staying in the trip as a member.")
                      }
                    }}
                  >
                    Confirm & {exitMode === "leave" ? "Leave Trip" : "Stay"}{" "}
                    <Icon name="arrow" size={15} />
                  </Button>
                </div>
              </section>
            </div>
          </>
        )}
        {screen === "Sync Center" && (
          <>
            <button className="back-link" onClick={() => navigate("Planner")}>
              ← Back to planner
            </button>
            {heading(
              "RECONNECTION & SYNC CENTER",
              "Pick up right where you left off.",
              "Simulated reconnection · No live cloud connection or offline storage",
              <Button
                variant="secondary"
                onClick={() => {
                  if (syncDone) notify("Demo cache is up to date.")
                  else
                    notify(
                      "Resolve the pending conflict before refreshing the demo cache.",
                    )
                }}
              >
                Refresh Cache
              </Button>,
            )}
            <div className="sync-status">
              <div>
                <Pill tone={syncDone ? "blue" : "amber"}>
                  {syncDone
                    ? "Workspace up to date"
                    : "Back Online · Syncing (2/3)"}
                </Pill>
                <p>
                  {syncDone
                    ? "All 3 demo changes have been resolved."
                    : "RECONNECTED · 3 queued offline edits · 67% complete"}
                </p>
              </div>
              <Button
                variant="outline"
                disabled={syncDone}
                onClick={() => setSyncPaused(!syncPaused)}
              >
                {syncPaused ? "Resume" : "Pause"} Auto-Sync
              </Button>
              <Pill tone={syncDone ? "blue" : "coral"}>
                {syncDone ? "0 conflicts" : "1 Conflict Paused"}
              </Pill>
            </div>
            <div className="two-col">
              <section className="surface">
                <div className="section-title">
                  <h2>Your offline queue</h2>
                  <strong className="credit">{syncDone ? "100" : "67"}%</strong>
                </div>
                <progress max="3" value={syncDone ? 3 : 2} />
                {[
                  "Offline expense · Gion lunch",
                  "Activity comment · Day 2",
                  "Itinerary conflict · Day 1 (14:15)",
                ].map((text, i) => (
                  <div
                    key={text}
                    className={`queue-card ${
                      i === 2 && !syncDone ? "conflict" : ""
                    }`}
                  >
                    <span className="transfer-number">{i + 1}</span>
                    <div>
                      <strong>{text}</strong>
                      <p>
                        {i === 2 && !syncDone
                          ? "Your group changed the same activity while you were away."
                          : "Changes reconciled in this demo workspace."}
                      </p>
                    </div>
                    <Pill tone={i === 2 && !syncDone ? "amber" : "blue"}>
                      {i === 2 && !syncDone ? "Needs choice" : "Synced"}
                    </Pill>
                  </div>
                ))}
              </section>
              <section className="surface">
                <div className="section-title">
                  <h2>
                    {syncDone
                      ? "All caught up."
                      : "One little overlap to resolve."}
                  </h2>
                  <Icon name="route" />
                </div>
                {syncDone ? (
                  <Safeguard title="All changes synced in this demo">
                    <p>Your chosen version has been applied to the planner.</p>
                  </Safeguard>
                ) : (
                  <>
                    <p className="muted">
                      Choose which plan feels right for your group.
                    </p>
                    {[
                      [
                        "local",
                        "Your Offline Edit",
                        "Maruyama Park Stroll",
                        "14:15 · Outdoors · Rain risk",
                      ],
                      [
                        "remote",
                        "Remote Cloud Edit",
                        "A traditional tea ceremony",
                        "14:15 · Indoors · Recommended rain swap",
                      ],
                    ].map(([value, label, title, detail]) => (
                      <label
                        className={`choice-card conflict-choice ${
                          conflictChoice === value ? "chosen" : ""
                        }`}
                        key={value}
                      >
                        <input
                          type="radio"
                          name="conflict"
                          checked={conflictChoice === value}
                          onChange={() => setConflictChoice(value)}
                        />
                        <div>
                          <small>{label}</small>
                          <strong>{title}</strong>
                          <p>{detail}</p>
                        </div>
                      </label>
                    ))}
                    <Safeguard title="After resolving">
                      <p>
                        {conflictChoice === "remote"
                          ? "Indoor alternative · Route preview: 4.2 km · Weather risk removed."
                          : "Original park stroll · Route preview: 4.8 km · Rain warning retained."}{" "}
                        Metrics are illustrative.
                      </p>
                    </Safeguard>
                    <div className="modal-actions">
                      <Button
                        variant="outline"
                        disabled={syncPaused}
                        onClick={() => {
                          setActivities([
                            ...activities,
                            {
                              ...initialActivities[2],
                              id: Date.now(),
                              title: "Tea ceremony · Alternative",
                              category: "Culture",
                              rain: false,
                            },
                          ])
                          setSyncDone(true)
                          notify(
                            "Both plans kept as alternatives in the demo planner.",
                          )
                        }}
                      >
                        Keep both as alternatives
                      </Button>
                      <Button
                        disabled={syncPaused}
                        onClick={() => {
                          setActivities(
                            activities.map((a) =>
                              a.id === 3
                                ? conflictChoice === "remote"
                                  ? {
                                      ...a,
                                      title: "A traditional tea ceremony",
                                      location: "Gion Tea House, Kyoto",
                                      category: "Culture",
                                      rain: false,
                                    }
                                  : initialActivities[2]
                                : a,
                            ),
                          )
                          setSyncDone(true)
                          notify(
                            "Conflict resolved. Demo workspace is up to date.",
                          )
                        }}
                      >
                        Apply Choice & Sync <Icon name="arrow" size={15} />
                      </Button>
                    </div>
                    {syncPaused && (
                      <p className="field-error">
                        Resume auto-sync to apply your choice.
                      </p>
                    )}
                  </>
                )}
              </section>
            </div>
          </>
        )}
        <footer>
          <span className="footer-brand">
            <Icon name="pin" size={14} /> Made for the journey, together.
          </span>
          <span>
            Local interactive prototype <i /> Changes reset on refresh
          </span>
          <button onClick={() => setModal("studio")}>
            A little help planning? <Icon name="spark" size={13} />
          </button>
        </footer>
      </main>
      {modal === "studio" && (
        <Modal
          title="A new chapter, thoughtfully planned."
          eyebrow="TRIP FELLOW · PLANNING STUDIO"
          onClose={() => setModal("")}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const id = Date.now()
              const newTrip = {
                id,
                title: tripName,
                place: destination,
                dates: "Oct 12 – 14, 2024",
                budget: Number(budget),
                spent: 0,
                status: "Upcoming",
                badge: "Offline ready",
                image: "/images/kyoto.jpg",
                count: 4,
              }
              setTrips([...trips, newTrip])
              setTripId(id)
              setActivities(
                createMode === "AI Planning Assistant"
                  ? draft.filter((a) => selectedDraft.includes(a.id) && a.day < Number(duration))
                  : [],
              )
              setModal("")
              navigate("Planner")
              notify(
                createMode === "AI Planning Assistant"
                  ? "Selected draft activities imported into your local workspace."
                  : "Your empty trip workspace is ready.",
              )
            }}
          >
            <div className="modal-columns studio-columns">
              <div className="modal-pane">
                <Tabs
                  items={["Manual Empty Workspace", "AI Planning Assistant"]}
                  value={createMode}
                  onChange={setCreateMode}
                />
                <label>
                  Trip name
                  <input
                    required
                    value={tripName}
                    onChange={(e) => setTripName(e.target.value)}
                  />
                </label>
                <label>
                  Destination
                  <input
                    required
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                  />
                </label>
                <div className="form-two">
                  <label>
                    Duration
                    <select
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                    >
                      <option value="1">1 day</option>
                      <option value="2">2 days</option>
                      <option value="3">3 days</option>
                    </select>
                  </label>
                  <label>
                    Target budget (USD)
                    <input
                      type="number"
                      min="1"
                      required
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Pace & travel style
                  <select
                    value={style}
                    onChange={(e) => setStyle(e.target.value)}
                  >
                    <option>Slow & local</option>
                    <option>Culture & discovery</option>
                    <option>Food & hidden gems</option>
                    <option>Active & outdoors</option>
                  </select>
                </label>
                {createMode === "AI Planning Assistant" && (
                  <>
                    <label>A little more of what you love</label>
                    <div className="focus-tags">
                      {[
                        "Cultural Temples",
                        "Hidden Cafés",
                        "Street Food",
                        "Accessible Walk",
                      ].map((t) => (
                        <button
                          type="button"
                          className={focus.includes(t) ? "selected" : ""}
                          key={t}
                          onClick={() =>
                            setFocus(
                              focus.includes(t)
                                ? focus.filter((v) => v !== t)
                                : [...focus, t],
                            )
                          }
                        >
                          {focus.includes(t) && <Icon name="check" size={12} />}
                          {t}
                        </button>
                      ))}
                    </div>
                    <label>
                      Anything else on your mind?
                      <textarea
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        rows={3}
                      />
                    </label>
                    <div className="studio-status">
                      <Icon name="spark" size={15} />
                      <span>AI Studio · Illustrative draft</span>
                      <Pill tone="neutral">Demo</Pill>
                    </div>
                    <Button
                      variant="secondary"
                      icon="spark"
                      onClick={() => {
                        const next = initialActivities
                          .filter((a) => a.day < Number(duration))
                          .map((a) => ({
                            ...a,
                            id: a.id,
                            title:
                              focus.includes("Street Food") &&
                              a.category === "Food & drinks"
                                ? `Street food discoveries · ${destination.split(",")[0]}`
                                : a.title,
                            location: destination,
                            category: a.category,
                            cost: Math.round(
                              Number(budget) / Number(duration) / 4,
                            ),
                          }))
                        setDraft(next)
                        setSelectedDraft(next.map((a) => a.id))
                        notify(
                          "Sample draft regenerated from your selections. No AI API is connected.",
                        )
                      }}
                    >
                      Regenerate draft
                    </Button>
                    <p className="prototype-note">
                      Simulated suggestions, not live AI. Review all activities
                      before importing.
                    </p>
                  </>
                )}
              </div>
              <div className="modal-pane preview-pane">
                <div className="section-title">
                  <div>
                    <span className="eyebrow">
                      A GLIMPSE OF WHAT’S POSSIBLE
                    </span>
                    <h3>
                      {createMode === "AI Planning Assistant"
                        ? `AI-suggested ${duration}-day itinerary`
                        : "A fresh page, just for you."}
                    </h3>
                  </div>
                  <Pill>
                    Est.{" "}
                    {money(
                      draft
                        .filter(
                          (a) =>
                            selectedDraft.includes(a.id) &&
                            a.day < Number(duration),
                        )
                        .reduce((s, a) => s + a.cost, 0),
                    )}
                  </Pill>
                </div>
                {createMode === "AI Planning Assistant" ? (
                  <>
                    <div className="draft-list">
                      {Array.from({ length: Number(duration) }, (_, d) => (
                        <section className="draft-day" key={d}>
                          <h4>
                            Day {d + 1} <span>· {destination}</span>
                          </h4>
                          {draft
                            .filter((a) => a.day === d)
                            .map((a) => (
                              <label className="draft-activity" key={a.id}>
                                <input
                                  type="checkbox"
                                  checked={selectedDraft.includes(a.id)}
                                  onChange={() =>
                                    setSelectedDraft(
                                      selectedDraft.includes(a.id)
                                        ? selectedDraft.filter(
                                            (v) => v !== a.id,
                                          )
                                        : [...selectedDraft, a.id],
                                    )
                                  }
                                />
                                <time>{a.time}</time>
                                <div>
                                  <strong>{a.title}</strong>
                                  <small>
                                    {a.category} · {money(a.cost)}
                                  </small>
                                </div>
                              </label>
                            ))}
                        </section>
                      ))}
                    </div>
                    <div className="draft-counter">
                      <Icon name="check" size={15} />
                      {
                        draft.filter(
                          (a) =>
                            a.day < Number(duration) &&
                            selectedDraft.includes(a.id),
                        ).length
                      }{" "}
                      of {draft.filter((a) => a.day < Number(duration)).length}{" "}
                      activities selected<span>Preview before import</span>
                    </div>
                  </>
                ) : (
                  <div className="manual-preview">
                    <Icon name="calendar" size={48} />
                    <h3>Make room for your kind of adventure.</h3>
                    <p>
                      Start with an empty three-day board and add activities at
                      your own pace.
                    </p>
                  </div>
                )}
                <div className="modal-actions">
                  <Button variant="outline" onClick={() => setModal("")}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      createMode === "AI Planning Assistant" &&
                      !draft.some(
                        (a) =>
                          selectedDraft.includes(a.id) &&
                          a.day < Number(duration),
                      )
                    }
                  >
                    {createMode === "AI Planning Assistant"
                      ? "Import into Workspace"
                      : "Create Workspace"}{" "}
                    <Icon name="arrow" size={16} />
                  </Button>
                </div>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {modal === "expense" && (
        <Modal
          title="Add a shared expense"
          eyebrow="SHARED SPENDING · A LITTLE CLARITY FOR EVERYONE"
          onClose={() => setModal("")}
        >
          <form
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
                  receipt,
                  currency,
                  shares,
                  note: expenseNote,
                },
              ])
              setModal("")
              notify(
                `${money(converted)} added to the shared ledger. Balances recalculated.`,
              )
            }}
          >
            <div className="modal-columns">
              <div className="modal-pane">
                <label>
                  What was it for?
                  <input
                    autoFocus
                    required
                    value={expenseName}
                    onChange={(e) => setExpenseName(e.target.value)}
                    placeholder="e.g. A lovely lunch in Gion"
                  />
                </label>
                <div className="form-two">
                  <label>
                    Amount
                    <input
                      type="number"
                      min=".01"
                      step=".01"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </label>
                  <label>
                    Currency
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                    >
                      {["USD", "JPY", "EUR", "GBP"].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="fx-preview">
                  <div>
                    <Icon name="wallet" size={16} />
                    <strong>Exchange rate preview</strong>
                    <Pill tone="amber">Simulated</Pill>
                  </div>
                  <p>
                    1 {currency} = {rates[currency].toFixed(5)} USD
                  </p>
                  <h3>
                    ≈ {money(Number.isFinite(converted) ? converted : 0)}{" "}
                    <span>USD</span>
                  </h3>
                  <small>Illustrative rate · Not a live currency quote</small>
                </div>
                <label>
                  <span className="label-row">
                    Category
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryName("")
                        setEditingCategory("")
                        setModal("expense-category")
                      }}
                    >
                      + Custom
                    </button>
                  </span>
                  <select
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Paid by
                  <select
                    value={payer}
                    onChange={(e) => setPayer(e.target.value)}
                  >
                    {initialMembers.map((m) => (
                      <option key={m.name}>{m.name}</option>
                    ))}
                  </select>
                </label>
                <div className="form-two">
                  <label>
                    Date
                    <input
                      required
                      type="date"
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                    />
                  </label>
                  <label>
                    Optional note
                    <input
                      value={expenseNote}
                      onChange={(e) => setExpenseNote(e.target.value)}
                      placeholder="A little context…"
                    />
                  </label>
                </div>
                {splitMode !== "Equal Split" && (
                  <div className="info-banner">
                    Percentage equivalent
                    <p>
                      {shares
                        .map((v, i) =>
                          included[i]
                            ? `${initialMembers[i].name.split(" ")[0]} ${
                                converted
                                  ? ((v / converted) * 100).toFixed(1)
                                  : 0
                              }%`
                            : null,
                        )
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                )}
              </div>
              <div className="modal-pane">
                <div className="section-title">
                  <h3>Split among trip members</h3>
                  <span className="muted">Base USD</span>
                </div>
                <Tabs
                  items={["Equal Split", "Exact Amounts", "Percentages (%)"]}
                  value={splitMode}
                  onChange={changeSplit}
                />
                <div className="split-heading">
                  <span>{included.filter(Boolean).length} of 4 selected</span>
                  {splitMode !== "Equal Split" && (
                    <button type="button" onClick={autoBalance}>
                      Auto-balance
                    </button>
                  )}
                </div>
                <div className="split-members">
                  {initialMembers.map((m, i) => (
                    <div
                      className={`split-member ${
                        !included[i] ? "excluded" : ""
                      }`}
                      key={m.name}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Include ${m.name}`}
                        checked={included[i]}
                        onChange={() => {
                          setIncluded(
                            included.map((v, j) => (i === j ? !v : v)),
                          )
                          setAllocations(
                            allocations.map((v, j) => (i === j ? "0" : v)),
                          )
                        }}
                      />
                      <Avatar name={m.name} />
                      <div>
                        <strong>{m.name}</strong>
                        <small>
                          {!included[i]
                            ? "Excluded"
                            : splitMode === "Equal Split"
                              ? "Equal share"
                              : `${
                                  converted
                                    ? ((shares[i] / converted) * 100).toFixed(1)
                                    : 0
                                }% of total`}
                        </small>
                      </div>
                      {splitMode === "Equal Split" ? (
                        <b>{money(shares[i])}</b>
                      ) : (
                        <div className="share-input">
                          <span>
                            {splitMode === "Percentages (%)" ? "%" : "$"}
                          </span>
                          <input
                            type="number"
                            step=".01"
                            min="0"
                            disabled={!included[i]}
                            aria-label={`${m.name} ${
                              splitMode === "Percentages (%)"
                                ? "percentage"
                                : "share in USD"
                            }`}
                            value={allocations[i]}
                            onChange={(e) =>
                              setAllocations(
                                allocations.map((v, j) =>
                                  i === j ? e.target.value : v,
                                ),
                              )
                            }
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div
                  className={`allocation-status ${
                    allocationValid ? "valid" : "invalid"
                  }`}
                  role="status"
                >
                  <Icon name={allocationValid ? "check" : "wallet"} size={16} />
                  <div>
                    <strong>
                      Allocated {money(allocated)} of {money(converted)}
                    </strong>
                    <small>
                      {money(converted - allocated)} remaining
                      {splitMode === "Percentages (%)" &&
                        ` · ${allocations.reduce((s, v, i) => s + (included[i] ? Number(v) : 0), 0).toFixed(2)}% total`}
                    </small>
                  </div>
                </div>
                <Upload
                  label="Attach a receipt photo"
                  value={receipt}
                  onChange={setReceipt}
                />
                <div className="modal-actions">
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      setIncluded([true, true, true, true])
                      setSplitMode("Equal Split")
                    }}
                  >
                    Reset to Equal
                  </button>
                  <Button variant="outline" onClick={() => setModal("")}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={!allocationValid}>
                    {splitMode === "Equal Split"
                      ? "Convert & Add Expense"
                      : "Save Unequal Split"}{" "}
                    ({money(converted)}) <Icon name="arrow" size={14} />
                  </Button>
                </div>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {modal === "settle" && transfer && (
        <Modal
          title="One step closer to all square."
          eyebrow="PAYMENT VERIFICATION · MARK DEBT AS SETTLED"
          onClose={() => setModal("")}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (cents(Number(paymentAmount)) !== cents(transfer.amount))
                return
              setPayments([
                ...payments,
                {
                  id: Date.now(),
                  ...transfer,
                  method: paymentMethod,
                  date: paymentDate,
                  reference,
                  receipt: proof,
                },
              ])
              setModal("")
              notify(
                "Payment recorded locally. Net balances have been updated.",
              )
            }}
          >
            <div className="modal-columns">
              <div className="modal-pane">
                <div className="payment-summary">
                  <div>
                    <Avatar name={transfer.from} />
                    <Icon name="arrow" size={18} />
                    <Avatar name={transfer.to} />
                  </div>
                  <p>
                    {transfer.from} → {transfer.to}
                  </p>
                  <h2>{money(transfer.amount)}</h2>
                </div>
                <label>Payment method</label>
                <div className="focus-tags">
                  {["Bank Transfer", "Cash", "Revolut / Card", "Other"].map(
                    (m) => (
                      <button
                        type="button"
                        key={m}
                        className={paymentMethod === m ? "selected" : ""}
                        onClick={() => setPaymentMethod(m)}
                      >
                        {m}
                      </button>
                    ),
                  )}
                </div>
                <div className="form-two">
                  <label>
                    Settlement date
                    <input
                      type="date"
                      required
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                    />
                  </label>
                  <label>
                    Confirmed amount (USD)
                    <input
                      required
                      min=".01"
                      step=".01"
                      type="number"
                      value={paymentAmount}
                      onChange={(e) => setPaymentAmount(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Transfer reference / note
                  <input
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. Bank transfer reference"
                  />
                </label>
                <Upload
                  label="Payment screenshot (optional)"
                  value={proof}
                  onChange={setProof}
                />
              </div>
              <div className="modal-pane">
                <h3>Live net balance preview</h3>
                <p className="muted">
                  How this payment changes the group’s balances.
                </p>
                {[transfer.from, transfer.to].map((name) => {
                  const before =
                    settlement.balances.find((b) => b.name === name)?.net || 0
                  const after =
                    before +
                    (name === transfer.from
                      ? transfer.amount
                      : -transfer.amount)
                  return (
                    <div className="balance-diff" key={name}>
                      <div className="member-row">
                        <Avatar name={name} />
                        <strong>{name}</strong>
                      </div>
                      <div>
                        <span>{money(before)}</span>
                        <Icon name="arrow" />
                        <strong>{money(after)}</strong>
                        <Pill
                          tone={Math.abs(after) < 0.005 ? "blue" : "neutral"}
                        >
                          {Math.abs(after) < 0.005 ? "Settled" : "Remaining"}
                        </Pill>
                      </div>
                    </div>
                  )
                })}
                <Safeguard
                  tone="warning"
                  title={`${payments.length + 1} payment${
                    payments.length ? "s" : ""
                  } recorded after this step`}
                >
                  <p>
                    When every outstanding balance reaches zero, your group
                    earns the “All Settled” milestone.
                  </p>
                </Safeguard>
                <Safeguard title="A record, not a money transfer">
                  <p>
                    Confirm only after the payment has been received. You can
                    undo this record from the audit history.
                  </p>
                </Safeguard>
                {cents(Number(paymentAmount)) !== cents(transfer.amount) && (
                  <p className="field-error">
                    Confirmed amount must match {money(transfer.amount)}.
                  </p>
                )}
                <div className="modal-actions">
                  <Button variant="outline" onClick={() => setModal("")}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      cents(Number(paymentAmount)) !== cents(transfer.amount)
                    }
                  >
                    Mark {money(transfer.amount)} as Settled{" "}
                    <Icon name="arrow" size={14} />
                  </Button>
                </div>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {modal === "logout" && (
        <Modal
          title="Until the next adventure."
          eyebrow="SIGN OUT & SESSION SECURITY"
          onClose={() => setModal("")}
        >
          <div className="modal-columns">
            <div className="modal-pane">
              <div className="member-row">
                <Avatar />
                <div>
                  <strong>{profile.name}</strong>
                  <p>{isLeader ? "Trip Leader" : "Trip Member"} · Verified</p>
                </div>
              </div>
              <h3>Where would you like to sign out?</h3>
              {[
                [
                  "device",
                  "This device only",
                  "Chrome · Linux · Current session",
                ],
                ["all", "All active devices", "3 illustrative sessions"],
              ].map(([value, title, detail]) => (
                <label
                  className={`choice-card ${
                    logoutScope === value ? "chosen" : ""
                  }`}
                  key={value}
                >
                  <input
                    type="radio"
                    name="logout"
                    checked={logoutScope === value}
                    onChange={() => setLogoutScope(value)}
                  />
                  <div>
                    <strong>{title}</strong>
                    <small>{detail}</small>
                  </div>
                </label>
              ))}
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={clearCache}
                  onChange={(e) => setClearCache(e.target.checked)}
                />
                Clear local offline trip cache from this shared browser
              </label>
              <p className="prototype-note">
                Sessions and cache controls are simulated. This prototype only
                stores temporary in-memory state.
              </p>
            </div>
            <div className="modal-pane">
              <Safeguard tone="warning" title="Sync & data safety check passed">
                <p>
                  0 unsynced real items. Your prototype data resets when you
                  sign out.
                </p>
              </Safeguard>
              <h3>Active session devices</h3>
              {[
                "Chrome · Linux",
                "Safari · iPhone 15",
                "Chrome · iPad Air",
              ].map((d, i) => (
                <div className="device-row" key={d}>
                  <Icon name="shield" />
                  <span>
                    {d}
                    <small>
                      {i === 0 ? "Current device" : "Illustrative session"}
                    </small>
                  </span>
                  <Pill tone={i === 0 ? "blue" : "neutral"}>
                    {i === 0 ? "Current" : "Demo"}
                  </Pill>
                </div>
              ))}
              <div className="modal-actions">
                <Button variant="outline" onClick={() => setModal("")}>
                  Stay signed in
                </Button>
                <Button icon="logout" onClick={onSignOut}>
                  Sign Out Now <Icon name="arrow" size={15} />
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
      {(modal === "category" || modal === "expense-category") && (
        <Modal
          title={editingCategory ? "Edit category" : "A category of your own."}
          eyebrow="CUSTOM EXPENSE CATEGORIES"
          onClose={() =>
            setModal(modal === "expense-category" ? "expense" : "")
          }
        >
          <form
            className="simple-form"
            onSubmit={(e) => {
              e.preventDefault()
              const value = categoryName.trim()
              if (
                !value ||
                categories.some(
                  (c) =>
                    c.toLowerCase() === value.toLowerCase() &&
                    c !== editingCategory,
                )
              ) {
                notify("Choose a unique category name.")
                return
              }
              setCategories(
                editingCategory
                  ? categories.map((c) => (c === editingCategory ? value : c))
                  : [...categories, value],
              )
              if (editingCategory) {
                setExpenses(
                  expenses.map((e) =>
                    e.category === editingCategory
                      ? { ...e, category: value }
                      : e,
                  ),
                )
                if (category === editingCategory) setCategory(value)
              } else setCategory(value)
              setModal(modal === "expense-category" ? "expense" : "")
            }}
          >
            <label>
              Category name
              <input
                required
                maxLength={40}
                autoFocus
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                placeholder="e.g. Little luxuries"
              />
            </label>
            <div className="modal-actions">
              <Button
                variant="outline"
                onClick={() =>
                  setModal(modal === "expense-category" ? "expense" : "")
                }
              >
                Cancel
              </Button>
              <Button type="submit">Save category</Button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "activity" && (
        <Modal
          title="Make room for a little moment."
          eyebrow="ADD AN ACTIVITY"
          onClose={() => setModal("")}
        >
          <form
            className="simple-form"
            onSubmit={(e) => {
              e.preventDefault()
              setActivities([
                ...activities,
                {
                  id: Date.now(),
                  day: activityDay,
                  time: activityTime,
                  title: activityTitle,
                  location: activityLocation,
                  category: "Explore",
                  cost: 0,
                  comments: 0,
                },
              ])
              setActivityTitle("")
              setActivityLocation("")
              setModal("")
            }}
          >
            <label>
              What’s the plan?
              <input
                required
                autoFocus
                value={activityTitle}
                onChange={(e) => setActivityTitle(e.target.value)}
                placeholder="A slow morning at…"
              />
            </label>
            <label>
              Location tag
              <input
                required
                value={activityLocation}
                onChange={(e) => setActivityLocation(e.target.value)}
                placeholder="Place, neighborhood or address"
              />
            </label>
            <div className="form-two">
              <label>
                Day
                <select
                  value={activityDay}
                  onChange={(e) => setActivityDay(Number(e.target.value))}
                >
                  {[0, 1, 2].map((d) => (
                    <option key={d} value={d}>
                      Day {d + 1} · Oct {12 + d}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Time
                <input
                  required
                  type="time"
                  value={activityTime}
                  onChange={(e) => setActivityTime(e.target.value)}
                />
              </label>
            </div>
            <div className="modal-actions">
              <Button variant="outline" onClick={() => setModal("")}>
                Cancel
              </Button>
              <Button type="submit" icon="plus">
                Add to itinerary
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "profile" && (
        <Modal
          title="The little details, updated."
          eyebrow="EDIT PROFILE"
          onClose={() => setModal("")}
        >
          <form
            className="simple-form"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              setProfile({
                name: String(data.get("name")),
                email: String(data.get("email")),
              })
              setModal("")
              notify("Profile updated in this preview.")
            }}
          >
            <label>
              Full name
              <input name="name" required defaultValue={profile.name} />
            </label>
            <label>
              Email
              <input
                name="email"
                type="email"
                required
                defaultValue={profile.email}
              />
            </label>
            <div className="modal-actions">
              <Button variant="outline" onClick={() => setModal("")}>
                Cancel
              </Button>
              <Button type="submit">Save profile</Button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "password" && (
        <Modal
          title="A fresh password."
          eyebrow="ACCOUNT SECURITY · DEMO ONLY"
          onClose={() => setModal("")}
        >
          <form
            className="simple-form"
            onSubmit={(e) => {
              e.preventDefault()
              const d = new FormData(e.currentTarget)
              if (d.get("new") !== d.get("confirm")) {
                notify("Your new passwords don’t match.")
                return
              }
              setModal("")
              notify(
                "Password change simulated. No real credentials have been updated.",
              )
            }}
          >
            <label>
              Current password
              <input type="password" required minLength={8} />
            </label>
            <label>
              New password
              <input type="password" name="new" required minLength={8} />
            </label>
            <label>
              Confirm password
              <input type="password" name="confirm" required minLength={8} />
            </label>
            <div className="modal-actions">
              <Button variant="outline" onClick={() => setModal("")}>
                Cancel
              </Button>
              <Button type="submit">Update password</Button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "export" && (
        <Modal
          title="Your plans, wherever you go."
          eyebrow="EXPORT / IMPORT"
          onClose={() => setModal("")}
        >
          <div className="simple-form">
            <Safeguard title="Take a copy of the adventure">
              <p>
                Print a PDF from your browser or download an editable JSON
                itinerary.
              </p>
            </Safeguard>
            <div className="button-row">
              <Button variant="outline" icon="download" onClick={print}>
                Export PDF / Print
              </Button>
              <Button variant="secondary" icon="download" onClick={exportTrip}>
                Export JSON
              </Button>
              <Button onClick={() => importRef.current?.click()}>
                Import JSON
              </Button>
            </div>
            <input
              hidden
              ref={importRef}
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                try {
                  const data = JSON.parse(await file.text())
                  if (
                    !Array.isArray(data.activities) ||
                    data.activities.length > 200 ||
                    data.activities.some(
                      (a: Activity) =>
                        !Number.isInteger(a.id) ||
                        !Number.isInteger(a.day) ||
                        a.day < 0 ||
                        a.day > 2 ||
                        !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time) ||
                        typeof a.title !== "string" ||
                        typeof a.location !== "string" ||
                        typeof a.category !== "string" ||
                        !Number.isFinite(a.cost) ||
                        a.cost < 0 ||
                        !Number.isInteger(a.comments) ||
                        a.comments < 0,
                    ) ||
                    new Set(data.activities.map((a: Activity) => a.id)).size !==
                      data.activities.length
                  )
                    throw Error()
                  setActivities(data.activities)
                  setModal("")
                  notify("Itinerary imported from JSON into this preview.")
                } catch {
                  notify(
                    "Invalid itinerary. Import a Trip Fellow JSON export with valid activities.",
                  )
                }
                e.target.value = ""
              }}
            />
            <p className="prototype-note">
              Import replaces the current local itinerary. No file is uploaded.
            </p>
          </div>
        </Modal>
      )}
      {modal === "map" && (
        <Modal
          title="A little more of the scenic route."
          eyebrow="ROUTE OVERVIEW · ILLUSTRATIVE MAP"
          onClose={() => setModal("")}
        >
          <div className="simple-form">
            {routeMap}
            <div className="route-stops">
              {activities
                .filter((a) => a.day === 0)
                .map((a, i) => (
                  <div key={a.id}>
                    <span className="transfer-number">{i + 1}</span>
                    <strong>{a.title}</strong>
                    <small>{a.location}</small>
                  </div>
                ))}
            </div>
            <p className="prototype-note">
              Sample waypoints and metrics, not live directions. Verify your
              route before traveling.
            </p>
          </div>
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          <Icon name="check" size={18} />
          <span>{notice}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
    </div>
  )
}
