import { DashboardInvitation } from "@/pages/JoinTripPage";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { TripBuddiesView } from "@/components/buddies/TripBuddiesView";
import { ExpenseLedgerView } from "@/components/expenses/ExpenseLedgerView";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { TripNotificationsView } from "@/components/notifications/TripNotificationsView";
import { CreateTripChoiceModal } from "@/components/schedule/CreateTripChoiceModal";
import { isDialogBackdropEvent } from "@/components/schedule/ModalDialog";
import { TripExpensesPanel } from "@/components/expenses/TripExpensesPanel";
import { CreateTripModal } from "@/components/schedule/CreateTripModal";
import { ImportTripModal } from "@/components/schedule/ImportTripModal";
import { PlannerView } from "@/components/schedule/PlannerView";
import { AiCreateTripModal } from "@/components/ai/AiCreateTripModal";
import { AiPlannerView } from "@/components/ai/AiPlannerView";
import {
	ApiError,
	authApi,
	locationsApi,
	tripsApi,
	type AuthUser,
	type TripSummary,
} from "@/lib/api";
import { formatDateRange, formatMoney } from "@/lib/scheduleUtils";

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
];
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
];
type Expense = {
	id: number;
	name: string;
	category: string;
	payer: string;
	amount: number;
	date: string;
	receipt: string;
	currency: string;
	shares: number[];
	note?: string;
};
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
];
type Activity = {
	id: number;
	day: number;
	time: string;
	title: string;
	location: string;
	category: string;
	cost: number;
	rain?: boolean;
	comments: number;
};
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
];
type Payment = {
	id: number;
	from: string;
	to: string;
	amount: number;
	method: string;
	date: string;
	reference: string;
	receipt: string;
};
type Transfer = {
	from: string;
	to: string;
	amount: number;
};
const money = (n: number) =>
	new Intl.NumberFormat("en-US", {
		style: "currency",
		currency: "USD",
	}).format(n);
const cents = (n: number) => Math.round(n * 100);
function splitEqual(total: number, included: boolean[]) {
	const count = included.filter(Boolean).length;
	let remainder = cents(total) % count;
	return included.map((on) =>
		on && count
			? (Math.floor(cents(total) / count) + (remainder-- > 0 ? 1 : 0)) /
				100
			: 0,
	);
}
function splitPercentages(total: number, weights: number[]) {
	if (
		!Number.isFinite(total) ||
		weights.some((w) => !Number.isFinite(w) || w < 0)
	)
		return weights.map(() => 0);
	const raw = weights.map((w) => (cents(total) * w) / 100);
	const result = raw.map(Math.floor);
	if (Math.abs(weights.reduce((s, w) => s + w, 0) - 100) < 0.001) {
		const order = raw
			.map((value, index) => ({
				index,
				fraction: value - Math.floor(value),
			}))
			.sort((a, b) => b.fraction - a.fraction);
		const remaining = cents(total) - result.reduce((s, n) => s + n, 0);
		for (let i = 0; i < Math.min(remaining, order.length); i++)
			result[order[i].index]++;
	}
	return result.map((n) => n / 100);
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
			Math.abs(
				e.shares.reduce((a, b) => a + cents(b), 0) - cents(e.amount),
			) > 0,
	);
	if (invalid)
		return {
			error: true,
			balances: initialMembers.map((m) => ({ ...m, paid: 0, net: 0 })),
			transfers: [] as Transfer[],
		};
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
	}));
	const creditors = balances
		.filter((b) => b.net > 0)
		.map((b) => ({ name: b.name, remaining: cents(b.net) }))
		.sort((a, b) => b.remaining - a.remaining);
	const debtors = balances
		.filter((b) => b.net < 0)
		.map((b) => ({ name: b.name, remaining: -cents(b.net) }))
		.sort((a, b) => b.remaining - a.remaining);
	const transfers: Transfer[] = [];
	let d = 0,
		c = 0;
	while (d < debtors.length && c < creditors.length) {
		const value = Math.min(debtors[d].remaining, creditors[c].remaining);
		transfers.push({
			from: debtors[d].name,
			to: creditors[c].name,
			amount: value / 100,
		});
		debtors[d].remaining -= value;
		creditors[c].remaining -= value;
		if (!debtors[d].remaining) d++;
		if (!creditors[c].remaining) c++;
	}
	return { error: invalid, balances, transfers };
}
function Icon({ name, size = 18 }: { name: string; size?: number }) {
	const paths: Record<string, ReactNode> = {
		pin: (
			<>
				<path d='M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z' />
				<circle cx='12' cy='10' r='2.5' />
			</>
		),
		grid: (
			<>
				<rect x='3' y='3' width='7' height='7' rx='1.5' />
				<rect x='14' y='3' width='7' height='7' rx='1.5' />
				<rect x='3' y='14' width='7' height='7' rx='1.5' />
				<rect x='14' y='14' width='7' height='7' rx='1.5' />
			</>
		),
		arrow: <path d='M4 12h16m-6-6 6 6-6 6' />,
		plus: <path d='M12 5v14M5 12h14' />,
		check: <path d='m5 12 4 4L19 6' />,
		close: <path d='m6 6 12 12M6 18 18 6' />,
		calendar: (
			<>
				<rect x='3' y='5' width='18' height='16' rx='3' />
				<path d='M7 3v4m10-4v4M3 11h18' />
			</>
		),
		wallet: (
			<>
				<rect x='3' y='5' width='18' height='15' rx='3' />
				<path d='M16 11h5v5h-5zM5 5V3h13' />
			</>
		),
		people: (
			<>
				<circle cx='9' cy='8' r='3' />
				<path d='M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m3 10v-3a6 6 0 0 0-2-4' />
			</>
		),
		search: (
			<>
				<circle cx='10' cy='10' r='6' />
				<path d='m15 15 5 5' />
			</>
		),
		cloud: (
			<>
				<path d='M6 17a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5 5 0 0 1 0 11Z' />
				<path d='m8 21 1-2m5 2 1-2' />
			</>
		),
		spark: (
			<path d='m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z' />
		),
		download: (
			<>
				<path d='M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5' />
			</>
		),
		bell: (
			<>
				<path d='M5 17h14l-2-4V9A5 5 0 0 0 7 9v4l-2 4Zm5 3h4' />
			</>
		),
		user: (
			<>
				<circle cx='12' cy='8' r='4' />
				<path d='M4 21a8 8 0 0 1 16 0' />
			</>
		),
		logout: <path d='M9 4H4v16h5m4-13 5 5-5 5M8 12h12' />,
		shield: (
			<>
				<path d='m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z' />
				<path d='m8 12 3 3 5-6' />
			</>
		),
		chat: <path d='M21 11a8 8 0 0 1-8 8H7l-5 3 2-6a8 8 0 1 1 17-5Z' />,
		route: (
			<>
				<circle cx='5' cy='5' r='2' />
				<circle cx='19' cy='19' r='2' />
				<path d='M7 5h8a4 4 0 0 1 0 8H9a3 3 0 0 0 0 6h8' />
			</>
		),
	};
	return (
		<svg
			width={size}
			height={size}
			viewBox='0 0 24 24'
			fill='none'
			stroke='currentColor'
			strokeWidth='1.65'
			strokeLinecap='round'
			strokeLinejoin='round'
			aria-hidden='true'>
			{paths[name] || paths.grid}
		</svg>
	);
}
function Button({
	children,
	variant = "primary",
	icon,
	onClick,
	type = "button",
	disabled = false,
}: {
	children: ReactNode;
	variant?: string;
	icon?: string;
	onClick?: () => void;
	type?: "button" | "submit";
	disabled?: boolean;
}) {
	return (
		<button
			type={type}
			disabled={disabled}
			className={`btn btn-${variant}`}
			onClick={onClick}>
			{icon && <Icon name={icon} size={16} />}
			{children}
		</button>
	);
}
function Pill({
	children,
	tone = "blue",
}: {
	children: ReactNode;
	tone?: string;
}) {
	return (
		<span className={`pill pill-${tone}`}>
			<span className='status-dot' />
			{children}
		</span>
	);
}
function formatSessionDevice(userAgent?: string | null): string {
	const raw = (userAgent || "").trim();
	if (!raw) return "Browser session";
	if (!raw.startsWith("Mozilla/")) {
		return raw.length > 48 ? `${raw.slice(0, 47)}…` : raw;
	}
	const browser = raw.includes("Edg/")
		? "Microsoft Edge"
		: raw.includes("Firefox/")
			? "Firefox"
			: raw.includes("Chrome/")
				? "Chrome"
				: raw.includes("Safari/")
					? "Safari"
					: "Browser";
	const os = raw.includes("Windows")
		? "Windows"
		: raw.includes("iPhone")
			? "iPhone"
			: raw.includes("iPad")
				? "iPad"
				: raw.includes("Android")
					? "Android"
					: raw.includes("Mac OS")
						? "macOS"
						: raw.includes("Linux")
							? "Linux"
							: "";
	return os ? `${browser} on ${os}` : browser;
}
function Avatar({
	name = "Traveler",
	avatarUrl = null,
	small = false,
}: {
	name?: string;
	avatarUrl?: string | null;
	small?: boolean;
}) {
	const [imgFailed, setImgFailed] = useState(false);
	useEffect(() => {
		setImgFailed(false);
	}, [avatarUrl]);
	if (avatarUrl && !imgFailed) {
		return (
			<img
				src={avatarUrl}
				alt={name}
				title={name}
				onError={() => setImgFailed(true)}
				className={`avatar ${small ? "avatar-small" : ""}`}
				style={{ objectFit: "cover" }}
			/>
		);
	}
	const index = initialMembers.findIndex((m) => m.name === name);
	return (
		<span
			title={name}
			className={`avatar avatar-${Math.max(index, 0)} ${
				small ? "avatar-small" : ""
			}`}>
			{name
				.split(" ")
				.filter(Boolean)
				.map((n) => n[0])
				.join("")
				.slice(0, 2)
				.toUpperCase()}
		</span>
	);
}
function KPI({
	label,
	value,
	detail,
	icon,
	tone = "",
}: {
	label: string;
	value: string;
	detail: string;
	icon: string;
	tone?: string;
}) {
	return (
		<section className={`kpi ${tone}`}>
			<div className='kpi-top'>
				<span>{label}</span>
				<Icon name={icon} />
			</div>
			<h2>{value}</h2>
			<p>{detail}</p>
		</section>
	);
}
function Safeguard({
	children,
	tone = "info",
	title,
}: {
	children: ReactNode;
	tone?: string;
	title: string;
}) {
	return (
		<div className={`safeguard ${tone}`}>
			<Icon name={tone === "warning" ? "bell" : "shield"} size={19} />
			<div>
				<strong>{title}</strong>
				<div>{children}</div>
			</div>
		</div>
	);
}
function Modal({
	title,
	eyebrow,
	children,
	onClose,
}: {
	title: string;
	eyebrow: string;
	children: ReactNode;
	onClose: () => void;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const mouseDownOnBackdropRef = useRef<boolean | null>(null);
	useEffect(() => {
		const dialog = ref.current;
		const previous = document.activeElement as HTMLElement;
		dialog?.showModal();
		return () => {
			dialog?.close();
			previous?.focus();
		};
	}, []);
	return (
		<dialog
			ref={ref}
			className='modal'
			onCancel={(e) => {
				e.preventDefault();
				onClose();
			}}
			onMouseDown={(e) => {
				mouseDownOnBackdropRef.current = isDialogBackdropEvent(
					ref.current,
					e,
				);
			}}
			onClick={(e) => {
				const startedInside = mouseDownOnBackdropRef.current === false;
				mouseDownOnBackdropRef.current = null;
				if (!startedInside && isDialogBackdropEvent(ref.current, e)) {
					onClose();
				}
			}}>
			<div data-testid='modal-surface' className='modal-surface-inner'>
				<div className='modal-header'>
					<div>
						<span className='eyebrow'>{eyebrow}</span>
						<h2>{title}</h2>
					</div>
					<button
						type='button'
						className='icon-btn'
						aria-label='Close dialog'
						onClick={onClose}>
						<Icon name='close' />
					</button>
				</div>
				{children}
			</div>
		</dialog>
	);
}
function Upload({
	label,
	value,
	onChange,
}: {
	label: string;
	value: string;
	onChange: (s: string) => void;
}) {
	return (
		<label className='upload'>
			<Icon name={value ? "check" : "download"} size={23} />
			<strong>{value || label}</strong>
			<small>
				{value
					? "Attached locally · Click to replace"
					: "JPG, PNG or HEIC · Optional"}
			</small>
			<input
				type='file'
				accept='image/*'
				onChange={(e) => onChange(e.target.files?.[0]?.name || "")}
			/>
		</label>
	);
}
function Tabs({
	items,
	value,
	onChange,
}: {
	items: string[];
	value: string;
	onChange: (s: string) => void;
}) {
	return (
		<div className='segments'>
			{items.map((item) => (
				<button
					type='button'
					key={item}
					className={value === item ? "selected" : ""}
					onClick={() => onChange(item)}>
					{item}
				</button>
			))}
		</div>
	);
}
function downloadJSON(name: string, data: unknown) {
	const url = URL.createObjectURL(
		new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
	);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	URL.revokeObjectURL(url);
}

export function WorkspaceScreen({
	user,
	isSigningOut = false,
	onUserUpdated,
	onSignOut,
	onAccountDeleted,
}: {
	user?: AuthUser | null;
	isSigningOut?: boolean;
	onUserUpdated?: (user: AuthUser) => void;
	onSignOut: (scope?: "current" | "all") => void;
	onAccountDeleted?: () => void;
}) {
	const queryClient = useQueryClient();
	const routerNavigate = useNavigate();
	const location = useLocation();
	const { tripCode } = useParams<{ tripCode?: string }>();
	const avatarMenuTriggerRef = useRef<HTMLButtonElement>(null);
	const tripSearchInputRef = useRef<HTMLInputElement>(null);
	const [subScreen, setSubScreen] = useState(""),
		[menu, setMenu] = useState(false),
		[modal, setModal] = useState(""),
		[notice, setNotice] = useState("");
	const [activeTripId, setActiveTripId] = useState<string | null>(null),
		[members, setMembers] = useState(initialMembers),
		[expenses, setExpenses] = useState(initialExpenses),
		[payments, setPayments] = useState<Payment[]>([]),
		[activities, setActivities] = useState(initialActivities);
	const [filter, setFilter] = useState("All"),
		[search, setSearch] = useState(""),
		[tripPage, setTripPage] = useState(1),
		[expenseView, setExpenseView] = useState("Shared Ledger"),
		[categories, setCategories] = useState([
			"Food & drinks",
			"Transport",
			"Accommodation",
			"Activities",
		]),
		[categoryName, setCategoryName] = useState(""),
		[editingCategory, setEditingCategory] = useState("");
	const [profile, setProfile] = useState({
			name: user?.full_name || "Traveler",
			email: user?.email || "traveler@tripfellow.com",
			bio: user?.bio || "",
			avatarUrl: user?.avatar_url || "",
		}),
		[editName, setEditName] = useState(user?.full_name || "Traveler"),
		[editBio, setEditBio] = useState(user?.bio || ""),
		[editAvatarUrl, setEditAvatarUrl] = useState(user?.avatar_url || ""),
		[profileFormError, setProfileFormError] = useState(""),
		[currentPasswordInput, setCurrentPasswordInput] = useState(""),
		[newPasswordInput, setNewPasswordInput] = useState(""),
		[confirmPasswordInput, setConfirmPasswordInput] = useState(""),
		[passwordFormError, setPasswordFormError] = useState(""),
		[preferences, setPreferences] = useState([
			Boolean(user?.notification_preferences?.trip_updates ?? true),
			Boolean(user?.notification_preferences?.weather_alerts ?? true),
			Boolean(user?.notification_preferences?.email_inspiration ?? false),
		]),
		[homeCurrency, setHomeCurrency] = useState(
			String(user?.travel_preferences?.home_currency || "VND"),
		),
		[timezone, setTimezone] = useState(
			String(user?.travel_preferences?.timezone || "Asia/Ho_Chi_Minh"),
		),
		[invite, setInvite] = useState(""),
		[invites, setInvites] = useState<string[]>([]);
	const [transfer, setTransfer] = useState<Transfer | null>(null),
		[paymentMethod, setPaymentMethod] = useState("Bank Transfer"),
		[paymentAmount, setPaymentAmount] = useState(""),
		[paymentDate, setPaymentDate] = useState("2024-10-14"),
		[reference, setReference] = useState(""),
		[proof, setProof] = useState("");
	const [successor, setSuccessor] = useState("Jamie Lin"),
		[exitMode, setExitMode] = useState("leave"),
		[notifyCrew, setNotifyCrew] = useState(true),
		[deletePassword, setDeletePassword] = useState(""),
		[deletePhrase, setDeletePhrase] = useState(""),
		[deleteConfirm, setDeleteConfirm] = useState(false),
		[showDeletePassword, setShowDeletePassword] = useState(false),
		[leaderHandoffMode, setLeaderHandoffMode] = useState<
			"" | "manual" | "random"
		>(""),
		[leaderAssignments, setLeaderAssignments] = useState<
			Record<string, string>
		>({}),
		[deleteError, setDeleteError] = useState(""),
		[logoutScope, setLogoutScope] = useState<"current" | "all">("current"),
		[clearCache, setClearCache] = useState(false);
	const [syncDone, setSyncDone] = useState(false),
		[syncPaused, setSyncPaused] = useState(false),
		[conflictChoice, setConflictChoice] = useState("remote");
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
		[allocations, setAllocations] = useState(["0", "0", "0", "0"]);

	const {
		data: trips = [],
		isLoading: isLoadingTrips,
		isError: isErrorTrips,
		isFetching: isFetchingTrips,
		refetch: refetchTrips,
	} = useQuery({
		queryKey: ["trips"],
		queryFn: () => tripsApi.list(),
	});
	const { data: destinations = [] } = useQuery({
		queryKey: ["locations", "destinations"],
		queryFn: locationsApi.getDestinations,
	});
	const { data: myPendingInvites = [] } = useQuery({
		queryKey: ["my-invitations"],
		queryFn: tripsApi.listMyInvitations,
		refetchInterval: 15000,
		refetchOnWindowFocus: true,
	});
	const { data: activeSessions = [], isLoading: isLoadingSessions } = useQuery({
		queryKey: ["auth", "sessions"],
		queryFn: authApi.getSessions,
		enabled: Boolean(user),
	});
	const {
		data: deletionGuard,
		isLoading: isLoadingDeletionGuard,
		isError: isErrorDeletionGuard,
	} = useQuery({
		queryKey: ["auth", "deletion-check"],
		queryFn: authApi.getDeletionCheck,
		enabled: Boolean(user),
	});
	const updateProfileMutation = useMutation({
		mutationFn: authApi.updateMe,
		onSuccess: (updated) => {
			setProfile({
				name: updated.full_name,
				email: updated.email,
				bio: updated.bio || "",
				avatarUrl: updated.avatar_url || "",
			});
			onUserUpdated?.(updated);
			queryClient.setQueryData(["auth", "me"], updated);
			setProfileFormError("");
			setModal("");
			notify("Profile updated and saved.");
		},
		onError: (err) => {
			setProfileFormError(
				err instanceof ApiError
					? err.message
					: "Unable to save profile right now.",
			);
		},
	});
	const updatePreferencesMutation = useMutation({
		mutationFn: authApi.updateMe,
		onSuccess: (updated) => {
			onUserUpdated?.(updated);
			queryClient.setQueryData(["auth", "me"], updated);
			notify("Preferences saved to your account.");
		},
		onError: (err) => {
			notify(
				err instanceof ApiError
					? err.message
					: "Unable to save preferences.",
			);
		},
	});
	const changePasswordMutation = useMutation({
		mutationFn: authApi.changePassword,
		onSuccess: (res) => {
			setCurrentPasswordInput("");
			setNewPasswordInput("");
			setConfirmPasswordInput("");
			setPasswordFormError("");
			setModal("");
			notify(res.message);
		},
		onError: (err) => {
			setPasswordFormError(
				err instanceof ApiError
					? err.message
					: "Unable to update password right now.",
			);
		},
	});
	const deleteAccountMutation = useMutation({
		mutationFn: authApi.deleteMe,
		onSuccess: () => {
			setDeleteError("");
			if (onAccountDeleted) {
				onAccountDeleted();
			} else {
				onSignOut("all");
			}
		},
		onError: (err) => {
			setDeleteError(
				err instanceof ApiError
					? err.message
					: "Unable to delete account right now.",
			);
		},
	});
	const acceptInviteMutation = useMutation({
		mutationFn: (token: string) => tripsApi.joinByInvite(token),
		onSuccess: (joined) => {
			if (!("trip_id" in joined)) return;
			queryClient.invalidateQueries({ queryKey: ["my-invitations"] });
			queryClient.invalidateQueries({ queryKey: ["trips"] });
			queryClient.setQueryData(["trip", joined.trip_id], joined);
			queryClient.setQueryData(["trip", joined.trip_code], joined);
			setActiveTripId(joined.trip_id);
			notify(`Joined "${joined.title}" as a Trip Member!`);
			routerNavigate(`/trip/${joined.trip_code}`);
		},
		onError: (err) => {
			notify(
				err instanceof Error ? err.message : "Could not join this trip.",
			);
		},
	});
	const declineInviteMutation = useMutation({
		mutationFn: (invitationId: string) =>
			tripsApi.declineMyInvitation(invitationId),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["my-invitations"] });
			notify("Invitation declined.");
		},
		onError: (err) => notify(err.message),
	});

	const notify = (s: string) => setNotice(s);
	useEffect(() => {
		if (user) {
			setProfile({
				name: user.full_name,
				email: user.email,
				bio: user.bio || "",
				avatarUrl: user.avatar_url || "",
			});
			setPreferences([
				Boolean(user.notification_preferences?.trip_updates ?? true),
				Boolean(user.notification_preferences?.weather_alerts ?? true),
				Boolean(user.notification_preferences?.email_inspiration ?? false),
			]);
			if (user.travel_preferences?.home_currency) {
				setHomeCurrency(String(user.travel_preferences.home_currency));
			}
			if (user.travel_preferences?.timezone) {
				setTimezone(String(user.travel_preferences.timezone));
			}
		}
	}, [user]);
	useEffect(() => {
		if (!activeTripId && trips.length > 0) {
			setActiveTripId(trips[0].trip_id);
		} else if (
			activeTripId &&
			!isFetchingTrips &&
			trips.length > 0 &&
			!trips.some((t) => t.trip_id === activeTripId)
		) {
			setActiveTripId(trips[0].trip_id);
		}
	}, [trips, activeTripId, isFetchingTrips]);
	const baseScreen = location.pathname.startsWith("/trip/")
		? location.pathname.endsWith("/expenses")
			? "Expenses"
			: location.pathname.endsWith("/buddies")
				? "Travel Buddies"
				: location.pathname.endsWith("/notifications")
					? "Notifications"
					: "Planner"
		: location.pathname === "/trip"
			? "My Trips"
			: location.pathname === "/ai-planner"
				? "AI Planner"
				: location.pathname === "/profile"
					? "Profile"
					: "Dashboard";
	const screen = subScreen || baseScreen;

	useEffect(() => {
		setSubScreen("");
		setMenu(false);
		const params = new URLSearchParams(location.search);
		const inviteParam = params.get("invite");
		if (inviteParam && inviteParam.trim() && inviteParam !== "kyoto-demo") {
			routerNavigate(`/join/${encodeURIComponent(inviteParam.trim())}`, {
				replace: true,
			});
		}
	}, [location.pathname, location.search, routerNavigate]);

	useEffect(() => {
		if (!notice) return;
		const id = setTimeout(() => setNotice(""), 5000);
		return () => clearTimeout(id);
	}, [notice]);

	useEffect(() => {
		if (!menu) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				setMenu(false);
				avatarMenuTriggerRef.current?.focus();
			}
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [menu]);

	useEffect(() => {
		if (screen !== "My Trips" || modal) return;
		const handleShortcut = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
				event.preventDefault();
				tripSearchInputRef.current?.focus();
			}
		};
		window.addEventListener("keydown", handleShortcut);
		return () => window.removeEventListener("keydown", handleShortcut);
	}, [screen, modal]);

	const matchedUrlTrip = tripCode
		? trips.find(
				(t) => t.trip_code === tripCode || t.trip_id === tripCode,
			) || null
		: null;
	const activeTrip = tripCode
		? matchedUrlTrip
		: trips.find((t) => t.trip_id === activeTripId) || trips[0] || null;
	const targetTripRef = tripCode || activeTrip?.trip_id || "";
	const trip = activeTrip
		? { id: activeTrip.trip_id, title: activeTrip.title }
		: { id: "demo", title: initialTrips[0].title };
	const total = expenses.reduce((s, e) => s + e.amount, 0),
		settlement = calculateSettlement(expenses, payments);
	const myBalance = settlement.balances[0]?.net || 0;
	const leader = members.find((m) => m.role === "Trip Leader")?.name;
	const isLeader = leader === "Alex Morgan";
	const rates: Record<string, number> = {
		USD: 1,
		JPY: 0.00659,
		EUR: 1.08,
		GBP: 1.27,
	};
	const converted = Math.round(Number(amount) * rates[currency] * 100) / 100;
	const equalShares = splitEqual(converted, included);
	const shares =
		splitMode === "Equal Split"
			? equalShares
			: splitMode === "Percentages (%)"
				? splitPercentages(
						converted,
						allocations.map((v, i) =>
							included[i] ? Number(v) : 0,
						),
					)
				: allocations.map((v, i) => (included[i] ? Number(v) : 0));
	const allocated = shares.reduce((s, v) => s + cents(v), 0) / 100;
	const allocationValid =
		Number.isFinite(converted) &&
		converted > 0 &&
		included.some(Boolean) &&
		shares.every((v) => Number.isFinite(v) && v >= 0) &&
		cents(allocated) === cents(converted) &&
		(splitMode !== "Percentages (%)" ||
			Math.abs(
				allocations.reduce(
					(s, v, i) => s + (included[i] ? Number(v) : 0),
					0,
				) - 100,
			) < 0.001);
	const navigate = (s: string) => {
		setSearch("");
		setMenu(false);
		const targetCode =
			tripCode || activeTrip?.trip_code || activeTrip?.trip_id;
		if (s === "Dashboard" || s === "Overview") {
			setSubScreen("");
			routerNavigate("/dashboard");
			return;
		}
		if (s === "My Trips") {
			setSubScreen("");
			routerNavigate("/trip");
			return;
		}
		if (s === "AI Planner") {
			setSubScreen("");
			routerNavigate("/ai-planner");
			return;
		}
		if (s === "Profile") {
			setSubScreen("");
			routerNavigate("/profile");
			return;
		}
		if (s === "Planner") {
			setSubScreen("");
			routerNavigate(targetCode ? `/trip/${targetCode}` : "/trip");
			return;
		}
		if (s === "Expenses") {
			setSubScreen("");
			routerNavigate(
				targetCode ? `/trip/${targetCode}/expenses` : "/trip",
			);
			return;
		}
		if (s === "Travel Buddies") {
			setSubScreen("");
			routerNavigate(
				targetCode ? `/trip/${targetCode}/buddies` : "/trip",
			);
			return;
		}
		if (s === "Notifications") {
			setSubScreen("");
			routerNavigate(
				targetCode ? `/trip/${targetCode}/notifications` : "/trip",
			);
			return;
		}
		setSubScreen(s);
	};
	const openTrip = (idOrCode: string) => {
		const found = trips.find(
			(t) => t.trip_id === idOrCode || t.trip_code === idOrCode,
		);
		if (found) setActiveTripId(found.trip_id);
		const code = found?.trip_code || idOrCode;
		setSubScreen("");
		setSearch("");
		routerNavigate(`/trip/${code}`);
	};
	const primaryCurrency = trips[0]?.base_currency || "VND";
	const primaryCurrencyTrips = trips.filter(
		(t) => t.base_currency === primaryCurrency,
	);
	const combinedBudget = primaryCurrencyTrips.reduce(
		(sum, t) => sum + Number(t.total_budget || 0),
		0,
	);
	const combinedMySpent = primaryCurrencyTrips.reduce(
		(sum, t) => sum + Number(t.my_spent || 0),
		0,
	);
	const totalPlannedActivities = trips.reduce(
		(sum, t) => sum + t.activity_count,
		0,
	);
	const totalScheduledDays = trips.reduce(
		(sum, t) => sum + t.duration_days,
		0,
	);
	const todayStr = new Date().toISOString().slice(0, 10);
	const getTripStatus = (t: TripSummary): "Ongoing" | "Upcoming" | "Past" => {
		if (t.start_date <= todayStr && todayStr <= t.end_date) {
			return "Ongoing";
		}
		if (t.end_date < todayStr) {
			return "Past";
		}
		return "Upcoming";
	};
	const upcomingTrips = trips
		.filter((t) => getTripStatus(t) === "Upcoming")
		.sort((a, b) => a.start_date.localeCompare(b.start_date));
	const ongoingTrips = trips
		.filter((t) => getTripStatus(t) === "Ongoing")
		.sort((a, b) => a.start_date.localeCompare(b.start_date));
	const nextUpcomingTrip = ongoingTrips[0] || upcomingTrips[0] || trips[0] || null;
	const filteredTrips = trips.filter(
		(t) =>
			(filter === "All" || filter === getTripStatus(t)) &&
			`${t.title} ${t.destination}`
				.toLowerCase()
				.includes(search.toLowerCase()),
	);
	const TRIPS_PER_PAGE = 5;
	const totalTripPages = Math.max(
		1,
		Math.ceil(filteredTrips.length / TRIPS_PER_PAGE),
	);
	const safeTripPage = Math.min(tripPage, totalTripPages);
	const paginatedTrips = filteredTrips.slice(
		(safeTripPage - 1) * TRIPS_PER_PAGE,
		safeTripPage * TRIPS_PER_PAGE,
	);
	const changeSplit = (mode: string) => {
		setSplitMode(mode);
		setAllocations(
			mode === "Percentages (%)"
				? included.map((v, i) =>
						v
							? String(
									i === included.lastIndexOf(true)
										? 100 -
												(Math.floor(
													10000 /
														included.filter(Boolean)
															.length,
												) /
													100) *
													(included.filter(Boolean)
														.length -
														1)
										: Math.floor(
												10000 /
													included.filter(Boolean)
														.length,
											) / 100,
								)
							: "0",
					)
				: equalShares.map(String),
		);
	};
	const autoBalance = () => {
		const last = included.lastIndexOf(true);
		if (last < 0) return;
		const target = splitMode === "Percentages (%)" ? 100 : converted;
		const sum = allocations.reduce(
			(s, v, i) => s + (included[i] && i !== last ? Number(v) : 0),
			0,
		);
		setAllocations(
			allocations.map((v, i) =>
				i === last ? Math.max(0, target - sum).toFixed(2) : v,
			),
		);
	};
	const print = () => window.print();
	const openExpense = () => {
		setExpenseName("");
		setModal("expense");
	};
	const copyLink = async () => {
		try {
			await navigator.clipboard.writeText(
				`${window.location.origin}/?invite=kyoto-demo`,
			);
			notify(
				"Demo invitation link copied. No live invitations are sent.",
			);
		} catch {
			notify(
				"Clipboard unavailable. Select and copy the invitation link.",
			);
		}
	};
	const heading = (
		eyebrow: string,
		title: string,
		description: string,
		action?: ReactNode,
	) => (
		<div className='page-heading'>
			<div>
				{eyebrow && <div className='eyebrow'>{eyebrow}</div>}
				<h1>{title}</h1>
				{description && <p>{description}</p>}
			</div>
			{action}
		</div>
	);
	const categoryControls = (
		<>
			<div className='category-chips'>
				{categories.map((c) => (
					<span key={c}>
						{c}
						<button
							aria-label={`Edit ${c}`}
							onClick={() => {
								setEditingCategory(c);
								setCategoryName(c);
								setModal("category");
							}}>
							Edit
						</button>
						<button
							aria-label={`Delete ${c}`}
							onClick={() => {
								setCategories(
									categories.filter((v) => v !== c),
								);
								if (category === c)
									setCategory(
										categories.find((v) => v !== c) || "",
									);
								notify(
									"Category removed. Existing expenses retain their category.",
								);
							}}>
							×
						</button>
					</span>
				))}
			</div>
			<Button
				variant='secondary'
				icon='plus'
				onClick={() => {
					setCategoryName("");
					setEditingCategory("");
					setModal("category");
				}}>
				New category
			</Button>
		</>
	);
	return (
		<div className='app'>
			<header className='top-navbar'>
				<button
					type='button'
					className='brand'
					onClick={() => navigate("Dashboard")}>
					<span className='brand-mark'>
						<Icon name='pin' size={24} />
					</span>
					trip fellow.
				</button>
				<nav aria-label='Main navigation'>
					{[
						["Dashboard", "grid"],
						["My Trips", "calendar"],
						["Profile", "user"],
					].map(([item, icon]) => {
						const isActive =
							screen === item ||
							([
								"Planner",
								"Expenses",
								"Travel Buddies",
								"Notifications",
								"Leave Trip",
								"Sync Center",
							].includes(screen) &&
								item === "My Trips") ||
							(screen === "Delete Account" && item === "Profile");
						return (
							<button
								type='button'
								key={item}
								className={isActive ? "active" : ""}
								aria-current={isActive ? "page" : undefined}
								onClick={() => navigate(item)}>
								<Icon name={icon} size={15} />
								<span>
									{item}
									{item === "My Trips" && (
										<small>{trips.length}</small>
									)}
								</span>
							</button>
						);
					})}
				</nav>
				<div className='nav-actions'>
					<NotificationBell
						invitations={myPendingInvites}
						responding={acceptInviteMutation.isPending || declineInviteMutation.isPending}
						onAccept={(token) => acceptInviteMutation.mutate(token)}
						onDecline={(id) => declineInviteMutation.mutate(id)}
						trips={trips}
						onNavigateToTripNotifications={(code) => {
							setSubScreen("");
							setMenu(false);
							routerNavigate(`/trip/${code}/notifications`);
						}}
						onNotify={notify}
					/>
					<div className='avatar-menu'>
						<button
							ref={avatarMenuTriggerRef}
							type='button'
							className='avatar-trigger'
							aria-label='Open account menu'
							aria-expanded={menu}
							aria-haspopup='true'
							onClick={() => setMenu(!menu)}>
							<Avatar name={profile.name} avatarUrl={profile.avatarUrl} />
						</button>
						{menu && (
							<>
								<button
									type='button'
									className='menu-scrim'
									aria-label='Close account menu'
									onClick={() => setMenu(false)}
								/>
								<div
									className='account-menu'
									aria-label='Account options'>
									<div>
										<strong>{profile.name}</strong>
										<small>{profile.email}</small>
									</div>
									<button
										type='button'
										onClick={() => navigate("Profile")}>
										<Icon name='user' />
										Profile &amp; Preferences
									</button>
									<button
										type='button'
										onClick={() => {
											setMenu(false);
											setModal("logout");
										}}>
										<Icon name='shield' />
										Active Sessions{" "}
										<span className='account-menu-count'>
											{activeSessions.length || 1}
										</span>
									</button>
									<button
										type='button'
										className='danger-text'
										onClick={() => {
											setMenu(false);
											setModal("logout");
										}}>
										<Icon name='logout' />
										Sign Out
									</button>
								</div>
							</>
						)}
					</div>
				</div>
			</header>
			<main
				className={screen === "Planner" ? "main planner-main" : "main"}>
				{[
					"Planner",
					"Expenses",
					"Travel Buddies",
					"Notifications",
				].includes(screen) &&
					(activeTrip || tripCode) && (
						<div className='expense-subnav trip-workspace-bar'>
							<div className='trip-workspace-crumb'>
								<button
									type='button'
									className='text-button'
									onClick={() => navigate("My Trips")}>
									← My Trips
								</button>
								<span
									className='trip-workspace-sep'
									aria-hidden='true'>
									/
								</span>
								<strong
									className='trip-workspace-title'
									title={
										activeTrip?.title || "Trip Workspace"
									}>
									{activeTrip?.title || "Trip Workspace"}
								</strong>
								{(activeTrip?.trip_code || tripCode) && (
									<span className='pill pill-blue'>
										Code:{" "}
										{activeTrip?.trip_code || tripCode}
									</span>
								)}
							</div>
							<div
								className='segments trip-tab-segments'
								role='tablist'
								aria-label='Trip sections'>
								{(
									[
										["Planner", "Planner"],
										["Expenses", "Expenses"],
										["Travel Buddies", "Travel Buddies"],
										["Notifications", "Notifications"],
									] as const
								).map(([tabKey, tabLabel]) => (
									<button
										key={tabKey}
										type='button'
										role='tab'
										aria-selected={screen === tabKey}
										className={
											screen === tabKey ? "selected" : ""
										}
										onClick={() => navigate(tabKey)}>
										{tabLabel}
									</button>
								))}
							</div>
						</div>
					)}
				{(screen === "My Trips" || screen === "Dashboard") && (
					<>
						{screen === "Dashboard"
							? heading(
									"",
									"Dashboard",
									`Welcome back, ${profile.name.split(" ")[0] || profile.name}.`,
									<div className='heading-actions'>
										<Button
											variant='outline'
											onClick={() => navigate("My Trips")}>
											View My Trips{" "}
											<Icon name='arrow' size={14} />
										</Button>
										<Button
											icon='plus'
											onClick={() => setModal("studio")}>
											Create Trip
										</Button>
									</div>,
								)
							: heading(
									"",
									"My Trips",
									"",
									<div className='trips-heading-controls'>
										<div className='search-field'>
											<Icon name='search' size={17} />
											<input
												ref={tripSearchInputRef}
												aria-label='Search trips'
												placeholder='Search destinations, trips…'
												value={search}
												onChange={(e) => {
													setSearch(e.target.value);
													setTripPage(1);
												}}
											/>
											{search ? (
												<button
													type='button'
													className='search-clear-btn'
													aria-label='Clear search'
													onClick={() => {
														setSearch("");
														setTripPage(1);
														tripSearchInputRef.current?.focus();
													}}>
													<Icon
														name='close'
														size={14}
													/>
												</button>
											) : (
												<kbd>⌘ K</kbd>
											)}
										</div>
										<Button
											icon='plus'
											onClick={() => setModal("studio")}>
											Create Trip
										</Button>
									</div>,
								)}
						{screen === "Dashboard" && <DashboardInvitation />}
						{myPendingInvites.length > 0 && (
							<section className='surface pending-invites-card'>
								<div className='section-title'>
									<h2 role='status'>
										You have {myPendingInvites.length}{" "}
										pending trip{" "}
										{myPendingInvites.length === 1
											? "invitation"
											: "invitations"}
									</h2>
									<Pill tone='amber'>Invited by Email</Pill>
								</div>
								<div className='pending-invites-list'>
									{myPendingInvites.map((inv) => {
										const inviteBusy =
											acceptInviteMutation.isPending ||
											declineInviteMutation.isPending;
										return (
											<div
												key={inv.invitation_id}
												className='member-row pending-invite-row'>
												<div>
													<strong>{inv.title}</strong>
													<p className='muted'>
														{inv.destination} ·{" "}
														{formatDateRange(
															inv.start_date,
															inv.end_date,
														)}{" "}
														· Invited by{" "}
														<strong>
															{inv.inviter_name}
														</strong>
													</p>
												</div>
												<div className='pending-invite-actions'>
													<Button
														variant='outline'
														disabled={inviteBusy}
														onClick={() =>
															declineInviteMutation.mutate(
																inv.invitation_id,
															)
														}>
														{declineInviteMutation.isPending
															? "Declining…"
															: "Decline"}
													</Button>
													<Button
														disabled={inviteBusy}
														onClick={() =>
															acceptInviteMutation.mutate(
																inv.invite_token,
															)
														}>
														{acceptInviteMutation.isPending
															? "Joining…"
															: "Accept & Join Trip →"}
													</Button>
												</div>
											</div>
										);
									})}
								</div>
							</section>
						)}
						{screen === "Dashboard" && (
							<div className='kpi-grid three'>
								<KPI
									label='ACTIVE TRIPS'
									value={
										isLoadingTrips
											? "—"
											: String(trips.length)
									}
									detail={
										isLoadingTrips
											? "Loading your trips…"
											: `${ongoingTrips.length} ongoing · ${upcomingTrips.length} upcoming · ${trips.filter((t) => getTripStatus(t) === "Past").length} past`
									}
									icon='calendar'
								/>
								<KPI
									label='MY BUDGET USAGE'
									value={
										isLoadingTrips
											? "—"
											: `${formatMoney(
													combinedMySpent,
													primaryCurrency,
												)} / ${formatMoney(
													combinedBudget,
													primaryCurrency,
												)}`
									}
									detail={
										isLoadingTrips
											? "Calculating budget totals…"
											: primaryCurrencyTrips.length > 0
												? `Across ${primaryCurrencyTrips.length} ${primaryCurrencyTrips.length === 1 ? "trip" : "trips"} (${primaryCurrency})`
												: "No budgets set yet"
									}
									icon='wallet'
								/>
								<KPI
									label='PLANNED ACTIVITIES'
									value={
										isLoadingTrips
											? "—"
											: String(totalPlannedActivities)
									}
									detail={
										isLoadingTrips
											? "Loading schedule counts…"
											: `Across ${totalScheduledDays} scheduled ${totalScheduledDays === 1 ? "day" : "days"}`
									}
									icon='people'
									tone='info'
								/>
							</div>
						)}
						{screen === "My Trips" && (
							<>
								<div className='list-toolbar'>
									<div
										className='filter-tabs'
										role='group'
										aria-label='Filter trips by status'>
										{[
											"All",
											"Ongoing",
											"Upcoming",
											"Past",
										].map((f) => (
											<button
												type='button'
												aria-pressed={f === filter}
												className={
													f === filter
														? "selected"
														: ""
												}
												key={f}
												onClick={() => {
													setFilter(f);
													setTripPage(1);
												}}>
												{f}
												<span>
													{f === "All"
														? trips.length
														: trips.filter(
																(t) =>
																	getTripStatus(
																		t,
																	) === f,
															).length}
												</span>
											</button>
										))}
									</div>
									<span className='list-toolbar-meta'>
										{filteredTrips.length}{" "}
										{filteredTrips.length === 1
											? "trip"
											: "trips"}
										{search.trim() || filter !== "All"
											? " matched"
											: ""}
									</span>
								</div>
								{isLoadingTrips ? (
									<div
										className='surface trip-loading-card'
										role='status'
										aria-live='polite'>
										<div
											className='auth-loading-spinner'
											aria-hidden='true'
										/>
										<p className='muted'>
											Loading your trips…
										</p>
									</div>
								) : isErrorTrips ? (
									<div
										className='surface empty-state'
										role='alert'>
										<Icon name='calendar' size={28} />
										<h3>Could not load your trips</h3>
										<p>
											Please check your connection and try
											again.
										</p>
										<Button
											variant='outline'
											onClick={() => void refetchTrips()}>
											Retry
										</Button>
									</div>
								) : (
									<div className='trip-list'>
										{paginatedTrips.map((t) => {
											const computedStatus =
												getTripStatus(t);
											return (
												<article
													className='trip-row'
													key={t.trip_id}>
													<button
														type='button'
														className='trip-image-button'
														aria-label={`Open ${t.title}`}
														onClick={() =>
															openTrip(t.trip_id)
														}>
														<img
															src={
																t.cover_image ||
																"/images/default-trip.svg"
															}
															alt={t.destination}
															onError={(e) => {
																e.currentTarget.src =
																	"/images/default-trip.svg";
															}}
														/>
													</button>
													<div className='trip-info'>
														<div>
															<button
																type='button'
																className='trip-title'
																onClick={() =>
																	openTrip(
																		t.trip_id,
																	)
																}>
																{t.title}
															</button>
															<Pill
																tone={
																	computedStatus ===
																	"Past"
																		? "neutral"
																		: computedStatus ===
																			  "Ongoing"
																			? "amber"
																			: t.activity_count >
																				  0
																				? "blue"
																				: "amber"
																}>
																{computedStatus ===
																"Past"
																	? "Past"
																	: computedStatus ===
																		  "Ongoing"
																		? "Ongoing"
																		: t.activity_count >
																			  0
																			? `${t.activity_count} ${t.activity_count === 1 ? "activity" : "activities"}`
																			: "Draft schedule"}
															</Pill>
														</div>
														<p>
															<Icon
																name='pin'
																size={12}
															/>
															{t.destination}
															<span>·</span>
															{formatDateRange(
																t.start_date,
																t.end_date,
															)}
														</p>
														<span className='trip-duration'>
															<Icon
																name='calendar'
																size={12}
															/>{" "}
															{t.duration_days}{" "}
															{t.duration_days ===
															1
																? "day"
																: "days"}
															{t.travel_style
																? ` · ${t.travel_style}`
																: ""}
														</span>
													</div>
													<div className='trip-crew'>
														<small>
															{t.member_count}{" "}
															{t.member_count ===
															1
																? "traveler"
																: "collaborators"}
														</small>
														<div className='avatar-stack'>
															<Avatar
																name={
																	profile.name
																}
																avatarUrl={
																	profile.avatarUrl
																}
																small
															/>
														</div>
													</div>
													<div className='trip-budget'>
														<strong>
															{formatMoney(
																Number(
																	t.my_spent ||
																		0,
																),
																t.base_currency,
															)}{" "}
															<span>
																/{" "}
																{formatMoney(
																	Number(
																		t.total_budget ||
																			0,
																	),
																	t.base_currency,
																)}
															</span>
														</strong>
														<progress
															max={Math.max(
																Number(
																	t.total_budget ||
																		0,
																),
																1,
															)}
															value={Math.min(
																Number(
																	t.my_spent ||
																		0,
																),
																Math.max(
																	Number(
																		t.total_budget ||
																			0,
																	),
																	1,
																),
															)}
														/>
														<small>
															{Number(
																t.total_budget,
															) > 0
																? `${Math.round(
																		(Number(
																			t.my_spent ||
																				0,
																		) /
																			Number(
																				t.total_budget,
																			)) *
																			100,
																	)}% of budget used (${t.expense_count || 0} ${(t.expense_count || 0) === 1 ? "expense" : "expenses"})`
																: Number(
																			t.my_spent ||
																				0,
																	  ) > 0
																	? `Your share across ${t.expense_count || 0} expenses`
																	: "No budget cap set"}
														</small>
													</div>
													<div className='trip-actions'>
														{t.status === "Past" ? (
															<>
																<Button
																	variant='outline'
																	icon='download'
																	onClick={
																		print
																	}>
																	Export PDF
																</Button>
																<Button
																	variant='outline'
																	onClick={() =>
																		openTrip(
																			t.trip_id,
																		)
																	}>
																	View archive
																</Button>
															</>
														) : (
															<>
																<Button
																	variant='outline'
																	onClick={() => {
																		setActiveTripId(
																			t.trip_id,
																		);
																		routerNavigate(
																			`/trip/${t.trip_code}/expenses`,
																		);
																	}}>
																	Expenses
																</Button>
																<Button
																	variant='secondary'
																	onClick={() =>
																		openTrip(
																			t.trip_id,
																		)
																	}>
																	Open Planner{" "}
																	<Icon
																		name='arrow'
																		size={
																			14
																		}
																	/>
																</Button>
															</>
														)}
													</div>
												</article>
											);
										})}
									</div>
								)}
								{!isLoadingTrips &&
									!isErrorTrips &&
									filteredTrips.length > TRIPS_PER_PAGE && (
										<nav
											className='trip-pagination'
											aria-label='Trip list pages'>
											<span className='muted'>
												Showing{" "}
												{(safeTripPage - 1) *
													TRIPS_PER_PAGE +
													1}
												–
												{Math.min(
													safeTripPage *
														TRIPS_PER_PAGE,
													filteredTrips.length,
												)}{" "}
												of {filteredTrips.length} trips
											</span>
											<div className='trip-pagination-controls'>
												<Button
													variant='outline'
													disabled={safeTripPage <= 1}
													onClick={() =>
														setTripPage((p) =>
															Math.max(1, p - 1),
														)
													}>
													Previous
												</Button>
												{Array.from(
													{ length: totalTripPages },
													(_, idx) => idx + 1,
												).map((pageNum) => (
													<button
														type='button'
														key={pageNum}
														aria-current={
															pageNum ===
															safeTripPage
																? "page"
																: undefined
														}
														className={`btn ${
															pageNum ===
															safeTripPage
																? "btn-primary"
																: "btn-outline"
														}`}
														onClick={() =>
															setTripPage(pageNum)
														}>
														{pageNum}
													</button>
												))}
												<Button
													variant='outline'
													disabled={
														safeTripPage >=
														totalTripPages
													}
													onClick={() =>
														setTripPage((p) =>
															Math.min(
																totalTripPages,
																p + 1,
															),
														)
													}>
													Next
												</Button>
											</div>
										</nav>
									)}
								{!isLoadingTrips &&
									!isErrorTrips &&
									filteredTrips.length === 0 && (
										<div className='empty-state'>
											<Icon name='calendar' size={28} />
											<h3>
												{trips.length === 0
													? "Start your first trip itinerary"
													: "No matching trips found"}
											</h3>
											<p>
												{trips.length === 0
													? "Pick from curated places across Đà Lạt, Hà Nội, Huế, Nha Trang, and Vũng Tàu or create a blank schedule."
													: "Try a different search query or switch filters."}
											</p>
											{trips.length === 0 ? (
												<Button
													onClick={() =>
														setModal("studio")
													}>
													Create a trip
												</Button>
											) : (
												<Button
													variant='outline'
													onClick={() => {
														setSearch("");
														setFilter("All");
														setTripPage(1);
													}}>
													Clear filters
												</Button>
											)}
										</div>
									)}
							</>
						)}
						{screen === "Dashboard" &&
							(isLoadingTrips ? (
								<section
									className='surface trip-loading-card'
									role='status'
									aria-live='polite'>
									<div
										className='auth-loading-spinner'
										aria-hidden='true'
									/>
									<p className='muted'>
										Loading your dashboard…
									</p>
								</section>
							) : isErrorTrips ? (
								<section
									className='surface empty-state'
									role='alert'>
									<Icon name='calendar' size={28} />
									<h3>Could not load your trips</h3>
									<p>
										Please check your connection and try
										again.
									</p>
									<Button
										variant='outline'
										onClick={() => void refetchTrips()}>
										Retry
									</Button>
								</section>
							) : trips.length === 0 ? (
								<section className='surface empty-state'>
									<Icon name='calendar' size={28} />
									<h3>No trips yet</h3>
									<p>
										Plan your first group itinerary with AI
										or build one from curated places.
									</p>
									<div className='button-row dashboard-empty-actions'>
										<Button
											icon='plus'
											onClick={() => setModal("studio")}>
											Create your first trip
										</Button>
										<Button
											variant='outline'
											onClick={() =>
												navigate("My Trips")
											}>
											Go to My Trips{" "}
											<Icon name='arrow' size={14} />
										</Button>
									</div>
								</section>
							) : (
								<div className='two-col dashboard-split'>
									{nextUpcomingTrip && (
										<section className='surface stack dashboard-featured-trip'>
											<div className='section-title ai-section-flush'>
												<h2>
													{getTripStatus(
														nextUpcomingTrip,
													) === "Ongoing"
														? "Ongoing trip"
														: getTripStatus(
																	nextUpcomingTrip,
															  ) === "Upcoming"
															? "Next upcoming trip"
															: "Latest trip"}
												</h2>
												<Pill
													tone={
														getTripStatus(
															nextUpcomingTrip,
														) === "Ongoing"
															? "amber"
															: getTripStatus(
																		nextUpcomingTrip,
																  ) ===
																  "Upcoming"
																? "blue"
																: "neutral"
													}>
													{getTripStatus(
														nextUpcomingTrip,
													)}
												</Pill>
											</div>
											<div className='dashboard-featured-media'>
												<img
													src={
														nextUpcomingTrip.cover_image ||
														"/images/default-trip.svg"
													}
													alt={nextUpcomingTrip.title}
													onError={(e) => {
														e.currentTarget.src =
															"/images/default-trip.svg";
													}}
													className='dashboard-featured-cover'
												/>
												<div className='dashboard-featured-info'>
													<h3>
														{nextUpcomingTrip.title}
													</h3>
													<p className='muted'>
														{
															nextUpcomingTrip.destination
														}{" "}
														·{" "}
														{formatDateRange(
															nextUpcomingTrip.start_date,
															nextUpcomingTrip.end_date,
														)}{" "}
														·{" "}
														{
															nextUpcomingTrip.duration_days
														}{" "}
														{nextUpcomingTrip.duration_days ===
														1
															? "day"
															: "days"}
													</p>
													<p className='muted'>
														{
															nextUpcomingTrip.activity_count
														}{" "}
														{nextUpcomingTrip.activity_count ===
														1
															? "activity"
															: "activities"}{" "}
														· Budget{" "}
														<strong>
															{formatMoney(
																Number(
																	nextUpcomingTrip.total_budget ||
																		0,
																),
																nextUpcomingTrip.base_currency,
															)}
														</strong>
													</p>
												</div>
											</div>
											<div className='dashboard-featured-footer'>
												<Button
													onClick={() =>
														openTrip(
															nextUpcomingTrip.trip_id,
														)
													}>
													Open Planner{" "}
													<Icon
														name='arrow'
														size={14}
													/>
												</Button>
											</div>
										</section>
									)}
									<section className='surface activity-feed dashboard-recent-card'>
										<div className='section-title'>
											<h2>Recent schedules</h2>
											<Pill>
												{trips.length}{" "}
												{trips.length === 1
													? "trip"
													: "trips"}
											</Pill>
										</div>
										{trips.slice(0, 4).map((t) => (
											<div
												className='member-row'
												key={t.trip_id}>
												<Avatar
													name={profile.name}
													avatarUrl={
														profile.avatarUrl
													}
												/>
												<div>
													<strong>{t.title}</strong>
													<p>
														{t.destination} ·{" "}
														{formatDateRange(
															t.start_date,
															t.end_date,
														)}
													</p>
												</div>
												<Button
													variant='outline'
													onClick={() =>
														openTrip(t.trip_id)
													}>
													Open
												</Button>
											</div>
										))}
									</section>
								</div>
							))}
					</>
				)}
				{screen === "Planner" &&
					(targetTripRef ? (
						<PlannerView
							tripId={targetTripRef}
							destinations={destinations}
							onBack={() => navigate("My Trips")}
							onDeleted={() => {
								setActiveTripId(null);
								navigate("My Trips");
							}}
							onNotify={notify}
						/>
					) : (
						<div className='empty-state'>
							<Icon name='calendar' size={28} />
							<h3>No trip selected</h3>
							<p>
								Select or create a trip in My Trips to open the
								planner.
							</p>
							<Button onClick={() => navigate("My Trips")}>
								Go to My Trips
							</Button>
						</div>
					))}
				{screen === "Expenses" &&
					(targetTripRef ? (
						<TripExpensesPanel
							tripRef={targetTripRef}
							currentUser={user}
							onBackToTrips={() => navigate("My Trips")}
							onNotify={notify}
						/>
					) : (
						<div className='empty-state'>
							<Icon name='wallet' size={28} />
							<h3>No trip selected</h3>
							<p>
								Select or create a trip first to manage shared
								expenses and track your personal budget.
							</p>
							<Button onClick={() => navigate("My Trips")}>
								Go to My Trips
							</Button>
						</div>
					))}
				{screen === "Travel Buddies" &&
					(targetTripRef ? (
						<TripBuddiesView
							tripRef={targetTripRef}
							currentUser={user}
							onBackToTrips={() => navigate("My Trips")}
							onLeftTrip={() => {
								setActiveTripId(null);
								navigate("My Trips");
							}}
							onNotify={notify}
						/>
					) : (
						<div className='empty-state'>
							<Icon name='people' size={28} />
							<h3>No trip selected</h3>
							<p>
								Select or create a trip first to invite your
								travel buddies.
							</p>
							<Button onClick={() => navigate("My Trips")}>
								Go to My Trips
							</Button>
						</div>
					))}
				{screen === "Notifications" &&
					(targetTripRef ? (
						<TripNotificationsView
							tripRef={targetTripRef}
							onBackToTrips={() => navigate("My Trips")}
							onNotify={notify}
						/>
					) : (
						<div className='empty-state'>
							<Icon name='bell' size={28} />
							<h3>No trip selected</h3>
							<p>
								Select or create a trip first to manage
								notifications and weather alerts.
							</p>
							<Button onClick={() => navigate("My Trips")}>
								Go to My Trips
							</Button>
						</div>
					))}
				{false && screen === "Expenses_LegacyPrototype" && (
					<>
						{heading(
							"GOOD TIMES. CLEAR BALANCES.",
							"A little clarity for a carefree trip.",
							`${trip.title} · All amounts shown in USD`,
							<div className='heading-actions'>
								<Button
									variant='outline'
									icon='download'
									onClick={() =>
										downloadJSON(
											"trip-fellow-settlement.json",
											{
												expenses,
												payments,
												balances: settlement.balances,
												transfers: settlement.transfers,
											},
										)
									}>
									Export summary
								</Button>
								<Button icon='plus' onClick={openExpense}>
									Add Expense
								</Button>
							</div>,
						)}
						<div className='expense-subnav'>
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
						<div className='kpi-grid three'>
							<KPI
								label='TOTAL GROUP SPENDING'
								value={money(total)}
								detail={`${expenses.length} shared expenses · Base currency USD`}
								icon='wallet'
							/>
							<KPI
								label='AVERAGE SPENDING PER MEMBER'
								value={money(total / 4)}
								detail='Actual shares reflect your split selections'
								icon='people'
								tone='info'
							/>
							<KPI
								label='TRANSFERS SIMPLIFIED'
								value={`${settlement.transfers.length} transactions`}
								detail='Largest-balance-first debt simplification'
								icon='route'
							/>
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
									originalAmount: expense.currency === "USD" ? String(expense.amount) : undefined,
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
							<div className='two-col settlement-layout'>
								<section className='surface'>
									<div className='section-title'>
										<h2>Everyone, in balance.</h2>
										<Pill tone='neutral'>4 members</Pill>
									</div>
									<p className='muted'>
										A shared view of who’s paid and who’s
										owed.
									</p>
									{settlement.balances.map((b) => (
										<div
											className='net-member'
											key={b.name}>
											<div className='member-row'>
												<Avatar name={b.name} />
												<div>
													<strong>
														{b.name}
														{b.name ===
															"Alex Morgan" && (
															<small>
																{" "}
																(you)
															</small>
														)}
													</strong>
													<p>Paid {money(b.paid)}</p>
												</div>
												<b
													className={
														b.net >= 0
															? "credit"
															: "debit"
													}>
													{b.net >= 0 ? "+" : "−"}
													{money(Math.abs(b.net))}
												</b>
											</div>
											<div className='balance-bar'>
												<i
													className={
														b.net >= 0
															? "credit-bg"
															: "debit-bg"
													}
													style={{
														width: `${Math.max(2, (Math.abs(b.net) / Math.max(...settlement.balances.map((v) => Math.abs(v.net)), 1)) * 100)}%`,
													}}
												/>
											</div>
										</div>
									))}
									<div className='balance-legend'>
										<span>
											<i className='credit-bg' />
											To receive
										</span>
										<span>
											<i className='debit-bg' />
											To pay
										</span>
									</div>
									<Safeguard title='Fair shares, less back-and-forth'>
										<p>
											Balances use each expense’s actual
											allocations, including unequal
											splits and recorded payments.
										</p>
									</Safeguard>
								</section>
								<section className='surface'>
									<div className='section-title'>
										<h2>The simplest way to settle.</h2>
										<span className='muted'>
											{settlement.transfers.length}{" "}
											transfers
										</span>
									</div>
									<p className='muted'>
										A few small transfers. One less thing to
										think about.
									</p>
									{settlement.error ? (
										<Safeguard
											tone='warning'
											title='We couldn’t calculate balances'>
											<p>
												Check expense amounts, payers,
												and member allocations.
											</p>
										</Safeguard>
									) : settlement.transfers.length === 0 ? (
										<Safeguard
											tone='warning'
											title='All Settled — No Outstanding Debt'>
											<p>
												You’re all square. Here’s to the
												next adventure together.
											</p>
										</Safeguard>
									) : (
										settlement.transfers.map((t, i) => (
											<div
												className='transfer-card'
												key={t.from + t.to}>
												<span className='transfer-number'>
													{i + 1}
												</span>
												<div>
													<div className='transfer-names'>
														<strong>
															{t.from}
														</strong>
														<Icon
															name='arrow'
															size={14}
														/>
														<strong>{t.to}</strong>
													</div>
													<small>
														One simple transfer
													</small>
												</div>
												<strong className='transfer-amount'>
													{money(t.amount)}
												</strong>
												<button
													className='settle-button'
													onClick={() => {
														setTransfer(t);
														setPaymentAmount(
															String(t.amount),
														);
														setReference("");
														setProof("");
														setModal("settle");
													}}>
													Mark settled
												</button>
											</div>
										))
									)}
									{payments.length > 0 && (
										<div className='audit-list'>
											<h3>Settlement audit history</h3>
											{payments.map((p) => (
												<div key={p.id}>
													<span>
														<Icon
															name='check'
															size={14}
														/>
														{p.from} ·{" "}
														{money(p.amount)}
														<small>
															{p.method} ·{" "}
															{p.date}
															{p.reference &&
																` · ${p.reference}`}
														</small>
													</span>
													<button
														onClick={() =>
															setPayments(
																payments.filter(
																	(v) =>
																		v.id !==
																		p.id,
																),
															)
														}>
														Settled · Undo
													</button>
												</div>
											))}
										</div>
									)}
									<div className='settlement-footnote'>
										<Icon name='shield' size={16} />
										<p>
											Record a payment only after it’s
											been received. No money moves
											through this prototype.
										</p>
									</div>
								</section>
							</div>
						)}
						{expenseView === "Custom Categories" && (
							<section className='surface'>
								<h2>Your trip, your categories.</h2>
								<p className='muted'>
									Make room for the things your group loves.
								</p>
								{categoryControls}
							</section>
						)}
					</>
				)}
				{false && screen === "Travel Buddies_LegacyPrototype" && (
					<>
						{heading(
							"GREAT COMPANY MAKES THE JOURNEY.",
							"Your people. One shared adventure.",
							`${trip.title} · ${members.length} collaborators`,
							<Button
								variant='outline'
								onClick={() => navigate("Leave Trip")}>
								Leave trip / Transfer leader
							</Button>,
						)}
						<div className='two-col'>
							<section className='surface'>
								<div className='section-title'>
									<h2>There’s room for one more.</h2>
									<Icon name='people' />
								</div>
								<p className='muted'>
									Share the planning. Share the adventure.
								</p>
								<label>
									Shareable demo invite link
									<div className='input-action'>
										<input
											readOnly
											value={`${window.location.origin}/?invite=kyoto-demo`}
											aria-label='Invitation link'
										/>
										<Button
											variant='secondary'
											onClick={copyLink}>
											Copy Link
										</Button>
									</div>
								</label>
								<div className='invite-qr'>
									<QRCodeSVG
										value={`${window.location.origin}/?invite=kyoto-demo`}
										size={100}
										marginSize={4}
										title='Scan the demo invitation link'
									/>
									<div>
										<strong>
											A little easier to share.
										</strong>
										<p>
											Scan to open this prototype on
											another device.
										</p>
										<small>
											Demo link only · Does not grant
											workspace access
										</small>
									</div>
								</div>
								<form
									className='invite-form'
									onSubmit={(e) => {
										e.preventDefault();
										if (invites.includes(invite)) {
											notify(
												"This address already has a pending demo invite.",
											);
											return;
										}
										setInvites([...invites, invite]);
										setInvite("");
										notify(
											"Invitation added locally. No email is sent.",
										);
									}}>
									<label>
										Or invite by email
										<input
											type='email'
											required
											value={invite}
											onChange={(e) =>
												setInvite(e.target.value)
											}
											placeholder='fellow@traveler.com'
										/>
									</label>
									<Button type='submit' variant='outline'>
										Invite buddy →
									</Button>
								</form>
								{invites.map((email) => (
									<div className='pending-invite' key={email}>
										{email}
										<Pill tone='amber'>Pending · Demo</Pill>
										<button
											aria-label={`Remove invite ${email}`}
											onClick={() =>
												setInvites(
													invites.filter(
														(v) => v !== email,
													),
												)
											}>
											×
										</button>
									</div>
								))}
								<Safeguard title='A shared space, thoughtfully managed'>
									<p>
										Invites and roles are illustrative. A
										live invitation service and
										server-enforced permissions are not
										connected.
									</p>
								</Safeguard>
							</section>
							<section className='surface'>
								<div className='section-title'>
									<h2>The travel crew</h2>
									<Pill>{members.length} collaborators</Pill>
								</div>
								{members.map((m) => (
									<div
										className='member-row crew-row'
										key={m.name}>
										<Avatar name={m.name} />
										<div>
											<strong>
												{m.name}
												{m.name === "Alex Morgan"
													? " (you)"
													: ""}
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
														setSuccessor(m.name);
														navigate("Leave Trip");
													}}>
													<option>Trip Member</option>
													<option>Trip Leader</option>
												</select>
												<button
													className='danger-text'
													disabled={!isLeader}
													onClick={() => {
														if (
															expenses.some(
																(e) =>
																	e.payer ===
																	m.name,
															) ||
															settlement.balances.find(
																(b) =>
																	b.name ===
																	m.name,
															)?.net
														) {
															notify(
																"This member has shared expense history. Keep them in the ledger to preserve balances.",
															);
															return;
														}
														setMembers(
															members.filter(
																(v) =>
																	v.name !==
																	m.name,
															),
														);
													}}>
													Remove
												</button>
											</>
										)}
									</div>
								))}
								<Button
									variant='outline'
									onClick={() => navigate("Leave Trip")}>
									Manage leadership & exit{" "}
									<Icon name='arrow' size={15} />
								</Button>
							</section>
						</div>
					</>
				)}
				{screen === "AI Planner" && <AiPlannerView />}
				{screen === "Profile" && (
					<>
						{heading(
							"A SPACE THAT FEELS LIKE YOU.",
							"Account & preferences.",
							"The little details that make every journey yours.",
						)}
						<div className='two-col'>
							<div className='stack'>
								<section className='surface'>
									<div className='profile-summary'>
										<Avatar
											name={profile.name}
											avatarUrl={profile.avatarUrl}
										/>
										<div>
											<h2>{profile.name}</h2>
											<p>{profile.email}</p>
											{profile.bio && (
												<p className='profile-bio'>
													{profile.bio}
												</p>
											)}
											<small>
												{user?.created_at &&
												!Number.isNaN(
													Date.parse(user.created_at),
												)
													? `Fellow traveler since ${new Intl.DateTimeFormat(
															"en-US",
															{
																month: "long",
																year: "numeric",
															},
														).format(
															new Date(
																user.created_at,
															),
														)}`
													: "Fellow traveler"}
											</small>
										</div>
										<Pill>
											{user?.is_verified
												? "Verified"
												: "Pending"}
										</Pill>
									</div>
									<div className='button-row'>
										<Button
											variant='outline'
											icon='user'
											onClick={() => {
												setEditName(profile.name);
												setEditBio(profile.bio);
												setEditAvatarUrl(
													profile.avatarUrl,
												);
												setProfileFormError("");
												setModal("profile");
											}}>
											Edit Profile
										</Button>
										<Button
											variant='outline'
											icon='shield'
											onClick={() => {
												setCurrentPasswordInput("");
												setNewPasswordInput("");
												setConfirmPasswordInput("");
												setPasswordFormError("");
												setModal("password");
											}}>
											Password
										</Button>
										<Button
											variant='outline'
											icon='logout'
											onClick={() => setModal("logout")}>
											Active Sessions (
											{activeSessions.length || 1})
										</Button>
									</div>
								</section>
								<section className='surface danger-zone'>
									<h2>Danger zone</h2>
									<p className='muted'>
										Your account, your choice. Review the
										safeguards before you go.
									</p>
									<Button
										variant='danger-outline'
										onClick={() => {
											setDeletePassword("");
											setDeletePhrase("");
											setDeleteConfirm(false);
											setLeaderHandoffMode("");
											setLeaderAssignments({});
											setDeleteError("");
											navigate("Delete Account");
										}}>
										Delete account
									</Button>
								</section>
							</div>
							<section className='surface preferences'>
								<h2>Stay in the loop.</h2>
								<p className='muted'>
									Only the updates that matter to your
									adventure.
								</p>
								{[
									"Trip updates & comments",
									"Weather & route alerts",
									"Email inspiration & new features",
								].map((label, i) => (
									<div className='preference-row' key={label}>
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
											type='button'
											className={`toggle ${preferences[i] ? "on" : ""}`}
											role='switch'
											aria-checked={preferences[i]}
											aria-label={label}
											onClick={() =>
												setPreferences(
													preferences.map((v, j) =>
														i === j ? !v : v,
													),
												)
											}>
											<span />
										</button>
									</div>
								))}
								<label>
									Home currency
									<select
										value={homeCurrency}
										onChange={(e) =>
											setHomeCurrency(e.target.value)
										}>
										<option value='VND'>
											VND — Vietnamese Dong
										</option>
										<option value='USD'>
											USD — US Dollar
										</option>
										<option value='EUR'>EUR — Euro</option>
										<option value='GBP'>
											GBP — British Pound
										</option>
										<option value='JPY'>
											JPY — Japanese Yen
										</option>
									</select>
								</label>
								<label>
									Timezone
									<select
										value={timezone}
										onChange={(e) =>
											setTimezone(e.target.value)
										}>
										<option value='Asia/Ho_Chi_Minh'>
											Asia/Ho_Chi_Minh (ICT, UTC+7)
										</option>
										<option value='Asia/Tokyo'>
											Asia/Tokyo (JST, UTC+9)
										</option>
										<option value='Europe/London'>
											Europe/London (GMT/BST)
										</option>
										<option value='America/New_York'>
											America/New_York (EST/EDT)
										</option>
									</select>
								</label>
								<Button
									disabled={
										updatePreferencesMutation.isPending
									}
									onClick={() =>
										updatePreferencesMutation.mutate({
											travel_preferences: {
												home_currency: homeCurrency,
												timezone,
											},
											notification_preferences: {
												trip_updates: preferences[0],
												weather_alerts: preferences[1],
												email_inspiration:
													preferences[2],
											},
										})
									}>
									{updatePreferencesMutation.isPending
										? "Saving..."
										: "Save Preferences"}{" "}
									<Icon name='check' size={16} />
								</Button>
							</section>
						</div>
					</>
				)}
				{screen === "Delete Account" && (() => {
					const blockingTrips =
						deletionGuard && !deletionGuard.can_delete
							? deletionGuard.blocking_trips
							: [];
					const hasBlockingTrips = blockingTrips.length > 0;
					const resolvedAssignments: Record<string, string> = {};
					for (const bt of blockingTrips) {
						const chosen =
							leaderAssignments[bt.trip_id] ||
							bt.candidates?.[0]?.user_id ||
							"";
						if (chosen) {
							resolvedAssignments[bt.trip_id] = chosen;
						}
					}
					const handoffReady =
						!hasBlockingTrips ||
						leaderHandoffMode === "random" ||
						(leaderHandoffMode === "manual" &&
							blockingTrips.every((bt) =>
								Boolean(resolvedAssignments[bt.trip_id]),
							));

					return (
						<>
							<button
								type='button'
								className='back-link'
								onClick={() => navigate("Profile")}>
								← Back to Profile
							</button>
							{heading(
								"DANGER ZONE · PERMANENT",
								"Delete account.",
								"Simple, clear handoff for your trips before deleting your account.",
							)}
							<div className='two-col'>
								<section className='surface'>
									<h2>Trip ownership &amp; role summary</h2>
									<div className='member-row'>
										<Avatar
											name={profile.name}
											avatarUrl={profile.avatarUrl}
										/>
										<div>
											<strong>{profile.name}</strong>
											<p>{profile.email}</p>
										</div>
									</div>
									{isLoadingDeletionGuard ? (
										<Safeguard title='Checking workspace leadership status...'>
											<p>
												Verifying whether any shared
												trips need a new Trip Leader
												before deletion.
											</p>
										</Safeguard>
									) : isErrorDeletionGuard ? (
										<Safeguard
											tone='warning'
											title='Unable to verify leadership safeguards'>
											<p>
												Please refresh this page before
												deleting your account.
											</p>
										</Safeguard>
									) : hasBlockingTrips ? (
										<>
											<Safeguard
												tone='warning'
												title={`You are Trip Leader on ${blockingTrips.length} shared ${
													blockingTrips.length === 1
														? "trip"
														: "trips"
												}`}>
												<p>
													Choose how to pass Trip
													Leader ownership before
													deleting your account:
												</p>
												<div className='blocking-trip-list'>
													{blockingTrips.map((t) => (
														<button
															type='button'
															key={t.trip_id}
															className='blocking-trip-link'
															onClick={() =>
																routerNavigate(
																	`/trip/${t.trip_code}/buddies`,
																)
															}>
															{t.title} →
														</button>
													))}
												</div>
											</Safeguard>
											<div className='handoff-options-grid'>
												<label
													data-testid='handoff-option-manual'
													className={`choice-card ${
														leaderHandoffMode ===
														"manual"
															? "chosen"
															: ""
													}`}>
													<input
														type='radio'
														name='leader-handoff-mode'
														checked={
															leaderHandoffMode ===
															"manual"
														}
														onChange={() =>
															setLeaderHandoffMode(
																"manual",
															)
														}
													/>
													<div>
														<strong>
															Option 1 · Choose
															new leader manually
														</strong>
														<small>
															Pick a Co-leader or
															Member for each
															shared trip yourself
														</small>
													</div>
												</label>
												{leaderHandoffMode ===
													"manual" && (
													<div className='simple-form handoff-select-card'>
														{blockingTrips.map(
															(bt) => {
																const candidates =
																	bt.candidates ??
																	[];
																return (
																	<label
																		key={
																			bt.trip_id
																		}>
																		<span>
																			New
																			Trip
																			Leader
																			for{" "}
																			<strong>
																				{
																					bt.title
																				}
																			</strong>
																		</span>
																		{candidates.length >
																		0 ? (
																			<select
																				aria-label={`New leader for ${bt.title}`}
																				value={
																					resolvedAssignments[
																						bt
																							.trip_id
																					] ||
																					""
																				}
																				onChange={(
																					e,
																				) =>
																					setLeaderAssignments(
																						(
																							prev,
																						) => ({
																							...prev,
																							[bt.trip_id]:
																								e
																									.target
																									.value,
																						}),
																					)
																				}>
																				{candidates.map(
																					(
																						c,
																					) => (
																						<option
																							key={
																								c.user_id
																							}
																							value={
																								c.user_id
																							}>
																							{
																								c.full_name
																							}{" "}
																							(
																							{c.role ===
																							"co_leader"
																								? "Co-leader"
																								: "Member"}
																							)
																							·{" "}
																							{
																								c.email
																							}
																						</option>
																					),
																				)}
																			</select>
																		) : (
																			<p className='muted'>
																				Transfer
																				leadership
																				inside
																				Travel
																				Buddies
																				first.
																			</p>
																		)}
																	</label>
																);
															},
														)}
													</div>
												)}
												<label
													data-testid='handoff-option-random'
													className={`choice-card ${
														leaderHandoffMode ===
														"random"
															? "chosen"
															: ""
													}`}>
													<input
														type='radio'
														name='leader-handoff-mode'
														checked={
															leaderHandoffMode ===
															"random"
														}
														onChange={() =>
															setLeaderHandoffMode(
																"random",
															)
														}
													/>
													<div>
														<strong>
															Option 2 · Assign
															randomly
														</strong>
														<small>
															Automatically
															promote a remaining
															Co-leader (or
															Member). Up to 2
															Co-leaders remain
															optional for the new
															Leader.
														</small>
													</div>
												</label>
											</div>
										</>
									) : (
										<Safeguard title='Leadership safeguard satisfied'>
											<p>
												Solo trips are removed
												automatically. Co-leader and
												Member seats do not require
												handoff (max 2 Co-leaders is
												optional; the Trip Leader can
												assign another anytime).
											</p>
										</Safeguard>
									)}
									<Safeguard title='Shared expense &amp; balance integrity'>
										<p>
											Shared ledger entries remain under
											“Former Traveler” so group balances
											stay accurate.
										</p>
									</Safeguard>
								</section>
								<form
									className='surface verification-panel'
									onSubmit={(e) => {
										e.preventDefault();
										setDeleteError("");
										if (
											isLoadingDeletionGuard ||
											isErrorDeletionGuard
										) {
											setDeleteError(
												"Please wait until leadership checks complete before continuing.",
											);
											return;
										}
										if (!handoffReady) {
											setDeleteError(
												"Select manual or random Trip Leader handoff before deleting your account.",
											);
											return;
										}
										if (deletePhrase.trim() !== "DELETE") {
											setDeleteError(
												'Type "DELETE" in uppercase to confirm account deletion.',
											);
											return;
										}
										if (!deletePassword || !deleteConfirm) {
											setDeleteError(
												"Enter your current password and confirm permanent deletion.",
											);
											return;
										}
										if (hasBlockingTrips) {
											deleteAccountMutation.mutate({
												password: deletePassword,
												confirmation:
													deletePhrase.trim(),
												leader_handoff_mode:
													leaderHandoffMode ===
													"manual"
														? "manual"
														: "random",
												...(leaderHandoffMode ===
												"manual"
													? {
															leader_assignments:
																resolvedAssignments,
														}
													: {}),
											});
											return;
										}
										deleteAccountMutation.mutate({
											password: deletePassword,
											confirmation: deletePhrase.trim(),
										});
									}}>
									<h2>Verify identity &amp; confirm</h2>
									<p className='muted'>
										This action is permanent and cannot be
										undone.
									</p>
									<label>
										Current password
										<div className='password-input'>
											<input
												type={
													showDeletePassword
														? "text"
														: "password"
												}
												autoComplete='current-password'
												required
												value={deletePassword}
												onChange={(e) =>
													setDeletePassword(
														e.target.value,
													)
												}
											/>
											<button
												type='button'
												aria-label={
													showDeletePassword
														? "Hide password"
														: "Show password"
												}
												onClick={() =>
													setShowDeletePassword(
														!showDeletePassword,
													)
												}>
												{showDeletePassword
													? "Hide"
													: "Show"}
											</button>
										</div>
									</label>
									<label>
										Type DELETE to confirm
										<input
											required
											autoComplete='off'
											value={deletePhrase}
											onChange={(e) =>
												setDeletePhrase(e.target.value)
											}
											placeholder='DELETE'
										/>
									</label>
									<label className='checkbox-label'>
										<input
											type='checkbox'
											checked={deleteConfirm}
											onChange={(e) =>
												setDeleteConfirm(
													e.target.checked,
												)
											}
										/>
										I understand this action is permanent
										and irreversible.
									</label>
									{hasBlockingTrips && !handoffReady && (
										<p className='field-error'>
											Choose Option 1 (Manual) or Option 2
											(Random) to transfer Trip Leader
											ownership.
										</p>
									)}
									{deleteError && (
										<div
											className='auth-error delete-error-banner'
											role='alert'>
											{deleteError}
										</div>
									)}
									<div className='modal-actions'>
										<Button
											variant='outline'
											onClick={() => navigate("Profile")}>
											Keep my account
										</Button>
										<Button
											type='submit'
											disabled={
												deleteAccountMutation.isPending ||
												isLoadingDeletionGuard ||
												isErrorDeletionGuard ||
												!handoffReady ||
												!deleteConfirm ||
												deletePhrase.trim() !==
													"DELETE" ||
												deletePassword.length < 1
											}>
											{deleteAccountMutation.isPending
												? "Deleting..."
												: "Delete Account Permanently"}
										</Button>
									</div>
								</form>
							</div>
						</>
					);
				})()}
				{screen === "Leave Trip" && (
					<>
						<button
							className='back-link'
							onClick={() => navigate("Travel Buddies")}>
							← Back to Travel Buddies
						</button>
						{heading(
							"ROLE GUARD ACTIVE",
							"A smooth handoff. A new chapter.",
							`${trip.title} · ${members.length} collaborators`,
						)}
						<div className='two-col'>
							<section className='surface'>
								<span className='step-label'>STEP 1</span>
								<h2>Transfer leadership</h2>
								<p className='muted'>
									Keep the adventure in good hands.
								</p>
								<Pill>Current: {leader}</Pill>
								<div className='successor-list'>
									{members
										.filter((m) => m.name !== "Alex Morgan")
										.map((m) => (
											<label
												className={`choice-card ${
													successor === m.name
														? "chosen"
														: ""
												}`}
												key={m.name}>
												<input
													type='radio'
													name='successor'
													checked={
														successor === m.name
													}
													onChange={() =>
														setSuccessor(m.name)
													}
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
								<Safeguard title='Role transition summary'>
									<p>
										{successor} becomes Trip Leader. Alex
										keeps access as a member until choosing
										to leave.
									</p>
								</Safeguard>
								<Button
									variant='secondary'
									disabled={!isLeader}
									onClick={() => {
										setMembers(
											members.map((m) => ({
												...m,
												role:
													m.name === successor
														? "Trip Leader"
														: "Trip Member",
											})),
										);
										notify(
											`Leadership transferred to ${successor}.`,
										);
									}}>
									{isLeader
										? `Transfer Leadership to ${successor}`
										: "Leadership transferred"}
									<Icon name='check' size={15} />
								</Button>
							</section>
							<section className='surface'>
								<span className='step-label'>STEP 2</span>
								<h2>Your next step</h2>
								<Safeguard
									title={
										isLeader
											? "Leadership guard · Transfer required"
											: "Leadership guard satisfied"
									}
									tone={isLeader ? "warning" : "info"}>
									<p>
										{isLeader
											? "Choose a new leader to enable your exit."
											: "Your crew has a new leader. You’re free to stay or leave."}
									</p>
								</Safeguard>
								{Math.abs(myBalance) > 0.005 && (
									<Safeguard
										tone='warning'
										title={`Outstanding group balance: ${money(Math.abs(myBalance))}`}>
										<p>
											{myBalance > 0
												? "This amount is still owed to you."
												: "You still owe this amount."}{" "}
											Your shared expense history remains
											after leaving.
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
										key={value}>
										<input
											type='radio'
											name='exit-mode'
											checked={exitMode === value}
											onChange={() => setExitMode(value)}
										/>
										<strong>{label}</strong>
									</label>
								))}
								<label className='checkbox-label'>
									<input
										type='checkbox'
										checked={notifyCrew}
										onChange={(e) =>
											setNotifyCrew(e.target.checked)
										}
									/>
									Notify collaborators about this change
								</label>
								<div className='modal-actions'>
									<Button
										variant='outline'
										onClick={() =>
											navigate("Travel Buddies")
										}>
										Cancel
									</Button>
									<Button
										disabled={isLeader}
										onClick={() => {
											if (exitMode === "leave") {
												setMembers(
													members.filter(
														(m) =>
															m.name !==
															"Alex Morgan",
													),
												);
												navigate("My Trips");
												notify(
													"You left the demo trip. Shared ledger history is retained.",
												);
											} else {
												navigate("Travel Buddies");
												notify(
													"You’re staying in the trip as a member.",
												);
											}
										}}>
										Confirm &{" "}
										{exitMode === "leave"
											? "Leave Trip"
											: "Stay"}{" "}
										<Icon name='arrow' size={15} />
									</Button>
								</div>
							</section>
						</div>
					</>
				)}
				{screen === "Sync Center" && (
					<>
						<button
							className='back-link'
							onClick={() => navigate("Planner")}>
							← Back to planner
						</button>
						{heading(
							"RECONNECTION & SYNC CENTER",
							"Pick up right where you left off.",
							"Simulated reconnection · No live cloud connection or offline storage",
							<Button
								variant='secondary'
								onClick={() => {
									if (syncDone)
										notify("Demo cache is up to date.");
									else
										notify(
											"Resolve the pending conflict before refreshing the demo cache.",
										);
								}}>
								Refresh Cache
							</Button>,
						)}
						<div className='sync-status'>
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
								variant='outline'
								disabled={syncDone}
								onClick={() => setSyncPaused(!syncPaused)}>
								{syncPaused ? "Resume" : "Pause"} Auto-Sync
							</Button>
							<Pill tone={syncDone ? "blue" : "coral"}>
								{syncDone ? "0 conflicts" : "1 Conflict Paused"}
							</Pill>
						</div>
						<div className='two-col'>
							<section className='surface'>
								<div className='section-title'>
									<h2>Your offline queue</h2>
									<strong className='credit'>
										{syncDone ? "100" : "67"}%
									</strong>
								</div>
								<progress max='3' value={syncDone ? 3 : 2} />
								{[
									"Offline expense · Gion lunch",
									"Activity comment · Day 2",
									"Itinerary conflict · Day 1 (14:15)",
								].map((text, i) => (
									<div
										key={text}
										className={`queue-card ${
											i === 2 && !syncDone
												? "conflict"
												: ""
										}`}>
										<span className='transfer-number'>
											{i + 1}
										</span>
										<div>
											<strong>{text}</strong>
											<p>
												{i === 2 && !syncDone
													? "Your group changed the same activity while you were away."
													: "Changes reconciled in this demo workspace."}
											</p>
										</div>
										<Pill
											tone={
												i === 2 && !syncDone
													? "amber"
													: "blue"
											}>
											{i === 2 && !syncDone
												? "Needs choice"
												: "Synced"}
										</Pill>
									</div>
								))}
							</section>
							<section className='surface'>
								<div className='section-title'>
									<h2>
										{syncDone
											? "All caught up."
											: "One little overlap to resolve."}
									</h2>
									<Icon name='route' />
								</div>
								{syncDone ? (
									<Safeguard title='All changes synced in this demo'>
										<p>
											Your chosen version has been applied
											to the planner.
										</p>
									</Safeguard>
								) : (
									<>
										<p className='muted'>
											Choose which plan feels right for
											your group.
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
										].map(
											([value, label, title, detail]) => (
												<label
													className={`choice-card conflict-choice ${
														conflictChoice === value
															? "chosen"
															: ""
													}`}
													key={value}>
													<input
														type='radio'
														name='conflict'
														checked={
															conflictChoice ===
															value
														}
														onChange={() =>
															setConflictChoice(
																value,
															)
														}
													/>
													<div>
														<small>{label}</small>
														<strong>{title}</strong>
														<p>{detail}</p>
													</div>
												</label>
											),
										)}
										<Safeguard title='After resolving'>
											<p>
												{conflictChoice === "remote"
													? "Indoor alternative · Route preview: 4.2 km · Weather risk removed."
													: "Original park stroll · Route preview: 4.8 km · Rain warning retained."}{" "}
												Metrics are illustrative.
											</p>
										</Safeguard>
										<div className='modal-actions'>
											<Button
												variant='outline'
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
													]);
													setSyncDone(true);
													notify(
														"Both plans kept as alternatives in the demo planner.",
													);
												}}>
												Keep both as alternatives
											</Button>
											<Button
												disabled={syncPaused}
												onClick={() => {
													setActivities(
														activities.map((a) =>
															a.id === 3
																? conflictChoice ===
																	"remote"
																	? {
																			...a,
																			title: "A traditional tea ceremony",
																			location:
																				"Gion Tea House, Kyoto",
																			category:
																				"Culture",
																			rain: false,
																		}
																	: initialActivities[2]
																: a,
														),
													);
													setSyncDone(true);
													notify(
														"Conflict resolved. Demo workspace is up to date.",
													);
												}}>
												Apply Choice & Sync{" "}
												<Icon name='arrow' size={15} />
											</Button>
										</div>
										{syncPaused && (
											<p className='field-error'>
												Resume auto-sync to apply your
												choice.
											</p>
										)}
									</>
								)}
							</section>
						</div>
					</>
				)}
				<footer>
					<span className='footer-brand'>
						<Icon name='pin' size={14} /> trip fellow. · Made for
						the journey, together.
					</span>
				</footer>
			</main>
			{modal === "studio" && (
				<CreateTripChoiceModal
					onClose={() => setModal("")}
					onSelectAi={() => setModal("ai-studio")}
					onSelectManual={() => setModal("manual-studio")}
					onSelectImport={() => setModal("import-studio")}
				/>
			)}
			{modal === "import-studio" && (
				<ImportTripModal
					onBack={() => setModal("studio")}
					onClose={() => setModal("")}
					onCreated={(created) => {
						queryClient.setQueryData<TripSummary[]>(
							["trips"],
							(prev = []) => [
								created,
								...prev.filter(
									(t) => t.trip_id !== created.trip_id,
								),
							],
						);
						queryClient.setQueryData(
							["trip", created.trip_id],
							created,
						);
						queryClient.invalidateQueries({ queryKey: ["trips"] });
						setActiveTripId(created.trip_id);
						setModal("");
						routerNavigate(`/trip/${created.trip_code}`);
						notify(
							`Trip imported with ${created.activity_count} scheduled activities.`,
						);
					}}
				/>
			)}
			{modal === "ai-studio" && (
				<AiCreateTripModal
					destinations={destinations}
					onBack={() => setModal("studio")}
					onClose={() => setModal("")}
					onCreated={(created) => {
						queryClient.setQueryData<TripSummary[]>(
							["trips"],
							(prev = []) => [
								created,
								...prev.filter(
									(t) => t.trip_id !== created.trip_id,
								),
							],
						);
						queryClient.setQueryData(
							["trip", created.trip_id],
							created,
						);
						queryClient.invalidateQueries({ queryKey: ["trips"] });
						setActiveTripId(created.trip_id);
						setModal("");
						routerNavigate(`/trip/${created.trip_code}`);
						notify("Trip created.");
					}}
				/>
			)}
			{modal === "manual-studio" && (
				<CreateTripModal
					destinations={destinations}
					onBack={() => setModal("studio")}
					onClose={() => setModal("")}
					onCreated={(created) => {
						queryClient.setQueryData<TripSummary[]>(
							["trips"],
							(prev = []) => [
								created,
								...prev.filter(
									(t) => t.trip_id !== created.trip_id,
								),
							],
						);
						queryClient.setQueryData(
							["trip", created.trip_id],
							created,
						);
						queryClient.invalidateQueries({ queryKey: ["trips"] });
						setActiveTripId(created.trip_id);
						setModal("");
						routerNavigate(`/trip/${created.trip_code}`);
						notify("Trip created.");
					}}
				/>
			)}
			{modal === "expense" && (
				<Modal
					title='Add a shared expense'
					eyebrow='SHARED SPENDING · A LITTLE CLARITY FOR EVERYONE'
					onClose={() => setModal("")}>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							if (!allocationValid) return;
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
							]);
							setModal("");
							notify(
								`${money(converted)} added to the shared ledger. Balances recalculated.`,
							);
						}}>
						<div className='modal-columns'>
							<div className='modal-pane'>
								<label>
									What was it for?
									<input
										autoFocus
										required
										value={expenseName}
										onChange={(e) =>
											setExpenseName(e.target.value)
										}
										placeholder='e.g. A lovely lunch in Gion'
									/>
								</label>
								<div className='form-two'>
									<label>
										Amount
										<input
											type='number'
											min='.01'
											step='.01'
											required
											value={amount}
											onChange={(e) =>
												setAmount(e.target.value)
											}
										/>
									</label>
									<label>
										Currency
										<select
											value={currency}
											onChange={(e) =>
												setCurrency(e.target.value)
											}>
											{["USD", "JPY", "EUR", "GBP"].map(
												(c) => (
													<option key={c}>{c}</option>
												),
											)}
										</select>
									</label>
								</div>
								<div className='fx-preview'>
									<div>
										<Icon name='wallet' size={16} />
										<strong>Exchange rate preview</strong>
										<Pill tone='amber'>Simulated</Pill>
									</div>
									<p>
										1 {currency} ={" "}
										{rates[currency].toFixed(5)} USD
									</p>
									<h3>
										≈{" "}
										{money(
											Number.isFinite(converted)
												? converted
												: 0,
										)}{" "}
										<span>USD</span>
									</h3>
									<small>
										Illustrative rate · Not a live currency
										quote
									</small>
								</div>
								<label>
									<span className='label-row'>
										Category
										<button
											type='button'
											onClick={() => {
												setCategoryName("");
												setEditingCategory("");
												setModal("expense-category");
											}}>
											+ Custom
										</button>
									</span>
									<select
										required
										value={category}
										onChange={(e) =>
											setCategory(e.target.value)
										}>
										{categories.map((c) => (
											<option key={c}>{c}</option>
										))}
									</select>
								</label>
								<label>
									Paid by
									<select
										value={payer}
										onChange={(e) =>
											setPayer(e.target.value)
										}>
										{initialMembers.map((m) => (
											<option key={m.name}>
												{m.name}
											</option>
										))}
									</select>
								</label>
								<div className='form-two'>
									<label>
										Date
										<input
											required
											type='date'
											value={expenseDate}
											onChange={(e) =>
												setExpenseDate(e.target.value)
											}
										/>
									</label>
									<label>
										Optional note
										<input
											value={expenseNote}
											onChange={(e) =>
												setExpenseNote(e.target.value)
											}
											placeholder='A little context…'
										/>
									</label>
								</div>
								{splitMode !== "Equal Split" && (
									<div className='info-banner'>
										Percentage equivalent
										<p>
											{shares
												.map((v, i) =>
													included[i]
														? `${initialMembers[i].name.split(" ")[0]} ${
																converted
																	? (
																			(v /
																				converted) *
																			100
																		).toFixed(
																			1,
																		)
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
							<div className='modal-pane'>
								<div className='section-title'>
									<h3>Split among trip members</h3>
									<span className='muted'>Base USD</span>
								</div>
								<Tabs
									items={[
										"Equal Split",
										"Exact Amounts",
										"Percentages (%)",
									]}
									value={splitMode}
									onChange={changeSplit}
								/>
								<div className='split-heading'>
									<span>
										{included.filter(Boolean).length} of 4
										selected
									</span>
									{splitMode !== "Equal Split" && (
										<button
											type='button'
											onClick={autoBalance}>
											Auto-balance
										</button>
									)}
								</div>
								<div className='split-members'>
									{initialMembers.map((m, i) => (
										<div
											className={`split-member ${
												!included[i] ? "excluded" : ""
											}`}
											key={m.name}>
											<input
												type='checkbox'
												aria-label={`Include ${m.name}`}
												checked={included[i]}
												onChange={() => {
													setIncluded(
														included.map((v, j) =>
															i === j ? !v : v,
														),
													);
													setAllocations(
														allocations.map(
															(v, j) =>
																i === j
																	? "0"
																	: v,
														),
													);
												}}
											/>
											<Avatar name={m.name} />
											<div>
												<strong>{m.name}</strong>
												<small>
													{!included[i]
														? "Excluded"
														: splitMode ===
															  "Equal Split"
															? "Equal share"
															: `${
																	converted
																		? (
																				(shares[
																					i
																				] /
																					converted) *
																				100
																			).toFixed(
																				1,
																			)
																		: 0
																}% of total`}
												</small>
											</div>
											{splitMode === "Equal Split" ? (
												<b>{money(shares[i])}</b>
											) : (
												<div className='share-input'>
													<span>
														{splitMode ===
														"Percentages (%)"
															? "%"
															: "$"}
													</span>
													<input
														type='number'
														step='.01'
														min='0'
														disabled={!included[i]}
														aria-label={`${m.name} ${
															splitMode ===
															"Percentages (%)"
																? "percentage"
																: "share in USD"
														}`}
														value={allocations[i]}
														onChange={(e) =>
															setAllocations(
																allocations.map(
																	(v, j) =>
																		i === j
																			? e
																					.target
																					.value
																			: v,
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
									role='status'>
									<Icon
										name={
											allocationValid ? "check" : "wallet"
										}
										size={16}
									/>
									<div>
										<strong>
											Allocated {money(allocated)} of{" "}
											{money(converted)}
										</strong>
										<small>
											{money(converted - allocated)}{" "}
											remaining
											{splitMode === "Percentages (%)" &&
												` · ${allocations.reduce((s, v, i) => s + (included[i] ? Number(v) : 0), 0).toFixed(2)}% total`}
										</small>
									</div>
								</div>
								<Upload
									label='Attach a receipt photo'
									value={receipt}
									onChange={setReceipt}
								/>
								<div className='modal-actions'>
									<button
										className='text-button'
										type='button'
										onClick={() => {
											setIncluded([
												true,
												true,
												true,
												true,
											]);
											setSplitMode("Equal Split");
										}}>
										Reset to Equal
									</button>
									<Button
										variant='outline'
										onClick={() => setModal("")}>
										Cancel
									</Button>
									<Button
										type='submit'
										disabled={!allocationValid}>
										{splitMode === "Equal Split"
											? "Convert & Add Expense"
											: "Save Unequal Split"}{" "}
										({money(converted)}){" "}
										<Icon name='arrow' size={14} />
									</Button>
								</div>
							</div>
						</div>
					</form>
				</Modal>
			)}
			{modal === "settle" && transfer && (
				<Modal
					title='One step closer to all square.'
					eyebrow='PAYMENT VERIFICATION · MARK DEBT AS SETTLED'
					onClose={() => setModal("")}>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							if (
								cents(Number(paymentAmount)) !==
								cents(transfer.amount)
							)
								return;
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
							]);
							setModal("");
							notify(
								"Payment recorded locally. Net balances have been updated.",
							);
						}}>
						<div className='modal-columns'>
							<div className='modal-pane'>
								<div className='payment-summary'>
									<div>
										<Avatar name={transfer.from} />
										<Icon name='arrow' size={18} />
										<Avatar name={transfer.to} />
									</div>
									<p>
										{transfer.from} → {transfer.to}
									</p>
									<h2>{money(transfer.amount)}</h2>
								</div>
								<label>Payment method</label>
								<div className='focus-tags'>
									{[
										"Bank Transfer",
										"Cash",
										"Revolut / Card",
										"Other",
									].map((m) => (
										<button
											type='button'
											key={m}
											className={
												paymentMethod === m
													? "selected"
													: ""
											}
											onClick={() => setPaymentMethod(m)}>
											{m}
										</button>
									))}
								</div>
								<div className='form-two'>
									<label>
										Settlement date
										<input
											type='date'
											required
											value={paymentDate}
											onChange={(e) =>
												setPaymentDate(e.target.value)
											}
										/>
									</label>
									<label>
										Confirmed amount (USD)
										<input
											required
											min='.01'
											step='.01'
											type='number'
											value={paymentAmount}
											onChange={(e) =>
												setPaymentAmount(e.target.value)
											}
										/>
									</label>
								</div>
								<label>
									Transfer reference / note
									<input
										value={reference}
										onChange={(e) =>
											setReference(e.target.value)
										}
										placeholder='e.g. Bank transfer reference'
									/>
								</label>
								<Upload
									label='Payment screenshot (optional)'
									value={proof}
									onChange={setProof}
								/>
							</div>
							<div className='modal-pane'>
								<h3>Live net balance preview</h3>
								<p className='muted'>
									How this payment changes the group’s
									balances.
								</p>
								{[transfer.from, transfer.to].map((name) => {
									const before =
										settlement.balances.find(
											(b) => b.name === name,
										)?.net || 0;
									const after =
										before +
										(name === transfer.from
											? transfer.amount
											: -transfer.amount);
									return (
										<div
											className='balance-diff'
											key={name}>
											<div className='member-row'>
												<Avatar name={name} />
												<strong>{name}</strong>
											</div>
											<div>
												<span>{money(before)}</span>
												<Icon name='arrow' />
												<strong>{money(after)}</strong>
												<Pill
													tone={
														Math.abs(after) < 0.005
															? "blue"
															: "neutral"
													}>
													{Math.abs(after) < 0.005
														? "Settled"
														: "Remaining"}
												</Pill>
											</div>
										</div>
									);
								})}
								<Safeguard
									tone='warning'
									title={`${payments.length + 1} payment${
										payments.length ? "s" : ""
									} recorded after this step`}>
									<p>
										When every outstanding balance reaches
										zero, your group earns the “All Settled”
										milestone.
									</p>
								</Safeguard>
								<Safeguard title='A record, not a money transfer'>
									<p>
										Confirm only after the payment has been
										received. You can undo this record from
										the audit history.
									</p>
								</Safeguard>
								{cents(Number(paymentAmount)) !==
									cents(transfer.amount) && (
									<p className='field-error'>
										Confirmed amount must match{" "}
										{money(transfer.amount)}.
									</p>
								)}
								<div className='modal-actions'>
									<Button
										variant='outline'
										onClick={() => setModal("")}>
										Cancel
									</Button>
									<Button
										type='submit'
										disabled={
											cents(Number(paymentAmount)) !==
											cents(transfer.amount)
										}>
										Mark {money(transfer.amount)} as Settled{" "}
										<Icon name='arrow' size={14} />
									</Button>
								</div>
							</div>
						</div>
					</form>
				</Modal>
			)}
			{modal === "logout" && (
				<Modal
					title='Until the next adventure.'
					eyebrow='SIGN OUT & SESSION SECURITY'
					onClose={() => setModal("")}>
					<div className='modal-columns'>
						<div className='modal-pane'>
							<div className='member-row'>
								<Avatar
									name={profile.name}
									avatarUrl={profile.avatarUrl}
								/>
								<div>
									<strong>{profile.name}</strong>
									<p>
										{profile.email} ·{" "}
										{user?.is_verified
											? "Verified"
											: "Unverified"}
									</p>
								</div>
							</div>
							<h3>Where would you like to sign out?</h3>
							{(
								[
									[
										"current",
										"This device only",
										"Sign out of this browser only",
									],
									[
										"all",
										"All active devices",
										`Sign out from all ${activeSessions.length || 1} active session${(activeSessions.length || 1) === 1 ? "" : "s"} across your devices`,
									],
								] as const
							).map(([value, title, detail]) => (
								<label
									className={`choice-card ${
										logoutScope === value ? "chosen" : ""
									}`}
									key={value}>
									<input
										type='radio'
										name='logout'
										checked={logoutScope === value}
										onChange={() => setLogoutScope(value)}
									/>
									<div>
										<strong>{title}</strong>
										<small>{detail}</small>
									</div>
								</label>
							))}
							<label className='checkbox-label'>
								<input
									type='checkbox'
									checked={clearCache}
									onChange={(e) =>
										setClearCache(e.target.checked)
									}
								/>
								Clear local session data from this shared
								browser
							</label>
						</div>
						<div className='modal-pane'>
							<Safeguard
								tone='info'
								title='Instant session sign-out'>
								<p>
									Signing out immediately ends your selected
									sessions and clears your local workspace
									data on this device.
								</p>
							</Safeguard>
							<h3>
								Active session devices (
								{activeSessions.length || 1})
							</h3>
							{isLoadingSessions ? (
								<p className='muted'>
									Loading active sessions…
								</p>
							) : (
								(activeSessions.length > 0
									? activeSessions
									: [
											{
												session_id: "current",
												user_agent: "Current browser",
												created_at:
													new Date().toISOString(),
												expires_at:
													new Date().toISOString(),
												is_current: true,
											},
										]
								).map((s) => {
									const startedAt =
										s.created_at &&
										!Number.isNaN(Date.parse(s.created_at))
											? new Date(
													s.created_at,
												).toLocaleDateString("en-US", {
													month: "short",
													day: "numeric",
												})
											: null;
									return (
										<div
											className='device-row'
											key={s.session_id}>
											<Icon name='shield' />
											<span>
												{formatSessionDevice(
													s.user_agent,
												)}
												<small>
													{s.is_current
														? "Current device"
														: "Signed-in device"}
													{startedAt
														? ` · Signed in ${startedAt}`
														: ""}
												</small>
											</span>
											<Pill
												tone={
													s.is_current
														? "blue"
														: "neutral"
												}>
												{s.is_current
													? "Current"
													: "Active"}
											</Pill>
										</div>
									);
								})
							)}
							<div className='modal-actions'>
								<Button
									variant='outline'
									disabled={isSigningOut}
									onClick={() => setModal("")}>
									Stay signed in
								</Button>
								<Button
									icon='logout'
									disabled={isSigningOut}
									onClick={() => {
										setModal("");
										onSignOut(logoutScope);
									}}>
									{isSigningOut ? (
										"Signing out..."
									) : (
										<>
											Sign Out Now{" "}
											<Icon name='arrow' size={15} />
										</>
									)}
								</Button>
							</div>
						</div>
					</div>
				</Modal>
			)}
			{(modal === "category" || modal === "expense-category") && (
				<Modal
					title={
						editingCategory
							? "Edit category"
							: "A category of your own."
					}
					eyebrow='CUSTOM EXPENSE CATEGORIES'
					onClose={() =>
						setModal(modal === "expense-category" ? "expense" : "")
					}>
					<form
						className='simple-form'
						onSubmit={(e) => {
							e.preventDefault();
							const value = categoryName.trim();
							if (
								!value ||
								categories.some(
									(c) =>
										c.toLowerCase() ===
											value.toLowerCase() &&
										c !== editingCategory,
								)
							) {
								notify("Choose a unique category name.");
								return;
							}
							setCategories(
								editingCategory
									? categories.map((c) =>
											c === editingCategory ? value : c,
										)
									: [...categories, value],
							);
							if (editingCategory) {
								setExpenses(
									expenses.map((e) =>
										e.category === editingCategory
											? { ...e, category: value }
											: e,
									),
								);
								if (category === editingCategory)
									setCategory(value);
							} else setCategory(value);
							setModal(
								modal === "expense-category" ? "expense" : "",
							);
						}}>
						<label>
							Category name
							<input
								required
								maxLength={40}
								autoFocus
								value={categoryName}
								onChange={(e) =>
									setCategoryName(e.target.value)
								}
								placeholder='e.g. Little luxuries'
							/>
						</label>
						<div className='modal-actions'>
							<Button
								variant='outline'
								onClick={() =>
									setModal(
										modal === "expense-category"
											? "expense"
											: "",
									)
								}>
								Cancel
							</Button>
							<Button type='submit'>Save category</Button>
						</div>
					</form>
				</Modal>
			)}
			{modal === "profile" && (
				<Modal
					title='The little details, updated.'
					eyebrow='EDIT PROFILE'
					onClose={() => {
						setProfileFormError("");
						setModal("");
					}}>
					<form
						className='simple-form'
						onSubmit={(e) => {
							e.preventDefault();
							const trimmedName = editName.trim();
							if (!trimmedName) {
								setProfileFormError(
									"Full name cannot be empty.",
								);
								return;
							}
							if (editBio.trim().length > 500) {
								setProfileFormError(
									"Bio must be 500 characters or fewer.",
								);
								return;
							}
							setProfileFormError("");
							updateProfileMutation.mutate({
								full_name: trimmedName,
								bio: editBio.trim() || null,
								avatar_url: editAvatarUrl.trim() || null,
							});
						}}>
						<div className='profile-avatar-preview'>
							<Avatar
								name={editName.trim() || profile.name}
								avatarUrl={editAvatarUrl.trim() || null}
							/>
							<div className='profile-avatar-preview-meta'>
								<strong>
									{editName.trim() || profile.name}
								</strong>
								<small>
									{editAvatarUrl.trim()
										? "Custom avatar preview"
										: "Using initials avatar"}
								</small>
							</div>
							{editAvatarUrl.trim() && (
								<Button
									variant='outline'
									onClick={() => setEditAvatarUrl("")}>
									Remove photo
								</Button>
							)}
						</div>
						<label>
							Full name
							<input
								name='name'
								autoComplete='name'
								required
								maxLength={255}
								value={editName}
								onChange={(e) => setEditName(e.target.value)}
							/>
						</label>
						<label>
							Email address
							<input
								name='email'
								type='email'
								disabled
								value={profile.email}
							/>
						</label>
						<label>
							Bio ({editBio.length}/500)
							<textarea
								name='bio'
								rows={3}
								maxLength={500}
								placeholder='Tell your travel crew a bit about your travel style...'
								value={editBio}
								onChange={(e) => setEditBio(e.target.value)}
							/>
						</label>
						<label>
							Avatar URL (optional)
							<input
								name='avatar_url'
								placeholder='https://... or upload an image below'
								value={
									editAvatarUrl.startsWith("data:")
										? "(Uploaded image attached)"
										: editAvatarUrl
								}
								onChange={(e) =>
									setEditAvatarUrl(e.target.value)
								}
							/>
						</label>
						<label>
							Upload avatar image (PNG/JPEG/WebP, max 5 MB)
							<input
								type='file'
								accept='image/png,image/jpeg,image/webp'
								onChange={(e) => {
									const file = e.target.files?.[0];
									if (!file) return;
									if (
										![
											"image/png",
											"image/jpeg",
											"image/webp",
										].includes(file.type)
									) {
										setProfileFormError(
											"Avatar must be a PNG, JPEG, or WebP image.",
										);
										return;
									}
									if (file.size > 5 * 1024 * 1024) {
										setProfileFormError(
											"Avatar image must be 5 MB or smaller.",
										);
										return;
									}
									setProfileFormError("");
									const reader = new FileReader();
									reader.onload = () => {
										if (typeof reader.result === "string") {
											setEditAvatarUrl(reader.result);
										}
									};
									reader.readAsDataURL(file);
								}}
							/>
						</label>
						{profileFormError && (
							<div className='auth-error' role='alert'>
								{profileFormError}
							</div>
						)}
						<div className='modal-actions'>
							<Button
								variant='outline'
								onClick={() => {
									setProfileFormError("");
									setModal("");
								}}>
								Cancel
							</Button>
							<Button
								type='submit'
								disabled={updateProfileMutation.isPending}>
								{updateProfileMutation.isPending
									? "Saving..."
									: "Save profile"}
							</Button>
						</div>
					</form>
				</Modal>
			)}
			{modal === "password" && (
				<Modal
					title='A fresh password.'
					eyebrow='ACCOUNT SECURITY'
					onClose={() => {
						setPasswordFormError("");
						setModal("");
					}}>
					<form
						className='simple-form'
						onSubmit={(e) => {
							e.preventDefault();
							if (newPasswordInput.length < 8) {
								setPasswordFormError(
									"New password must be at least 8 characters.",
								);
								return;
							}
							if (newPasswordInput !== confirmPasswordInput) {
								setPasswordFormError(
									"Your new passwords don’t match.",
								);
								return;
							}
							setPasswordFormError("");
							changePasswordMutation.mutate({
								current_password: currentPasswordInput,
								new_password: newPasswordInput,
							});
						}}>
						{user?.auth_provider === "google" && (
							<Safeguard title='Google sign-in account'>
								<p>
									Your account signs in with Google. Password
									updates apply only to accounts created with
									an email and password.
								</p>
							</Safeguard>
						)}
						<label>
							Current password
							<input
								type='password'
								name='current'
								autoComplete='current-password'
								required
								value={currentPasswordInput}
								onChange={(e) =>
									setCurrentPasswordInput(e.target.value)
								}
							/>
						</label>
						<label>
							New password
							<input
								type='password'
								name='new'
								autoComplete='new-password'
								required
								minLength={8}
								maxLength={128}
								value={newPasswordInput}
								onChange={(e) =>
									setNewPasswordInput(e.target.value)
								}
							/>
						</label>
						<label>
							Confirm password
							<input
								type='password'
								name='confirm'
								autoComplete='new-password'
								required
								minLength={8}
								maxLength={128}
								value={confirmPasswordInput}
								onChange={(e) =>
									setConfirmPasswordInput(e.target.value)
								}
							/>
						</label>
						{passwordFormError && (
							<div className='auth-error' role='alert'>
								{passwordFormError}
							</div>
						)}
						<div className='modal-actions'>
							<Button
								variant='outline'
								onClick={() => {
									setPasswordFormError("");
									setModal("");
								}}>
								Cancel
							</Button>
							<Button
								type='submit'
								disabled={changePasswordMutation.isPending}>
								{changePasswordMutation.isPending
									? "Updating..."
									: "Update password"}
							</Button>
						</div>
					</form>
				</Modal>
			)}
			{notice && (
				<div className='toast' role='status' aria-live='polite'>
					<Icon name='check' size={18} />
					<span>{notice}</span>
					<button
						type='button'
						aria-label='Dismiss notification'
						onClick={() => setNotice("")}>
						<Icon name='close' size={15} />
					</button>
				</div>
			)}
		</div>
	);
}
