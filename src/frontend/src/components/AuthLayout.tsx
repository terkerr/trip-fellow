import type { ReactNode } from "react"
import { Lock, MapPin } from "lucide-react"
import { Link } from "react-router-dom"

interface AuthLayoutProps {
  mode: "login" | "register"
  title: string
  description: string
  children: ReactNode
}

export function AuthLayout({
  mode,
  title,
  description,
  children,
}: AuthLayoutProps) {
  return (
    <div className="auth-shell">
      <div className="auth-mountains" aria-hidden="true">
        <div />
        <div />
        <div />
      </div>
      <header className="auth-header">
        <Link className="auth-brand" to="/login">
          <MapPin size={24} strokeWidth={1.8} aria-hidden="true" /> trip fellow.
        </Link>
        <span className="auth-theme">GROUP TRAVEL WORKSPACE</span>
      </header>
      <main className="auth-main">
        <div className="auth-card">
          <span className="auth-eyebrow">COLLABORATIVE TRIP WORKSPACE</span>
          <h2>{title}</h2>
          <p className="auth-intro">{description}</p>

          <nav className="auth-segments" aria-label="Authentication mode">
            <Link
              to="/login"
              className={mode === "login" ? "selected" : undefined}
              aria-current={mode === "login" ? "page" : undefined}
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className={mode === "register" ? "selected" : undefined}
              aria-current={mode === "register" ? "page" : undefined}
            >
              Create Account
            </Link>
          </nav>

          {children}

          <div className="auth-secure">
            <Lock size={11} aria-hidden="true" /> Protected with encrypted
            passwords &amp; secure sessions
          </div>
        </div>
      </main>
    </div>
  )
}
