import { create } from "zustand"
import type { AuthUser } from "@/lib/api"

interface AuthState {
  user: AuthUser | null
  isInitialized: boolean
  loginRedirect: string
  setUser: (user: AuthUser | null) => void
  clearUser: (redirectTo?: string) => void
  setInitialized: (initialized: boolean) => void
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isInitialized: false,
  loginRedirect: "/login",
  setUser: (user) => set({ user, isInitialized: true, loginRedirect: "/login" }),
  clearUser: (redirectTo = "/login") =>
    set({ user: null, isInitialized: true, loginRedirect: redirectTo }),
  setInitialized: (isInitialized) => set({ isInitialized }),
}))
