import { useEffect } from "react"
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query"
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom"

import { ProtectedRoute } from "@/components/ProtectedRoute"
import { authApi } from "@/lib/api"
import { DashboardPage } from "@/pages/DashboardPage"
import { ForgotPasswordPage } from "@/pages/ForgotPasswordPage"
import { JoinTripPage } from "@/pages/JoinTripPage"
import { LoginPage } from "@/pages/LoginPage"
import { RegisterPage } from "@/pages/RegisterPage"
import { useAuthStore } from "@/stores/authStore"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
})

function AppRoutes() {
  const { user, isInitialized, setUser, clearUser } = useAuthStore()

  const { data, isError, isSuccess } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: authApi.getMe,
  })

  useEffect(() => {
    if (isSuccess && data) {
      setUser(data)
    } else if (isError) {
      clearUser()
    }
  }, [isSuccess, isError, data, setUser, clearUser])

  return (
    <Routes>
      <Route
        path="/login"
        element={
          isInitialized && user ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <LoginPage />
          )
        }
      />
      <Route
        path="/register"
        element={
          isInitialized && user ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <RegisterPage />
          )
        }
      />
      <Route
        path="/forgot-password"
        element={
          isInitialized && user ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <ForgotPasswordPage />
          )
        }
      />
      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/join/:inviteToken" element={<JoinTripPage />} />
        <Route path="/trip" element={<DashboardPage />} />
        <Route path="/trip/:tripCode" element={<DashboardPage />} />
        <Route path="/trip/:tripCode/expenses" element={<DashboardPage />} />
        <Route path="/trip/:tripCode/buddies" element={<DashboardPage />} />
        <Route path="/trip/:tripCode/notifications" element={<DashboardPage />} />
        <Route path="/ai-planner" element={<DashboardPage />} />
        <Route path="/profile" element={<DashboardPage />} />
        <Route path="/trips" element={<Navigate to="/trip" replace />} />
      </Route>
      <Route
        path="*"
        element={
          <Navigate to={user ? "/dashboard" : "/login"} replace />
        }
      />
    </Routes>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  )
}
