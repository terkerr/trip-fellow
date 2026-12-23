import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"

import { WorkspaceScreen } from "@/WorkspaceScreen"
import { authApi } from "@/lib/api"
import { useAuthStore } from "@/stores/authStore"
import { useOfflineStore } from "@/stores/offlineStore"

export function DashboardPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, setUser, clearUser } = useAuthStore()
  const clearOfflineCache = useOfflineStore((state) => state.clearAll)

  const logoutMutation = useMutation({
    mutationFn: (scope: "current" | "all" = "current") =>
      authApi.logout({ scope }),
    onSettled: () => {
      clearOfflineCache()
      clearUser()
      queryClient.clear()
      navigate("/login", { replace: true })
    },
  })

  return (
    <WorkspaceScreen
      user={user}
      onUserUpdated={(updated) => {
        setUser(updated)
        queryClient.setQueryData(["auth", "me"], updated)
      }}
      onSignOut={(scope = "current") => logoutMutation.mutate(scope)}
      onAccountDeleted={() => {
        clearOfflineCache()
        clearUser("/login?deleted=1")
        queryClient.clear()
        navigate("/login?deleted=1", { replace: true })
      }}
    />
  )
}
