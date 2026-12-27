import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, CheckCircle2, Eye, EyeOff, Info, Lock, Mail } from "lucide-react"
import { useForm } from "react-hook-form"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { z } from "zod"

import { AuthLayout } from "@/components/AuthLayout"
import { ApiError, authApi } from "@/lib/api"
import { useAuthStore } from "@/stores/authStore"

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(1, "Please enter your password."),
})

type LoginFormValues = z.infer<typeof loginSchema>

export function LoginPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const setUser = useAuthStore((state) => state.setUser)
  const [showPassword, setShowPassword] = useState(false)

  const oauthErrorParam = searchParams.get("error")
  const resetSuccess = searchParams.get("reset") === "1"
  const deletedSuccess = searchParams.get("deleted") === "1"

  const initialOauthError =
    oauthErrorParam === "google_oauth_failed"
      ? "Google sign-in failed or was cancelled. Please try again."
      : oauthErrorParam === "google_email_missing"
        ? "Google account did not provide an email address."
        : ""

  const { data: providers, isLoading: isLoadingProviders } = useQuery({
    queryKey: ["auth", "providers"],
    queryFn: authApi.getProviders,
    staleTime: 60_000,
  })

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  })

  const currentEmail = watch("email")

  const loginMutation = useMutation({
    mutationFn: authApi.login,
    onSuccess: (user) => {
      setUser(user)
      queryClient.setQueryData(["auth", "me"], user)
      navigate("/dashboard", { replace: true })
    },
    onError: () => {
      setValue("password", "")
    },
  })

  const onSubmit = (values: LoginFormValues) => {
    loginMutation.mutate(values)
  }

  const handleGoogleLogin = () => {
    if (!providers?.google) return
    window.location.href = authApi.getGoogleLoginUrl()
  }

  const serverError =
    loginMutation.error instanceof ApiError
      ? loginMutation.error.message
      : loginMutation.error
        ? "Unable to sign in right now. Please try again."
        : initialOauthError

  const isUnverifiedError =
    loginMutation.error instanceof ApiError &&
    loginMutation.error.status === 403

  const googleEnabled = Boolean(providers?.google)
  const googleNotConfiguredNotice =
    !isLoadingProviders && providers && !providers.google
      ? providers.google_message ||
        "Google Login is not configured. Please set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in your backend environment configuration to enable this feature."
      : null

  return (
    <AuthLayout
      mode="login"
      title="Welcome to Trip Fellow"
      description="Sign in to return to your trips, people, and plans."
    >
      {resetSuccess && (
        <div
          className="info-banner"
          role="status"
          style={{
            marginBottom: "14px",
            textAlign: "left",
            display: "flex",
            gap: "8px",
            alignItems: "center",
          }}
        >
          <CheckCircle2 size={16} />
          <span>
            Password updated successfully. Sign in with your new password.
          </span>
        </div>
      )}

      {deletedSuccess && (
        <div
          className="info-banner"
          role="status"
          style={{
            marginBottom: "14px",
            textAlign: "left",
            display: "flex",
            gap: "8px",
            alignItems: "center",
          }}
        >
          <CheckCircle2 size={16} />
          <span>Your account has been permanently deleted.</span>
        </div>
      )}

      <button
        className="google-button"
        type="button"
        disabled={!googleEnabled || isLoadingProviders}
        onClick={handleGoogleLogin}
        title={
          googleEnabled
            ? "Sign in with Google"
            : "Google Login is not configured"
        }
      >
        <span className="google-g">G</span>
        {isLoadingProviders
          ? "Checking Google sign-in..."
          : googleEnabled
            ? "Continue with Google"
            : "Continue with Google (Unavailable)"}
      </button>

      {googleNotConfiguredNotice && (
        <div
          className="info-banner"
          role="status"
          style={{
            marginTop: "12px",
            textAlign: "left",
            display: "flex",
            gap: "8px",
            alignItems: "flex-start",
          }}
        >
          <Info size={15} style={{ marginTop: "2px" }} />
          <span>{googleNotConfiguredNotice}</span>
        </div>
      )}

      <div className="auth-divider">
        <span>or continue with email</span>
      </div>

      <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        <label>
          Email address
          <span className="auth-input">
            <Mail size={16} />
            <input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              {...register("email")}
            />
          </span>
          {errors.email && (
            <span className="field-error" style={{ display: "block" }}>
              {errors.email.message}
            </span>
          )}
        </label>

        <label>
          <span className="label-row">
            <span>Password</span>
            <Link
              to="/forgot-password"
              style={{
                color: "var(--cobalt)",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Forgot password?
            </Link>
          </span>
          <span className="auth-input">
            <Lock size={16} />
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              {...register("password")}
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </span>
          {errors.password && (
            <span className="field-error" style={{ display: "block" }}>
              {errors.password.message}
            </span>
          )}
        </label>

        {serverError && (
          <div className="auth-error" role="alert">
            {serverError}
            {isUnverifiedError && currentEmail && (
              <div style={{ marginTop: "6px" }}>
                <Link
                  to={`/register?verify=${encodeURIComponent(currentEmail)}`}
                  style={{ color: "var(--cobalt)", fontWeight: 600 }}
                >
                  Enter 6-digit verification code
                </Link>
              </div>
            )}
          </div>
        )}

        <button
          className="auth-primary"
          type="submit"
          disabled={loginMutation.isPending}
        >
          {loginMutation.isPending ? (
            "Signing in..."
          ) : (
            <>
              Sign in to workspace <ArrowRight size={15} />
            </>
          )}
        </button>
      </form>

      <p className="auth-switch">
        New to Trip Fellow? <Link to="/register">Create an account</Link>
      </p>
    </AuthLayout>
  )
}
