import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Eye, EyeOff, Lock, Mail, User } from "lucide-react"
import { useForm } from "react-hook-form"
import { Link, useNavigate } from "react-router-dom"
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
  const queryClient = useQueryClient()
  const setUser = useAuthStore((state) => state.setUser)
  const [showPassword, setShowPassword] = useState(false)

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
    onSuccess: (user) => {
      setUser(user)
      queryClient.setQueryData(["auth", "me"], user)
      navigate("/dashboard", { replace: true })
    },
  })

  const onSubmit = (values: RegisterFormValues) => {
    registerMutation.mutate(values)
  }

  const serverError =
    registerMutation.error instanceof ApiError
      ? registerMutation.error.message
      : registerMutation.error
        ? "Unable to create account right now. Please try again."
        : ""

  const isDuplicateEmail =
    registerMutation.error instanceof ApiError &&
    registerMutation.error.status === 409

  const passwordStrengthLabel =
    passwordValue.length >= 12
      ? "Strong length"
      : passwordValue.length >= 8
        ? "Good length"
        : "Use 8+ characters"

  return (
    <AuthLayout
      mode="register"
      title="Your adventure starts here"
      description="Create a space for every plan, place, and person."
    >
      <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        <label>
          Full name
          <span className={`auth-input ${errors.full_name ? "has-error" : ""}`}>
            <User size={16} aria-hidden="true" />
            <input
              type="text"
              autoComplete="name"
              placeholder="How should we call you?"
              aria-invalid={Boolean(errors.full_name)}
              {...register("full_name")}
            />
          </span>
          {errors.full_name && (
            <span className="field-error" role="alert">
              {errors.full_name.message}
            </span>
          )}
        </label>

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
              autoComplete="new-password"
              placeholder="At least 8 characters"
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

        <div className="password-hint" aria-live="polite">
          <span className={passwordValue.length >= 8 ? "met" : ""} />
          <span className={passwordValue.length >= 10 ? "met" : ""} />
          <span className={passwordValue.length >= 12 ? "met" : ""} />
          <small>{passwordStrengthLabel}</small>
        </div>

        {serverError && (
          <div className="auth-error" role="alert">
            {serverError}
            {isDuplicateEmail && (
              <div className="auth-error-action">
                <Link to="/login">Sign in instead</Link>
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
              Create my account <ArrowRight size={15} aria-hidden="true" />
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
