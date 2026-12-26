import { useEffect, useRef } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight,
  CheckCircle2,
  MapPin,
  ShieldAlert,
  Users,
} from "lucide-react"
import { useNavigate, useParams } from "react-router-dom"

import { ApiError, tripsApi } from "@/lib/api"

export function JoinTripPage() {
  const { inviteToken } = useParams<{ inviteToken: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const triggeredRef = useRef(false)

  const joinMutation = useMutation({
    mutationFn: (token: string) => tripsApi.joinByInvite(token),
    onSuccess: (joinedTrip) => {
      queryClient.setQueryData(["trip", joinedTrip.trip_id], joinedTrip)
      queryClient.setQueryData(["trip", joinedTrip.trip_code], joinedTrip)
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      queryClient.invalidateQueries({ queryKey: ["my-invitations"] })
      setTimeout(() => {
        navigate(`/trip/${joinedTrip.trip_code}`, { replace: true })
      }, 900)
    },
  })

  useEffect(() => {
    if (!inviteToken || triggeredRef.current) return
    triggeredRef.current = true
    joinMutation.mutate(inviteToken)
  }, [inviteToken, joinMutation])

  const isForbidden =
    joinMutation.error instanceof ApiError && joinMutation.error.status === 403
  const errorMsg =
    joinMutation.error instanceof ApiError
      ? joinMutation.error.message
      : joinMutation.error
        ? "Could not process this invitation link."
        : ""

  return (
    <div className="auth-shell">
      <div className="auth-main">
        <div className="auth-card" style={{ maxWidth: "500px" }}>
          <span className="auth-eyebrow">TRIP FELLOW · INVITATION</span>

          {joinMutation.isPending && (
            <>
              <h2 style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Users size={22} /> Verifying email invitation…
              </h2>
              <p className="auth-intro">
                Checking whether your account email has been invited to this
                trip workspace.
              </p>
            </>
          )}

          {joinMutation.isSuccess && joinMutation.data && (
            <>
              <h2
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  color: "var(--ocean)",
                }}
              >
                <CheckCircle2 size={22} /> Welcome aboard!
              </h2>
              <p className="auth-intro">
                Your email invitation was verified and you have been added to{" "}
                <strong>{joinMutation.data.title}</strong> (
                <MapPin
                  size={13}
                  style={{ display: "inline", verticalAlign: "-2px" }}
                />{" "}
                {joinMutation.data.destination}).
              </p>
              <button
                type="button"
                className="auth-primary"
                onClick={() =>
                  navigate(`/trip/${joinMutation.data.trip_code}`, {
                    replace: true,
                  })
                }
              >
                Open Trip Workspace <ArrowRight size={15} />
              </button>
            </>
          )}

          {joinMutation.isError && (
            <>
              <h2
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  color: "var(--terracotta)",
                }}
              >
                <ShieldAlert size={22} />
                {isForbidden
                  ? "Access Restricted — Email Not Invited"
                  : "Invalid Invitation Link"}
              </h2>
              <p className="auth-intro">{errorMsg}</p>
              <button
                type="button"
                className="auth-primary"
                onClick={() => navigate("/trip", { replace: true })}
              >
                Go to My Trips <ArrowRight size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
