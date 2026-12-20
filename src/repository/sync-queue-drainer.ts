/**
 * ISyncQueueDrainer — sends writes queued while offline once the network is back.
 */
export interface ISyncQueueDrainer {
  /** Drain now. Concurrent calls share one run, so nothing is sent twice. */
  drain(): Promise<SyncDrainResult>
  /** Listen for `online`, drain once now, and drain on an interval. Idempotent. */
  start(): void
  /** Remove listeners and timers. */
  stop(): void
}

export interface SyncDrainResult {
  sent: number
  retried: number
  failed: number
}

export interface SyncDrainerConfig {
  enabled: boolean
  /** Periodic drain interval; 0 disables the timer (online event + start still drain) */
  intervalMs: number
  /** First retry delay after a transient failure; doubles per attempt */
  backoffBaseMs: number
  backoffMaxMs: number
}

const num = (v: unknown, fallback: number): number => {
  const n = Number(v)
  return v === undefined || v === '' || !Number.isFinite(n) || n < 0 ? fallback : n
}

/**
 * Reads VITE_SYNC_DRAIN_ENABLED / VITE_SYNC_DRAIN_INTERVAL_MS /
 * VITE_SYNC_BACKOFF_BASE_MS / VITE_SYNC_BACKOFF_MAX_MS (build-time Vite env).
 */
export function syncDrainerConfigFromEnv(env: Record<string, unknown>): SyncDrainerConfig {
  return {
    enabled: String(env.VITE_SYNC_DRAIN_ENABLED ?? 'true').toLowerCase() !== 'false',
    intervalMs: num(env.VITE_SYNC_DRAIN_INTERVAL_MS, 30_000),
    backoffBaseMs: num(env.VITE_SYNC_BACKOFF_BASE_MS, 2_000),
    backoffMaxMs: num(env.VITE_SYNC_BACKOFF_MAX_MS, 300_000)
  }
}
