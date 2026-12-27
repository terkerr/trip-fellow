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
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  })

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

  const googleEnabled = Boolean(providers?.google)
  const rawGoogleMessage = providers?.google_message?.trim() || ""
  const googleNotConfiguredNotice =
    !isLoadingProviders && providers && !providers.google
      ? rawGoogleMessage &&
        !/GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET|GOOGLE_REDIRECT_URI/i.test(
          rawGoogleMessage,
        )
        ? rawGoogleMessage
        : "Google Login is not configured yet. Please sign in with your email and password."
      : null

  return (
    <AuthLayout
      mode="login"
      title="Welcome to Trip Fellow"
      description="Sign in to return to your trips, people, and plans."
    >
      {deletedSuccess && (
        <div
          className="auth-banner auth-banner-success"
          role="status"
        >
          <CheckCircle2 size={16} aria-hidden="true" />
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
        <span className="google-g" aria-hidden="true">G</span>
        {isLoadingProviders
          ? "Checking Google sign-in..."
          : googleEnabled
            ? "Continue with Google"
            : "Continue with Google (Unavailable)"}
      </button>

      {googleNotConfiguredNotice && (
        <div
          className="auth-banner auth-banner-info"
          role="status"
        >
          <Info size={15} aria-hidden="true" />
          <span>{googleNotConfiguredNotice}</span>
        </div>
      )}

      <div className="auth-divider">
        <span>or continue with email</span>
      </div>

      <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        <label>
          Email address
          <span className={`auth-input ${errors.email ? "has-error" : ""}`}>
            <Mail size={16} aria-hidden="true" />
            <input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              aria-invalid={Boolean(errors.email)}
              {...register("email")}
            />
          </span>
          {errors.email && (
            <span className="field-error" role="alert">
              {errors.email.message}
            </span>
          )}
        </label>

        <label>
          Password
          <span className={`auth-input ${errors.password ? "has-error" : ""}`}>
            <Lock size={16} aria-hidden="true" />
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              aria-invalid={Boolean(errors.password)}
              {...register("password")}
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? (
                <EyeOff size={16} aria-hidden="true" />
              ) : (
                <Eye size={16} aria-hidden="true" />
              )}
            </button>
          </span>
          {errors.password && (
            <span className="field-error" role="alert">
              {errors.password.message}
            </span>
          )}
        </label>

        {serverError && (
          <div className="auth-error" role="alert">
            {serverError}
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
              Sign in to workspace <ArrowRight size={15} aria-hidden="true" />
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
