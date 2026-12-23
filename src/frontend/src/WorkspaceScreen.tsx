import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
	calculateSettlement,
	DeferredWorkspaceTabs,
} from "@/components/prototype/DeferredWorkspaceTabs";
import { CreateTripModal } from "@/components/schedule/CreateTripModal";
import { PlannerView } from "@/components/schedule/PlannerView";
import {
	ApiError,
	authApi,
	locationsApi,
	tripsApi,
	type AuthUser,
	type TripSummary,
} from "@/lib/api";
import { formatDateRange, formatMoney } from "@/lib/scheduleUtils";
import { useOfflineStore } from "@/stores/offlineStore";

export { calculateSettlement };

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
		download: <path d='M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5' />,
		bell: <path d='M5 17h14l-2-4V9A5 5 0 0 0 7 9v4l-2 4Zm5 3h4' />,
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

function Avatar({
	name = "Traveler",
	avatarUrl = null,
	small = false,
}: {
	name?: string;
	avatarUrl?: string | null;
	small?: boolean;
}) {
	if (avatarUrl) {
		return (
			<img
				src={avatarUrl}
				alt={name}
				title={name}
				className={`avatar ${small ? "avatar-small" : ""}`}
				style={{ objectFit: "cover" }}
			/>
		);
	}
	return (
		<span
			title={name}
			className={`avatar avatar-0 ${small ? "avatar-small" : ""}`}>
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
			onCancel={onClose}
			onClick={(e) => {
				if (e.target === ref.current) onClose();
			}}>
			<div className='modal-header'>
				<div>
					<span className='eyebrow'>{eyebrow}</span>
					<h2>{title}</h2>
				</div>
				<button
					className='icon-btn'
					aria-label='Close dialog'
					onClick={onClose}>
					<Icon name='close' />
				</button>
			</div>
			{children}
		</dialog>
	);
}

export function WorkspaceScreen({
	user,
	onUserUpdated,
	onSignOut,
	onAccountDeleted,
}: {
	user?: AuthUser | null;
	onUserUpdated?: (user: AuthUser) => void;
	onSignOut: (scope?: "current" | "all") => void;
	onAccountDeleted?: () => void;
}) {
	const queryClient = useQueryClient();
	const routerNavigate = useNavigate();
	const location = useLocation();
	const { tripCode } = useParams<{ tripCode?: string }>();
	const [subScreen, setSubScreen] = useState("");
	const [menu, setMenu] = useState(false);
	const [modal, setModal] = useState("");
	const [notice, setNotice] = useState("");
	const [activeTripId, setActiveTripId] = useState<string | null>(null);
	const [filter, setFilter] = useState("All");
	const [search, setSearch] = useState("");
	const [profile, setProfile] = useState({
		name: user?.full_name || "Traveler",
		email: user?.email || "traveler@tripfellow.com",
		bio: user?.bio || "",
		avatarUrl: user?.avatar_url || "",
	});
	const [editName, setEditName] = useState(user?.full_name || "Traveler");
	const [editBio, setEditBio] = useState(user?.bio || "");
	const [editAvatarUrl, setEditAvatarUrl] = useState(user?.avatar_url || "");
	const [profileFormError, setProfileFormError] = useState("");
	const [currentPasswordInput, setCurrentPasswordInput] = useState("");
	const [newPasswordInput, setNewPasswordInput] = useState("");
	const [confirmPasswordInput, setConfirmPasswordInput] = useState("");
	const [passwordFormError, setPasswordFormError] = useState("");
	const [preferences, setPreferences] = useState([
		Boolean(user?.notification_preferences?.trip_updates ?? true),
		Boolean(user?.notification_preferences?.weather_alerts ?? true),
		Boolean(user?.notification_preferences?.email_inspiration ?? false),
	]);
	const [homeCurrency, setHomeCurrency] = useState(
		String(user?.travel_preferences?.home_currency || "VND"),
	);
	const [timezone, setTimezone] = useState(
		String(user?.travel_preferences?.timezone || "Asia/Ho_Chi_Minh"),
	);
	const [deletePassword, setDeletePassword] = useState("");
	const [deletePhrase, setDeletePhrase] = useState("");
	const [deleteConfirm, setDeleteConfirm] = useState(false);
	const [showDeletePassword, setShowDeletePassword] = useState(false);
	const [deleteReason, setDeleteReason] = useState("");
	const [deleteError, setDeleteError] = useState("");
	const [logoutScope, setLogoutScope] = useState<"current" | "all">("current");
	const [clearCache, setClearCache] = useState(false);
	const [openAiOnLoad, setOpenAiOnLoad] = useState(false);
	const [conflictChoice, setConflictChoice] = useState<
		"keep_local" | "use_server"
	>("keep_local");

	const {
		isOffline,
		setOffline,
		cachedTrips,
		cacheTrips,
		queue: offlineQueue,
		isSyncing,
		syncAuthPaused,
		replayQueue,
		resolveConflict,
		clearSynced,
		removeOperation,
	} = useOfflineStore();

	useEffect(() => {
		const handleOnline = () => setOffline(false);
		const handleOffline = () => setOffline(true);
		setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
		window.addEventListener("online", handleOnline);
		window.addEventListener("offline", handleOffline);
		return () => {
			window.removeEventListener("online", handleOnline);
			window.removeEventListener("offline", handleOffline);
		};
	}, [setOffline]);

	const {
		data: remoteTrips,
		isLoading: isLoadingTrips,
		isFetching: isFetchingTrips,
	} = useQuery({
		queryKey: ["trips"],
		queryFn: () => tripsApi.list(),
		enabled: !isOffline,
	});

	useEffect(() => {
		if (remoteTrips) cacheTrips(remoteTrips);
	}, [remoteTrips, cacheTrips]);

	const trips = isOffline ? cachedTrips : remoteTrips || cachedTrips;

	const { data: destinations = [] } = useQuery({
		queryKey: ["locations", "destinations"],
		queryFn: locationsApi.getDestinations,
		enabled: !isOffline,
	});
	const { data: activeSessions = [] } = useQuery({
		queryKey: ["auth", "sessions"],
		queryFn: authApi.getSessions,
		enabled: Boolean(user && !isOffline),
	});
	const { data: deletionGuard } = useQuery({
		queryKey: ["auth", "deletion-check"],
		queryFn: authApi.getDeletionCheck,
		enabled: Boolean(user && !isOffline),
	});

	const notify = (s: string) => setNotice(s);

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
				: "Planner"
		: location.pathname === "/trip"
			? "My Trips"
			: location.pathname === "/profile"
				? "Profile"
				: "Dashboard";
	const screen = subScreen || baseScreen;

	useEffect(() => {
		setSubScreen("");
		setMenu(false);
	}, [location.pathname]);

	useEffect(() => {
		if (!notice) return;
		const id = setTimeout(() => setNotice(""), 5000);
		return () => clearTimeout(id);
	}, [notice]);

	const activeTrip =
		(tripCode
			? trips.find(
					(t) => t.trip_code === tripCode || t.trip_id === tripCode,
				)
			: undefined) ||
		trips.find((t) => t.trip_id === activeTripId) ||
		trips[0] ||
		null;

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
			routerNavigate(targetCode ? `/trip/${targetCode}/expenses` : "/trip");
			return;
		}
		if (s === "Travel Buddies") {
			setSubScreen("");
			routerNavigate(targetCode ? `/trip/${targetCode}/buddies` : "/trip");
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
	const combinedBudget = trips
		.filter((t) => t.base_currency === primaryCurrency)
		.reduce((sum, t) => sum + Number(t.total_budget || 0), 0);
	const totalPlannedActivities = trips.reduce(
		(sum, t) => sum + t.activity_count,
		0,
	);
	const totalScheduledDays = trips.reduce(
		(sum, t) => sum + t.duration_days,
		0,
	);
	const totalCatalogPlaces = destinations.reduce(
		(sum, d) => sum + d.total_places,
		0,
	);
	const filteredTrips = trips.filter(
		(t) =>
			(filter === "All" || filter === t.status) &&
			`${t.title} ${t.destination}`
				.toLowerCase()
				.includes(search.toLowerCase()),
	);

	const heading = (
		eyebrow: string,
		title: string,
		description: string,
		action?: ReactNode,
	) => (
		<div className='page-heading'>
			<div>
				<div className='eyebrow'>{eyebrow}</div>
				<h1>{title}</h1>
				<p>{description}</p>
			</div>
			{action}
		</div>
	);

	return (
		<div className='app'>
			<header className='top-navbar'>
				<button className='brand' onClick={() => navigate("Dashboard")}>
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
					].map(([item, icon]) => (
						<button
							key={item}
							className={
								screen === item ||
								([
									"Planner",
									"Expenses",
									"Travel Buddies",
									"Leave Trip",
									"Sync Center",
								].includes(screen) &&
									item === "My Trips") ||
								(screen === "Delete Account" && item === "Profile")
									? "active"
									: ""
							}
							onClick={() => navigate(item)}>
							<Icon name={icon} size={15} />
							<span>
								{item}
								{item === "My Trips" && (
									<small>{trips.length}</small>
								)}
							</span>
						</button>
					))}
				</nav>
				<div className='nav-actions'>
					<Button
						icon='plus'
						disabled={isOffline}
						onClick={() => setModal("studio")}>
						Create Trip
					</Button>
					<div className='avatar-menu'>
						<button
							className='avatar-trigger'
							aria-label='Open account menu'
							aria-expanded={menu}
							onClick={() => setMenu(!menu)}>
							<Avatar
								name={profile.name}
								avatarUrl={profile.avatarUrl}
							/>
						</button>
						{menu && (
							<>
								<button
									className='menu-scrim'
									aria-label='Close account menu'
									onClick={() => setMenu(false)}
								/>
								<div className='account-menu'>
									<div>
										<strong>{profile.name}</strong>
										<small>{profile.email}</small>
									</div>
									<button onClick={() => navigate("Profile")}>
										<Icon name='user' />
										Profile &amp; Preferences
									</button>
									<button
										onClick={() => {
											setMenu(false);
											navigate("Sync Center");
										}}>
										<Icon name='route' />
										Sync Center{" "}
										<b>
											{
												offlineQueue.filter(
													(op) =>
														op.status !== "synced",
												).length
											}
										</b>
									</button>
									<button
										onClick={() => {
											setMenu(false);
											setModal("logout");
										}}>
										<Icon name='shield' />
										Active Sessions{" "}
										<b>{activeSessions.length || 1}</b>
									</button>
									<button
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
				{isOffline && screen !== "Planner" && (
					<div
						className='safeguard warning'
						role='status'
						data-testid='workspace-offline-banner'
						style={{ marginBottom: "16px" }}>
						<Icon name='bell' size={18} />
						<div style={{ flex: 1 }}>
							<strong>Offline Mode Active</strong>
							<p>
								Showing cached trips from local storage. Pending
								offline queue:{" "}
								{
									offlineQueue.filter(
										(op) => op.status !== "synced",
									).length
								}{" "}
								operation(s).
							</p>
						</div>
						<Button
							variant='outline'
							onClick={() => navigate("Sync Center")}>
							Sync Center
						</Button>
					</div>
				)}

				{["Planner", "Expenses", "Travel Buddies"].includes(screen) &&
					(activeTrip || tripCode) && (
						<div
							className='expense-subnav'
							style={{
								marginBottom: "20px",
								paddingBottom: "14px",
								borderBottom: "1px solid var(--border)",
								flexWrap: "wrap",
							}}>
							<div
								style={{
									display: "flex",
									alignItems: "center",
									gap: "12px",
									flexWrap: "wrap",
								}}>
								<button
									type='button'
									className='text-button'
									onClick={() => navigate("My Trips")}>
									← My Trips
								</button>
								<span style={{ color: "var(--muted)" }}>/</span>
								<strong
									style={{
										fontSize: "14px",
										color: "var(--navy)",
									}}>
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
								className='segments'
								role='tablist'
								aria-label='Trip sections'>
								{(
									[
										["Planner", "Planner"],
										["Expenses", "Expenses"],
										["Travel Buddies", "Travel Buddies"],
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
						{heading(
							"A LITTLE LESS PLANNING. A LOT MORE LIVING.",
							screen === "My Trips"
								? "Your next chapter starts here."
								: "The whole adventure, at a glance.",
							"Create itineraries from curated Vietnamese destinations and organize every day.",
							screen === "My Trips" ? (
								<div className='search-field'>
									<Icon name='search' size={17} />
									<input
										aria-label='Search trips'
										placeholder='Search destinations, trips…'
										value={search}
										onChange={(e) =>
											setSearch(e.target.value)
										}
									/>
									<kbd>⌘ K</kbd>
								</div>
							) : (
								<Button
									variant='outline'
									onClick={() => navigate("My Trips")}>
									View My Trips{" "}
									<Icon name='arrow' size={14} />
								</Button>
							),
						)}
						<div className='kpi-grid'>
							<KPI
								label='ACTIVE TRIPS'
								value={String(trips.length)}
								detail={`${trips.filter((t) => t.status === "Upcoming").length} upcoming · ${trips.filter((t) => t.status === "Past").length} completed`}
								icon='calendar'
							/>
							<KPI
								label='COMBINED BUDGETS'
								value={formatMoney(
									combinedBudget,
									primaryCurrency,
								)}
								detail={
									trips.length > 0
										? `Across ${trips.length} planned trips (${primaryCurrency})`
										: "Create a trip to set a budget"
								}
								icon='wallet'
							/>
							<KPI
								label='PLANNED ACTIVITIES'
								value={String(totalPlannedActivities)}
								detail={`Across ${totalScheduledDays} scheduled ${totalScheduledDays === 1 ? "day" : "days"}`}
								icon='people'
								tone='info'
							/>
							<button
								className='kpi kpi-button warning'
								disabled={isOffline}
								onClick={() => setModal("studio")}>
								<div className='kpi-top'>
									<span>DESTINATION CATALOG</span>
									<Icon name='pin' />
								</div>
								<h2>{totalCatalogPlaces || 98} Places</h2>
								<p>
									{destinations.length || 5} destinations in
									PostgreSQL · Plan now <span>→</span>
								</p>
							</button>
						</div>

						{screen === "My Trips" && (
							<>
								<div className='list-toolbar'>
									<div className='filter-tabs'>
										{["All", "Upcoming", "Past"].map(
											(f) => (
												<button
													className={
														f === filter
															? "selected"
															: ""
													}
													key={f}
													onClick={() =>
														setFilter(f)
													}>
													{f}
													<span>
														{f === "All"
															? trips.length
															: trips.filter(
																	(t) =>
																		t.status ===
																		f,
																).length}
													</span>
												</button>
											),
										)}
									</div>
									<span>
										Sorted by nearest departure date{" "}
										<span className='sort-icon'>↓</span>
									</span>
								</div>
								{isLoadingTrips && trips.length === 0 ? (
									<div className='surface'>
										<p className='muted'>
											Loading your trips from PostgreSQL…
										</p>
									</div>
								) : (
									<div className='trip-list'>
										{filteredTrips.map((t) => (
											<article
												className='trip-row'
												key={t.trip_id}>
												<button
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
													/>
												</button>
												<div className='trip-info'>
													<div>
														<button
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
																t.status ===
																"Past"
																	? "neutral"
																	: t.activity_count >
																		  0
																		? "blue"
																		: "amber"
															}>
															{t.status === "Past"
																? "Past memory"
																: t.activity_count >
																	  0
																	? `${t.activity_count} activities`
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
														{t.duration_days === 1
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
														{t.member_count === 1
															? "traveler"
															: "collaborators"}
													</small>
													<div className='avatar-stack'>
														<Avatar
															name={profile.name}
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
																t.estimated_activities_cost ||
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
														value={Number(
															t.estimated_activities_cost ||
																0,
														)}
													/>
												</div>
												<div className='trip-actions'>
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
															openTrip(t.trip_id)
														}>
														Open Planner{" "}
														<Icon
															name='arrow'
															size={14}
														/>
													</Button>
												</div>
											</article>
										))}
									</div>
								)}
								{!isLoadingTrips &&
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
											<Button
												onClick={() =>
													setModal("studio")
												}>
												Create a trip
											</Button>
										</div>
									)}
							</>
						)}

						<div className='journey-note'>
							<span className='note-icon'>
								<Icon name='pin' size={22} />
							</span>
							<div>
								<strong>
									Plan your days from curated local spots.
								</strong>
								<p>
									Browse {totalCatalogPlaces || 98}{" "}
									attractions, restaurants, and cafés across{" "}
									{destinations.length || 5} destinations
									stored in your database.
								</p>
							</div>
							<button
								disabled={isOffline}
								onClick={() => setModal("studio")}>
								Create a trip <Icon name='arrow' size={16} />
							</button>
						</div>

						{screen === "Dashboard" && (
							<section className='surface activity-feed'>
								<div className='section-title'>
									<h2>Upcoming schedules</h2>
									<Pill>{trips.length} trips</Pill>
								</div>
								{trips.length === 0 ? (
									<p className='muted'>
										No itineraries created yet. Click
										&ldquo;Create Trip&rdquo; above to begin
										planning.
									</p>
								) : (
									trips.slice(0, 4).map((t) => (
										<div
											className='member-row'
											key={t.trip_id}>
											<Avatar
												name={profile.name}
												avatarUrl={profile.avatarUrl}
											/>
											<div>
												<strong>{t.title}</strong>
												<p>
													{t.destination} ·{" "}
													{t.duration_days}{" "}
													{t.duration_days === 1
														? "day"
														: "days"}{" "}
													· {t.activity_count}{" "}
													scheduled activities
												</p>
											</div>
											<Button
												variant='outline'
												onClick={() =>
													openTrip(t.trip_id)
												}>
												Open Planner
											</Button>
										</div>
									))
								)}
							</section>
						)}
					</>
				)}

				{screen === "Planner" &&
					(activeTrip || tripCode ? (
						<PlannerView
							tripId={activeTrip?.trip_id || tripCode || ""}
							destinations={destinations}
							initialOpenAi={openAiOnLoad}
							onAiModalHandled={() => setOpenAiOnLoad(false)}
							onOpenSyncCenter={() => navigate("Sync Center")}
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
								Create a trip first to open the interactive
								day-by-day planner.
							</p>
							<Button onClick={() => setModal("studio")}>
								Create a trip
							</Button>
						</div>
					))}

				{(screen === "Expenses" ||
					screen === "Travel Buddies" ||
					screen === "Leave Trip") && (
					<DeferredWorkspaceTabs
						screen={screen}
						trip={
							activeTrip
								? {
										id: activeTrip.trip_id,
										title: activeTrip.title,
									}
								: { id: "demo", title: "Trip Workspace" }
						}
						onNavigate={navigate}
						onNotify={notify}
					/>
				)}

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
												<p
													style={{
														marginTop: "4px",
														color: "var(--muted)",
														fontSize: "13px",
													}}>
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
										onClick={() =>
											navigate("Delete Account")
										}>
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
										<option value='VND'>VND</option>
										<option value='USD'>USD</option>
										<option value='EUR'>EUR</option>
										<option value='GBP'>GBP</option>
										<option value='JPY'>JPY</option>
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
											Asia/Ho_Chi_Minh
										</option>
										<option value='Asia/Tokyo'>
											Asia/Tokyo
										</option>
										<option value='Europe/London'>
											Europe/London
										</option>
										<option value='America/New_York'>
											America/New_York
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

				{screen === "Delete Account" && (
					<>
						<button
							className='back-link'
							onClick={() => navigate("Profile")}>
							← Back to Profile
						</button>
						{heading(
							"DANGER ZONE · PERMANENT",
							"A thoughtful goodbye.",
							"Before you go, let’s make sure your people and shared plans are taken care of.",
						)}
						<div className='two-col'>
							<section className='surface'>
								<h2>Pre-deletion safeguards</h2>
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
								{deletionGuard && !deletionGuard.can_delete ? (
									<Safeguard
										tone='warning'
										title={`${deletionGuard.blocking_trips.length} shared workspace(s) require leadership transfer`}>
										<p>
											Transfer Trip Leader ownership on:{" "}
											{deletionGuard.blocking_trips
												.map((t) => t.title)
												.join(", ")}{" "}
											before deleting your account.
										</p>
									</Safeguard>
								) : (
									<Safeguard title='Leadership safeguard satisfied'>
										<p>
											You do not lead any active
											multi-member shared trips blocking
											deletion.
										</p>
									</Safeguard>
								)}
								<Safeguard title='Shared expense & settlement integrity'>
									<p>
										Shared ledger entries remain as “Former
										Traveler” so your group’s balances stay
										accurate.
									</p>
								</Safeguard>
							</section>
							<form
								className='surface verification-panel'
								onSubmit={(e) => {
									e.preventDefault();
									setDeleteError("");
									const blocked =
										deletionGuard &&
										!deletionGuard.can_delete;
									if (blocked) {
										setDeleteError(
											"Transfer workspace leadership before deleting your account.",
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
									deleteAccountMutation.mutate({
										password: deletePassword,
										confirmation: deletePhrase.trim(),
									});
								}}>
								<h2>Verify identity &amp; confirm</h2>
								<p className='muted'>
									This action cannot be undone.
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
										value={deletePhrase}
										onChange={(e) =>
											setDeletePhrase(e.target.value)
										}
										placeholder='DELETE'
									/>
								</label>
								<label>
									What made you decide to leave? (optional)
									<select
										value={deleteReason}
										onChange={(e) =>
											setDeleteReason(e.target.value)
										}>
										<option value=''>
											Select a reason
										</option>
										<option>
											I no longer need my account
										</option>
										<option>Privacy concerns</option>
										<option>Something else</option>
									</select>
								</label>
								<label className='checkbox-label'>
									<input
										type='checkbox'
										checked={deleteConfirm}
										onChange={(e) =>
											setDeleteConfirm(e.target.checked)
										}
									/>
									I understand this action is permanent and
									irreversible.
								</label>
								{deletionGuard && !deletionGuard.can_delete && (
									<p className='field-error'>
										Transfer workspace leadership before
										continuing.
									</p>
								)}
								{deleteError && (
									<div
										className='auth-error'
										role='alert'
										style={{ marginBottom: "10px" }}>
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
											Boolean(
												deletionGuard &&
													!deletionGuard.can_delete,
											) ||
											!deleteConfirm ||
											deletePhrase.trim() !== "DELETE" ||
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
				)}

				{screen === "Sync Center" &&
					(() => {
						const pendingOps = offlineQueue.filter(
							(op) => op.status === "pending",
						);
						const conflictOps = offlineQueue.filter(
							(op) => op.status === "conflict",
						);
						const syncedOps = offlineQueue.filter(
							(op) => op.status === "synced",
						);
						const failedOps = offlineQueue.filter(
							(op) => op.status === "failed",
						);
						const totalOps = offlineQueue.length;
						const syncPct =
							totalOps === 0
								? 100
								: Math.round(
										(syncedOps.length / totalOps) * 100,
									);
						const activeConflict = conflictOps[0] || null;
						const allClean =
							pendingOps.length === 0 &&
							conflictOps.length === 0 &&
							failedOps.length === 0;

						const handleReplayNow = async () => {
							if (isOffline) {
								notify(
									"Reconnect to the internet to sync queued edits.",
								);
								return;
							}
							const res = await replayQueue();
							queryClient.invalidateQueries({
								queryKey: ["trips"],
							});
							if (activeTrip?.trip_id) {
								queryClient.invalidateQueries({
									queryKey: ["trip", activeTrip.trip_id],
								});
							}
							if (tripCode) {
								queryClient.invalidateQueries({
									queryKey: ["trip", tripCode],
								});
							}
							if (res.authPaused) {
								notify(
									"Session expired during sync. Please sign in again.",
								);
							} else if (res.conflicts > 0) {
								notify(
									`${res.synced} synced, ${res.conflicts} conflict(s) require your choice.`,
								);
							} else if (res.failed > 0) {
								notify(
									`${res.synced} synced, ${res.failed} operation(s) failed.`,
								);
							} else {
								notify(
									res.synced > 0
										? `Synced ${res.synced} offline change(s) to PostgreSQL.`
										: "Workspace is already up to date.",
								);
							}
						};

						return (
							<>
								<button
									className='back-link'
									onClick={() => navigate("Planner")}>
									← Back to planner
								</button>
								{heading(
									"RECONNECTION & SYNC CENTER",
									"Pick up right where you left off.",
									isOffline
										? "Currently offline · Queued edits are stored safely in local storage."
										: "Online · Replay queued offline mutations and resolve version conflicts.",
									<div className='heading-actions'>
										{syncedOps.length > 0 && (
											<Button
												variant='outline'
												onClick={() => {
													clearSynced();
													notify(
														"Cleared completed sync history.",
													);
												}}>
												Clear Synced
											</Button>
										)}
										<Button
											variant='secondary'
											disabled={isOffline || isSyncing}
											onClick={handleReplayNow}>
											{isSyncing
												? "Syncing..."
												: "Sync Now"}
										</Button>
									</div>,
								)}
								{syncAuthPaused && (
									<Safeguard
										tone='warning'
										title='Authentication required to resume sync'>
										<p>
											Your session expired while offline.
											Sign in again to replay the
											remaining queued operations.
										</p>
									</Safeguard>
								)}
								<div
									className='sync-status'
									data-testid='sync-status-bar'>
									<div>
										<Pill
											tone={
												isOffline
													? "amber"
													: allClean
														? "blue"
														: "amber"
											}>
											{isOffline
												? "Offline · Queueing locally"
												: allClean
													? "Workspace up to date"
													: `Online · ${pendingOps.length} pending`}
										</Pill>
										<p>
											{totalOps === 0
												? "No offline operations queued."
												: `${syncedOps.length}/${totalOps} synced · ${pendingOps.length} pending · ${conflictOps.length} conflict(s)`}
										</p>
									</div>
									<Pill
										tone={
											conflictOps.length === 0
												? "blue"
												: "coral"
										}>
										{conflictOps.length} conflict
										{conflictOps.length === 1 ? "" : "s"}
									</Pill>
								</div>
								<div className='two-col'>
									<section className='surface'>
										<div className='section-title'>
											<h2>Your offline queue</h2>
											<strong className='credit'>
												{syncPct}%
											</strong>
										</div>
										<progress
											max={Math.max(totalOps, 1)}
											value={
												totalOps === 0
													? 1
													: syncedOps.length
											}
										/>
										{offlineQueue.length === 0 ? (
											<p
												className='muted'
												style={{ marginTop: "12px" }}>
												No queued offline mutations.
												Edits made while offline will
												appear here and survive page
												reloads.
											</p>
										) : (
											offlineQueue.map((op, i) => (
												<div
													key={op.id}
													data-testid='sync-queue-item'
													className={`queue-card ${
														op.status === "conflict"
															? "conflict"
															: ""
													}`}>
													<span className='transfer-number'>
														{i + 1}
													</span>
													<div>
														<strong>
															{op.label}
														</strong>
														<p>
															{op.tripTitle}
															{op.errorMessage
																? ` · ${op.errorMessage}`
																: ""}
														</p>
													</div>
													<div
														style={{
															display: "flex",
															gap: "6px",
															alignItems:
																"center",
														}}>
														<Pill
															tone={
																op.status ===
																"synced"
																	? "blue"
																	: op.status ===
																		  "conflict"
																		? "coral"
																		: "amber"
															}>
															{op.status ===
															"synced"
																? "Synced"
																: op.status ===
																	  "conflict"
																	? "409 Conflict"
																	: op.status ===
																		  "failed"
																		? "Failed"
																		: "Pending"}
														</Pill>
														{(op.status ===
															"failed" ||
															op.status ===
																"pending") && (
															<button
																type='button'
																className='text-button'
																onClick={() =>
																	removeOperation(
																		op.id,
																	)
																}>
																Drop
															</button>
														)}
													</div>
												</div>
											))
										)}
									</section>
									<section className='surface'>
										<div className='section-title'>
											<h2>
												{activeConflict
													? "Resolve 409 Version Conflict"
													: "All caught up."}
											</h2>
											<Icon name='route' />
										</div>
										{!activeConflict ? (
											<Safeguard title='No unresolved conflicts'>
												<p>
													{pendingOps.length > 0
														? 'Click "Sync Now" once online to push your queued changes to PostgreSQL.'
														: "Every local change matches the server state."}
												</p>
											</Safeguard>
										) : (
											<div data-testid='conflict-resolver'>
												<p className='muted'>
													A collaborator updated this
													activity while you were
													offline. Choose which
													version to keep:
												</p>
												<label
													className={`choice-card conflict-choice ${
														conflictChoice ===
														"keep_local"
															? "chosen"
															: ""
													}`}>
													<input
														type='radio'
														name='conflict'
														checked={
															conflictChoice ===
															"keep_local"
														}
														onChange={() =>
															setConflictChoice(
																"keep_local",
															)
														}
													/>
													<div>
														<small>Keep Local</small>
														<strong>
															{activeConflict
																.updatePayload
																?.title ||
																activeConflict.label}
														</strong>
														<p>
															Re-apply your
															offline edit on top
															of the latest server
															version.
														</p>
													</div>
												</label>
												<label
													className={`choice-card conflict-choice ${
														conflictChoice ===
														"use_server"
															? "chosen"
															: ""
													}`}>
													<input
														type='radio'
														name='conflict'
														checked={
															conflictChoice ===
															"use_server"
														}
														onChange={() =>
															setConflictChoice(
																"use_server",
															)
														}
													/>
													<div>
														<small>Use Server</small>
														<strong>
															{activeConflict
																.serverActivity
																?.title ||
																"Latest Server Version"}
														</strong>
														<p>
															Discard your
															conflicting offline
															edit and keep the
															server version.
														</p>
													</div>
												</label>
												<div className='modal-actions'>
													<Button
														disabled={isOffline}
														onClick={async () => {
															const ok =
																await resolveConflict(
																	activeConflict.id,
																	conflictChoice,
																);
															if (ok) {
																queryClient.invalidateQueries(
																	{
																		queryKey:
																			[
																				"trip",
																				activeConflict.tripId,
																			],
																	},
																);
																notify(
																	conflictChoice ===
																		"keep_local"
																		? "Conflict resolved: local edit applied to server."
																		: "Conflict resolved: server version kept.",
																);
															} else {
																notify(
																	"Unable to resolve conflict right now.",
																);
															}
														}}>
														Apply Choice &amp;
														Resolve{" "}
														<Icon
															name='arrow'
															size={15}
														/>
													</Button>
												</div>
											</div>
										)}
									</section>
								</div>
							</>
						);
					})()}

				<footer>
					<span className='footer-brand'>
						<Icon name='pin' size={14} /> Made for the journey,
						together.
					</span>
					<span>
						Schedules &amp; place catalog backed by PostgreSQL
					</span>
					<button
						disabled={isOffline}
						onClick={() => setModal("studio")}>
						Plan a new trip <Icon name='plus' size={13} />
					</button>
				</footer>
			</main>

			{modal === "studio" && (
				<CreateTripModal
					destinations={destinations}
					onClose={() => setModal("")}
					onCreated={(created, openAi) => {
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
						setOpenAiOnLoad(Boolean(openAi));
						setModal("");
						routerNavigate(`/trip/${created.trip_code}`);
						notify("Trip & itinerary saved to PostgreSQL.");
					}}
				/>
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
										"Revoke only your current browser session",
									],
									[
										"all",
										"All active devices",
										`Revoke all ${activeSessions.length || 1} active session(s) on the server`,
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
								Clear local offline trip cache from this shared
								browser
							</label>
						</div>
						<div className='modal-pane'>
							<Safeguard
								tone='info'
								title='Server-tracked session revocation'>
								<p>
									Signing out immediately revokes your JWT
									session token in PostgreSQL and clears
									cached workspace queries.
								</p>
							</Safeguard>
							<h3>
								Active session devices (
								{activeSessions.length || 1})
							</h3>
							{(activeSessions.length > 0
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
							).map((s) => (
								<div className='device-row' key={s.session_id}>
									<Icon name='shield' />
									<span>
										{(
											s.user_agent || "Browser session"
										).slice(0, 48)}
										<small>
											{s.is_current
												? "Current device"
												: "Signed-in device"}
										</small>
									</span>
									<Pill
										tone={
											s.is_current ? "blue" : "neutral"
										}>
										{s.is_current ? "Current" : "Active"}
									</Pill>
								</div>
							))}
							<div className='modal-actions'>
								<Button
									variant='outline'
									onClick={() => setModal("")}>
									Stay signed in
								</Button>
								<Button
									icon='logout'
									onClick={() => {
										if (clearCache) {
											try {
												window.localStorage.removeItem(
													"tripfellow_offline_cache_v1",
												);
											} catch {
												// ignore
											}
										}
										setModal("");
										onSignOut(logoutScope);
									}}>
									Sign Out Now <Icon name='arrow' size={15} />
								</Button>
							</div>
						</div>
					</div>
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
						<label>
							Full name
							<input
								name='name'
								required
								maxLength={255}
								value={editName}
								onChange={(e) => setEditName(e.target.value)}
							/>
						</label>
						<label>
							Email (immutable)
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
						<label>
							Current password
							<input
								type='password'
								name='current'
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
				<div className='toast' role='status'>
					<Icon name='check' size={18} />
					<span>{notice}</span>
					<button
						aria-label='Dismiss notification'
						onClick={() => setNotice("")}>
						<Icon name='close' size={15} />
					</button>
				</div>
			)}
		</div>
	);
}
