import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createMockInjector, removeMockInjector, TOKENS } from '@/core/di'
import { useHomeViewModel, type HomeEffect } from '@/presentation/view-models'

describe('useHomeViewModel', () => {
  const getUsers = vi.fn()
  const users = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1, email: `u${i + 1}@example.com`, firstName: 'User', lastName: `${i + 1}`, avatar: ''
  }))

  beforeEach(() => createMockInjector(TOKENS.UserService, { getUsers }))
  afterEach(() => removeMockInjector(TOKENS.UserService))

  it('starts with no users', () => {
    const { outputs } = useHomeViewModel()
    expect(outputs.stats.value.totalUsers).toBe(0)
    expect(outputs.recentUsers.value).toEqual([])
  })

  it('loads the total and the first five users', async () => {
    getUsers.mockResolvedValue({ users, page: 1, perPage: 6, total: 12, totalPages: 2 })
    const { inputs, outputs } = useHomeViewModel()
    await inputs.loadDashboard()
    expect(outputs.stats.value.totalUsers).toBe(12)
    expect(outputs.recentUsers.value.map((u) => u.name)).toEqual(['User 1', 'User 2', 'User 3', 'User 4', 'User 5'])
  })

  it('emits loadFailed and keeps the old values when loading fails', async () => {
    const error = new Error('Network error')
    getUsers.mockRejectedValue(error)
    const vm = useHomeViewModel()
    const seen: HomeEffect[] = []
    vm.effects.subscribe((e) => seen.push(e))
    await vm.inputs.loadDashboard()
    expect(seen).toEqual([{ type: 'custom', payload: { event: 'loadFailed', error } }])
    expect(vm.outputs.recentUsers.value).toEqual([])
  })
})
