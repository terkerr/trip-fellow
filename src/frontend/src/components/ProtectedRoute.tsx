import { Navigate, Outlet, useLocation } from "react-router-dom"
import { useAuthStore } from "@/stores/authStore"

export const PENDING_AUTH_REDIRECT_KEY = "tripfellow_redirect_after_auth"

export function ProtectedRoute() {
  const { user, isInitialized, loginRedirect } = useAuthStore()
  const location = useLocation()

  if (!isInitialized) {
    return (
      <div className="auth-shell">
        <div className="auth-main">
          <div className="auth-card">
            <span className="auth-eyebrow">TRIP FELLOW</span>
            <h2>Loading workspace...</h2>
            <p className="auth-intro">Checking your active session.</p>
          </div>
        </div>
      </div>
    )
  }

  if (!user) {
    if (location.pathname.startsWith("/join/")) {
      try {
        sessionStorage.setItem(
          PENDING_AUTH_REDIRECT_KEY,
          location.pathname,
        )
      } catch {
        // Ignore sessionStorage errors in restricted privacy modes
      }
    }
    return <Navigate to={loginRedirect || "/login"} replace />
  }

  return <Outlet />
}
