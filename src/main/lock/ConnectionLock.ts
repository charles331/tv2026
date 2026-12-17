/**
 * ConnectionLock — shared primitive enforcing the provider's "1 simultaneous
 * connection" limit. The Xtream account allows only ONE active stream at a time,
 * so the download engine and the mpv player must never both hold a connection.
 *
 * Model: a single non-reentrant mutex with a FIFO wait queue, plus a priority
 * preemption signal.
 *
 *  - acquire(holder): resolves once the caller owns the single connection.
 *    If free, resolves immediately; otherwise queues until release()/reset().
 *  - tryAcquire(holder): non-blocking; returns a token or null.
 *  - release(token): frees the lock and hands it to the next waiter (FIFO).
 *  - reset(): force-release everything and REJECT all pending waiters
 *    (with {@link LockResetError}) — used on graceful shutdown.
 *  - isBusy(): whether the lock is currently held.
 *  - current(): which holder owns it (or null).
 *
 * PRIORITY CONVENTION — PLAYBACK > DOWNLOAD.
 * Playback always takes precedence over downloading. Because the queue alone is
 * passive (a waiter just sits until the current holder releases), this lock adds
 * an explicit PREEMPTION signal so the lower-priority holder is actively told to
 * yield:
 *
 *  - When `acquire('playback')` is called while a `download` holds the lock,
 *    the lock fires the {@link onPreemptRequested} listeners with the holder
 *    that should yield (`'download'`) BEFORE returning the pending promise.
 *  - The DownloadManager subscribes via onPreemptRequested(): on receiving the
 *    signal it must stop/pause the active transfer and release() its token. That
 *    release hands the lock to the waiting playback acquirer (FIFO).
 *  - Without this signal the download holder — which only observes onBusyChange
 *    (fired on heldBy changes) — would never learn that playback is waiting, and
 *    playback would block forever. This is the bug this signal fixes.
 *
 * Each acquire returns a unique {@link LockToken}; release requires the matching
 * token to prevent a different caller from releasing someone else's lock.
 *
 * USAGE
 *   // holder of the connection (download/playback):
 *   const token = await connectionLock.acquire('playback')
 *   try { ... use the single connection ... }
 *   finally { connectionLock.release(token) }
 *
 *   // download engine, to honor preemption by playback:
 *   const off = connectionLock.onPreemptRequested((yield_) => {
 *     if (yield_ === 'download') { await stopActiveTransfer(); connectionLock.release(myToken) }
 *   })
 */

/**
 * 'probe' = a sub-second metadata request on the media endpoint (file-size check
 * before download). Lowest priority: it is only ever taken with tryAcquire()
 * and must yield as soon as a download or playback queues behind it.
 */
export type LockHolder = 'download' | 'playback' | 'probe'

export interface LockToken {
  readonly id: number
  readonly holder: LockHolder
}

/** Thrown into pending acquire() promises when reset() is called. */
export class LockResetError extends Error {
  constructor(message = 'ConnectionLock was reset; pending acquire() canceled.') {
    super(message)
    this.name = 'LockResetError'
  }
}

interface Waiter {
  holder: LockHolder
  resolve: (token: LockToken) => void
  reject: (err: Error) => void
}

export type BusyListener = (state: { busy: boolean; reason: LockHolder | null }) => void

/**
 * Called when a higher-priority holder is queued behind a lower-priority one and
 * needs the current holder to yield. Receives the holder that should release.
 */
export type PreemptListener = (holderToYield: LockHolder) => void

/** Numeric priority; higher wins. playback (2) preempts download (1). */
const PRIORITY: Record<LockHolder, number> = {
  probe: 0,
  download: 1,
  playback: 2
}

import { DEFAULT_SOURCE_ID } from '@shared/index'

export class ConnectionLock {
  private readonly active = new Map<number, LockToken>()
  private readonly queue: Waiter[] = []
  private nextId = 1
  private capacity: number
  private readonly listeners = new Set<BusyListener>()
  private readonly preemptListeners = new Set<PreemptListener>()

  constructor(capacity = 1) {
    this.capacity = Math.max(1, Math.min(16, Math.floor(capacity) || 1))
  }

  /** Configured maximum simultaneous slots for this IPTV connection. */
  getCapacity(): number {
    return this.capacity
  }

  /** Update max simultaneous slots (e.g. from Xtream `user_info.max_connections`). */
  setCapacity(next: number): void {
    const clamped = Math.max(1, Math.min(16, Math.floor(next) || 1))
    if (clamped === this.capacity) return
    this.capacity = clamped
    this.drainQueue()
  }

  /** Number of currently active holders. */
  get activeCount(): number {
    return this.active.size
  }

  /** Whether all simultaneous connection slots are currently occupied. */
  isBusy(): boolean {
    return this.active.size >= this.capacity
  }

  /** Whether at least one holder is active (optionally of a specific kind). */
  hasActive(holder?: LockHolder): boolean {
    if (!holder) return this.active.size > 0
    for (const t of this.active.values()) {
      if (t.holder === holder) return true
    }
    return false
  }

  /** Highest-priority current holder, or null when idle. */
  current(): LockHolder | null {
    let best: LockHolder | null = null
    for (const t of this.active.values()) {
      if (!best || PRIORITY[t.holder] > PRIORITY[best]) best = t.holder
    }
    return best
  }

  /** Lowest-priority current holder, or null when idle (target for preemption). */
  private lowestActiveHolder(): LockHolder | null {
    let lowest: LockHolder | null = null
    for (const t of this.active.values()) {
      if (!lowest || PRIORITY[t.holder] < PRIORITY[lowest]) lowest = t.holder
    }
    return lowest
  }

  /** Number of callers currently waiting. */
  get waiting(): number {
    return this.queue.length
  }

  /**
   * Acquire a connection slot. Resolves with a token once a slot is held.
   * The returned token MUST be passed to release().
   *
   * If all slots are occupied and a lower-priority holder holds a slot, a
   * preemption request is emitted so that holder yields.
   *
   * Rejects with {@link LockResetError} if reset() is called while waiting.
   */
  acquire(holder: LockHolder): Promise<LockToken> {
    if (this.active.size < this.capacity) {
      const token: LockToken = { id: this.nextId++, holder }
      this.active.set(token.id, token)
      this.emit()
      return Promise.resolve(token)
    }

    const promise = new Promise<LockToken>((resolve, reject) => {
      this.queue.push({ holder, resolve, reject })
    })

    // PREEMPTION: if all slots are full and a higher-priority holder is waiting
    // behind a lower-priority active holder, ask the lower-priority holder to yield.
    const lowest = this.lowestActiveHolder()
    if (lowest && PRIORITY[holder] > PRIORITY[lowest]) {
      this.emitPreempt(lowest)
    }

    return promise
  }

  /** Non-blocking acquire. Returns a token if a slot is free, otherwise null. */
  tryAcquire(holder: LockHolder): LockToken | null {
    if (this.active.size >= this.capacity) return null
    const token: LockToken = { id: this.nextId++, holder }
    this.active.set(token.id, token)
    this.emit()
    return token
  }

  /**
   * Release a slot using the token from acquire()/tryAcquire().
   * No-op (with warning) if the token does not match an active holder.
   * Hands freed slot(s) to waiting FIFO callers, if any.
   */
  release(token: LockToken): void {
    if (!this.active.delete(token.id)) {
      console.warn('[ConnectionLock] release() with stale/foreign token ignored')
      return
    }
    this.drainQueue()
  }

  private drainQueue(): void {
    const granted: Array<{ waiter: Waiter; token: LockToken }> = []
    while (this.active.size < this.capacity && this.queue.length > 0) {
      const next = this.queue.shift()!
      const nextToken: LockToken = { id: this.nextId++, holder: next.holder }
      this.active.set(nextToken.id, nextToken)
      granted.push({ waiter: next, token: nextToken })
    }
    this.emit()
    for (const g of granted) {
      g.waiter.resolve(g.token)
    }
  }

  /**
   * Force-release everything (graceful shutdown). All pending waiters are
   * REJECTED with {@link LockResetError} so their callers can transition to an
   * error state instead of blocking forever.
   */
  reset(): void {
    this.active.clear()
    const pending = this.queue.splice(0, this.queue.length)
    this.emit()
    for (const w of pending) {
      try {
        w.reject(new LockResetError())
      } catch (e) {
        console.error('[ConnectionLock] waiter reject threw', e)
      }
    }
  }

  /** Subscribe to busy-state changes. Returns an unsubscribe function. */
  onBusyChange(listener: BusyListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * Subscribe to preemption requests. The callback receives the holder that
   * should yield a slot (e.g. 'download' when 'playback' is waiting and all
   * slots are full). Returns an unsubscribe fn.
   */
  onPreemptRequested(listener: PreemptListener): () => void {
    this.preemptListeners.add(listener)
    return () => this.preemptListeners.delete(listener)
  }

  private emit(): void {
    const state = { busy: this.isBusy(), reason: this.current() }
    for (const l of this.listeners) {
      try {
        l(state)
      } catch (e) {
        console.error('[ConnectionLock] listener threw', e)
      }
    }
  }

  private emitPreempt(holderToYield: LockHolder): void {
    for (const l of this.preemptListeners) {
      try {
        l(holderToYield)
      } catch (e) {
        console.error('[ConnectionLock] preempt listener threw', e)
      }
    }
  }
}

/** Singleton lock for the default/primary IPTV connection (legacy-compatible). */
export const connectionLock = new ConnectionLock(1)

export type PoolPreemptListener = (sourceId: string, holderToYield: LockHolder) => void
export type PoolBusyListener = (state: {
  sourceId: string
  busy: boolean
  reason: LockHolder | null
  anyBusy: boolean
  topReason: LockHolder | null
}) => void

/**
 * Per-connection lock pool: each IPTV connection (Master + 0..N Children) owns
 * an independent ConnectionLock sized to its detected `maxConnections`.
 */
export class ConnectionLockPool {
  private readonly locks = new Map<string, ConnectionLock>([[DEFAULT_SOURCE_ID, connectionLock]])
  private readonly busyListeners = new Set<PoolBusyListener>()
  private readonly preemptListeners = new Set<PoolPreemptListener>()

  constructor() {
    this.attachLock(DEFAULT_SOURCE_ID, connectionLock)
  }

  private attachLock(sourceId: string, lock: ConnectionLock): void {
    lock.onBusyChange((st) => {
      const agg = this.aggregateState()
      for (const l of this.busyListeners) {
        try {
          l({ sourceId, busy: st.busy, reason: st.reason, anyBusy: agg.busy, topReason: agg.reason })
        } catch (e) {
          console.error('[ConnectionLockPool] busy listener threw', e)
        }
      }
    })
    lock.onPreemptRequested((holder) => {
      for (const l of this.preemptListeners) {
        try {
          l(sourceId, holder)
        } catch (e) {
          console.error('[ConnectionLockPool] preempt listener threw', e)
        }
      }
    })
  }

  /** Get or create the dedicated ConnectionLock for `sourceId`. */
  forSource(sourceId?: string | null): ConnectionLock {
    const key = sourceId && sourceId.trim() ? sourceId.trim() : DEFAULT_SOURCE_ID
    let lock = this.locks.get(key)
    if (!lock) {
      lock = new ConnectionLock(1)
      this.locks.set(key, lock)
      this.attachLock(key, lock)
    }
    return lock
  }

  /** Update slot capacity for a connection (e.g. from Xtream `max_connections`). */
  setCapacity(sourceId: string, capacity: number): void {
    this.forSource(sourceId).setCapacity(capacity)
  }

  /** Aggregated busy state across all configured connections. */
  aggregateState(): { busy: boolean; reason: LockHolder | null } {
    let anyBusy = false
    let best: LockHolder | null = null
    for (const lock of this.locks.values()) {
      if (lock.isBusy()) anyBusy = true
      const cur = lock.current()
      if (cur && (!best || PRIORITY[cur] > PRIORITY[best])) best = cur
    }
    return { busy: anyBusy, reason: best }
  }

  onBusyChange(listener: PoolBusyListener): () => void {
    this.busyListeners.add(listener)
    return () => this.busyListeners.delete(listener)
  }

  onPreemptRequested(listener: PoolPreemptListener): () => void {
    this.preemptListeners.add(listener)
    return () => this.preemptListeners.delete(listener)
  }

  /** Reset every connection lock on graceful shutdown. */
  resetAll(): void {
    for (const lock of this.locks.values()) lock.reset()
  }
}

/** Shared pool across the main process (one independent multi-slot lock per IPTV connection). */
export const connectionLockPool = new ConnectionLockPool()
