import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  User,
} from "lucide-react"
import { useForm } from "react-hook-form"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { z } from "zod"

import { AuthLayout } from "@/components/AuthLayout"
import { ApiError, authApi } from "@/lib/api"
import { useAuthStore } from "@/stores/authStore"

const registerSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(1, "Please enter your full name.")
    .max(255, "Full name is too long."),
  email: z.string().email("Please enter a valid email address."),
  password: z
    .string()
    .min(8, "Use at least 8 characters for a more secure password.")
    .max(128, "Password must be at most 128 characters."),
})

type RegisterFormValues = z.infer<typeof registerSchema>

export function RegisterPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const setUser = useAuthStore((state) => state.setUser)
  const [showPassword, setShowPassword] = useState(false)

  const initialVerifyEmail = searchParams.get("verify") || ""
  const [pendingEmail, setPendingEmail] = useState(initialVerifyEmail)
  const [devOtp, setDevOtp] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState("")
  const [otpClientError, setOtpClientError] = useState("")
  const [resendNotice, setResendNotice] = useState("")

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { full_name: "", email: "", password: "" },
  })

  const passwordValue = watch("password") || ""

  const registerMutation = useMutation({
    mutationFn: authApi.register,
    onSuccess: (res) => {
      setPendingEmail(res.user.email)
      setDevOtp(res.dev_otp)
      setOtpCode("")
      setOtpClientError("")
      setResendNotice(res.message)
    },
  })

  const verifyOtpMutation = useMutation({
    mutationFn: authApi.verifyOtp,
    onSuccess: (user) => {
      setUser(user)
      queryClient.setQueryData(["auth", "me"], user)
      navigate("/dashboard", { replace: true })
    },
  })

  const resendOtpMutation = useMutation({
    mutationFn: authApi.resendOtp,
    onSuccess: (res) => {
      setDevOtp(res.dev_otp)
      setResendNotice(res.message)
      setOtpClientError("")
    },
  })

  const onSubmit = (values: RegisterFormValues) => {
    registerMutation.mutate(values)
  }

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const cleaned = otpCode.trim()
    if (!/^\d{6}$/.test(cleaned)) {
      setOtpClientError("Please enter the 6-digit numeric verification code.")
      return
    }
    setOtpClientError("")
    verifyOtpMutation.mutate({ email: pendingEmail, code: cleaned })
  }

  const serverError =
    registerMutation.error instanceof ApiError
      ? registerMutation.error.message
      : registerMutation.error
        ? "Unable to create account right now. Please try again."
        : ""

  const otpServerError =
    verifyOtpMutation.error instanceof ApiError
      ? verifyOtpMutation.error.message
      : verifyOtpMutation.error
        ? "Unable to verify code right now. Please try again."
        : resendOtpMutation.error instanceof ApiError
          ? resendOtpMutation.error.message
          : ""

  const isDuplicateEmail =
    registerMutation.error instanceof ApiError &&
    registerMutation.error.status === 409

  if (pendingEmail) {
    return (
      <AuthLayout
        mode="register"
        title="Verify your email"
        description={`Enter the 6-digit verification code sent to ${pendingEmail}.`}
      >
        {resendNotice && (
          <div
            className="info-banner"
            role="status"
            style={{ marginBottom: "12px", textAlign: "left" }}
          >
            {resendNotice}
          </div>
        )}

        {devOtp && (
          <div
            className="info-banner"
            role="status"
            data-testid="dev-otp-banner"
            style={{
              marginBottom: "14px",
              textAlign: "left",
              borderColor: "var(--cobalt)",
            }}
          >
            <strong>Local Dev OTP:</strong>{" "}
            <code data-testid="dev-otp-code" style={{ fontWeight: 700, fontSize: "15px" }}>
              {devOtp}
            </code>{" "}
            <small>(shown because SMTP is not configured)</small>
          </div>
        )}

        <form className="auth-form" onSubmit={handleVerifySubmit} noValidate>
          <label>
            6-digit verification code
            <span className="auth-input">
              <KeyRound size={16} />
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={otpCode}
                onChange={(e) =>
                  setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
              />
            </span>
            {otpClientError && (
              <span className="field-error" style={{ display: "block" }}>
                {otpClientError}
              </span>
            )}
          </label>

          {otpServerError && (
            <div className="auth-error" role="alert">
              {otpServerError}
            </div>
          )}

          <button
            className="auth-primary"
            type="submit"
            disabled={verifyOtpMutation.isPending}
          >
            {verifyOtpMutation.isPending ? (
              "Verifying code..."
            ) : (
              <>
                Verify &amp; activate account <ArrowRight size={15} />
              </>
            )}
          </button>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: "6px",
              gap: "8px",
            }}
          >
            <button
              type="button"
              className="text-button"
              disabled={resendOtpMutation.isPending}
              onClick={() =>
                resendOtpMutation.mutate({
                  email: pendingEmail,
                  purpose: "verify_email",
                })
              }
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <RefreshCw size={14} />
              {resendOtpMutation.isPending ? "Sending..." : "Resend code"}
            </button>

            <button
              type="button"
              className="text-button"
              onClick={() => {
                setPendingEmail("")
                setDevOtp(null)
                setOtpCode("")
                setOtpClientError("")
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <ArrowLeft size={14} /> Use another email
            </button>
          </div>
        </form>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      mode="register"
      title="Your adventure starts here"
      description="Create a space for every plan, place, and person."
    >
      <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        <label>
          Full name
          <span className="auth-input">
            <User size={16} />
            <input
              type="text"
              autoComplete="name"
              placeholder="How should we call you?"
              {...register("full_name")}
            />
          </span>
          {errors.full_name && (
            <span className="field-error" style={{ display: "block" }}>
              {errors.full_name.message}
            </span>
          )}
        </label>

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
          Password
          <span className="auth-input">
            <Lock size={16} />
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="At least 8 characters"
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

        <div className="password-hint">
          <span className={passwordValue.length >= 8 ? "met" : ""} />
          <span className={passwordValue.length >= 10 ? "met" : ""} />
          <span className={passwordValue.length >= 12 ? "met" : ""} />
          <small>Use 8+ characters</small>
        </div>

        {serverError && (
          <div className="auth-error" role="alert">
            {serverError}
            {isDuplicateEmail && (
              <div style={{ marginTop: "6px" }}>
                <Link
                  to="/login"
                  style={{ color: "var(--cobalt)", fontWeight: 600 }}
                >
                  Sign in instead
                </Link>
              </div>
            )}
          </div>
        )}

        <button
          className="auth-primary"
          type="submit"
          disabled={registerMutation.isPending}
        >
          {registerMutation.isPending ? (
            "Creating account..."
          ) : (
            <>
              Create my account <ArrowRight size={15} />
            </>
          )}
        </button>

        <p className="terms-copy">
          By creating an account, you agree to our Terms of Service and Privacy
          Policy.
        </p>

        <p className="auth-switch">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </AuthLayout>
  )
}
