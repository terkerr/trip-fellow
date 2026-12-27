import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"

import { WorkspaceScreen } from "@/WorkspaceScreen"
import { authApi } from "@/lib/api"
import { useAuthStore } from "@/stores/authStore"

export function DashboardPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, setUser, clearUser } = useAuthStore()

  const logoutMutation = useMutation({
    mutationFn: (scope: "current" | "all" = "current") =>
      authApi.logout({ scope }),
    onSettled: () => {
      clearUser()
      queryClient.clear()
      navigate("/login", { replace: true })
    },
  })

  return (
    <WorkspaceScreen
      user={user}
      isSigningOut={logoutMutation.isPending}
      onUserUpdated={(updated) => {
        setUser(updated)
        queryClient.setQueryData(["auth", "me"], updated)
      }}
      onSignOut={(scope = "current") => logoutMutation.mutate(scope)}
      onAccountDeleted={() => {
        clearUser("/login?deleted=1")
        queryClient.clear()
        navigate("/login?deleted=1", { replace: true })
      }}
    />
  )
}
