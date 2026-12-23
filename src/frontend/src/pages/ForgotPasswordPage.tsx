import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation } from "@tanstack/react-query"
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
} from "lucide-react"
import { useForm } from "react-hook-form"
import { Link, useNavigate } from "react-router-dom"
import { z } from "zod"

import { AuthLayout } from "@/components/AuthLayout"
import { ApiError, authApi } from "@/lib/api"

const requestSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
})

const resetSchema = z
  .object({
    code: z
      .string()
      .regex(/^\d{6}$/, "Please enter the 6-digit recovery code."),
    new_password: z
      .string()
      .min(8, "Use at least 8 characters for your new password.")
      .max(128, "Password must be at most 128 characters."),
    confirm_password: z.string().min(1, "Please confirm your new password."),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: "New passwords do not match.",
    path: ["confirm_password"],
  })

type RequestFormValues = z.infer<typeof requestSchema>
type ResetFormValues = z.infer<typeof resetSchema>

export function ForgotPasswordPage() {
  const navigate = useNavigate()
  const [step, setStep] = useState<"request" | "reset">("request")
  const [recoveryEmail, setRecoveryEmail] = useState("")
  const [infoMessage, setInfoMessage] = useState("")
  const [devOtp, setDevOtp] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  const requestForm = useForm<RequestFormValues>({
    resolver: zodResolver(requestSchema),
    defaultValues: { email: "" },
  })

  const resetForm = useForm<ResetFormValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { code: "", new_password: "", confirm_password: "" },
  })

  const forgotMutation = useMutation({
    mutationFn: authApi.forgotPassword,
    onSuccess: (res, variables) => {
      setRecoveryEmail(variables.email.trim().toLowerCase())
      setInfoMessage(res.message)
      setDevOtp(res.dev_otp)
      setStep("reset")
    },
  })

  const resendMutation = useMutation({
    mutationFn: authApi.resendOtp,
    onSuccess: (res) => {
      setInfoMessage(res.message)
      setDevOtp(res.dev_otp)
    },
  })

  const resetMutation = useMutation({
    mutationFn: authApi.resetPassword,
    onSuccess: () => {
      navigate("/login?reset=1", { replace: true })
    },
  })

  const requestError =
    forgotMutation.error instanceof ApiError
      ? forgotMutation.error.message
      : forgotMutation.error
        ? "Unable to process recovery request. Please try again."
        : ""

  const resetError =
    resetMutation.error instanceof ApiError
      ? resetMutation.error.message
      : resetMutation.error
        ? "Unable to reset password right now. Please try again."
        : resendMutation.error instanceof ApiError
          ? resendMutation.error.message
          : ""

  if (step === "reset") {
    return (
      <AuthLayout
        mode="login"
        title="Reset your password"
        description={`Enter the 6-digit recovery code sent to ${recoveryEmail} and choose a new password.`}
      >
        {infoMessage && (
          <div
            className="info-banner"
            role="status"
            style={{ marginBottom: "12px", textAlign: "left" }}
          >
            {infoMessage}
          </div>
        )}

        {devOtp && (
          <div
            className="info-banner"
            role="status"
            data-testid="dev-recovery-otp-banner"
            style={{
              marginBottom: "14px",
              textAlign: "left",
              borderColor: "var(--cobalt)",
            }}
          >
            <strong>Local Dev Recovery OTP:</strong>{" "}
            <code
              data-testid="dev-recovery-otp-code"
              style={{ fontWeight: 700, fontSize: "15px" }}
            >
              {devOtp}
            </code>{" "}
            <small>(shown because SMTP is not configured)</small>
          </div>
        )}

        <form
          className="auth-form"
          onSubmit={resetForm.handleSubmit((values) =>
            resetMutation.mutate({
              email: recoveryEmail,
              code: values.code,
              new_password: values.new_password,
            }),
          )}
          noValidate
        >
          <label>
            6-digit recovery code
            <span className="auth-input">
              <KeyRound size={16} />
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                {...resetForm.register("code")}
              />
            </span>
            {resetForm.formState.errors.code && (
              <span className="field-error" style={{ display: "block" }}>
                {resetForm.formState.errors.code.message}
              </span>
            )}
          </label>

          <label>
            New password
            <span className="auth-input">
              <Lock size={16} />
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                {...resetForm.register("new_password")}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
            {resetForm.formState.errors.new_password && (
              <span className="field-error" style={{ display: "block" }}>
                {resetForm.formState.errors.new_password.message}
              </span>
            )}
          </label>

          <label>
            Confirm new password
            <span className="auth-input">
              <Lock size={16} />
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                {...resetForm.register("confirm_password")}
              />
            </span>
            {resetForm.formState.errors.confirm_password && (
              <span className="field-error" style={{ display: "block" }}>
                {resetForm.formState.errors.confirm_password.message}
              </span>
            )}
          </label>

          {resetError && (
            <div className="auth-error" role="alert">
              {resetError}
            </div>
          )}

          <button
            className="auth-primary"
            type="submit"
            disabled={resetMutation.isPending}
          >
            {resetMutation.isPending ? (
              "Updating password..."
            ) : (
              <>
                Reset password <ArrowRight size={15} />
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
              disabled={resendMutation.isPending}
              onClick={() =>
                resendMutation.mutate({
                  email: recoveryEmail,
                  purpose: "reset_password",
                })
              }
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
            >
              <RefreshCw size={14} />
              {resendMutation.isPending ? "Sending..." : "Resend code"}
            </button>

            <button
              type="button"
              className="text-button"
              onClick={() => setStep("request")}
              style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
            >
              <ArrowLeft size={14} /> Change email
            </button>
          </div>
        </form>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      mode="login"
      title="Recover your account"
      description="Enter your registered email address and we'll send a 6-digit recovery code."
    >
      <form
        className="auth-form"
        onSubmit={requestForm.handleSubmit((values) =>
          forgotMutation.mutate(values),
        )}
        noValidate
      >
        <label>
          Registered email address
          <span className="auth-input">
            <Mail size={16} />
            <input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              {...requestForm.register("email")}
            />
          </span>
          {requestForm.formState.errors.email && (
            <span className="field-error" style={{ display: "block" }}>
              {requestForm.formState.errors.email.message}
            </span>
          )}
        </label>

        {requestError && (
          <div className="auth-error" role="alert">
            {requestError}
          </div>
        )}

        <button
          className="auth-primary"
          type="submit"
          disabled={forgotMutation.isPending}
        >
          {forgotMutation.isPending ? (
            "Sending recovery code..."
          ) : (
            <>
              Send recovery code <ArrowRight size={15} />
            </>
          )}
        </button>
      </form>

      <p className="auth-switch">
        Remembered your password? <Link to="/login">Back to sign in</Link>
      </p>
    </AuthLayout>
  )
}
