import {
  ApiError,
  canManageTrip,
  tripsApi,
  type AuthUser,
  type TripDetail,
  roleLabels,
  type TripMember,
  type TripRole,
} from "@/lib/api"
import "./crew.css"
import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  MailPlus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserMinus,
  Users,
} from "lucide-react"
import { QRCodeSVG } from "qrcode.react"

import { ModalDialog } from "@/components/schedule/ModalDialog"

interface TripBuddiesViewProps {
  tripRef: string
  currentUser?: AuthUser | null
  onBackToTrips: () => void
  onLeftTrip: () => void
  onNotify: (message: string) => void
}

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0] || "")
      .join("")
      .slice(0, 2)
      .toUpperCase() || "TF"
  )
}

function RoleBadge({ role }: { role: TripRole }) {
  if (role === "leader") {
    return (
      <span className="pill crew-role-badge crew-role-leader">
        <Crown size={12} aria-hidden="true" />
        {roleLabels[role]}
      </span>
    )
  }
  if (role === "co_leader") {
    return (
      <span className="pill crew-role-badge crew-role-co-leader">
        <ShieldCheck size={12} aria-hidden="true" />
        {roleLabels[role]}
      </span>
    )
  }
  return (
    <span className="pill crew-role-badge crew-role-member">
      {roleLabels[role]}
    </span>
  )
}

function CrewAvatar({ member }: { member: TripMember }) {
  const [imgFailed, setImgFailed] = useState(false)
  useEffect(() => {
    setImgFailed(false)
  }, [member.avatar_url])

  const roleToneClass =
    member.role === "leader"
      ? "is-leader"
      : member.role === "co_leader"
        ? "is-co-leader"
        : "is-member"

  if (member.avatar_url && !imgFailed) {
    return (
      <img
        src={member.avatar_url}
        alt={member.full_name}
        onError={() => setImgFailed(true)}
        className={`crew-initials crew-avatar-img ${roleToneClass}`}
      />
    )
  }

  return (
    <span className={`crew-initials ${roleToneClass}`} aria-hidden="true">
      {initialsOf(member.full_name)}
    </span>
  )
}

export function TripBuddiesView({
  tripRef,
  currentUser,
  onBackToTrips,
  onLeftTrip,
  onNotify,
}: TripBuddiesViewProps) {
  const queryClient = useQueryClient()
  const [inviteEmail, setInviteEmail] = useState("")
  const [mode, setMode] = useState<"email" | "link">("email")
  const [copiedLink, setCopiedLink] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const [transfer, setTransfer] = useState<TripMember | null>(null)
  const [removeTarget, setRemoveTarget] = useState<TripMember | null>(null)
  const [rotate, setRotate] = useState(false)
  const closeDialog = () => {
    setTransfer(null)
    setRemoveTarget(null)
    setRotate(false)
  }
  const [showLeaveModal, setShowLeaveModal] = useState(false)
  const [selectedSuccessorId, setSelectedSuccessorId] = useState("")

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const {
    data: trip,
    isLoading,
    error,
    refetch: refetchTrip,
  } = useQuery({
    queryKey: ["trip", tripRef],
    queryFn: () => tripsApi.get(tripRef),
    enabled: Boolean(tripRef),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  })

  // An open confirmation can become invalid while another manager edits the roster.
  useEffect(() => {
    if (!trip) return
    if (
      transfer &&
      (trip.role !== "leader" ||
        !trip.members.some(
          (m) => m.user_id === transfer.user_id && m.role === transfer.role,
        ))
    ) {
      setTransfer(null)
    }
    if (
      removeTarget &&
      (!canManageTrip(trip.role) ||
        !trip.members.some(
          (m) =>
            m.user_id === removeTarget.user_id && m.role === removeTarget.role,
        ))
    ) {
      setRemoveTarget(null)
    }
    if (!canManageTrip(trip.role)) setRotate(false)
  }, [trip, transfer, removeTarget])

  const syncTripCache = (updated: TripDetail) => {
    queryClient.setQueryData(["trip", tripRef], updated)
    queryClient.setQueryData(["trip", updated.trip_id], updated)
    queryClient.setQueryData(["trip", updated.trip_code], updated)
    queryClient.invalidateQueries({ queryKey: ["trips"] })
  }

  const action = useMutation({
    mutationFn: ({
      execute,
    }: {
      execute: () => Promise<TripDetail>
      message: string
    }) => execute(),
    onSuccess: (updated, vars) => {
      syncTripCache(updated)
      queryClient.invalidateQueries({
        queryKey: ["trip-expenses", updated.trip_id],
      })
      queryClient.invalidateQueries({
        queryKey: ["trip-notification-settings", updated.trip_id],
      })
      setInviteEmail("")
      closeDialog()
      onNotify(vars.message)
    },
    onError: (err) => {
      closeDialog()
      queryClient.invalidateQueries({ queryKey: ["trip", tripRef] })
      onNotify(
        err instanceof Error ? err.message : "Could not update your trip.",
      )
    },
  })

  const leaveMutation = useMutation({
    mutationFn: ({
      tripId,
      newLeaderId,
    }: {
      tripId: string
      newLeaderId?: string | null
    }) => tripsApi.leave(tripId, newLeaderId),
    onSuccess: () => {
      setShowLeaveModal(false)
      queryClient.removeQueries({ queryKey: ["trip", tripRef] })
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      onNotify("You have left the trip workspace.")
      onLeftTrip()
    },
    onError: (err) => {
      onNotify(err instanceof ApiError ? err.message : "Could not leave trip.")
    },
  })

  if (isLoading) {
    return (
      <div
        className="surface trip-loading-card planner-state-card"
        role="status"
        aria-live="polite"
      >
        <div className="auth-loading-spinner" aria-hidden="true" />
        <p className="muted">Loading travel buddies…</p>
      </div>
    )
  }

  if (error || !trip) {
    const isForbidden = error instanceof ApiError && error.status === 403
    return (
      <div className="surface planner-state-card" role="alert">
        <h2 className="planner-error-title">
          <ShieldAlert size={20} aria-hidden="true" />
          {isForbidden
            ? "Access restricted — Invitation required"
            : "Unable to load trip workspace"}
        </h2>
        <p className="muted planner-error-desc">
          {error instanceof ApiError
            ? error.message
            : "This trip workspace could not be found."}
        </p>
        <div className="button-row planner-error-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={onBackToTrips}
          >
            ← Back to My Trips
          </button>
          {!isForbidden && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void refetchTrip()}
            >
              Retry
            </button>
          )}
        </div>
      </div>
    )
  }

  const manager = canManageTrip(trip.role)
  const isLeader = trip.role === "leader"
  const others = trip.members.filter((m) => m.user_id !== currentUser?.user_id)
  const coCount = trip.members.filter((m) => m.role === "co_leader").length
  const full = coCount >= 2
  const link = trip.invite_token
    ? window.location.origin + "/join/" + trip.invite_token
    : ""
  const requests = trip.pending_requests ?? []
  const pending = trip.pending_invitations ?? []
  const busy = action.isPending || leaveMutation.isPending
  const run = (execute: () => Promise<TripDetail>, message: string) => {
    action.mutate({ execute, message })
  }
  const chooseRole = (member: TripMember, role: TripRole) => {
    if (role === "leader") {
      setTransfer(member)
      return
    }
    run(
      () => tripsApi.updateMemberRole(trip.trip_id, member.user_id, role),
      isLeader
        ? "Role updated."
        : "Nomination sent to the Leader for approval.",
    )
  }

  const handleCopyLink = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopiedLink(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200)
      onNotify("Invitation link copied.")
    } catch {
      onNotify("Select and copy the invitation link manually.")
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">TRAVEL BUDDIES</div>
          <h1>{trip.title}</h1>
          <p className="crew-heading-meta">
            <span>
              {trip.members.length}{" "}
              {trip.members.length === 1 ? "traveler" : "travelers"}
            </span>
            <span aria-hidden="true">·</span>
            <span>Your role:</span>
            <RoleBadge role={trip.role} />
          </p>
        </div>
        {others.length > 0 && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              leaveMutation.reset()
              setSelectedSuccessorId(others[0].user_id)
              setShowLeaveModal(true)
            }}
          >
            <LogOut size={15} aria-hidden="true" /> Leave trip
          </button>
        )}
      </div>

      <div className={"crew-layout" + (manager ? "" : " crew-readonly")}>
        <section className="surface crew-roster">
          <div className="section-title">
            <h2>Travelers ({trip.members.length})</h2>
            <span className="pill pill-blue">{coCount}/2 Co-leaders</span>
          </div>

          {manager && full && (
            <p className="crew-hint">
              Both Co-leader positions are filled. The Leader can free a
              position by changing a role.
            </p>
          )}

          {trip.members.length === 1 && (
            <div className="crew-solo-banner">
              <Users size={18} aria-hidden="true" />
              <div>
                <strong>Just you so far</strong>
                <p>
                  {manager
                    ? "Invite travel buddies by email or share the invite link to collaborate on this trip."
                    : "Other travelers invited to this trip will appear here."}
                </p>
              </div>
            </div>
          )}

          {trip.members.map((member) => {
            const self = member.user_id === currentUser?.user_id
            const manageable =
              !self &&
              member.role !== "leader" &&
              (isLeader || (manager && member.role === "member"))
            const nominated = requests.some(
              (r) => r.kind === "promotion" && r.user_id === member.user_id,
            )
            return (
              <div key={member.user_id} className="buddy-row">
                <CrewAvatar member={member} />
                <div className="crew-person">
                  <div className="crew-person-head">
                    <strong>
                      {member.full_name}
                      {self ? " (you)" : ""}
                    </strong>
                    {manageable && <RoleBadge role={member.role} />}
                  </div>
                  <small>{member.email}</small>
                  {nominated && (
                    <span className="pill pill-amber crew-nominated-pill">
                      Awaiting Leader approval
                    </span>
                  )}
                </div>
                {manageable ? (
                  <div className="crew-actions">
                    <select
                      aria-label={"Role for " + member.full_name}
                      value={member.role}
                      disabled={busy || (!isLeader && (full || nominated))}
                      onChange={(e) =>
                        chooseRole(member, e.target.value as TripRole)
                      }
                    >
                      <option value="member">Member</option>
                      <option
                        value="co_leader"
                        disabled={
                          (full && member.role !== "co_leader") ||
                          (nominated && !isLeader)
                        }
                      >
                        {isLeader ? "Co-leader" : "Nominate as Co-leader"}
                      </option>
                      {isLeader && (
                        <option value="leader">Transfer Leader role…</option>
                      )}
                    </select>
                    <button
                      type="button"
                      className="btn btn-danger-outline crew-remove-btn"
                      disabled={busy}
                      aria-label={"Remove " + member.full_name}
                      title={"Remove " + member.full_name}
                      onClick={() => setRemoveTarget(member)}
                    >
                      <UserMinus size={15} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <RoleBadge role={member.role} />
                )}
              </div>
            )
          })}

          <div className="safeguard crew-permissions-card">
            <Shield size={18} aria-hidden="true" />
            <div>
              <strong>Trip permissions</strong>
              <p>
                Everyone can view trip totals, log expenses, and comment.
                Co-leaders can edit the itinerary, manage invitations, remove
                Members, and nominate Co-leaders.
              </p>
              <p>
                Only the Leader can appoint or demote Co-leaders, transfer
                leadership, or delete this trip.
              </p>
            </div>
          </div>
        </section>

        {manager && (
          <aside className="crew-tools">
            {requests.length > 0 && (
              <section className="surface">
                <div className="section-title crew-card-heading">
                  <h2>Pending requests</h2>
                  <span className="pill pill-amber">{requests.length}</span>
                </div>
                {requests.map((r) => {
                  const nomination = r.kind === "promotion"
                  return (
                    <div key={r.request_id} className="crew-request">
                      <div className="crew-request-meta">
                        <div className="crew-person-head">
                          <strong>{r.full_name}</strong>
                          <span
                            className={`pill ${nomination ? "pill-blue" : "pill-amber"}`}
                          >
                            {nomination ? "Co-leader nomination" : "Join request"}
                          </span>
                        </div>
                        <small>{r.email}</small>
                        <small>
                          {nomination
                            ? "Nominated by " + r.requested_by_name
                            : "Requested to join via invite link"}
                        </small>
                      </div>
                      {!nomination || isLeader ? (
                        <div className="crew-actions">
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={busy}
                            onClick={() =>
                              run(
                                () =>
                                  tripsApi.decideRequest(
                                    trip.trip_id,
                                    r.request_id,
                                    false,
                                  ),
                                "Request declined.",
                              )
                            }
                          >
                            Decline
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy || (nomination && full)}
                            title={
                              nomination && full
                                ? "Both Co-leader slots are currently filled"
                                : undefined
                            }
                            onClick={() =>
                              run(
                                () =>
                                  tripsApi.decideRequest(
                                    trip.trip_id,
                                    r.request_id,
                                    true,
                                  ),
                                "Request approved.",
                              )
                            }
                          >
                            Approve
                          </button>
                        </div>
                      ) : (
                        <small className="crew-waiting-note">
                          Waiting for the Leader to decide
                        </small>
                      )}
                    </div>
                  )
                })}
              </section>
            )}

            <section className="surface">
              <h2>Invite travelers</h2>
              <div
                className="segments crew-options"
                role="tablist"
                aria-label="Invitation method"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "email"}
                  aria-pressed={mode === "email"}
                  className={mode === "email" ? "selected" : ""}
                  onClick={() => setMode("email")}
                >
                  <MailPlus size={15} aria-hidden="true" /> By email
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "link"}
                  aria-pressed={mode === "link"}
                  className={mode === "link" ? "selected" : ""}
                  onClick={() => setMode("link")}
                >
                  <Link2 size={15} aria-hidden="true" /> By link
                </button>
              </div>

              {mode === "email" ? (
                <>
                  <p className="crew-hint">
                    The traveler can accept or decline in Trip Fellow when
                    signed in with this email.
                  </p>
                  <form
                    className="crew-request crew-email-form"
                    onSubmit={(e) => {
                      e.preventDefault()
                      run(
                        () =>
                          tripsApi.inviteByEmail(
                            trip.trip_id,
                            inviteEmail.trim(),
                          ),
                        "Invitation sent to " + inviteEmail.trim() + ".",
                      )
                    }}
                  >
                    <label>
                      Traveler email
                      <input
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        required
                        maxLength={255}
                        placeholder="name@example.com"
                      />
                    </label>
                    <button
                      className="btn btn-primary"
                      type="submit"
                      disabled={busy || !inviteEmail.trim()}
                    >
                      {action.isPending ? "Sending…" : "Send invitation"}
                    </button>
                  </form>

                  <div className="crew-pending-block">
                    <div className="section-title crew-pending-title">
                      <h3>Awaiting reply</h3>
                      <span className="pill pill-neutral">{pending.length}</span>
                    </div>
                    {pending.length === 0 ? (
                      <p className="muted crew-empty-inline">
                        No pending email invitations yet.
                      </p>
                    ) : (
                      pending.map((i) => (
                        <div key={i.invitation_id} className="buddy-row crew-pending-row">
                          <div className="crew-person">
                            <strong>{i.invited_email}</strong>
                            <small>Pending email invitation</small>
                          </div>
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={busy}
                            onClick={() =>
                              run(
                                () =>
                                  tripsApi.revokeEmailInvite(
                                    trip.trip_id,
                                    i.invitation_id,
                                  ),
                                "Invitation revoked.",
                              )
                            }
                          >
                            Revoke
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <>
                  <label className="crew-policy">
                    <input
                      type="checkbox"
                      checked={Boolean(trip.link_requires_approval)}
                      disabled={busy}
                      onChange={(e) => {
                        const needed = e.target.checked
                        run(
                          () => tripsApi.updateLinkPolicy(trip.trip_id, needed),
                          "Link settings updated.",
                        )
                      }}
                    />
                    <span>Require approval to join</span>
                  </label>
                  <p className="crew-hint">
                    {trip.link_requires_approval
                      ? "A Leader or Co-leader must approve link requests. Personal email invitations are already approved."
                      : "Anyone signed in with this link can join as a Member."}
                  </p>
                  {link ? (
                    <div className="crew-request crew-link-panel">
                      <div className="crew-qr-frame">
                        <QRCodeSVG
                          value={link}
                          size={128}
                          title="Trip invitation QR code"
                        />
                        <small>Scan to join this trip</small>
                      </div>
                      <input
                        aria-label="Trip invitation link"
                        readOnly
                        value={link}
                        onFocus={(e) => e.target.select()}
                      />
                      <div className="crew-actions crew-link-actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={handleCopyLink}
                        >
                          {copiedLink ? (
                            <>
                              <Check size={14} aria-hidden="true" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy size={14} aria-hidden="true" /> Copy link
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={busy}
                          onClick={() => setRotate(true)}
                        >
                          <RefreshCw size={14} aria-hidden="true" /> New link
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="crew-empty-inline">
                      <p className="muted">
                        No active invitation link yet. Generate a link to share
                        with your group.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => tripsApi.regenerateInvite(trip.trip_id),
                            "New link created.",
                          )
                        }
                      >
                        <RefreshCw size={14} aria-hidden="true" /> Generate link
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </aside>
        )}
      </div>

      {manager && (transfer || removeTarget || rotate) && (
        <ModalDialog
          eyebrow="TRAVEL BUDDIES · CONFIRMATION"
          titleId="crew-confirm-title"
          maxWidth="490px"
          onClose={closeDialog}
          title={
            transfer
              ? "Transfer leadership?"
              : removeTarget
                ? "Remove traveler?"
                : "Replace invitation link?"
          }
        >
          <div className="simple-form">
            <div className="safeguard warning crew-modal-safeguard">
              <AlertTriangle size={18} aria-hidden="true" />
              <div>
                <strong>
                  {transfer
                    ? "You will step down as Trip Leader"
                    : removeTarget
                      ? `Remove ${removeTarget.full_name} from "${trip.title}"`
                      : "Existing link will stop working immediately"}
                </strong>
                <p>
                  {transfer
                    ? `Only one Leader is allowed. ${transfer.full_name} will become Leader and your role will change to Member.`
                    : removeTarget
                      ? `${removeTarget.full_name} (${removeTarget.email}) will immediately lose access to this trip. Existing expense records remain preserved.`
                      : "The previous link will stop working and all pending link requests will be canceled. Personal email invitations will remain valid."}
                </p>
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-outline"
                disabled={busy}
                onClick={closeDialog}
                type="button"
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={busy}
                type="button"
                onClick={() => {
                  if (transfer)
                    run(
                      () =>
                        tripsApi.updateMemberRole(
                          trip.trip_id,
                          transfer.user_id,
                          "leader",
                          true,
                        ),
                      "Leadership transferred.",
                    )
                  else if (removeTarget)
                    run(
                      () =>
                        tripsApi.removeMember(
                          trip.trip_id,
                          removeTarget.user_id,
                        ),
                      "Traveler removed.",
                    )
                  else
                    run(
                      () => tripsApi.regenerateInvite(trip.trip_id),
                      "New link created.",
                    )
                }}
              >
                {action.isPending
                  ? transfer
                    ? "Transferring…"
                    : removeTarget
                      ? "Removing…"
                      : "Replacing…"
                  : "Confirm"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}

      {showLeaveModal && (
        <ModalDialog
          eyebrow="LEAVE TRIP WORKSPACE"
          title={`Leave "${trip.title}"?`}
          titleId="leave-trip-modal-title"
          onClose={() => setShowLeaveModal(false)}
          maxWidth="520px"
        >
          <div className="simple-form">
            {isLeader ? (
              <div className="stack crew-leave-body">
                <div className="safeguard warning crew-modal-safeguard">
                  <AlertTriangle size={18} aria-hidden="true" />
                  <div>
                    <strong>Leadership transfer required</strong>
                    <p>
                      You are currently the sole Trip Leader. Choose a teammate
                      to take over as Trip Leader before leaving.
                    </p>
                  </div>
                </div>
                <label>
                  New Trip Leader
                  <select
                    value={selectedSuccessorId}
                    onChange={(e) => setSelectedSuccessorId(e.target.value)}
                  >
                    {others.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.full_name} · {roleLabels[m.role]} ({m.email})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : (
              <div className="safeguard warning crew-modal-safeguard">
                <AlertTriangle size={18} aria-hidden="true" />
                <div>
                  <strong>You will lose access to this trip</strong>
                  <p>
                    Once you leave, you will need a new invitation to rejoin.
                    Shared expenses you were part of remain preserved in the
                    group ledger.
                  </p>
                </div>
              </div>
            )}

            {leaveMutation.isError && (
              <p className="field-error" role="alert">
                {leaveMutation.error instanceof ApiError
                  ? leaveMutation.error.message
                  : "Could not leave this trip right now."}
              </p>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={leaveMutation.isPending}
                onClick={() => setShowLeaveModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={
                  leaveMutation.isPending || (isLeader && !selectedSuccessorId)
                }
                onClick={() =>
                  leaveMutation.mutate({
                    tripId: trip.trip_id,
                    newLeaderId: isLeader ? selectedSuccessorId : null,
                  })
                }
              >
                {leaveMutation.isPending
                  ? "Leaving…"
                  : isLeader
                    ? "Transfer Leader & Leave"
                    : "Confirm Leave Trip"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </>
  )
}
