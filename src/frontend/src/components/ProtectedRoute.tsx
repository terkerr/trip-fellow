import { Navigate, Outlet } from "react-router-dom"
import { useAuthStore } from "@/stores/authStore"

export function ProtectedRoute() {
  const { user, isInitialized, loginRedirect } = useAuthStore()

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
    return <Navigate to={loginRedirect || "/login"} replace />
  }

  return <Outlet />
}
