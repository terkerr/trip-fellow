import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"

import { WorkspaceScreen } from "@/WorkspaceScreen"
import { authApi } from "@/lib/api"
import { useAuthStore } from "@/stores/authStore"

export function DashboardPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, clearUser } = useAuthStore()

  const logoutMutation = useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      clearUser()
      queryClient.removeQueries({ queryKey: ["auth", "me"] })
      navigate("/login", { replace: true })
    },
  })

  return (
    <WorkspaceScreen
      user={user}
      onSignOut={() => logoutMutation.mutate()}
    />
  )
}
