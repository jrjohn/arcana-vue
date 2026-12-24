/**
 * HomeViewModel — dashboard screen, MVVM Input/Output/Effect like the user view-models.
 */

import type { Ref } from 'vue'
import { createState, createEffectEmitter } from './base.view-model'
import { useUserService } from '@/core/di/decorators'

// ============================================================================
// TYPES
// ============================================================================

export type HomeEffect = { type: 'custom'; payload: { event: 'loadFailed'; error: unknown } }

export interface HomeStats {
  totalUsers: number
  activeProjects: number
  pendingTasks: number
  messages: number
}

export interface RecentUser {
  id: number
  name: string
  email: string
  avatar: string
}

export type HomeModels = Record<string, never>

export interface HomeOutputs {
  stats: Ref<HomeStats>
  recentUsers: Ref<RecentUser[]>
}

export interface HomeInputs {
  loadDashboard: () => Promise<void>
}

const RECENT_USER_COUNT = 5

// ============================================================================
// VIEWMODEL FACTORY
// ============================================================================

export function useHomeViewModel() {
  // Resolved through the DI container, so a rebound service is the one this screen uses
  const userService = useUserService()

  const stats = createState<HomeStats>({
    totalUsers: 0,
    activeProjects: 12,
    pendingTasks: 28,
    messages: 156
  })
  const recentUsers = createState<RecentUser[]>([])
  const effects = createEffectEmitter<HomeEffect>()

  async function loadDashboard(): Promise<void> {
    try {
      const result = await userService.getUsers(1)
      stats.value.totalUsers = result.total
      recentUsers.value = result.users.slice(0, RECENT_USER_COUNT).map(user => ({
        id: user.id,
        name: `${user.firstName} ${user.lastName}`,
        email: user.email,
        avatar: user.avatar
      }))
    } catch (error) {
      effects.emit({ type: 'custom', payload: { event: 'loadFailed', error } })
    }
  }

  return {
    models: {} satisfies HomeModels,
    outputs: { stats, recentUsers } satisfies HomeOutputs,
    inputs: { loadDashboard } satisfies HomeInputs,
    effects
  }
}

export type HomeViewModel = ReturnType<typeof useHomeViewModel>
