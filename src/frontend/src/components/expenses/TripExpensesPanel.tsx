import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	AlertCircle,
	ArrowRight,
	Check,
	Download,
	Pencil,
	Plus,
	Search,
	Send,
	ShieldAlert,
	Trash2,
	Users,
	Wallet,
} from "lucide-react";

import { ModalDialog } from "@/components/schedule/ModalDialog";
import "@/components/expenses/expenseViews.css";
import {
	expenseLedgerCsv,
	type ExpenseLedgerEntry,
} from "@/components/expenses/expenseViewData";
import {
	ApiError,
	canManageTrip,
	expensesApi,
	notificationsApi,
	tripsApi,
	type AuthUser,
	type ExpenseCreatePayload,
	type ExpenseRecord,
	type ExpenseUpdatePayload,
	type SettlementRecord,
	type SuggestedTransfer,
} from "@/lib/api";
import { formatMoney, toIsoDate } from "@/lib/scheduleUtils";

interface TripExpensesPanelProps {
	tripRef: string;
	currentUser?: AuthUser | null;
	onBackToTrips: () => void;
	onNotify: (message: string) => void;
}

type SplitMode = "equal" | "exact" | "percentage";
type SortOrder = "newest" | "oldest" | "amount_desc" | "amount_asc";

const DEFAULT_CATEGORIES = [
	"Food & drinks",
	"Transport",
	"Accommodation",
	"Activities",
	"Shopping",
	"Other",
];

const ZERO_DECIMAL_CURRENCIES = new Set(["VND", "JPY", "KRW"]);

const SUPPORTED_CURRENCIES = [
	"VND",
	"USD",
	"EUR",
	"GBP",
	"JPY",
	"KRW",
	"SGD",
	"THB",
	"AUD",
];

const FALLBACK_USD_RATES: Record<string, number> = {
	USD: 1,
	VND: 0.00004,
	EUR: 1.08,
	GBP: 1.27,
	JPY: 0.00659,
	KRW: 0.00073,
	SGD: 0.74,
	THB: 0.029,
	AUD: 0.65,
};

function currencyDecimals(code: string): number {
	return ZERO_DECIMAL_CURRENCIES.has(code.trim().toUpperCase()) ? 0 : 2;
}

function roundHalfUp(value: number, decimals: number): number {
	const scale = 10 ** decimals;
	return Math.floor(value * scale + 0.5 + 1e-12) / scale;
}

function toMinorInt(value: number, decimals: number): number {
	const scale = 10 ** decimals;
	return Math.floor(value * scale + 0.5 + 1e-12);
}

function toMinorBigInt(value: number, decimals: number): bigint {
	return BigInt(toMinorInt(value, decimals));
}

function formatInputAmount(value: number, decimals: number): string {
	if (!Number.isFinite(value)) return "";
	if (decimals === 0) return String(Math.round(value));
	return value
		.toFixed(decimals)
		.replace(/\.?0+$/, (m) => (m === ".00" ? "" : m));
}

function hasExcessPrecision(raw: string, decimals: number): boolean {
	const trimmed = raw.trim();
	if (!trimmed) return false;
	const parts = trimmed.split(".");
	if (parts.length === 1) return false;
	const frac = parts[1].replace(/0+$/, "");
	return frac.length > decimals;
}

function computeEqualPreviewShares(
	totalAmount: number,
	participantIds: string[],
	decimals: number,
): Map<string, number> {
	const result = new Map<string, number>();
	if (
		!Number.isFinite(totalAmount) ||
		totalAmount <= 0 ||
		participantIds.length === 0
	) {
		return result;
	}
	const scale = 10 ** decimals;
	const totalMinor = toMinorInt(totalAmount, decimals);
	const count = participantIds.length;
	const baseMinor = Math.floor(totalMinor / count);
	const remainder = totalMinor - baseMinor * count;
	const ranked = [...participantIds].sort();
	ranked.forEach((uid, idx) => {
		const minor = baseMinor + (idx < remainder ? 1 : 0);
		result.set(uid, minor / scale);
	});
	return result;
}

function computeDefaultPercentages(
	participantIds: string[],
): Record<string, string> {
	const result: Record<string, string> = {};
	const count = participantIds.length;
	if (count === 0) return result;
	const totalBp = 10000;
	const baseBp = Math.floor(totalBp / count);
	const rem = totalBp - baseBp * count;
	participantIds.forEach((uid, idx) => {
		const bp = baseBp + (idx < rem ? 1 : 0);
		result[uid] = (bp / 100).toFixed(2).replace(/\.00$/, "");
	});
	return result;
}

function initialsOf(name: string): string {
	return (
		name
			.trim()
			.split(/\s+/)
			.map((part) => part[0] || "")
			.join("")
			.slice(0, 2)
			.toUpperCase() || "TF"
	);
}

function splitModeLabel(mode: string): string {
	if (mode === "exact") return "Exact split";
	if (mode === "percentage") return "Percentage split";
	return "Split equally";
}

export function TripExpensesPanel({
	tripRef,
	currentUser,
	onBackToTrips,
	onNotify,
}: TripExpensesPanelProps) {
	const queryClient = useQueryClient();
	const [activeTab, setActiveTab] = useState<"ledger" | "settlement">(
		"ledger",
	);
	const [categoryFilter, setCategoryFilter] = useState<string>("all");
	const [searchQuery, setSearchQuery] = useState<string>("");
	const [payerFilter, setPayerFilter] = useState<string>("all");
	const [sortBy, setSortBy] = useState<SortOrder>("newest");

	// Add / Edit Expense Modal state
	const [showExpenseModal, setShowExpenseModal] = useState(false);
	const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(
		null,
	);
	const [description, setDescription] = useState("");
	const [amountInput, setAmountInput] = useState("");
	const [expenseCurrency, setExpenseCurrency] = useState("VND");
	const [exchangeRateInput, setExchangeRateInput] = useState("");
	const [category, setCategory] = useState(DEFAULT_CATEGORIES[0]);
	const [paidByUserId, setPaidByUserId] = useState("");
	const [splitMode, setSplitMode] = useState<SplitMode>("equal");
	const [participantIds, setParticipantIds] = useState<string[]>([]);
	const [customSplitInputs, setCustomSplitInputs] = useState<
		Record<string, string>
	>({});
	const [expenseDate, setExpenseDate] = useState(() => toIsoDate(new Date()));
	const [note, setNote] = useState("");
	const [expenseFormError, setExpenseFormError] = useState<string | null>(
		null,
	);
	const [expenseSubmittedAttempt, setExpenseSubmittedAttempt] =
		useState(false);

	// Settlement modal state
	const [settlingTransfer, setSettlingTransfer] =
		useState<SuggestedTransfer | null>(null);
	const [paymentMethod, setPaymentMethod] = useState("Bank Transfer");
	const [paymentDate, setPaymentDate] = useState(() => toIsoDate(new Date()));
	const [paymentReference, setPaymentReference] = useState("");
	const [settlementFormError, setSettlementFormError] = useState<
		string | null
	>(null);

	// Confirmation dialogs & per-row pending tracking
	const [deletingExpense, setDeletingExpense] =
		useState<ExpenseRecord | null>(null);
	const [deleteError, setDeleteError] = useState<string | null>(null);
	const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(
		null,
	);
	const [undoingSettlement, setUndoingSettlement] =
		useState<SettlementRecord | null>(null);
	const [undoError, setUndoError] = useState<string | null>(null);
	const [undoingSettlementId, setUndoingSettlementId] = useState<
		string | null
	>(null);

	const {
		data: trip,
		isLoading: isLoadingTrip,
		error: tripError,
		refetch: refetchTrip,
	} = useQuery({
		queryKey: ["trip", tripRef],
		queryFn: () => tripsApi.get(tripRef),
		refetchInterval: 15000,
		refetchOnWindowFocus: true,
		enabled: Boolean(tripRef),
	});

	const {
		data: overview,
		isLoading: isLoadingOverview,
		error: overviewError,
		refetch: refetchOverview,
	} = useQuery({
		queryKey: ["trip-expenses", trip?.trip_id],
		queryFn: () => expensesApi.getOverview(trip!.trip_id),
		refetchOnWindowFocus: true,
		enabled: Boolean(trip?.trip_id),
	});

	const { data: notificationSettings } = useQuery({
		queryKey: [
			"trip-notification-settings",
			trip?.trip_id || "",
			trip?.role,
		],
		queryFn: () => notificationsApi.getTripSettings(trip!.trip_id),
		gcTime: 0,
		enabled: Boolean(trip?.trip_id && canManageTrip(trip.role)),
	});

	const refreshAllExpenseAndBudgetQueries = () => {
		queryClient.invalidateQueries({ queryKey: ["trips"] });
		queryClient.invalidateQueries({ queryKey: ["trip", tripRef] });
		queryClient.invalidateQueries({
			queryKey: ["notifications", "global"],
		});
		if (trip) {
			queryClient.invalidateQueries({ queryKey: ["trip", trip.trip_id] });
			queryClient.invalidateQueries({
				queryKey: ["trip", trip.trip_code],
			});
			queryClient.invalidateQueries({
				queryKey: ["trip-expenses", trip.trip_id],
			});
			queryClient.invalidateQueries({
				queryKey: ["trip-notifications", trip.trip_id],
			});
		}
	};

	const sendBalanceSummaryMutation = useMutation({
		mutationFn: () => notificationsApi.sendBalanceSummary(trip!.trip_id),
		onSuccess: (res) => {
			queryClient.invalidateQueries({
				queryKey: ["notifications", "global"],
			});
			if (trip?.trip_id) {
				queryClient.invalidateQueries({
					queryKey: ["trip-notifications", trip.trip_id],
				});
			}
			onNotify(res.message || "Balance summary sent to Discord.");
		},
		onError: (err) => {
			onNotify(
				err instanceof ApiError
					? err.message
					: "Could not send balance summary.",
			);
		},
	});

	// Keep payer defaulted on initial load without overriding user participant selections
	useEffect(() => {
		if (!trip || showExpenseModal) return;
		if (!paidByUserId) {
			const selfMember = trip.members.find(
				(m) => m.user_id === currentUser?.user_id,
			);
			setPaidByUserId(
				selfMember?.user_id || trip.members[0]?.user_id || "",
			);
		}
	}, [trip, currentUser?.user_id, paidByUserId, showExpenseModal]);

	const createExpenseMutation = useMutation({
		mutationFn: (payload: ExpenseCreatePayload) =>
			expensesApi.create(trip!.trip_id, payload),
		onSuccess: (updatedOverview) => {
			queryClient.setQueryData(
				["trip-expenses", trip!.trip_id],
				updatedOverview,
			);
			refreshAllExpenseAndBudgetQueries();
			setShowExpenseModal(false);
			setEditingExpense(null);
			setExpenseFormError(null);
			onNotify(
				`Expense added. Your trip budget is now ${formatMoney(updatedOverview.my_spent, updatedOverview.base_currency)} / ${formatMoney(updatedOverview.total_budget, updatedOverview.base_currency)}.`,
			);
		},
		onError: (err) => {
			const msg =
				err instanceof ApiError
					? err.message
					: "Could not add expense.";
			setExpenseFormError(msg);
			onNotify(msg);
		},
	});

	const updateExpenseMutation = useMutation({
		mutationFn: ({
			expenseId,
			payload,
		}: {
			expenseId: string;
			payload: ExpenseUpdatePayload;
		}) => expensesApi.update(trip!.trip_id, expenseId, payload),
		onSuccess: (updatedOverview) => {
			queryClient.setQueryData(
				["trip-expenses", trip!.trip_id],
				updatedOverview,
			);
			refreshAllExpenseAndBudgetQueries();
			setShowExpenseModal(false);
			setEditingExpense(null);
			setExpenseFormError(null);
			onNotify("Expense updated and balances recalculated.");
		},
		onError: (err) => {
			const msg =
				err instanceof ApiError
					? err.message
					: "Could not update expense.";
			setExpenseFormError(msg);
			onNotify(msg);
		},
	});

	const deleteExpenseMutation = useMutation({
		mutationFn: (expenseId: string) => {
			setDeletingExpenseId(expenseId);
			return expensesApi.delete(trip!.trip_id, expenseId);
		},
		onSuccess: (updatedOverview) => {
			queryClient.setQueryData(
				["trip-expenses", trip!.trip_id],
				updatedOverview,
			);
			refreshAllExpenseAndBudgetQueries();
			setDeletingExpense(null);
			setDeleteError(null);
			onNotify("Expense deleted and balances updated.");
		},
		onError: (err) => {
			const msg =
				err instanceof ApiError
					? err.message
					: "Could not delete expense.";
			setDeleteError(msg);
			onNotify(msg);
		},
		onSettled: () => {
			setDeletingExpenseId(null);
		},
	});

	const settleMutation = useMutation({
		mutationFn: (tr: SuggestedTransfer) =>
			expensesApi.recordSettlement(trip!.trip_id, {
				from_user_id: tr.from_user_id,
				to_user_id: tr.to_user_id,
				amount: tr.amount,
				payment_method: paymentMethod,
				payment_date: paymentDate,
				reference: paymentReference.trim() || null,
			}),
		onSuccess: (updatedOverview) => {
			queryClient.setQueryData(
				["trip-expenses", trip!.trip_id],
				updatedOverview,
			);
			refreshAllExpenseAndBudgetQueries();
			setSettlingTransfer(null);
			setPaymentReference("");
			setSettlementFormError(null);
			onNotify("Settlement recorded.");
		},
		onError: (err) => {
			const msg =
				err instanceof ApiError
					? err.message
					: "Could not record settlement.";
			setSettlementFormError(msg);
			onNotify(msg);
		},
	});

	const undoSettlementMutation = useMutation({
		mutationFn: (settlementId: string) => {
			setUndoingSettlementId(settlementId);
			return expensesApi.undoSettlement(trip!.trip_id, settlementId);
		},
		onSuccess: (updatedOverview) => {
			queryClient.setQueryData(
				["trip-expenses", trip!.trip_id],
				updatedOverview,
			);
			refreshAllExpenseAndBudgetQueries();
			setUndoingSettlement(null);
			setUndoError(null);
			onNotify("Settlement reversed.");
		},
		onError: (err) => {
			const msg =
				err instanceof ApiError
					? err.message
					: "Could not reverse settlement.";
			setUndoError(msg);
			onNotify(msg);
		},
		onSettled: () => {
			setUndoingSettlementId(null);
		},
	});

	const availableCategories = useMemo(() => {
		const set = new Set<string>(DEFAULT_CATEGORIES);
		for (const exp of overview?.expenses || []) {
			if (exp.category?.trim()) set.add(exp.category.trim());
		}
		return Array.from(set);
	}, [overview?.expenses]);

	const payerFilterOptions = useMemo(() => {
		const map = new Map<string, string>();
		for (const m of trip?.members || []) {
			map.set(m.user_id, m.full_name);
		}
		for (const exp of overview?.expenses || []) {
			if (!map.has(exp.paid_by_user_id)) {
				map.set(exp.paid_by_user_id, exp.paid_by_name);
			}
		}
		return Array.from(map.entries()).map(([user_id, full_name]) => ({
			user_id,
			full_name,
		}));
	}, [trip?.members, overview?.expenses]);

	const filteredExpenses = useMemo(() => {
		const list = overview?.expenses || [];
		const q = searchQuery.trim().toLowerCase();
		const filtered = list.filter((item) => {
			if (categoryFilter !== "all" && item.category !== categoryFilter) {
				return false;
			}
			if (payerFilter !== "all" && item.paid_by_user_id !== payerFilter) {
				return false;
			}
			if (q) {
				const haystack =
					`${item.description} ${item.note || ""} ${item.paid_by_name} ${item.category}`.toLowerCase();
				if (!haystack.includes(q)) return false;
			}
			return true;
		});

		const sorted = [...filtered];
		sorted.sort((a, b) => {
			if (sortBy === "oldest") {
				return (
					a.expense_date.localeCompare(b.expense_date) ||
					a.created_at.localeCompare(b.created_at)
				);
			}
			if (sortBy === "amount_desc") {
				return b.amount - a.amount;
			}
			if (sortBy === "amount_asc") {
				return a.amount - b.amount;
			}
			return (
				b.expense_date.localeCompare(a.expense_date) ||
				b.created_at.localeCompare(a.created_at)
			);
		});
		return sorted;
	}, [overview?.expenses, categoryFilter, payerFilter, searchQuery, sortBy]);

	const hasActiveFilters =
		categoryFilter !== "all" ||
		payerFilter !== "all" ||
		searchQuery.trim().length > 0;

	const baseCurrency =
		overview?.base_currency || trip?.base_currency || "VND";
	const baseDecimals = currencyDecimals(baseCurrency);
	const origDecimals = currencyDecimals(expenseCurrency);
	const isForeignCurrency =
		expenseCurrency.toUpperCase() !== baseCurrency.toUpperCase();

	const modalMemberOptions = useMemo(() => {
		const map = new Map<
			string,
			{ user_id: string; full_name: string; isFormer?: boolean }
		>();
		for (const m of trip?.members || []) {
			map.set(m.user_id, { user_id: m.user_id, full_name: m.full_name });
		}
		if (editingExpense) {
			if (!map.has(editingExpense.paid_by_user_id)) {
				map.set(editingExpense.paid_by_user_id, {
					user_id: editingExpense.paid_by_user_id,
					full_name: `${editingExpense.paid_by_name} (Former member)`,
					isFormer: true,
				});
			}
			for (const sp of editingExpense.splits) {
				if (!map.has(sp.user_id)) {
					map.set(sp.user_id, {
						user_id: sp.user_id,
						full_name: `${sp.full_name} (Former member)`,
						isFormer: true,
					});
				}
			}
		}
		return Array.from(map.values());
	}, [trip?.members, editingExpense]);

	const parsedAmount = Number(amountInput);
	const parsedRate = exchangeRateInput.trim()
		? Number(exchangeRateInput)
		: null;

	const fallbackRate = useMemo(() => {
		if (!isForeignCurrency) return 1;
		const orig = expenseCurrency.toUpperCase();
		const base = baseCurrency.toUpperCase();
		if (orig in FALLBACK_USD_RATES && base in FALLBACK_USD_RATES) {
			return FALLBACK_USD_RATES[orig] / FALLBACK_USD_RATES[base];
		}
		return null;
	}, [isForeignCurrency, expenseCurrency, baseCurrency]);

	const convertedPreviewAmount = useMemo(() => {
		if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return null;
		if (!isForeignCurrency) {
			return roundHalfUp(parsedAmount, baseDecimals);
		}
		if (
			parsedRate !== null &&
			Number.isFinite(parsedRate) &&
			parsedRate > 0
		) {
			return roundHalfUp(parsedAmount * parsedRate, baseDecimals);
		}
		if (
			editingExpense &&
			editingExpense.currency.toUpperCase() ===
				expenseCurrency.toUpperCase() &&
			Math.abs(parsedAmount - editingExpense.original_amount) < 1e-9
		) {
			return editingExpense.amount;
		}
		if (fallbackRate !== null) {
			return roundHalfUp(parsedAmount * fallbackRate, baseDecimals);
		}
		return null;
	}, [
		parsedAmount,
		isForeignCurrency,
		baseDecimals,
		parsedRate,
		editingExpense,
		expenseCurrency,
		fallbackRate,
	]);

	const equalPreviewShares = useMemo(
		() =>
			convertedPreviewAmount !== null
				? computeEqualPreviewShares(
						convertedPreviewAmount,
						participantIds,
						baseDecimals,
					)
				: new Map<string, number>(),
		[convertedPreviewAmount, participantIds, baseDecimals],
	);

	const customSplitStatus = useMemo(() => {
		if (splitMode === "equal") {
			return { valid: true, remaining: 0, message: "" };
		}
		if (participantIds.length === 0) {
			return {
				valid: false,
				remaining: 0,
				message: "Select at least one participant.",
			};
		}
		if (splitMode === "exact") {
			if (convertedPreviewAmount === null) {
				return {
					valid: false,
					remaining: 0,
					message: "Enter a valid amount first.",
				};
			}
			const targetMinor = toMinorInt(
				convertedPreviewAmount,
				baseDecimals,
			);
			let allocatedMinor = 0;
			for (const uid of participantIds) {
				const raw = (customSplitInputs[uid] ?? "").trim();
				const num = Number(raw);
				if (raw === "" || !Number.isFinite(num) || num < 0) {
					return {
						valid: false,
						remaining: 0,
						message:
							"Enter a non-negative share for every selected member.",
					};
				}
				if (hasExcessPrecision(raw, baseDecimals)) {
					return {
						valid: false,
						remaining: 0,
						message: `Exact shares cannot exceed ${baseDecimals} decimal places for ${baseCurrency}.`,
					};
				}
				allocatedMinor += toMinorInt(num, baseDecimals);
			}
			const diffMinor = targetMinor - allocatedMinor;
			const remaining = diffMinor / 10 ** baseDecimals;
			return {
				valid: diffMinor === 0,
				remaining,
				message:
					diffMinor === 0
						? "Exact shares match total."
						: diffMinor > 0
							? `${formatMoney(remaining, baseCurrency)} remaining to allocate.`
							: `Allocated ${formatMoney(Math.abs(remaining), baseCurrency)} over total.`,
			};
		}

		// percentage mode
		let totalBp = 0;
		for (const uid of participantIds) {
			const raw = (customSplitInputs[uid] ?? "").trim();
			const num = Number(raw);
			if (raw === "" || !Number.isFinite(num) || num < 0) {
				return {
					valid: false,
					remaining: 0,
					message:
						"Enter a non-negative percentage for every selected member.",
				};
			}
			totalBp += Math.round(num * 100);
		}
		const diffBp = 10000 - totalBp;
		const remainingPct = diffBp / 100;
		return {
			valid: diffBp === 0,
			remaining: remainingPct,
			message:
				diffBp === 0
					? "Percentages total 100%."
					: diffBp > 0
						? `${remainingPct.toFixed(2).replace(/\.00$/, "")}% remaining to reach 100%.`
						: `${Math.abs(remainingPct).toFixed(2).replace(/\.00$/, "")}% over 100%.`,
		};
	}, [
		splitMode,
		participantIds,
		convertedPreviewAmount,
		baseDecimals,
		customSplitInputs,
		baseCurrency,
	]);

	const clientValidationError = useMemo(() => {
		if (!description.trim()) return "Enter an expense description.";
		if (
			!amountInput.trim() ||
			!Number.isFinite(parsedAmount) ||
			parsedAmount <= 0
		) {
			return "Enter an amount greater than 0.";
		}
		if (hasExcessPrecision(amountInput, origDecimals)) {
			return origDecimals === 0
				? `${expenseCurrency} amounts must be whole numbers.`
				: `${expenseCurrency} amounts can have at most ${origDecimals} decimal places.`;
		}
		if (isForeignCurrency) {
			if (
				exchangeRateInput.trim() &&
				(!Number.isFinite(parsedRate) || (parsedRate ?? 0) <= 0)
			) {
				return "Exchange rate must be a positive number.";
			}
			if (convertedPreviewAmount === null) {
				return `Enter an exchange rate to convert ${expenseCurrency} to ${baseCurrency}.`;
			}
			if (convertedPreviewAmount <= 0) {
				return "Converted amount must be greater than zero.";
			}
		}
		if (participantIds.length === 0) {
			return "Select at least one participant to split this expense.";
		}
		if (splitMode !== "equal" && !customSplitStatus.valid) {
			return customSplitStatus.message;
		}
		return null;
	}, [
		description,
		amountInput,
		parsedAmount,
		origDecimals,
		expenseCurrency,
		isForeignCurrency,
		exchangeRateInput,
		parsedRate,
		convertedPreviewAmount,
		baseCurrency,
		participantIds.length,
		splitMode,
		customSplitStatus,
	]);

	if (isLoadingTrip || isLoadingOverview) {
		return (
			<div
				className='surface trip-loading-card planner-state-card'
				role='status'
				aria-live='polite'>
				<div className='auth-loading-spinner' aria-hidden='true' />
				<p className='muted'>
					Loading shared expenses &amp; personal budget…
				</p>
			</div>
		);
	}

	const activeError = tripError || overviewError;
	if (activeError || !trip || !overview) {
		const isForbidden =
			activeError instanceof ApiError && activeError.status === 403;
		return (
			<div className='surface planner-state-card' role='alert'>
				<h2 className='planner-error-title'>
					<ShieldAlert size={20} aria-hidden='true' />
					{isForbidden
						? "Access restricted — Invitation required"
						: "Unable to load trip expenses"}
				</h2>
				<p className='muted planner-error-desc'>
					{activeError instanceof ApiError
						? activeError.message
						: "This trip workspace could not be loaded."}
				</p>
				<div className='button-row planner-error-actions'>
					<button
						type='button'
						className='btn btn-outline'
						onClick={onBackToTrips}>
						← Back to My Trips
					</button>
					{!isForbidden && (
						<button
							type='button'
							className='btn btn-secondary'
							onClick={() => {
								void refetchTrip();
								void refetchOverview();
							}}>
							Retry
						</button>
					)}
				</div>
			</div>
		);
	}

	const canSettle = (transfer: SuggestedTransfer) =>
		canManageTrip(trip.role) ||
		transfer.from_user_id === currentUser?.user_id ||
		transfer.to_user_id === currentUser?.user_id;

	const mySpent = overview.my_spent;
	const totalBudget = overview.total_budget;
	const totalSpent = overview.total_spent;
	const myBalanceEntry = overview.balances.find(
		(b) => b.user_id === currentUser?.user_id,
	);
	const myNet = myBalanceEntry?.net ?? 0;
	const budgetPct =
		totalBudget > 0 ? Math.round((mySpent / totalBudget) * 100) : 0;

	const currencySelectOptions = Array.from(
		new Set([
			baseCurrency.toUpperCase(),
			expenseCurrency.toUpperCase(),
			...SUPPORTED_CURRENCIES,
		]),
	);

	const modalCategoryOptions = Array.from(
		new Set([...availableCategories, category].filter(Boolean)),
	);

	const openAddExpenseDialog = () => {
		const selfMember = trip.members.find(
			(m) => m.user_id === currentUser?.user_id,
		);
		setEditingExpense(null);
		setPaidByUserId(selfMember?.user_id || trip.members[0]?.user_id || "");
		setParticipantIds(trip.members.map((m) => m.user_id));
		setSplitMode("equal");
		setCustomSplitInputs({});
		setExpenseCurrency(baseCurrency);
		setExchangeRateInput("");
		setCategory(DEFAULT_CATEGORIES[0]);
		setDescription("");
		setAmountInput("");
		setNote("");
		setExpenseDate(toIsoDate(new Date()));
		setExpenseFormError(null);
		setExpenseSubmittedAttempt(false);
		setShowExpenseModal(true);
	};

	const openEditExpenseDialog = (exp: ExpenseRecord) => {
		const expCurr = (exp.currency || baseCurrency).toUpperCase();
		const expOrigDec = currencyDecimals(expCurr);
		const expMode: SplitMode =
			exp.split_mode === "exact" || exp.split_mode === "percentage"
				? exp.split_mode
				: "equal";
		const splitIds = exp.splits.map((s) => s.user_id);
		const splitValues: Record<string, string> = {};

		if (expMode === "exact") {
			for (const sp of exp.splits) {
				splitValues[sp.user_id] = formatInputAmount(
					sp.share_amount,
					baseDecimals,
				);
			}
		} else if (expMode === "percentage" && exp.amount > 0) {
			let runningBp = 0;
			exp.splits.forEach((sp, idx) => {
				if (idx === exp.splits.length - 1) {
					const lastBp = Math.max(0, 10000 - runningBp);
					splitValues[sp.user_id] = (lastBp / 100)
						.toFixed(2)
						.replace(/\.00$/, "");
				} else {
					const bp = Math.round(
						(sp.share_amount / exp.amount) * 10000,
					);
					runningBp += bp;
					splitValues[sp.user_id] = (bp / 100)
						.toFixed(2)
						.replace(/\.00$/, "");
				}
			});
		}

		setEditingExpense(exp);
		setDescription(exp.description);
		setAmountInput(formatInputAmount(exp.original_amount, expOrigDec));
		setExpenseCurrency(expCurr);
		setExchangeRateInput("");
		setCategory(exp.category);
		setPaidByUserId(exp.paid_by_user_id);
		setSplitMode(expMode);
		setParticipantIds(splitIds);
		setCustomSplitInputs(splitValues);
		setExpenseDate(exp.expense_date);
		setNote(exp.note || "");
		setExpenseFormError(null);
		setExpenseSubmittedAttempt(false);
		setShowExpenseModal(true);
	};

	const handleSplitModeChange = (nextMode: SplitMode) => {
		setSplitMode(nextMode);
		setExpenseFormError(null);
		if (nextMode === "exact") {
			const nextInputs: Record<string, string> = {};
			const preview =
				convertedPreviewAmount !== null
					? computeEqualPreviewShares(
							convertedPreviewAmount,
							participantIds,
							baseDecimals,
						)
					: new Map<string, number>();
			for (const uid of participantIds) {
				const share = preview.get(uid);
				nextInputs[uid] =
					share !== undefined
						? formatInputAmount(share, baseDecimals)
						: "0";
			}
			setCustomSplitInputs(nextInputs);
		} else if (nextMode === "percentage") {
			setCustomSplitInputs(computeDefaultPercentages(participantIds));
		}
	};

	const toggleParticipant = (userId: string) => {
		setParticipantIds((prev) => {
			const next = prev.includes(userId)
				? prev.filter((id) => id !== userId)
				: [...prev, userId];
			if (splitMode !== "equal") {
				setCustomSplitInputs((curr) => {
					const updated = { ...curr };
					if (!prev.includes(userId) && !(userId in updated)) {
						updated[userId] = "0";
					}
					return updated;
				});
			}
			return next;
		});
	};

	const handleSelectOrClearAll = () => {
		if (participantIds.length === modalMemberOptions.length) {
			setParticipantIds([]);
		} else {
			const allIds = modalMemberOptions.map((m) => m.user_id);
			setParticipantIds(allIds);
			if (splitMode === "exact" && convertedPreviewAmount !== null) {
				const preview = computeEqualPreviewShares(
					convertedPreviewAmount,
					allIds,
					baseDecimals,
				);
				const nextInputs: Record<string, string> = {};
				for (const uid of allIds) {
					nextInputs[uid] = formatInputAmount(
						preview.get(uid) ?? 0,
						baseDecimals,
					);
				}
				setCustomSplitInputs(nextInputs);
			} else if (splitMode === "percentage") {
				setCustomSplitInputs(computeDefaultPercentages(allIds));
			}
		}
	};

	const handleExpenseFormSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		setExpenseSubmittedAttempt(true);
		setExpenseFormError(null);
		if (clientValidationError) {
			return;
		}

		const basePayload: ExpenseCreatePayload = {
			description: description.trim(),
			amount: parsedAmount,
			currency: expenseCurrency.toUpperCase(),
			category,
			paid_by_user_id: paidByUserId,
			split_mode: splitMode,
			expense_date: expenseDate,
			note: note.trim() || null,
		};

		if (isForeignCurrency && parsedRate !== null && parsedRate > 0) {
			basePayload.exchange_rate = parsedRate;
		}

		if (splitMode === "equal") {
			basePayload.participant_user_ids = participantIds;
		} else {
			basePayload.custom_splits = participantIds.map((uid) => ({
				user_id: uid,
				value: Number(customSplitInputs[uid] ?? 0),
			}));
		}

		if (editingExpense) {
			updateExpenseMutation.mutate({
				expenseId: editingExpense.expense_id,
				payload: basePayload,
			});
		} else {
			createExpenseMutation.mutate(basePayload);
		}
	};

	const openSettleModal = (tr: SuggestedTransfer) => {
		setSettlingTransfer(tr);
		setPaymentMethod("Bank Transfer");
		setPaymentDate(toIsoDate(new Date()));
		setPaymentReference("");
		setSettlementFormError(null);
	};

	const exportExpensesCsv = () => {
		const entries: ExpenseLedgerEntry[] = filteredExpenses.map((exp) => ({
			id: exp.expense_id,
			description: exp.description,
			expenseDate: exp.expense_date,
			category: { id: exp.category, name: exp.category },
			payer: { id: exp.paid_by_user_id, name: exp.paid_by_name },
			originalCurrency: exp.currency,
			originalAmount: formatInputAmount(
				exp.original_amount,
				currencyDecimals(exp.currency),
			),
			baseAmountMinor: toMinorBigInt(exp.amount, baseDecimals),
			note: exp.note || undefined,
		}));
		const csvContent = expenseLedgerCsv(entries, {
			code: baseCurrency,
			fractionDigits: baseDecimals,
		});
		const url = URL.createObjectURL(
			new Blob(["\uFEFF", csvContent], {
				type: "text/csv;charset=utf-8",
			}),
		);
		const a = document.createElement("a");
		a.href = url;
		a.download = `trip-fellow-expenses-${trip.trip_code}.csv`;
		a.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	};

	const isSavingExpense =
		createExpenseMutation.isPending || updateExpenseMutation.isPending;

	const equalShareValues = Array.from(equalPreviewShares.values());
	const minEqualPreview =
		equalShareValues.length > 0 ? Math.min(...equalShareValues) : 0;
	const maxEqualPreview =
		equalShareValues.length > 0 ? Math.max(...equalShareValues) : 0;

	return (
		<>
			<div className='page-heading'>
				<div>
					<div className='eyebrow'>GOOD TIMES · CLEAR BALANCES</div>
					<h1>Shared expenses &amp; personal budget.</h1>
					<p>
						{trip.title} · {trip.members.length}{" "}
						{trip.members.length === 1
							? "collaborator"
							: "collaborators"}{" "}
						· Base currency <strong>{baseCurrency}</strong>
					</p>
				</div>
				<div className='heading-actions'>
					{canManageTrip(trip.role) &&
						notificationSettings?.discord_connected && (
							<button
								type='button'
								className='btn btn-outline'
								disabled={sendBalanceSummaryMutation.isPending}
								onClick={() =>
									sendBalanceSummaryMutation.mutate()
								}>
								<Send size={14} aria-hidden='true' />{" "}
								{sendBalanceSummaryMutation.isPending
									? "Sending…"
									: "Send Balance Summary to Discord"}
							</button>
						)}
					<button
						type='button'
						className='btn btn-outline'
						disabled={filteredExpenses.length === 0}
						onClick={exportExpensesCsv}>
						<Download size={14} aria-hidden='true' />{" "}
						{hasActiveFilters
							? "Export Filtered CSV"
							: "Export CSV"}
					</button>
					<button
						type='button'
						className='btn btn-primary'
						onClick={openAddExpenseDialog}>
						<Plus size={15} aria-hidden='true' /> Add Expense
					</button>
				</div>
			</div>

			<div className='kpi-grid'>
				<div className='kpi'>
					<div className='kpi-top'>
						<span>MY TRIP BUDGET USAGE</span>
						<Wallet size={17} aria-hidden='true' />
					</div>
					<h2>
						{formatMoney(mySpent, baseCurrency)}{" "}
						<span className='exp-kpi-budget-cap'>
							/ {formatMoney(totalBudget, baseCurrency)}
						</span>
					</h2>
					<progress
						className={`exp-kpi-progress ${totalBudget > 0 && mySpent > totalBudget ? "is-over-budget" : ""}`}
						max={Math.max(totalBudget, 1)}
						value={Math.min(
							mySpent,
							Math.max(totalBudget, mySpent, 1),
						)}
					/>
					<p>
						{totalBudget > 0
							? `${budgetPct}% of budget (${mySpent > totalBudget ? "Over budget" : `${formatMoney(Math.max(totalBudget - mySpent, 0), baseCurrency)} remaining`})`
							: "Your share of expenses you joined"}
					</p>
				</div>

				<div className='kpi'>
					<div className='kpi-top'>
						<span>TOTAL GROUP SPENDING</span>
						<Users size={17} aria-hidden='true' />
					</div>
					<h2>{formatMoney(totalSpent, baseCurrency)}</h2>
					<p>
						Across {overview.expenses.length} recorded{" "}
						{overview.expenses.length === 1
							? "expense"
							: "expenses"}
					</p>
				</div>

				<div className='kpi info'>
					<div className='kpi-top'>
						<span>YOUR NET BALANCE</span>
						<Wallet size={17} aria-hidden='true' />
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

				<div className='kpi'>
					<div className='kpi-top'>
						<span>TRANSFERS TO SETTLE</span>
						<ArrowRight size={17} aria-hidden='true' />
					</div>
					<h2>{overview.suggested_transfers.length}</h2>
					<p>Minimum transfers needed to settle everyone</p>
				</div>
			</div>

			<div className='expense-subnav exp-subnav'>
				<div
					className='segments exp-view-segments'
					role='tablist'
					aria-label='Expense views'>
					<button
						type='button'
						role='tab'
						aria-selected={activeTab === "ledger"}
						className={activeTab === "ledger" ? "selected" : ""}
						onClick={() => setActiveTab("ledger")}>
						Shared Ledger ({overview.expenses.length})
					</button>
					<button
						type='button'
						role='tab'
						aria-selected={activeTab === "settlement"}
						className={activeTab === "settlement" ? "selected" : ""}
						onClick={() => setActiveTab("settlement")}>
						Balances &amp; Settlement (
						{overview.suggested_transfers.length})
					</button>
				</div>

				{activeTab === "ledger" && (
					<div
						className='filter-tabs exp-cat-tabs'
						role='group'
						aria-label='Filter expenses by category'>
						<button
							type='button'
							aria-pressed={categoryFilter === "all"}
							className={
								categoryFilter === "all" ? "selected" : ""
							}
							onClick={() => setCategoryFilter("all")}>
							All
						</button>
						{availableCategories.map((cat) => (
							<button
								type='button'
								key={cat}
								aria-pressed={categoryFilter === cat}
								className={
									categoryFilter === cat ? "selected" : ""
								}
								onClick={() => setCategoryFilter(cat)}>
								{cat}
							</button>
						))}
					</div>
				)}
			</div>

			{activeTab === "ledger" && (
				<section className='surface exp-section'>
					<div className='section-title'>
						<h2>Shared Expense Ledger</h2>
						<span className='pill pill-blue'>
							{filteredExpenses.length} of{" "}
							{overview.expenses.length}{" "}
							{overview.expenses.length === 1
								? "entry"
								: "entries"}
						</span>
					</div>

					{overview.expenses.length > 0 && (
						<div className='exp-toolbar'>
							<label className='exp-search'>
								<Search size={15} aria-hidden='true' />
								<input
									type='search'
									aria-label='Search expenses'
									value={searchQuery}
									onChange={(e) =>
										setSearchQuery(e.target.value)
									}
									placeholder='Search description, note, or payer…'
								/>
							</label>

							<select
								aria-label='Filter by payer'
								className='exp-select'
								value={payerFilter}
								onChange={(e) => setPayerFilter(e.target.value)}>
								<option value='all'>All payers</option>
								{payerFilterOptions.map((p) => (
									<option key={p.user_id} value={p.user_id}>
										{p.full_name}
									</option>
								))}
							</select>

							<select
								aria-label='Sort expenses'
								className='exp-select'
								value={sortBy}
								onChange={(e) =>
									setSortBy(e.target.value as SortOrder)
								}>
								<option value='newest'>Newest first</option>
								<option value='oldest'>Oldest first</option>
								<option value='amount_desc'>
									Highest amount
								</option>
								<option value='amount_asc'>
									Lowest amount
								</option>
							</select>

							{hasActiveFilters && (
								<button
									type='button'
									className='btn btn-outline'
									onClick={() => {
										setCategoryFilter("all");
										setPayerFilter("all");
										setSearchQuery("");
									}}>
									Clear filters
								</button>
							)}
						</div>
					)}

					{overview.expenses.length === 0 ? (
						<div className='empty-state exp-empty-state'>
							<Wallet size={28} aria-hidden='true' />
							<h3>No shared expenses recorded yet</h3>
							<p>
								Add a meal, taxi, or ticket and select the
								buddies who joined. Each included member’s trip
								budget updates automatically.
							</p>
							<button
								type='button'
								className='btn btn-primary'
								onClick={openAddExpenseDialog}>
								<Plus size={15} aria-hidden='true' /> Add First
								Expense
							</button>
						</div>
					) : filteredExpenses.length === 0 ? (
						<div className='empty-state exp-empty-state'>
							<Search size={26} aria-hidden='true' />
							<h3>No expenses match your current filters</h3>
							<p>
								Try adjusting your category, payer, or search
								query to see recorded expenses.
							</p>
							<button
								type='button'
								className='btn btn-outline'
								onClick={() => {
									setCategoryFilter("all");
									setPayerFilter("all");
									setSearchQuery("");
								}}>
								Clear filters
							</button>
						</div>
					) : (
						<div className='exp-card-list'>
							{filteredExpenses.map((exp) => {
								const canModify =
									canManageTrip(trip.role) ||
									exp.paid_by_user_id ===
										currentUser?.user_id ||
									exp.created_by_user_id ===
										currentUser?.user_id;
								const includedInThis = exp.splits.some(
									(s) => s.user_id === currentUser?.user_id,
								);
								const isForeignExp =
									exp.currency.toUpperCase() !==
									baseCurrency.toUpperCase();
								const splitAmounts = exp.splits.map(
									(s) => s.share_amount,
								);
								const minSplit =
									splitAmounts.length > 0
										? Math.min(...splitAmounts)
										: 0;
								const maxSplit =
									splitAmounts.length > 0
										? Math.max(...splitAmounts)
										: 0;
								const isRowDeleting =
									deletingExpenseId === exp.expense_id;

								return (
									<article
										key={exp.expense_id}
										className='exp-card'>
										<div className='exp-card-main'>
											<div className='exp-card-head'>
												<strong>
													{exp.description}
												</strong>
												<span className='pill pill-neutral'>
													{exp.category}
												</span>
												{exp.split_mode !== "equal" && (
													<span className='pill pill-blue'>
														{splitModeLabel(
															exp.split_mode,
														)}
													</span>
												)}
												<span
													className={`pill ${includedInThis ? "pill-amber" : "pill-neutral"}`}>
													{includedInThis
														? `Your share: ${formatMoney(exp.my_share, baseCurrency)}`
														: "Not in this split (0)"}
												</span>
											</div>
											<p className='muted exp-card-meta'>
												Paid by{" "}
												<strong>
													{exp.paid_by_name}
												</strong>{" "}
												· {exp.expense_date} ·{" "}
												{splitModeLabel(exp.split_mode)}{" "}
												among{" "}
												<strong>
													{exp.splits.length}
												</strong>{" "}
												{exp.splits.length === 1
													? "person"
													: "people"}{" "}
												(
												{exp.splits
													.map((s) => s.full_name)
													.join(", ")}
												)
											</p>
											{exp.note && (
												<small className='muted exp-card-note'>
													Note: {exp.note}
												</small>
											)}
										</div>

										<div className='exp-card-right'>
											<div className='exp-card-amount'>
												<strong>
													{formatMoney(
														exp.amount,
														baseCurrency,
													)}
												</strong>
												{isForeignExp && (
													<small>
														Orig:{" "}
														{formatMoney(
															exp.original_amount,
															exp.currency,
														)}
													</small>
												)}
												{exp.splits.length > 0 &&
													exp.split_mode ===
														"equal" && (
														<small>
															{minSplit ===
															maxSplit
																? `${formatMoney(minSplit, baseCurrency)} / person`
																: `${formatMoney(minSplit, baseCurrency)}–${formatMoney(maxSplit, baseCurrency)} / person`}
														</small>
													)}
												{exp.splits.length > 0 &&
													exp.split_mode !==
														"equal" && (
														<small>
															{exp.split_mode ===
															"percentage"
																? "Custom % shares"
																: "Custom exact shares"}
														</small>
													)}
											</div>
											{canModify && (
												<div className='exp-card-actions'>
													<button
														type='button'
														className='icon-btn'
														aria-label={`Edit ${exp.description}`}
														title={`Edit ${exp.description}`}
														disabled={isRowDeleting}
														onClick={() =>
															openEditExpenseDialog(
																exp,
															)
														}>
														<Pencil
															size={15}
															aria-hidden='true'
														/>
													</button>
													<button
														type='button'
														className='icon-btn exp-delete-icon'
														aria-label={`Delete ${exp.description}`}
														title={`Delete ${exp.description}`}
														disabled={isRowDeleting}
														onClick={() => {
															setDeleteError(
																null,
															);
															setDeletingExpense(
																exp,
															);
														}}>
														<Trash2
															size={15}
															aria-hidden='true'
														/>
													</button>
												</div>
											)}
										</div>
									</article>
								);
							})}
						</div>
					)}
				</section>
			)}

			{activeTab === "settlement" && (
				<div className='two-col settlement-layout exp-section'>
					<section className='surface'>
						<div className='section-title'>
							<h2>Member balances</h2>
							<span className='pill pill-neutral'>
								{overview.balances.length}{" "}
								{overview.balances.length === 1
									? "member"
									: "members"}
							</span>
						</div>
						<p className='muted'>
							Who paid, each member’s share, and recorded
							settlements.
						</p>

						{overview.balances.map((b) => {
							const netVal = b.net;
							const repaymentsNet = b.repayments_net;
							const maxAbs = Math.max(
								...overview.balances.map((x) =>
									Math.abs(x.net),
								),
								1,
							);
							const barWidth =
								netVal === 0
									? "0%"
									: `${Math.max(2, (Math.abs(netVal) / maxAbs) * 100)}%`;

							return (
								<div className='net-member' key={b.user_id}>
									<div className='member-row'>
										<span className='avatar'>
											{initialsOf(b.full_name)}
										</span>
										<div>
											<strong>
												{b.full_name}
												{b.user_id ===
												currentUser?.user_id
													? " (you)"
													: ""}
											</strong>
											<p>
												Paid{" "}
												{formatMoney(
													b.paid,
													baseCurrency,
												)}{" "}
												· Share{" "}
												{formatMoney(
													b.share,
													baseCurrency,
												)}
												{repaymentsNet !== 0 && (
													<>
														{" "}
														· Settled{" "}
														{repaymentsNet > 0
															? "+"
															: "−"}
														{formatMoney(
															Math.abs(
																repaymentsNet,
															),
															baseCurrency,
														)}
													</>
												)}
											</p>
										</div>
										<b
											className={
												netVal >= 0 ? "credit" : "debit"
											}>
											{netVal >= 0 ? "+" : "−"}
											{formatMoney(
												Math.abs(netVal),
												baseCurrency,
											)}
										</b>
									</div>
									<div className='balance-bar'>
										<i
											className={
												netVal >= 0
													? "credit-bg"
													: "debit-bg"
											}
											style={{ width: barWidth }}
										/>
									</div>
								</div>
							);
						})}
					</section>

					<section className='surface'>
						<div className='section-title'>
							<h2>Optimal debt settlement</h2>
							<span className='muted'>
								{overview.suggested_transfers.length}{" "}
								{overview.suggested_transfers.length === 1
									? "transfer"
									: "transfers"}
							</span>
						</div>

						{overview.suggested_transfers.length === 0 ? (
							<div className='safeguard'>
								<Check size={16} />
								<div>
									<strong>
										All Settled — No Outstanding Debt
									</strong>
									<p>Everyone is all square for this trip.</p>
								</div>
							</div>
						) : (
							overview.suggested_transfers.map((tr, idx) => (
								<div
									className='transfer-card'
									key={`${tr.from_user_id}-${tr.to_user_id}`}>
									<span className='transfer-number'>
										{idx + 1}
									</span>
									<div>
										<div className='transfer-names'>
											<strong>{tr.from_name}</strong>
											<ArrowRight size={14} />
											<strong>{tr.to_name}</strong>
										</div>
										<small>Suggested repayment</small>
									</div>
									<strong className='transfer-amount'>
										{formatMoney(tr.amount, baseCurrency)}
									</strong>
									{canSettle(tr) && (
										<button
											type='button'
											className='settle-button'
											onClick={() => openSettleModal(tr)}>
											Mark settled
										</button>
									)}
								</div>
							))
						)}

						{overview.settlements.length > 0 && (
							<div
								className='audit-list'
								style={{ marginTop: "16px" }}>
								<h3>Recorded settlements</h3>
								{overview.settlements.map((st) => {
									const canUndo =
										canManageTrip(trip.role) ||
										st.from_user_id ===
											currentUser?.user_id ||
										st.to_user_id ===
											currentUser?.user_id ||
										st.recorded_by_user_id ===
											currentUser?.user_id;
									const isRowUndoing =
										undoingSettlementId ===
										st.settlement_id;

									return (
										<div key={st.settlement_id}>
											<span>
												<Check size={14} />
												{st.from_name} → {st.to_name} ·{" "}
												{formatMoney(
													st.amount,
													baseCurrency,
												)}
												<small>
													{" "}
													({st.payment_method} ·{" "}
													{st.payment_date}
													{st.reference
														? ` · ${st.reference}`
														: ""}
													)
												</small>
											</span>
											{canUndo && (
												<button
													type='button'
													disabled={isRowUndoing}
													onClick={() => {
														setUndoError(null);
														setUndoingSettlement(
															st,
														);
													}}>
													{isRowUndoing
														? "Undoing…"
														: "Undo"}
												</button>
											)}
										</div>
									);
								})}
							</div>
						)}
					</section>
				</div>
			)}

			{showExpenseModal && (
				<ModalDialog
					eyebrow={
						editingExpense
							? "EDIT SHARED EXPENSE"
							: "SHARED SPENDING · MULTI-CURRENCY & FLEXIBLE SPLITS"
					}
					title={
						editingExpense ? "Edit expense" : "Add a shared expense"
					}
					onClose={() => {
						setShowExpenseModal(false);
						setEditingExpense(null);
						setExpenseFormError(null);
					}}
					maxWidth='820px'>
					<form onSubmit={handleExpenseFormSubmit} noValidate>
						{(expenseFormError ||
							(expenseSubmittedAttempt &&
								clientValidationError)) && (
							<div
								role='alert'
								className='auth-error ai-error-banner exp-modal-alert'>
								<AlertCircle size={16} aria-hidden='true' />
								<span>
									{expenseFormError || clientValidationError}
								</span>
							</div>
						)}

						<div className='modal-columns'>
							<div className='modal-pane'>
								<label>
									What was it for?
									<input
										autoFocus
										required
										value={description}
										onChange={(e) => {
											setDescription(e.target.value);
											setExpenseFormError(null);
										}}
										placeholder='e.g. Group BBQ dinner'
									/>
								</label>

								<div className='form-two'>
									<label>
										Total amount ({expenseCurrency})
										<input
											type='number'
											min={
												origDecimals === 0
													? "1"
													: "0.01"
											}
											step={
												origDecimals === 0
													? "1"
													: "0.01"
											}
											required
											value={amountInput}
											onChange={(e) => {
												setAmountInput(e.target.value);
												setExpenseFormError(null);
											}}
											placeholder={
												origDecimals === 0
													? "100000"
													: "25.00"
											}
										/>
									</label>
									<label>
										Currency
										<select
											value={expenseCurrency}
											onChange={(e) => {
												setExpenseCurrency(
													e.target.value,
												);
												setExchangeRateInput("");
												setExpenseFormError(null);
											}}>
											{currencySelectOptions.map(
												(code) => (
													<option
														key={code}
														value={code}>
														{code}
														{code ===
														baseCurrency.toUpperCase()
															? " (Trip base)"
															: ""}
													</option>
												),
											)}
										</select>
									</label>
								</div>

								{isForeignCurrency && (
									<label>
										Exchange rate (1 {expenseCurrency} →{" "}
										{baseCurrency})
										<input
											type='number'
											min='0.000001'
											step='any'
											value={exchangeRateInput}
											onChange={(e) => {
												setExchangeRateInput(
													e.target.value,
												);
												setExpenseFormError(null);
											}}
											placeholder={
												fallbackRate !== null
													? `Auto (~${Number(fallbackRate.toPrecision(5))}) — optional override`
													: `Required rate to convert to ${baseCurrency}`
											}
										/>
										{convertedPreviewAmount !== null && (
											<small className='muted'>
												Converted total:{" "}
												<strong>
													{formatMoney(
														convertedPreviewAmount,
														baseCurrency,
													)}
												</strong>
											</small>
										)}
									</label>
								)}

								<div className='form-two'>
									<label>
										Category
										<select
											value={category}
											onChange={(e) =>
												setCategory(e.target.value)
											}>
											{modalCategoryOptions.map((c) => (
												<option key={c} value={c}>
													{c}
												</option>
											))}
										</select>
									</label>
									<label>
										Who paid the bill?
										<select
											value={paidByUserId}
											onChange={(e) =>
												setPaidByUserId(e.target.value)
											}>
											{modalMemberOptions.map((m) => (
												<option
													key={m.user_id}
													value={m.user_id}>
													{m.full_name}
													{m.user_id ===
													currentUser?.user_id
														? " (you)"
														: ""}
												</option>
											))}
										</select>
									</label>
								</div>

								<div className='form-two'>
									<label>
										Date
										<input
											type='date'
											required
											value={expenseDate}
											onChange={(e) =>
												setExpenseDate(e.target.value)
											}
										/>
									</label>
									<label>
										Optional note
										<input
											value={note}
											onChange={(e) =>
												setNote(e.target.value)
											}
											placeholder='Optional note…'
										/>
									</label>
								</div>
							</div>

							<div className='modal-pane'>
								<div className='section-title'>
									<h3>Who joined?</h3>
									<span className='pill pill-blue'>
										{participantIds.length} /{" "}
										{modalMemberOptions.length} selected
									</span>
								</div>

								<div
									className='segments exp-split-segments'
									role='group'
									aria-label='Split mode'>
									{(
										[
											{ id: "equal", label: "Equal" },
											{ id: "exact", label: "Exact" },
											{
												id: "percentage",
												label: "Percentage",
											},
										] as const
									).map((opt) => (
										<button
											key={opt.id}
											type='button'
											aria-pressed={splitMode === opt.id}
											className={
												splitMode === opt.id
													? "selected"
													: ""
											}
											onClick={() =>
												handleSplitModeChange(opt.id)
											}>
											{opt.label}
										</button>
									))}
								</div>

								<div className='exp-split-header'>
									<span className='muted'>
										{splitMode === "equal"
											? "Checked members split the bill equally:"
											: splitMode === "exact"
												? `Enter exact shares in ${baseCurrency}:`
												: "Enter percentages totaling 100%:"}
									</span>
									<button
										type='button'
										className='text-button'
										onClick={handleSelectOrClearAll}>
										{participantIds.length ===
										modalMemberOptions.length
											? "Clear all"
											: "Select all"}
									</button>
								</div>

								<div className='split-members'>
									{modalMemberOptions.map((m) => {
										const checked = participantIds.includes(
											m.user_id,
										);
										const equalShare =
											equalPreviewShares.get(m.user_id) ??
											0;
										return (
											<div
												key={m.user_id}
												className={`split-member ${!checked ? "excluded" : ""}`}>
												<label className='exp-split-label'>
													<input
														type='checkbox'
														checked={checked}
														onChange={() =>
															toggleParticipant(
																m.user_id,
															)
														}
													/>
													<span className='avatar'>
														{initialsOf(
															m.full_name,
														)}
													</span>
													<div className='exp-split-member-meta'>
														<strong>
															{m.full_name}
															{m.user_id ===
															currentUser?.user_id
																? " (you)"
																: ""}
														</strong>
														<small>
															{!checked
																? "Not included (0)"
																: splitMode ===
																	  "equal"
																	? "Equal share"
																	: splitMode ===
																		  "exact"
																		? `Exact (${baseCurrency})`
																		: "Percentage (%)"}
														</small>
													</div>
												</label>

												{splitMode === "equal" ? (
													<strong>
														{checked &&
														equalShare > 0
															? formatMoney(
																	equalShare,
																	baseCurrency,
																)
															: formatMoney(
																	0,
																	baseCurrency,
																)}
													</strong>
												) : (
													<input
														type='number'
														aria-label={`${m.full_name} share`}
														className='exp-split-input'
														disabled={!checked}
														min='0'
														step={
															splitMode ===
															"percentage"
																? "0.01"
																: baseDecimals ===
																	  0
																	? "1"
																	: "0.01"
														}
														value={
															checked
																? (customSplitInputs[
																		m
																			.user_id
																	] ?? "")
																: ""
														}
														onChange={(e) => {
															const val =
																e.target.value;
															setCustomSplitInputs(
																(prev) => ({
																	...prev,
																	[m.user_id]:
																		val,
																}),
															);
															setExpenseFormError(
																null,
															);
														}}
														placeholder={
															splitMode ===
															"percentage"
																? "0%"
																: "0"
														}
													/>
												)}
											</div>
										);
									})}
								</div>

								<div className='safeguard exp-split-summary'>
									<Wallet size={16} aria-hidden='true' />
									<div>
										{splitMode === "equal" ? (
											<>
												<strong>
													{convertedPreviewAmount !==
														null &&
													participantIds.length > 0
														? minEqualPreview ===
															maxEqualPreview
															? `${formatMoney(convertedPreviewAmount, baseCurrency)} ÷ ${participantIds.length} = ${formatMoney(minEqualPreview, baseCurrency)} / person`
															: `${formatMoney(convertedPreviewAmount, baseCurrency)} ÷ ${participantIds.length} = ${formatMoney(minEqualPreview, baseCurrency)}–${formatMoney(maxEqualPreview, baseCurrency)} / person`
														: "Enter an amount & select participants"}
												</strong>
												<p>
													Each checked member’s trip
													budget updates by their
													exact rounded share out of{" "}
													{formatMoney(
														overview.total_budget,
														baseCurrency,
													)}
													.
												</p>
											</>
										) : (
											<>
												<strong
													className={
														customSplitStatus.valid
															? undefined
															: "danger-text"
													}>
													{customSplitStatus.message ||
														"Enter custom shares for selected participants"}
												</strong>
												<p>
													Target total:{" "}
													{convertedPreviewAmount !==
													null
														? formatMoney(
																convertedPreviewAmount,
																baseCurrency,
															)
														: "—"}
												</p>
											</>
										)}
									</div>
								</div>
							</div>
						</div>

						<div className='modal-actions exp-modal-footer'>
							<button
								type='button'
								className='btn btn-outline'
								disabled={isSavingExpense}
								onClick={() => {
									setShowExpenseModal(false);
									setEditingExpense(null);
									setExpenseFormError(null);
								}}>
								Cancel
							</button>
							<button
								type='submit'
								className='btn btn-primary'
								disabled={isSavingExpense}>
								{isSavingExpense
									? "Saving…"
									: editingExpense
										? "Save Changes"
										: "Save Expense & Update Budgets"}
							</button>
						</div>
					</form>
				</ModalDialog>
			)}

			{settlingTransfer && canSettle(settlingTransfer) && (
				<ModalDialog
					eyebrow='RECORD DEBT REPAYMENT'
					title={`Settle ${formatMoney(settlingTransfer.amount, baseCurrency)}`}
					titleId='settle-transfer-title'
					onClose={() => {
						setSettlingTransfer(null);
						setSettlementFormError(null);
					}}
					maxWidth='480px'>
					<div className='simple-form'>
						{settlementFormError && (
							<div
								role='alert'
								className='auth-error ai-error-banner exp-inline-alert'>
								<AlertCircle size={16} aria-hidden='true' />
								<span>{settlementFormError}</span>
							</div>
						)}
						<p className='muted exp-modal-lead'>
							Confirm that{" "}
							<strong>{settlingTransfer.from_name}</strong> paid{" "}
							<strong>{settlingTransfer.to_name}</strong>{" "}
							<strong>
								{formatMoney(
									settlingTransfer.amount,
									baseCurrency,
								)}
							</strong>
							.
						</p>
						<div className='stack exp-modal-fields'>
							<label>
								Payment method
								<select
									value={paymentMethod}
									onChange={(e) => {
										setPaymentMethod(e.target.value);
										setSettlementFormError(null);
									}}>
									<option>Bank Transfer</option>
									<option>Cash</option>
									<option>E-Wallet / Card</option>
								</select>
							</label>
							<label>
								Payment date
								<input
									type='date'
									required
									value={paymentDate}
									onChange={(e) => {
										setPaymentDate(e.target.value);
										setSettlementFormError(null);
									}}
								/>
							</label>
							<label>
								Reference note (optional)
								<input
									value={paymentReference}
									onChange={(e) =>
										setPaymentReference(e.target.value)
									}
									placeholder='e.g. Transfer reference #1234'
								/>
							</label>
						</div>
						<div className='modal-actions'>
							<button
								type='button'
								className='btn btn-outline'
								disabled={settleMutation.isPending}
								onClick={() => {
									setSettlingTransfer(null);
									setSettlementFormError(null);
								}}>
								Cancel
							</button>
							<button
								type='button'
								className='btn btn-primary'
								disabled={settleMutation.isPending}
								onClick={() =>
									settleMutation.mutate(settlingTransfer)
								}>
								{settleMutation.isPending
									? "Recording…"
									: "Confirm Settled"}
							</button>
						</div>
					</div>
				</ModalDialog>
			)}

			{deletingExpense && (
				<ModalDialog
					eyebrow='CONFIRM DELETION'
					title='Delete this expense?'
					titleId='delete-expense-title'
					onClose={() => {
						setDeletingExpense(null);
						setDeleteError(null);
					}}
					maxWidth='460px'>
					<div className='simple-form'>
						{deleteError && (
							<div
								role='alert'
								className='auth-error ai-error-banner exp-inline-alert'>
								<AlertCircle size={16} aria-hidden='true' />
								<span>{deleteError}</span>
							</div>
						)}
						<p className='muted'>
							Remove{" "}
							<strong>{deletingExpense.description}</strong> (
							<strong>
								{formatMoney(
									deletingExpense.amount,
									baseCurrency,
								)}
							</strong>
							, paid by {deletingExpense.paid_by_name})? Member
							balances and personal budgets will be recalculated
							immediately.
						</p>
						<div className='modal-actions'>
							<button
								type='button'
								className='btn btn-outline'
								disabled={deleteExpenseMutation.isPending}
								onClick={() => {
									setDeletingExpense(null);
									setDeleteError(null);
								}}>
								Cancel
							</button>
							<button
								type='button'
								className='btn btn-primary'
								disabled={deleteExpenseMutation.isPending}
								onClick={() =>
									deleteExpenseMutation.mutate(
										deletingExpense.expense_id,
									)
								}>
								{deleteExpenseMutation.isPending
									? "Deleting…"
									: "Delete Expense"}
							</button>
						</div>
					</div>
				</ModalDialog>
			)}

			{undoingSettlement && (
				<ModalDialog
					eyebrow='CONFIRM REVERSAL'
					title='Reverse this settlement?'
					titleId='reverse-settlement-title'
					onClose={() => {
						setUndoingSettlement(null);
						setUndoError(null);
					}}
					maxWidth='460px'>
					<div className='simple-form'>
						{undoError && (
							<div
								role='alert'
								className='auth-error ai-error-banner exp-inline-alert'>
								<AlertCircle size={16} aria-hidden='true' />
								<span>{undoError}</span>
							</div>
						)}
						<p className='muted'>
							Reverse the recorded payment of{" "}
							<strong>
								{formatMoney(
									undoingSettlement.amount,
									baseCurrency,
								)}
							</strong>{" "}
							from{" "}
							<strong>{undoingSettlement.from_name}</strong> to{" "}
							<strong>{undoingSettlement.to_name}</strong> (
							{undoingSettlement.payment_method} ·{" "}
							{undoingSettlement.payment_date})?
						</p>
						<div className='modal-actions'>
							<button
								type='button'
								className='btn btn-outline'
								disabled={undoSettlementMutation.isPending}
								onClick={() => {
									setUndoingSettlement(null);
									setUndoError(null);
								}}>
								Cancel
							</button>
							<button
								type='button'
								className='btn btn-primary'
								disabled={undoSettlementMutation.isPending}
								onClick={() =>
									undoSettlementMutation.mutate(
										undoingSettlement.settlement_id,
									)
								}>
								{undoSettlementMutation.isPending
									? "Reversing…"
									: "Reverse Settlement"}
							</button>
						</div>
					</div>
				</ModalDialog>
			)}
		</>
	);
}
