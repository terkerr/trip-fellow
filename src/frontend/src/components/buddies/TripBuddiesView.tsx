import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Check,
  Copy,
  LogOut,
  MailPlus,
  RefreshCw,
  Shield,
  ShieldAlert,
  UserCheck,
  UserMinus,
  Users,
  X,
} from "lucide-react"
import { QRCodeSVG } from "qrcode.react"

import { ModalDialog } from "@/components/schedule/ModalDialog"
import { ApiError, tripsApi, type AuthUser, type TripDetail } from "@/lib/api"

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
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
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
  })

  const syncTripCache = (updated: TripDetail) => {
    queryClient.setQueryData(["trip", tripRef], updated)
    queryClient.setQueryData(["trip", updated.trip_id], updated)
    queryClient.setQueryData(["trip", updated.trip_code], updated)
    queryClient.invalidateQueries({ queryKey: ["trips"] })
  }

  const inviteEmailMutation = useMutation({
    mutationFn: ({ tripId, email }: { tripId: string; email: string }) =>
      tripsApi.inviteByEmail(tripId, email),
    onSuccess: (updated, vars) => {
      syncTripCache(updated)
      setInviteEmail("")
      onNotify(
        `Invited ${vars.email}! Only this email (and other invited emails) can join this trip.`,
      )
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not send email invite.",
      )
    },
  })

  const revokeInviteMutation = useMutation({
    mutationFn: ({
      tripId,
      invitationId,
    }: {
      tripId: string
      invitationId: string
    }) => tripsApi.revokeEmailInvite(tripId, invitationId),
    onSuccess: (updated) => {
      syncTripCache(updated)
      onNotify("Email invitation revoked. That email can no longer join.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not revoke invitation.",
      )
    },
  })

  const rotateInviteMutation = useMutation({
    mutationFn: (tripId: string) => tripsApi.regenerateInvite(tripId),
    onSuccess: (updated) => {
      syncTripCache(updated)
      onNotify("Shared join link rotated.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not rotate invite link.",
      )
    },
  })

  const updateRoleMutation = useMutation({
    mutationFn: ({
      tripId,
      userId,
      role,
    }: {
      tripId: string
      userId: string
      role: "leader" | "member"
    }) => tripsApi.updateMemberRole(tripId, userId, role),
    onSuccess: (updated) => {
      syncTripCache(updated)
      onNotify("Member permissions updated.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError
          ? err.message
          : "Could not update member permissions.",
      )
    },
  })

  const removeMemberMutation = useMutation({
    mutationFn: ({ tripId, userId }: { tripId: string; userId: string }) =>
      tripsApi.removeMember(tripId, userId),
    onSuccess: (updated) => {
      syncTripCache(updated)
      queryClient.invalidateQueries({
        queryKey: ["trip-expenses", updated.trip_id],
      })
      onNotify("Member removed from trip workspace.")
    },
    onError: (err) => {
      onNotify(
        err instanceof ApiError ? err.message : "Could not remove member.",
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

  const isLeader = trip.role === "leader"
  const inviteUrl = `${window.location.origin}/join/${trip.invite_token}`
  const pendingInvites = trip.pending_invitations || []
  const otherMembers = trip.members.filter(
    (m) => m.user_id !== currentUser?.user_id,
  )
  const leaderCount = trip.members.filter((m) => m.role === "leader").length
  const needsSuccessorToLeave =
    isLeader && leaderCount <= 1 && otherMembers.length > 0

  const copyUrl = async (url: string, key: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedKey(key)
      onNotify(msg)
      setTimeout(() => setCopiedKey(null), 2500)
    } catch {
      onNotify("Copy failed — select and copy the invitation link manually.")
    }
  }

  const openLeaveDialog = () => {
    if (otherMembers.length > 0 && !selectedSuccessorId) {
      setSelectedSuccessorId(otherMembers[0].user_id)
    }
    setShowLeaveModal(true)
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">GREAT COMPANY MAKES THE JOURNEY</div>
          <h1>Your people. One shared adventure.</h1>
          <p>
            {trip.title} · {trip.members.length}{" "}
            {trip.members.length === 1 ? "traveler" : "collaborators"} · Your
            role:{" "}
            <strong>
              {isLeader
                ? "Trip Leader (Full edit & invite access)"
                : "Trip Member (View & comment)"}
            </strong>
          </p>
        </div>

        {otherMembers.length > 0 && (
          <div className="heading-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={openLeaveDialog}
            >
              <LogOut size={14} /> Leave Trip
            </button>
          </div>
        )}
      </div>

      <div className="two-col">
        <section className="surface">
          <div className="section-title">
            <h2>Step 1 · Invite buddies by email</h2>
            <Users size={18} />
          </div>
          <p className="muted">
            Add each buddy’s email address below first.{" "}
            <strong>Only invited emails</strong> are allowed to join{" "}
            <strong>{trip.title}</strong> — even if someone else copies the join
            link, their uninvited email will be blocked (<code>403</code>).
          </p>

          {isLeader ? (
            <form
              className="invite-form"
              style={{ marginTop: "14px" }}
              onSubmit={(e) => {
                e.preventDefault()
                const cleaned = inviteEmail.trim().toLowerCase()
                if (!cleaned) return
                inviteEmailMutation.mutate({
                  tripId: trip.trip_id,
                  email: cleaned,
                })
              }}
            >
              <label style={{ display: "block" }}>
                Buddy’s account email
                <div className="input-action" style={{ marginTop: "6px" }}>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="e.g. ban@gmail.com"
                    aria-label="Buddy email address"
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={inviteEmailMutation.isPending}
                  >
                    <MailPlus size={14} />
                    {inviteEmailMutation.isPending
                      ? "Adding…"
                      : "Invite Email"}
                  </button>
                </div>
              </label>
            </form>
          ) : (
            <div className="safeguard" style={{ marginTop: "14px" }}>
              <Shield size={16} />
              <div>
                <strong>Trip Leader permission required to invite</strong>
                <p>
                  Ask a Trip Leader to add new buddies’ email addresses to this
                  workspace.
                </p>
              </div>
            </div>
          )}

          {pendingInvites.length > 0 && (
            <div style={{ marginTop: "16px", display: "grid", gap: "8px" }}>
              <strong style={{ fontSize: "13px", color: "var(--navy)" }}>
                Pending invited emails ({pendingInvites.length}) — waiting to
                join:
              </strong>
              {pendingInvites.map((inv) => {
                const personalLink = `${window.location.origin}/join/${inv.invite_token}`
                return (
                  <div
                    key={inv.invitation_id}
                    className="pending-invite"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      flexWrap: "wrap",
                      padding: "8px 12px",
                      border: "1px solid var(--border)",
                      borderRadius: "10px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <strong>{inv.invited_email}</strong>
                      <span className="pill pill-amber">Pending</span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: "5px 10px", fontSize: "12px" }}
                        onClick={() =>
                          copyUrl(
                            personalLink,
                            inv.invitation_id,
                            `Copied personal invite link for ${inv.invited_email}!`,
                          )
                        }
                      >
                        {copiedKey === inv.invitation_id ? (
                          <Check size={12} />
                        ) : (
                          <Copy size={12} />
                        )}
                        {copiedKey === inv.invitation_id
                          ? "Copied"
                          : "Copy Link"}
                      </button>

                      {isLeader && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Revoke invite for ${inv.invited_email}`}
                          title="Revoke invitation"
                          disabled={revokeInviteMutation.isPending}
                          onClick={() =>
                            revokeInviteMutation.mutate({
                              tripId: trip.trip_id,
                              invitationId: inv.invitation_id,
                            })
                          }
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div
            style={{
              marginTop: "18px",
              paddingTop: "16px",
              borderTop: "1px solid var(--border)",
            }}
          >
            <label style={{ display: "block" }}>
              Step 2 · Share join link (or let invited buddies click Accept in
              My Trips)
              <div className="input-action" style={{ marginTop: "6px" }}>
                <input
                  readOnly
                  value={inviteUrl}
                  aria-label="Email-verified invitation link"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() =>
                    copyUrl(
                      inviteUrl,
                      "trip-link",
                      "Join link copied! Only emails you invited above can use it.",
                    )
                  }
                >
                  {copiedKey === "trip-link" ? (
                    <Check size={14} />
                  ) : (
                    <Copy size={14} />
                  )}
                  {copiedKey === "trip-link" ? "Copied!" : "Copy Link"}
                </button>
              </div>
            </label>

            {isLeader && (
              <div style={{ marginTop: "10px" }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={rotateInviteMutation.isPending}
                  onClick={() => rotateInviteMutation.mutate(trip.trip_id)}
                >
                  <RefreshCw size={13} />
                  {rotateInviteMutation.isPending
                    ? "Rotating link…"
                    : "Reset shared join link"}
                </button>
              </div>
            )}

            <div className="invite-qr" style={{ marginTop: "14px" }}>
              <QRCodeSVG
                value={inviteUrl}
                size={96}
                marginSize={4}
                title="Email-verified join QR code"
              />
              <div>
                <strong>Email-verified access control</strong>
                <p>
                  Invited buddies can either open this link <em>or</em> click{" "}
                  <strong>Accept Invitation</strong> directly on their{" "}
                  <strong>My Trips</strong> page after signing in.
                </p>
                <small>
                  Trip Code: <strong>{trip.trip_code}</strong> · Uninvited
                  emails are blocked (403)
                </small>
              </div>
            </div>
          </div>
        </section>

        <section className="surface">
          <div className="section-title">
            <h2>The travel crew</h2>
            <span className="pill pill-blue">
              {trip.members.length}{" "}
              {trip.members.length === 1 ? "member" : "collaborators"}
            </span>
          </div>

          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            {trip.members.map((member) => {
              const isSelf = member.user_id === currentUser?.user_id
              const memberIsLeader = member.role === "leader"
              const isSoleLeader = memberIsLeader && leaderCount <= 1

              return (
                <div
                  className="member-row crew-row"
                  key={member.user_id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    flexWrap: "wrap",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      minWidth: 0,
                    }}
                  >
                    <span className="avatar">
                      {initialsOf(member.full_name)}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <strong>
                        {member.full_name}
                        {isSelf ? " (you)" : ""}
                      </strong>
                      <p
                        className="muted"
                        style={{
                          margin: 0,
                          fontSize: "13px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {member.email} · Joined{" "}
                        {new Date(member.joined_at).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      className={`pill ${memberIsLeader ? "pill-blue" : "pill-amber"}`}
                    >
                      {memberIsLeader
                        ? "Trip Leader (Can edit)"
                        : "Trip Member (View & comment)"}
                    </span>

                    {isLeader && (!isSelf || !isSoleLeader) && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={updateRoleMutation.isPending}
                        title={
                          memberIsLeader
                            ? "Revoke schedule editing permission"
                            : "Authorize member to edit trip & schedule"
                        }
                        onClick={() =>
                          updateRoleMutation.mutate({
                            tripId: trip.trip_id,
                            userId: member.user_id,
                            role: memberIsLeader ? "member" : "leader",
                          })
                        }
                      >
                        <UserCheck size={13} />
                        {memberIsLeader
                          ? "Set as Member"
                          : "Authorize to Edit"}
                      </button>
                    )}

                    {isLeader && !isSelf && (
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        disabled={removeMemberMutation.isPending}
                        onClick={() =>
                          removeMemberMutation.mutate({
                            tripId: trip.trip_id,
                            userId: member.user_id,
                          })
                        }
                      >
                        <UserMinus size={13} /> Remove
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="safeguard" style={{ marginTop: "18px" }}>
            <Shield size={17} />
            <div>
              <strong>How permissions work</strong>
              <p>
                • <strong>Not invited by email</strong>: Blocked (
                <code>403 Forbidden</code>) from joining via link or viewing any
                trip page.
                <br />• <strong>Invited Trip Member</strong>: Can view itinerary,
                map &amp; expenses, add shared expenses, and post comments —{" "}
                <em>cannot</em> edit or delete schedules unless authorized above.
                <br />• <strong>Trip Leader (Authorized)</strong>: Full access
                to invite emails, edit schedules, and manage roles.
              </p>
            </div>
          </div>
        </section>
      </div>

      {showLeaveModal && (
        <ModalDialog
          eyebrow="LEAVE TRIP WORKSPACE"
          title={`Leave "${trip.title}"?`}
          onClose={() => setShowLeaveModal(false)}
          maxWidth="520px"
        >
          {needsSuccessorToLeave ? (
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
                  {otherMembers.map((m) => (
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
              unless a Trip Leader invites your email again. Shared expenses you
              were part of remain preserved in the group ledger.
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
                leaveMutation.isPending ||
                (needsSuccessorToLeave && !selectedSuccessorId)
              }
              onClick={() =>
                leaveMutation.mutate({
                  tripId: trip.trip_id,
                  newLeaderId: needsSuccessorToLeave
                    ? selectedSuccessorId
                    : null,
                })
              }
            >
              {leaveMutation.isPending
                ? "Leaving…"
                : needsSuccessorToLeave
                  ? "Transfer Leader & Leave"
                  : "Confirm Leave Trip"}
            </button>
          </div>
        </ModalDialog>
      )}
    </>
  )
}
