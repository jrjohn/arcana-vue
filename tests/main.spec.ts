import { describe, it, expect, vi } from 'vitest'
import { container, TOKENS } from '@/core/di'
import router from '@/router'
import type { ISyncQueueDrainer } from '@/repository/sync-queue-drainer'

describe('main.ts bootstrap', () => {
  it('starts the offline sync drainer at app start', async () => {
    document.body.innerHTML = '<div id="app"></div>'
    const drainer = container.get<ISyncQueueDrainer>(TOKENS.SyncQueueDrainer)
    const start = vi.spyOn(drainer, 'start').mockImplementation(() => {})
    await import('@/main')
    // let the initial navigation (lazy route chunks) settle before the environment is torn down
    await router.isReady()
    expect(start).toHaveBeenCalledTimes(1)
    start.mockRestore()
  }, 30_000)
})
