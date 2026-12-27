import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { memoryCache } from '@/data/cache/memory-cache.service'
import { lruCache } from '@/data/cache/lru-cache.service'
import { userMapper } from '@/data/mappers/user.mapper'
import { indexedDbService } from '@/data/cache/indexed-db.service'
import { networkStatus } from '@/domain/services/network-status.service'
import { UserDaoImpl } from '@/dao/impl/user.dao.impl'
import { UserRepositoryImpl } from '@/repository/impl/user.repository.impl'
import { SyncQueueDrainerImpl } from '@/repository/impl/sync-queue-drainer.impl'
import { syncDrainerConfigFromEnv, type SyncDrainerConfig } from '@/repository/sync-queue-drainer'
import type { IApiService } from '@/core/di/types'

/** Fake HTTP: records every request; `fail` decides per request whether it errors */
function fakeApi() {
  const calls: string[] = []
  let fail: (method: string, url: string) => unknown = () => undefined
  const handle = async (method: string, url: string) => {
    calls.push(`${method} ${url}`)
    const err = fail(method, url)
    if (err) throw err
    return { id: '1', createdAt: 'x', updatedAt: 'x' }
  }
  const api: IApiService = {
    get: (u: string) => handle('GET', u),
    post: (u: string) => handle('POST', u),
    put: (u: string) => handle('PUT', u),
    patch: (u: string) => handle('PATCH', u),
    delete: (u: string) => handle('DELETE', u)
  } as unknown as IApiService
  return { api, calls, setFail: (f: typeof fail) => { fail = f } }
}

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } })
const networkError = () => new Error('Network Error')

function setOnline(online: boolean) {
  (navigator as { onLine: boolean }).onLine = online
  globalThis.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

const cfg: SyncDrainerConfig = { enabled: true, intervalMs: 0, backoffBaseMs: 1000, backoffMaxMs: 60_000 }
const flush = () => new Promise((r) => setTimeout(r, 20))

describe('SyncQueueDrainer (offline-first write replay)', () => {
  let http: ReturnType<typeof fakeApi>
  let repo: UserRepositoryImpl
  let drainer: SyncQueueDrainerImpl
  let clock: number

  beforeEach(async () => {
    await indexedDbService.clearAll()
    http = fakeApi()
    const dao = new UserDaoImpl(http.api)
    repo = new UserRepositoryImpl(dao, memoryCache, lruCache, indexedDbService, networkStatus, userMapper)
    clock = 1_000_000
    drainer = new SyncQueueDrainerImpl(dao, indexedDbService, networkStatus, cfg, () => clock)
    setOnline(false)
  })

  afterEach(() => {
    drainer.stop()
    setOnline(true)
  })

  it('offline writes are queued, not sent', async () => {
    await repo.createUser({ name: 'A', email: 'a@example.com', job: 'dev' })
    await repo.updateUser(2, { name: 'B', email: 'a@example.com', job: 'qa' })
    await repo.deleteUser(3)
    expect(http.calls).toEqual([])
    expect((await indexedDbService.getPendingSyncItems()).map((i) => i.type)).toEqual(['create', 'update', 'delete'])
  })

  it('does nothing while still offline (control)', async () => {
    await repo.createUser({ name: 'A', email: 'a@example.com', job: 'dev' })
    expect(await drainer.drain()).toEqual({ sent: 0, retried: 0, failed: 0 })
    expect(http.calls).toEqual([])
    expect(await indexedDbService.getPendingSyncItems()).toHaveLength(1)
  })

  it('going online sends the queue in order and empties it (via the online listener)', async () => {
    await repo.createUser({ name: 'A', email: 'a@example.com', job: 'dev' })
    await repo.updateUser(2, { name: 'B', email: 'a@example.com', job: 'qa' })
    await repo.deleteUser(3)
    drainer.start() // offline: start's own drain sends nothing
    await flush()
    expect(http.calls).toEqual([])

    setOnline(true) // only the `online` listener can trigger the drain now (intervalMs = 0)
    await vi.waitFor(async () => {
      expect(http.calls).toEqual(['POST /users', 'PUT /users/2', 'DELETE /users/3'])
      expect(await indexedDbService.getPendingSyncItems()).toEqual([])
    })
  })

  it('without start() going online sends nothing (control for the listener)', async () => {
    await repo.createUser({ name: 'A', email: 'a@example.com', job: 'dev' })
    setOnline(true)
    await flush()
    expect(http.calls).toEqual([])
  })

  it('start() drains immediately when already online (app start)', async () => {
    await repo.createUser({ name: 'A', email: 'a@example.com', job: 'dev' })
    ;(navigator as { onLine: boolean }).onLine = true
    globalThis.dispatchEvent(new Event('online'))
    await flush()
    expect(http.calls).toEqual([]) // not started yet
    drainer.start()
    await vi.waitFor(() => expect(http.calls).toEqual(['POST /users']))
  })

  it('5xx / network error keeps the item, backs off, and stops so order is preserved', async () => {
    await repo.updateUser(2, { name: 'B', email: 'a@example.com', job: 'qa' })
    await repo.deleteUser(3)
    setOnline(true)
    http.setFail(() => httpError(503))
    expect(await drainer.drain()).toEqual({ sent: 0, retried: 1, failed: 0 })
    expect(http.calls).toEqual(['PUT /users/2']) // delete not attempted ahead of the update
    const [first] = await indexedDbService.getPendingSyncItems()
    expect(first.retryCount).toBe(1)
    expect(first.nextAttemptAt).toBe(clock + 1000)

    // inside the backoff window: nothing is sent
    await drainer.drain()
    expect(http.calls).toHaveLength(1)

    // after backoff, a network error doubles the delay
    clock += 1000
    http.setFail(() => networkError())
    await drainer.drain()
    expect((await indexedDbService.getPendingSyncItems())[0].nextAttemptAt).toBe(clock + 2000)

    // server recovers: both go out, queue empties
    clock += 2000
    http.setFail(() => undefined)
    expect(await drainer.drain()).toEqual({ sent: 2, retried: 0, failed: 0 })
    expect(await indexedDbService.getPendingSyncItems()).toEqual([])
  })

  it('4xx moves the item to the failed area, notifies, and never retries it', async () => {
    const events: Event[] = []
    const listener = (e: Event) => events.push(e)
    globalThis.addEventListener('sync:failed', listener)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await repo.updateUser(2, { name: 'B', email: 'a@example.com', job: 'qa' })
    await repo.deleteUser(3)
    setOnline(true)
    http.setFail((m) => (m === 'PUT' ? httpError(422) : undefined))

    expect(await drainer.drain()).toEqual({ sent: 1, retried: 0, failed: 1 })
    expect(await indexedDbService.getPendingSyncItems()).toEqual([])
    const failed = await indexedDbService.getFailedSyncItems()
    expect(failed).toHaveLength(1)
    expect(failed[0]).toMatchObject({ type: 'update', entityId: 2, status: 422 })
    expect(events).toHaveLength(1)

    await drainer.drain()
    expect(http.calls).toEqual(['PUT /users/2', 'DELETE /users/3'])
    globalThis.removeEventListener('sync:failed', listener)
    vi.restoreAllMocks()
  })

  it('two concurrent drains send each item only once', async () => {
    await repo.createUser({ name: 'A', email: 'a@example.com', job: 'dev' })
    await repo.updateUser(2, { name: 'B', email: 'a@example.com', job: 'qa' })
    setOnline(true)
    const [a, b] = await Promise.all([drainer.drain(), drainer.drain()])
    expect(a).toBe(b)
    expect(http.calls).toEqual(['POST /users', 'PUT /users/2'])
  })

  it('the periodic timer drains without any online event, and stop() ends it', async () => {
    await repo.createUser({ name: 'A', email: 'a@example.com', job: 'dev' })
    ;(navigator as { onLine: boolean }).onLine = true
    globalThis.dispatchEvent(new Event('online'))
    const timed = new SyncQueueDrainerImpl(new UserDaoImpl(http.api), indexedDbService, networkStatus, { ...cfg, intervalMs: 50 })
    http.setFail(() => networkError()) // start()'s own drain fails and is retried only by the timer
    vi.spyOn(console, 'error').mockImplementation(() => {})
    timed.start()
    timed.start() // idempotent: no second timer / listener
    await vi.waitFor(async () => expect((await indexedDbService.getPendingSyncItems())[0].retryCount).toBe(1))
    http.setFail(() => undefined)
    // the backoff is computed with Date.now in this instance, so give it a moment past 1 s
    await vi.waitFor(async () => expect(await indexedDbService.getPendingSyncItems()).toEqual([]), { timeout: 3000 })
    expect(http.calls.filter((c) => c === 'POST /users')).toHaveLength(2)
    timed.stop()
    vi.restoreAllMocks()
  })

  it('backoff delay is capped at backoffMaxMs', async () => {
    const capped = new SyncQueueDrainerImpl(new UserDaoImpl(http.api), indexedDbService, networkStatus, { ...cfg, backoffMaxMs: 3000 }, () => clock)
    await repo.updateUser(2, { name: 'B', email: 'a@example.com', job: 'qa' })
    setOnline(true)
    http.setFail(() => httpError(500))
    const delays: number[] = []
    for (let i = 0; i < 4; i++) {
      await capped.drain()
      const [item] = await indexedDbService.getPendingSyncItems()
      delays.push(item.nextAttemptAt! - clock)
      clock = item.nextAttemptAt!
    }
    expect(delays).toEqual([1000, 2000, 3000, 3000])
  })

  it('408 and 429 are treated as temporary, not permanent', async () => {
    await repo.updateUser(2, { name: 'B', email: 'a@example.com', job: 'qa' })
    setOnline(true)
    for (const status of [408, 429]) {
      http.setFail(() => httpError(status))
      expect(await drainer.drain()).toMatchObject({ retried: 1, failed: 0 })
      clock += 100_000
    }
    expect(await indexedDbService.getFailedSyncItems()).toEqual([])
    expect(await indexedDbService.getPendingSyncItems()).toHaveLength(1)
  })

  it('a non-Error rejection is recorded as its string form', async () => {
    await repo.deleteUser(5)
    setOnline(true)
    http.setFail(() => 'boom')
    await drainer.drain()
    expect((await indexedDbService.getPendingSyncItems())[0].lastError).toBe('boom')
  })

  it('disabled config never starts', async () => {
    const off = new SyncQueueDrainerImpl(new UserDaoImpl(http.api), indexedDbService, networkStatus, { ...cfg, enabled: false })
    await repo.createUser({ name: 'A', email: 'a@example.com', job: 'dev' })
    off.start()
    setOnline(true)
    await flush()
    expect(http.calls).toEqual([])
    off.stop()
  })

  it('config is read from VITE_ env with sane defaults', () => {
    expect(syncDrainerConfigFromEnv({})).toEqual({ enabled: true, intervalMs: 30_000, backoffBaseMs: 2_000, backoffMaxMs: 300_000 })
    expect(syncDrainerConfigFromEnv({ VITE_SYNC_DRAIN_ENABLED: 'false', VITE_SYNC_DRAIN_INTERVAL_MS: '5000', VITE_SYNC_BACKOFF_BASE_MS: 'x' }))
      .toEqual({ enabled: false, intervalMs: 5000, backoffBaseMs: 2_000, backoffMaxMs: 300_000 })
  })
})
