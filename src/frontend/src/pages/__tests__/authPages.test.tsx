import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

import App from "@/App"
import { ProtectedRoute } from "@/components/ProtectedRoute"
import { ApiError, authApi } from "@/lib/api"
import { ForgotPasswordPage } from "@/pages/ForgotPasswordPage"
import { LoginPage } from "@/pages/LoginPage"
import { RegisterPage } from "@/pages/RegisterPage"
import { useAuthStore } from "@/stores/authStore"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      getProviders: vi.fn(),
      getMe: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      verifyOtp: vi.fn(),
      resendOtp: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn(),
      getGoogleLoginUrl: vi.fn(() => "/api/v1/auth/google/login"),
    },
  }
})

function renderWithRouter(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<div>Dashboard Ready</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const mockUser = {
  user_id: "u1",
  email: "huy@tripfellow.vn",
  full_name: "Lê Trần Quang Huy",
  avatar_url: null,
  bio: null,
  travel_preferences: null,
  notification_preferences: null,
  auth_provider: "local",
  is_verified: true,
  created_at: "2026-12-01T00:00:00Z",
}

beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.setState({ user: null, isInitialized: true })
  vi.mocked(authApi.getProviders).mockResolvedValue({
    email: true,
    google: false,
    google_message: "Google Login is not configured.",
  })
})

describe("Auth Pages & ProtectedRoute", () => {
  it("[normal] renders LoginPage with Forgot password link and signs in to dashboard", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.login).mockResolvedValueOnce(mockUser)

    renderWithRouter("/login?reset=1")
    expect(screen.getByText(/Password updated successfully/i)).toBeInTheDocument()
    const forgotLink = screen.getByRole("link", { name: /Forgot password\?/i })
    expect(forgotLink).toHaveAttribute("href", "/forgot-password")

    await user.type(screen.getByPlaceholderText("you@example.com"), "huy@tripfellow.vn")
    await user.type(screen.getByPlaceholderText("Enter your password"), "Password123!")
    await user.click(screen.getByRole("button", { name: /Sign in to workspace/i }))

    await waitFor(() => {
      expect(screen.getByText("Dashboard Ready")).toBeInTheDocument()
    })
  })

  it("[normal] registers account, shows 6-digit OTP step with dev OTP, and activates dashboard", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.register).mockResolvedValueOnce({
      user: { ...mockUser, is_verified: false },
      requires_verification: true,
      message: "Account created. Enter code.",
      otp_expires_in_seconds: 600,
      dev_otp: "482910",
    })
    vi.mocked(authApi.verifyOtp).mockResolvedValueOnce(mockUser)

    renderWithRouter("/register")
    await user.type(screen.getByPlaceholderText("How should we call you?"), "Lê Trần Quang Huy")
    await user.type(screen.getByPlaceholderText("you@example.com"), "huy@tripfellow.vn")
    await user.type(screen.getByPlaceholderText("At least 8 characters"), "Password123!")
    await user.click(screen.getByRole("button", { name: /Create my account/i }))

    await waitFor(() => {
      expect(screen.getByTestId("dev-otp-code")).toHaveTextContent("482910")
    })

    await user.type(screen.getByPlaceholderText("000000"), "482910")
    await user.click(screen.getByRole("button", { name: /Verify & activate account/i }))

    await waitFor(() => {
      expect(screen.getByText("Dashboard Ready")).toBeInTheDocument()
    })
  })

  it("[normal] completes 2-step ForgotPasswordPage flow and redirects to /login?reset=1", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.forgotPassword).mockResolvedValueOnce({
      message: "If an account exists, a code has been sent.",
      otp_expires_in_seconds: 600,
      dev_otp: "777888",
    })
    vi.mocked(authApi.resetPassword).mockResolvedValueOnce({
      message: "Password reset successfully.",
    })

    renderWithRouter("/forgot-password")
    await user.type(screen.getByPlaceholderText("you@example.com"), "huy@tripfellow.vn")
    await user.click(screen.getByRole("button", { name: /Send recovery code/i }))

    await waitFor(() => {
      expect(screen.getByTestId("dev-recovery-otp-code")).toHaveTextContent("777888")
    })

    await user.type(screen.getByPlaceholderText("000000"), "777888")
    await user.type(screen.getByPlaceholderText("At least 8 characters"), "NewSecure99!")
    await user.type(screen.getByPlaceholderText("Re-enter your new password"), "NewSecure99!")
    await user.click(screen.getByRole("button", { name: /Reset password/i }))

    await waitFor(() => {
      expect(screen.getByText(/Password updated successfully/i)).toBeInTheDocument()
    })
  })

  it("[bva] validates 7-char password boundary on RegisterPage and 6-digit OTP format", async () => {
    const user = userEvent.setup()
    renderWithRouter("/register")

    await user.type(screen.getByPlaceholderText("How should we call you?"), "   ")
    await user.type(screen.getByPlaceholderText("you@example.com"), "bad-email")
    await user.type(screen.getByPlaceholderText("At least 8 characters"), "1234567")
    await user.click(screen.getByRole("button", { name: /Create my account/i }))

    expect(await screen.findByText(/Please enter your full name/i)).toBeInTheDocument()
    expect(screen.getByText(/Please enter a valid email address/i)).toBeInTheDocument()
    expect(screen.getByText(/Use at least 8 characters/i)).toBeInTheDocument()
    expect(authApi.register).not.toHaveBeenCalled()

    // OTP length < 6 blocked client-side
    renderWithRouter("/register?verify=huy@tripfellow.vn")
    await user.type(screen.getByPlaceholderText("000000"), "123")
    await user.click(screen.getByRole("button", { name: /Verify & activate account/i }))
    expect(screen.getByText(/6-digit numeric verification code/i)).toBeInTheDocument()
  })

  it("[error] handles invalid login credentials, clears password, and redirects unauthenticated ProtectedRoute", async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.login).mockRejectedValueOnce(
      new ApiError("Invalid email or password.", 401),
    )

    renderWithRouter("/dashboard")
    // Redirects unauthenticated user to /login
    expect(await screen.findByText(/Welcome to Trip Fellow/i)).toBeInTheDocument()

    await user.type(screen.getByPlaceholderText("you@example.com"), "huy@tripfellow.vn")
    const pwInput = screen.getByPlaceholderText("Enter your password") as HTMLInputElement
    await user.type(pwInput, "WrongPass!")
    await user.click(screen.getByRole("button", { name: /Sign in to workspace/i }))

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password.")
    expect(pwInput.value).toBe("")
  })

  it("[normal] mounts App root and hydrates authenticated session or falls back to login", async () => {
    vi.mocked(authApi.getMe).mockRejectedValueOnce(new ApiError("Not authenticated.", 401))
    window.history.pushState({}, "", "/login")
    const { unmount } = render(<App />)
    expect(await screen.findByText(/Welcome to Trip Fellow/i)).toBeInTheDocument()
    unmount()

    vi.mocked(authApi.getMe).mockResolvedValueOnce(mockUser)
    window.history.pushState({}, "", "/login")
    render(<App />)
    await waitFor(() => {
      expect(useAuthStore.getState().user?.email).toBe("huy@tripfellow.vn")
    })
  })
})
