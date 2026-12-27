import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useParams } from "react-router-dom"
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  ShieldCheck,
} from "lucide-react"

import "@/components/buddies/crew.css"
import { PENDING_AUTH_REDIRECT_KEY } from "@/components/ProtectedRoute"
import { tripsApi } from "@/lib/api"
import { formatDateRange } from "@/lib/scheduleUtils"

function Invitation({
  token,
  standalone = false,
  onDismiss,
}: {
  token: string
  standalone?: boolean
  onDismiss: () => void
}) {
  const navigate = useNavigate()
  const cache = useQueryClient()
  const preview = useQuery({
    queryKey: ["invite-preview", token],
    queryFn: () => tripsApi.previewInvite(token),
    refetchInterval: (q) => (q.state.data?.request_pending ? 15000 : false),
    refetchOnWindowFocus: true,
    gcTime: 0,
  })
  const join = useMutation({
    mutationFn: () => tripsApi.joinByInvite(token),
    onSuccess: (result) => {
      if (!("trip_id" in result)) {
        void preview.refetch()
        return
      }
      cache.setQueryData(["trip", result.trip_id], result)
      cache.setQueryData(["trip", result.trip_code], result)
      cache.invalidateQueries({ queryKey: ["trips"] })
      cache.invalidateQueries({ queryKey: ["my-invitations"] })
      navigate("/trip/" + result.trip_code, { replace: true })
    },
  })
  const trip = preview.data
  useEffect(() => {
    if (trip?.already_member) {
      void cache.invalidateQueries({ queryKey: ["trips"] })
    }
  }, [cache, trip?.already_member])
  const error = preview.error || join.error

  return (
    <section
      className={`surface join-invite-card ${standalone ? "is-standalone" : ""}`}
    >
      <div className="join-invite-header">
        <span className="eyebrow">TRIP INVITATION</span>
        {trip && !preview.isError && (
          <span
            className={`pill ${
              trip.already_member
                ? "pill-green"
                : trip.request_pending
                  ? "pill-amber"
                  : "pill-blue"
            }`}
          >
            {trip.already_member
              ? "Already a member"
              : trip.request_pending
                ? "Approval pending"
                : trip.requires_approval
                  ? "Approval required"
                  : "Instant join"}
          </span>
        )}
      </div>

      {preview.isPending && (
        <div
          className="join-invite-loading"
          role="status"
          aria-live="polite"
        >
          <Loader2 size={18} className="ai-spinner-icon" aria-hidden="true" />
          <p className="muted">Checking invitation details…</p>
        </div>
      )}

      {error && (
        <div className="auth-error ai-error-banner" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{error.message}</span>
        </div>
      )}

      {trip && !preview.isError && (
        <>
          <h2 className="join-invite-title">{trip.title}</h2>
          <p className="muted join-invite-meta">
            <span className="ai-meta-item">
              <MapPin size={13} aria-hidden="true" /> {trip.destination}
            </span>
            <span aria-hidden="true">·</span>
            <span className="ai-meta-item">
              <Calendar size={13} aria-hidden="true" />{" "}
              {formatDateRange(trip.start_date, trip.end_date)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Led by <strong>{trip.leader_name}</strong>
            </span>
          </p>

          <div
            className={`safeguard join-invite-status ${
              trip.request_pending || trip.requires_approval ? "warning" : ""
            }`}
            role="status"
          >
            {trip.already_member ? (
              <CheckCircle2 size={18} aria-hidden="true" />
            ) : trip.request_pending ? (
              <Clock size={18} aria-hidden="true" />
            ) : (
              <ShieldCheck size={18} aria-hidden="true" />
            )}
            <div>
              <strong>
                {trip.already_member
                  ? "You are already a member."
                  : trip.request_pending
                    ? "Request sent"
                    : trip.requires_approval
                      ? "Approval required to join"
                      : "Ready to join"}
              </strong>
              <p>
                {trip.already_member
                  ? "Open this trip workspace to view the itinerary and expenses."
                  : trip.request_pending
                    ? "A Leader or Co-leader will review your join request shortly."
                    : trip.requires_approval
                      ? "A Leader or Co-leader must approve your request before you can access the trip."
                      : "Join this trip as a Member to view the schedule, comment, and split expenses."}
              </p>
            </div>
          </div>
        </>
      )}

      <div className="heading-actions join-invite-actions">
        <button
          type="button"
          className="btn btn-outline"
          onClick={onDismiss}
          disabled={join.isPending}
        >
          {standalone ? "Back to Dashboard" : "Dismiss"}
        </button>
        {trip && !preview.isError && !trip.request_pending && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={join.isPending}
            onClick={() =>
              trip.already_member
                ? navigate("/trip/" + trip.trip_code)
                : join.mutate()
            }
          >
            {join.isPending
              ? trip.requires_approval
                ? "Sending request…"
                : "Joining…"
              : trip.already_member
                ? "Open trip"
                : trip.requires_approval
                  ? "Request to join"
                  : "Join trip"}
          </button>
        )}
      </div>
    </section>
  )
}

export function DashboardInvitation() {
  const [token, setToken] = useState(() => {
    try {
      const pending = sessionStorage.getItem(PENDING_AUTH_REDIRECT_KEY) || ""
      return /^\/join\/([A-Za-z0-9_-]+)$/.exec(pending)?.[1]
    } catch {
      return undefined
    }
  })
  useEffect(() => {
    if (token) {
      try {
        sessionStorage.removeItem(PENDING_AUTH_REDIRECT_KEY)
      } catch {
        /* No storage */
      }
    }
  }, [token])
  return token ? (
    <Invitation token={token} onDismiss={() => setToken(undefined)} />
  ) : null
}

export function JoinTripPage() {
  const { inviteToken } = useParams()
  const navigate = useNavigate()
  return (
    <div className="auth-shell">
      <div className="auth-mountains" aria-hidden="true">
        <div />
        <div />
        <div />
      </div>
      <header className="auth-header">
        <div className="auth-brand">
          <MapPin size={22} aria-hidden="true" />
          trip fellow.
        </div>
        <div className="auth-theme">GROUP TRAVEL WORKSPACE</div>
      </header>
      <main className="auth-main">
        {inviteToken ? (
          <Invitation
            key={inviteToken}
            token={inviteToken}
            standalone
            onDismiss={() => navigate("/dashboard", { replace: true })}
          />
        ) : (
          <section className="surface join-invite-card is-standalone">
            <div className="eyebrow">TRIP INVITATION</div>
            <h2 className="join-invite-title">Invalid invitation link</h2>
            <p className="muted join-invite-status">
              This invitation link is missing a valid token. Ask your trip
              leader for a fresh link.
            </p>
            <div className="heading-actions join-invite-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate("/dashboard", { replace: true })}
              >
                Back to Dashboard
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
