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
          <MapPin size={24} strokeWidth={1.8} /> trip fellow.
        </Link>
        <span className="auth-theme">NORDIC COBALT &amp; SUNLIT AMBER</span>
      </header>
      <main className="auth-main">
        <div className="auth-card">
          <span className="auth-eyebrow">COLLABORATIVE TRIP WORKSPACE</span>
          <h2>{title}</h2>
          <p className="auth-intro">{description}</p>

          <div className="auth-segments">
            <Link
              to="/login"
              className={mode === "login" ? "selected" : ""}
              style={{
                flex: 1,
                padding: "8px 5px",
                fontSize: "10px",
                borderRadius: "5px",
                textAlign: "center",
                color: mode === "login" ? "var(--white)" : "#344d7b",
                background: mode === "login" ? "#1e3a8a" : "transparent",
                boxShadow:
                  mode === "login" ? "0 2px 4px #1e3a8a20" : undefined,
              }}
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className={mode === "register" ? "selected" : ""}
              style={{
                flex: 1,
                padding: "8px 5px",
                fontSize: "10px",
                borderRadius: "5px",
                textAlign: "center",
                color: mode === "register" ? "var(--white)" : "#344d7b",
                background: mode === "register" ? "#1e3a8a" : "transparent",
                boxShadow:
                  mode === "register" ? "0 2px 4px #1e3a8a20" : undefined,
              }}
            >
              Create Account
            </Link>
          </div>

          {children}

          <div className="auth-secure">
            <Lock size={11} /> Secured with Argon2 &amp; HTTP-only session
            cookies
          </div>
        </div>
      </main>
    </div>
  )
}
