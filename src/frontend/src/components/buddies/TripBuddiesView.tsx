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
import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Link2,
  Copy,
  LogOut,
  MailPlus,
  RefreshCw,
  Shield,
  ShieldAlert,
  UserMinus,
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
      .map((part) => part[0] || "")
      .join("")
      .slice(0, 2)
      .toUpperCase() || "TF"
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

  const {
    data: trip,
    isLoading,
    error,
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
      <div className="surface" style={{ marginTop: "12px" }}>
        <p className="muted">Loading travel buddies from PostgreSQL…</p>
      </div>
    )
  }

  if (error || !trip) {
    const isForbidden = error instanceof ApiError && error.status === 403
    return (
      <div className="surface" style={{ marginTop: "12px" }}>
        <h2 style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <ShieldAlert size={20} />
          {isForbidden
            ? "Access restricted — Invitation required"
            : "Unable to load trip workspace"}
        </h2>
        <p className="muted" style={{ marginTop: "6px" }}>
          {error instanceof ApiError
            ? error.message
            : "This trip workspace could not be found."}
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

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">TRAVEL BUDDIES</div>
          <h1>{trip.title}</h1>
          <p>
            {trip.members.length}{" "}
            {trip.members.length === 1 ? "traveler" : "travelers"} · Your role:{" "}
            <strong>{roleLabels[trip.role]}</strong>
          </p>
        </div>
        {others.length > 0 && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setSelectedSuccessorId(others[0].user_id)
              setShowLeaveModal(true)
            }}
          >
            <LogOut size={15} /> Leave trip
          </button>
        )}
      </div>
      <div className={"crew-layout" + (manager ? "" : " crew-readonly")}>
        <section className="surface crew-roster">
          <div className="section-title">
            <h2>Travelers</h2>
            <span className="pill pill-blue">{coCount}/2 Co-leaders</span>
          </div>
          {manager && full && (
            <p className="crew-hint">
              Both Co-leader positions are filled. The Leader can free a
              position by changing a role.
            </p>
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
                <span className="crew-initials">
                  {initialsOf(member.full_name)}
                </span>
                <div className="crew-person">
                  <strong>
                    {member.full_name}
                    {self ? " (you)" : ""}
                  </strong>
                  <small>{member.email}</small>
                  {nominated && <small>Awaiting Leader approval</small>}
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
                      className="btn btn-danger-outline"
                      disabled={busy}
                      aria-label={"Remove " + member.full_name}
                      onClick={() => setRemoveTarget(member)}
                    >
                      <UserMinus size={15} />
                    </button>
                  </div>
                ) : (
                  <span
                    className={
                      "pill " +
                      (member.role === "member" ? "pill-neutral" : "pill-blue")
                    }
                  >
                    {roleLabels[member.role]}
                  </span>
                )}
              </div>
            )
          })}
          <div className="safeguard">
            <Shield size={18} />
            <div>
              <strong>Trip permissions</strong>
              <p>
                Everyone can view trip totals, log expenses and comment.
                Co-leaders can edit the itinerary, manage invitations, remove
                Members and nominate Co-leaders.
              </p>
              <p>
                Only the Leader can appoint or demote Co-leaders, transfer
                leadership or delete this trip.
              </p>
            </div>
          </div>
        </section>
        {manager && (
          <aside className="crew-tools">
            {requests.length > 0 && (
              <section className="surface">
                <h2>Pending requests · {requests.length}</h2>
                {requests.map((r) => {
                  const nomination = r.kind === "promotion"
                  return (
                    <div key={r.request_id} className="crew-request">
                      <strong>{r.full_name}</strong>
                      <small>{r.email}</small>
                      <small>
                        {nomination
                          ? "Nominated for Co-leader by " + r.requested_by_name
                          : "Wants to join via link"}
                      </small>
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
                        <small>Waiting for the Leader</small>
                      )}
                    </div>
                  )
                })}
              </section>
            )}
            <section className="surface">
              <h2>Invite travelers</h2>
              <div className="segments crew-options">
                <button
                  type="button"
                  aria-pressed={mode === "email"}
                  className={mode === "email" ? "selected" : ""}
                  onClick={() => setMode("email")}
                >
                  <MailPlus size={15} /> By email
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "link"}
                  className={mode === "link" ? "selected" : ""}
                  onClick={() => setMode("link")}
                >
                  <Link2 size={15} /> By link
                </button>
              </div>
              {mode === "email" ? (
                <>
                  <p className="crew-hint">
                    The traveler can accept or decline in Trip Fellow when
                    signed in with this email.
                  </p>
                  <form
                    className="crew-request"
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
                      Send invitation
                    </button>
                  </form>
                  {pending.length > 0 && (
                    <h3>Awaiting reply · {pending.length}</h3>
                  )}
                  {pending.map((i) => (
                    <div key={i.invitation_id} className="buddy-row">
                      <div className="crew-person">{i.invited_email}</div>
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
                  ))}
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
                    Require approval to join
                  </label>
                  <p className="crew-hint">
                    {trip.link_requires_approval
                      ? "A Leader or Co-leader must approve link requests. Personal email invitations are already approved."
                      : "Anyone signed in with this link can join as a Member."}
                  </p>
                  <div className="crew-request">
                    <QRCodeSVG
                      value={link}
                      size={118}
                      title="Trip invitation"
                    />
                    <input
                      aria-label="Trip invitation link"
                      readOnly
                      value={link}
                      onFocus={(e) => e.target.select()}
                    />
                    <div className="crew-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(link)
                            onNotify("Link copied.")
                          } catch {
                            onNotify(
                              "Select and copy the invitation link manually.",
                            )
                          }
                        }}
                      >
                        <Copy size={14} /> Copy link
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy}
                        onClick={() => setRotate(true)}
                      >
                        <RefreshCw size={14} /> New link
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          </aside>
        )}
      </div>
      {manager && (transfer || removeTarget || rotate) && (
        <ModalDialog
          eyebrow="TRAVEL BUDDIES"
          maxWidth="470px"
          onClose={closeDialog}
          title={
            transfer
              ? "Transfer leadership?"
              : removeTarget
                ? "Remove traveler?"
                : "Replace invitation link?"
          }
        >
          <p>
            {transfer
              ? "Only one Leader is allowed. " +
                transfer.full_name +
                " will become Leader and you will become a Member."
              : removeTarget
                ? removeTarget.full_name + " will lose access to this trip."
                : "The previous link will stop working and all pending link requests will be canceled. Email invitations will remain valid."}
          </p>
          <div className="modal-actions">
            <button
              className="btn btn-outline"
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
                      tripsApi.removeMember(trip.trip_id, removeTarget.user_id),
                    "Traveler removed.",
                  )
                else
                  run(
                    () => tripsApi.regenerateInvite(trip.trip_id),
                    "New link created.",
                  )
              }}
            >
              Confirm
            </button>
          </div>
        </ModalDialog>
      )}

      {showLeaveModal && (
        <ModalDialog
          eyebrow="LEAVE TRIP WORKSPACE"
          title={`Leave "${trip.title}"?`}
          onClose={() => setShowLeaveModal(false)}
          maxWidth="520px"
        >
          {isLeader ? (
            <div style={{ display: "grid", gap: "12px" }}>
              <p className="muted">
                You are currently the sole Trip Leader. Select a teammate to
                promote to <strong>Trip Leader</strong> before leaving:
              </p>
              <label>
                New Trip Leader
                <select
                  value={selectedSuccessorId}
                  onChange={(e) => setSelectedSuccessorId(e.target.value)}
                  style={{ marginTop: "6px", width: "100%" }}
                >
                  {others.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.full_name} ({m.email})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <p className="muted">
              Once you leave, you will no longer be able to open this trip
              unless you join again. Shared expenses you were part of remain
              preserved in the group ledger.
            </p>
          )}

          <div className="modal-actions" style={{ marginTop: "18px" }}>
            <button
              type="button"
              className="btn btn-outline"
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
        </ModalDialog>
      )}
    </>
  )
}
