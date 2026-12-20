import type { IIndexedDbService, INetworkStatus, SyncQueueItem } from '@/core/di/types'
import type { IUserDao } from '@/dao/user.dao'
import type { CreateUserRequestDto, UpdateUserRequestDto } from '@/data/dtos/user.dto'
import type {
  ISyncQueueDrainer,
  SyncDrainResult,
  SyncDrainerConfig
} from '@/repository/sync-queue-drainer'

/** HTTP status of a failed request, or undefined for network errors */
function statusOf(error: unknown): number | undefined {
  const e = error as { response?: { status?: unknown } } | null
  const s = e?.response?.status
  return typeof s === 'number' ? s : undefined
}

/** 4xx (except 408 timeout / 429 rate-limit) = the server will never accept it */
function isPermanent(status: number | undefined): boolean {
  return status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429
}

/**
 * SyncQueueDrainerImpl — replays the offline sync queue, oldest first.
 *
 * - success → item removed
 * - network error / 5xx / 408 / 429 → item kept with exponential backoff; the
 *   drain stops there so later writes never overtake an earlier one
 * - other 4xx → item moved to the failed area, `sync:failed` event dispatched,
 *   never retried
 */
export class SyncQueueDrainerImpl implements ISyncQueueDrainer {
  private running: Promise<SyncDrainResult> | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly onOnline = (): void => {
    void this.drain()
  }

  constructor(
    private readonly dao: IUserDao,
    private readonly store: IIndexedDbService,
    private readonly network: INetworkStatus,
    private readonly config: SyncDrainerConfig,
    private readonly now: () => number = Date.now
  ) {}

  drain(): Promise<SyncDrainResult> {
    this.running ??= this.run().finally(() => {
      this.running = null
    })
    return this.running
  }

  start(): void {
    if (!this.config.enabled || this.timer !== null) return
    globalThis.addEventListener('online', this.onOnline)
    if (this.config.intervalMs > 0) {
      this.timer = setInterval(this.onOnline, this.config.intervalMs)
    }
    void this.drain()
  }

  stop(): void {
    globalThis.removeEventListener('online', this.onOnline)
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  private async run(): Promise<SyncDrainResult> {
    const result: SyncDrainResult = { sent: 0, retried: 0, failed: 0 }
    if (!this.isOnline()) return result

    const items = await this.store.getPendingSyncItems()
    for (const item of items) {
      if (item.id === undefined) continue
      if ((item.nextAttemptAt ?? 0) > this.now()) break // keep order: wait for backoff
      try {
        await this.send(item)
        await this.store.removeSyncQueueItem(item.id)
        result.sent++
      } catch (error) {
        const status = statusOf(error)
        const message = error instanceof Error ? error.message : String(error)
        if (isPermanent(status)) {
          await this.store.moveSyncItemToFailed(item, message, status)
          result.failed++
          console.error('Sync item permanently rejected:', item.type, item.entityId, status, message)
          globalThis.dispatchEvent?.(
            new CustomEvent('sync:failed', { detail: { item, status, message } })
          )
          continue
        }
        const delay = Math.min(
          this.config.backoffBaseMs * 2 ** item.retryCount,
          this.config.backoffMaxMs
        )
        await this.store.updateSyncQueueRetry(item.id, message, this.now() + delay)
        result.retried++
        break
      }
    }
    return result
  }

  private isOnline(): boolean {
    return this.network.isOnline.value && (typeof navigator === 'undefined' || navigator.onLine)
  }

  private async send(item: SyncQueueItem): Promise<void> {
    switch (item.type) {
      case 'create':
        await this.dao.createUser(item.payload as CreateUserRequestDto)
        return
      case 'update':
        await this.dao.updateUser(Number(item.entityId), item.payload as UpdateUserRequestDto)
        return
      case 'delete':
        await this.dao.deleteUser(Number(item.entityId))
        return
    }
  }
}
