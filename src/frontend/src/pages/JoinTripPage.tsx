import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useParams } from "react-router-dom"
import { tripsApi } from "@/lib/api"
import { PENDING_AUTH_REDIRECT_KEY } from "@/components/ProtectedRoute"

function Invitation({
  token,
  onDismiss,
}: {
  token: string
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
      className="surface"
      style={{ marginBottom: 18, overflowWrap: "anywhere" }}
    >
      <div className="eyebrow">TRIP INVITATION</div>
      {preview.isPending && <p>Checking invitation…</p>}
      {error && <p role="alert">{error.message}</p>}
      {trip && !preview.isError && (
        <>
          <h2>{trip.title}</h2>
          <p className="muted">
            {trip.destination} · {trip.start_date} – {trip.end_date} · Led by{" "}
            {trip.leader_name}
          </p>
          <p style={{ marginBlock: 14 }} role="status">
            {trip.already_member
              ? "You are already a member."
              : trip.request_pending
                ? "Request sent. A Leader or Co-leader will review it."
                : trip.requires_approval
                  ? "A Leader or Co-leader must approve your request."
                  : "Join this trip as a Member."}
          </p>
        </>
      )}
      <div className="heading-actions">
        <button
          type="button"
          className="btn btn-outline"
          onClick={onDismiss}
          disabled={join.isPending}
        >
          Dismiss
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
            {trip.already_member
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
      <main className="auth-main">
        {inviteToken && (
          <Invitation
            key={inviteToken}
            token={inviteToken}
            onDismiss={() => navigate("/dashboard", { replace: true })}
          />
        )}
      </main>
    </div>
  )
}
