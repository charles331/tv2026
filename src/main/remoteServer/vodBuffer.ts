/**
 * Disk-backed read-ahead VOD buffer for Samsung TV LAN playback.
 *
 * Why this exists:
 *  - Samsung TV's AVPlay only buffers ~15–30 seconds in TV RAM and stops reading TCP
 *    the moment you press Pause. Many IPTV CDNs drop idle or long-lived (~30 min) TCP
 *    connections, causing abrupt cuts when resuming or mid-movie.
 *  - This module keeps ONE sequential background upstream reader writing ahead into
 *    bounded fixed-size block files (`blk_<idx>.bin` inside a `0o700` dir under
 *    `os.tmpdir()`) up to `maxAheadBytes` (default 512 MiB ≈ 8–17 min of 1080p ahead
 *    of playback — even while the TV is paused!).
 *  - Because storage is chunked into 4 MiB blocks instead of a single sparse file:
 *      1. Windows NTFS NEVER zero-fills multi-GB holes on MKV/MP4 tail probes or 1h25 resumes.
 *      2. Watched blocks behind `clientReadPos - keepBehindBytes` are unlinked on the fly,
 *         keeping actual disk usage strictly bounded even on 60 GB 4K movies.
 *  - All TV HTTP Range requests (`HEAD`, `200`, `206`, MKV/MP4 tail-metadata probes,
 *    seeks) are served straight from the local PC disk at full LAN speed.
 *  - If the upstream IPTV CDN drops mid-movie, the background worker silently reconnects
 *    with `Range: bytes=<offset>-` while the TV continues reading from the local disk
 *    buffer with ZERO stutter or interruption.
 *  - Strict single-connection guarantee: at most ONE upstream HTTP connection is open
 *    at any time, and switching movies / stopping / PC playback preemption immediately
 *    aborts any probe or worker and deletes the temp directory.
 */
import { closeSync, readdirSync, rmSync } from 'fs'
import { chmod, mkdtemp, open, rm, unlink, type FileHandle } from 'fs/promises'
import type { IncomingMessage, ServerResponse } from 'http'
import { tmpdir } from 'os'
import { join } from 'path'
import { scrubSecrets } from '../log/scrub'
import { fetchUpstreamSafe, parseByteRange, safeMediaContentType } from './mediaStream'

const VOD_BUF_TMP_PREFIX = 'tv2026-vodbuf-'
const DEFAULT_MAX_AHEAD_BYTES = 512 * 1024 * 1024 // 512 MiB ahead of playback cursor
const DEFAULT_BLOCK_SIZE_BYTES = 4 * 1024 * 1024 // 4 MiB chunk files (no NTFS sparse zero-fill)
const DEFAULT_KEEP_BEHIND_BYTES = 64 * 1024 * 1024 // Keep 64 MiB behind cursor for instant -10s/-60s seeks
const DEFAULT_RESUME_AHEAD_RATIO = 0.75 // Resume pulling once ahead drops below 384 MiB
const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1000 // 15 min idle (covers long TV pauses)
const DEFAULT_READ_STALL_TIMEOUT_MS = 15_000 // Abort half-open/stalled CDN TCP sockets after 15 s
const STALL_REANCHOR_MS = 5_000
const REAP_INTERVAL_MS = 30_000
const SERVE_CHUNK_BYTES = 256 * 1024
const REANCHOR_AHEAD_TOLERANCE_BYTES = 4 * 1024 * 1024 // Don't abort worker if seek is <= 4 MiB ahead
const TAIL_PIN_BYTES = 4 * 1024 * 1024 // Pin EOF blocks so MKV Cues / MP4 moov probes stay cached
const MAX_OPEN_BLOCK_HANDLES = 16
const MAX_RECONNECT_ATTEMPTS = 12
const RECONNECT_BACKOFF_MS = [1000, 2000, 3000, 5000, 8000]
const PROBE_MAX_BYTES = 64 * 1024
const MEDIA_CSP = "default-src 'none'; sandbox"

const FATAL_DISK_ERR_CODES = new Set([
  'ENOSPC',
  'EACCES',
  'EPERM',
  'EROFS',
  'EIO',
  'EBADF',
  'EMFILE',
  'ENFILE'
])

const PERMANENT_HTTP_STATUSES = new Set([401, 403, 404, 410, 416])

function sanitizeLogError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  return scrubSecrets(raw).replace(/\bhttps?:\/\/\S+/gi, '[url]')
}

function isFatalDiskError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  const code = (e as { code?: unknown }).code
  return typeof code === 'string' && FATAL_DISK_ERR_CODES.has(code)
}

/** Sorted, merged, inclusive byte intervals currently present on disk. */
export class ByteRangeTracker {
  private ranges: Array<[number, number]> = []

  add(start: number, end: number): void {
    if (end < start) return
    const next: Array<[number, number]> = []
    let inserted = false
    let curStart = start
    let curEnd = end
    for (const [s, e] of this.ranges) {
      if (e + 1 < curStart) {
        next.push([s, e])
      } else if (curEnd + 1 < s) {
        if (!inserted) {
          next.push([curStart, curEnd])
          inserted = true
        }
        next.push([s, e])
      } else {
        curStart = Math.min(curStart, s)
        curEnd = Math.max(curEnd, e)
      }
    }
    if (!inserted) next.push([curStart, curEnd])
    this.ranges = next
  }

  /** Remove inclusive byte interval `[rStart, rEnd]` (used when evicting old disk blocks). */
  remove(rStart: number, rEnd: number): void {
    if (rEnd < rStart || this.ranges.length === 0) return
    const next: Array<[number, number]> = []
    for (const [s, e] of this.ranges) {
      if (e < rStart || s > rEnd) {
        next.push([s, e])
      } else {
        if (s < rStart) next.push([s, rStart - 1])
        if (e > rEnd) next.push([rEnd + 1, e])
      }
    }
    this.ranges = next
  }

  /** Number of contiguous bytes available on disk starting at `pos` (0 if missing). */
  availableFrom(pos: number): number {
    for (const [s, e] of this.ranges) {
      if (pos < s) return 0
      if (pos <= e) return e - pos + 1
    }
    return 0
  }

  /** First byte offset `>= pos` not yet downloaded, or `totalSize` when complete from `pos`. */
  nextMissingFrom(pos: number, totalSize: number): number {
    if (pos >= totalSize) return totalSize
    const avail = this.availableFrom(pos)
    return Math.min(totalSize, pos + avail)
  }

  /** Total bytes currently cached across all intervals (for diagnostics/tests). */
  totalDownloaded(): number {
    let sum = 0
    for (const [s, e] of this.ranges) sum += e - s + 1
    return sum
  }
}

export interface VodBufferSourceInput {
  key: string
  url: string
  userAgent?: string
  referrer?: string
  fallbackExt: string
  title: string
}

export interface VodBufferManagerOptions {
  maxAheadBytes?: number
  blockSizeBytes?: number
  keepBehindBytes?: number
  idleTimeoutMs?: number
  readStallTimeoutMs?: number
  tmpRoot?: string
  log?: (level: 'info' | 'warn' | 'error', message: string) => void
  onIdleReap?: () => void
  onActiveChange?: (active: boolean) => void
  isClientStillActive?: () => boolean
}

export type VodServeResult = 'served' | 'unsupported' | 'aborted'

interface ProbeInfo {
  totalSize: number
  contentType: string
  firstBytes: Buffer | null
}

interface ParsedContentRange {
  start: number
  end: number
  total: number
}

/** Parse `bytes <start>-<end>/<total>` strictly. */
function parseContentRangeHeader(header: string | null): ParsedContentRange | null {
  if (!header) return null
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(header.trim())
  if (!m?.[1] || !m[2] || !m[3]) return null
  const start = Number(m[1])
  const end = Number(m[2])
  const total = Number(m[3])
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    !Number.isSafeInteger(total) ||
    start < 0 ||
    end < start ||
    total <= 0 ||
    end >= total
  ) {
    return null
  }
  return { start, end, total }
}

/** Best-effort startup sweep removing orphaned `tv2026-vodbuf-*` temp dirs after an unclean exit. */
export function cleanupOrphanVodBufferDirs(tmpRoot = tmpdir()): void {
  try {
    for (const name of readdirSync(tmpRoot)) {
      if (name.startsWith(VOD_BUF_TMP_PREFIX)) {
        try {
          rmSync(join(tmpRoot, name), { recursive: true, force: true })
        } catch {
          // ignore locked/busy entries
        }
      }
    }
  } catch {
    // ignore inaccessible tmpRoot
  }
}

interface BlockEntry {
  idx: number
  fh: FileHandle
  refs: number
  lastUsed: number
  closing: boolean
}

/**
 * Chunked disk block store inside a single `0o700` session directory.
 * Writes and reads arbitrary absolute byte offsets across `blk_<idx>.bin` files,
 * keeps open file descriptors bounded, and supports evicting old blocks.
 */
class ChunkedBlockStore {
  private readonly dir: string
  readonly blockSize: number
  private readonly handles = new Map<number, BlockEntry>()
  private readonly opening = new Map<number, Promise<BlockEntry>>()
  private readonly existingBlocks = new Set<number>()
  private closed = false

  constructor(dir: string, blockSize: number) {
    this.dir = dir
    this.blockSize = blockSize
  }

  private blockPath(idx: number): string {
    return join(this.dir, `blk_${idx}.bin`)
  }

  private async acquireHandle(idx: number, createIfMissing: boolean): Promise<BlockEntry | null> {
    if (this.closed) return null
    const existing = this.handles.get(idx)
    if (existing && !existing.closing) {
      existing.refs++
      existing.lastUsed = Date.now()
      return existing
    }
    const inflight = this.opening.get(idx)
    if (inflight) {
      const entry = await inflight
      if (this.closed || entry.closing) return null
      entry.refs++
      entry.lastUsed = Date.now()
      return entry
    }
    if (!createIfMissing && !this.existingBlocks.has(idx)) {
      return null
    }
    const flags = this.existingBlocks.has(idx) ? 'r+' : 'w+'
    const p = (async (): Promise<BlockEntry> => {
      const fh = await open(this.blockPath(idx), flags, 0o600)
      if (this.closed) {
        await fh.close().catch(() => undefined)
        const dead: BlockEntry = { idx, fh, refs: 0, lastUsed: 0, closing: true }
        return dead
      }
      this.existingBlocks.add(idx)
      const entry: BlockEntry = { idx, fh, refs: 0, lastUsed: Date.now(), closing: false }
      this.handles.set(idx, entry)
      void this.evictLruHandles()
      return entry
    })()
    this.opening.set(idx, p)
    try {
      const entry = await p
      if (this.closed || entry.closing) return null
      entry.refs++
      entry.lastUsed = Date.now()
      return entry
    } finally {
      if (this.opening.get(idx) === p) this.opening.delete(idx)
    }
  }

  private releaseHandle(entry: BlockEntry): void {
    entry.refs = Math.max(0, entry.refs - 1)
    entry.lastUsed = Date.now()
    if (entry.closing && entry.refs === 0) {
      this.handles.delete(entry.idx)
      void entry.fh.close().catch(() => undefined)
    }
  }

  private async evictLruHandles(): Promise<void> {
    if (this.handles.size <= MAX_OPEN_BLOCK_HANDLES) return
    const candidates = [...this.handles.values()]
      .filter((e) => !e.closing && e.refs === 0)
      .sort((a, b) => a.lastUsed - b.lastUsed)
    while (this.handles.size > MAX_OPEN_BLOCK_HANDLES && candidates.length > 0) {
      const victim = candidates.shift()!
      if (victim.refs > 0 || victim.closing) continue
      victim.closing = true
      this.handles.delete(victim.idx)
      await victim.fh.close().catch(() => undefined)
    }
  }

  /** Write `buf` at absolute stream offset `absOffset`, splitting across block boundaries. */
  async writeAt(absOffset: number, buf: Buffer): Promise<void> {
    let bufPos = 0
    let curAbs = absOffset
    while (bufPos < buf.length) {
      if (this.closed) throw Object.assign(new Error('Store fermé'), { code: 'EBADF' })
      const idx = Math.floor(curAbs / this.blockSize)
      const localOff = curAbs - idx * this.blockSize
      const chunkLen = Math.min(buf.length - bufPos, this.blockSize - localOff)
      const entry = await this.acquireHandle(idx, true)
      if (!entry) throw Object.assign(new Error('Store fermé'), { code: 'EBADF' })
      try {
        let written = 0
        while (written < chunkLen) {
          const { bytesWritten } = await entry.fh.write(
            buf,
            bufPos + written,
            chunkLen - written,
            localOff + written
          )
          if (bytesWritten <= 0) {
            throw Object.assign(new Error('Écriture disque incomplète'), { code: 'EIO' })
          }
          written += bytesWritten
        }
      } finally {
        this.releaseHandle(entry)
      }
      bufPos += chunkLen
      curAbs += chunkLen
    }
  }

  /** Read up to `length` bytes at absolute stream offset `absOffset` into `dest`. */
  async readAt(dest: Buffer, length: number, absOffset: number): Promise<number> {
    if (this.closed || length <= 0) return 0
    const idx = Math.floor(absOffset / this.blockSize)
    const localOff = absOffset - idx * this.blockSize
    const toRead = Math.min(length, this.blockSize - localOff)
    const entry = await this.acquireHandle(idx, false)
    if (!entry) return 0
    try {
      const { bytesRead } = await entry.fh.read(dest, 0, toRead, localOff)
      return bytesRead
    } finally {
      this.releaseHandle(entry)
    }
  }

  /** Evict all blocks strictly below `minKeepBlockIdx` (except pinned blocks >= `tailPinBlockIdx`). */
  async evictBelow(
    minKeepBlockIdx: number,
    tailPinBlockIdx: number,
    tracker: ByteRangeTracker
  ): Promise<void> {
    if (this.closed || minKeepBlockIdx <= 0) return
    for (const idx of [...this.existingBlocks]) {
      if (idx >= minKeepBlockIdx || idx >= tailPinBlockIdx) continue
      const openEntry = this.handles.get(idx)
      if (openEntry && openEntry.refs > 0) continue
      // Remove from tracker first so no new reader picks up this block while we unlink it.
      const start = idx * this.blockSize
      const end = start + this.blockSize - 1
      tracker.remove(start, end)
      this.existingBlocks.delete(idx)
      if (openEntry) {
        openEntry.closing = true
        this.handles.delete(idx)
        await openEntry.fh.close().catch(() => undefined)
      }
      await unlink(this.blockPath(idx)).catch(() => undefined)
    }
  }

  getBlockCount(): number {
    return this.existingBlocks.size
  }

  async closeAll(): Promise<void> {
    this.closed = true
    await Promise.allSettled([...this.opening.values()])
    const entries = [...this.handles.values()]
    this.handles.clear()
    for (const entry of entries) {
      entry.closing = true
      await entry.fh.close().catch(() => undefined)
    }
    this.existingBlocks.clear()
  }

  closeAllSync(): void {
    this.closed = true
    const entries = [...this.handles.values()]
    this.handles.clear()
    for (const entry of entries) {
      entry.closing = true
      try {
        closeSync(entry.fh.fd)
      } catch {
        // already closed
      }
    }
    this.existingBlocks.clear()
  }
}

class PermanentVodError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PermanentVodError'
  }
}

interface PriorityJump {
  start: number
  end: number
  requestedAt: number
}

class VodReadAheadSession {
  readonly key: string
  readonly totalSize: number
  readonly contentType: string
  readonly dir: string
  readonly tracker = new ByteRangeTracker()

  private readonly url: string
  private readonly userAgent: string
  private readonly referrer?: string
  private readonly title: string
  private readonly maxAheadBytes: number
  private readonly keepBehindBytes: number
  private readonly resumeAheadBytes: number
  private readonly readStallTimeoutMs: number
  private readonly tailPinBlockIdx: number
  private readonly store: ChunkedBlockStore
  private readonly log?: (level: 'info' | 'warn' | 'error', message: string) => void

  private destroyed = false
  private fatalError: string | null = null
  private activeReads = 0
  private lastAccessAt = Date.now()

  // Playback cursor & worker coordination (STRICTLY 1 upstream fetch at a time)
  private mainStreamGen = 0
  private clientReadPos = 0
  private priorityJump: PriorityJump | null = null
  private workerPos = 0
  private workerRangeEnd = 0
  private workerIsPriority = false
  private lastWorkerProgressAt = 0
  private workerRunning = false
  private workerAbort: AbortController | null = null
  private workerIntentionalAbort = false
  private workerFinishedPromise: Promise<void> = Promise.resolve()
  private wakeResolvers: Array<() => void> = []
  private dataWaiters: Array<() => void> = []
  private activeClientAborts = new Set<AbortController>()
  private readonly readyPromise: Promise<void>

  constructor(
    input: VodBufferSourceInput,
    probe: ProbeInfo,
    dir: string,
    opts: {
      maxAheadBytes: number
      blockSizeBytes: number
      keepBehindBytes: number
      readStallTimeoutMs: number
      log?: (level: 'info' | 'warn' | 'error', message: string) => void
    }
  ) {
    this.key = input.key
    this.url = input.url
    this.userAgent = input.userAgent || 'tv2026'
    this.referrer = input.referrer
    this.title = input.title
    this.totalSize = probe.totalSize
    this.contentType = probe.contentType
    this.dir = dir
    this.maxAheadBytes = Math.max(256 * 1024, opts.maxAheadBytes)
    this.keepBehindBytes = Math.max(
      opts.blockSizeBytes,
      Math.min(opts.keepBehindBytes, Math.max(opts.blockSizeBytes, Math.floor(this.maxAheadBytes / 2)))
    )
    this.resumeAheadBytes = Math.floor(this.maxAheadBytes * DEFAULT_RESUME_AHEAD_RATIO)
    this.readStallTimeoutMs = Math.max(500, opts.readStallTimeoutMs)
    this.store = new ChunkedBlockStore(dir, opts.blockSizeBytes)
    const tailPinBytes = Math.min(
      TAIL_PIN_BYTES,
      Math.max(opts.blockSizeBytes, Math.floor(this.totalSize / 8))
    )
    this.tailPinBlockIdx = Math.floor(
      Math.max(0, this.totalSize - tailPinBytes) / opts.blockSizeBytes
    )
    this.log = opts.log

    this.readyPromise = this.initFirstBytes(probe.firstBytes)
  }

  private async initFirstBytes(firstBytes: Buffer | null): Promise<void> {
    if (this.destroyed) return
    if (firstBytes && firstBytes.length > 0) {
      try {
        await this.store.writeAt(0, firstBytes)
        this.tracker.add(0, firstBytes.length - 1)
      } catch (e) {
        this.fatalError = `Tampon VOD disque : ${sanitizeLogError(e)}`
        return
      }
    }
    this.startWorker()
  }

  getLastAccessAt(): number {
    return this.lastAccessAt
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  getBlockCount(): number {
    return this.store.getBlockCount()
  }

  private abortWorkerIntentionally(): void {
    if (this.workerAbort) {
      this.workerIntentionalAbort = true
      this.workerAbort.abort()
    }
  }

  /** Request prioritization of the background worker if `pos` is not yet cached. */
  private prioritizeOffset(pos: number, end: number, isTailProbe: boolean): void {
    if (this.destroyed || pos >= this.totalSize) return

    // If the worker previously gave up with a fatalError, allow a fresh request to wake & retry
    // (unless it was a disk error on this session).
    if (this.tracker.availableFrom(pos) > 0) {
      const ahead = this.tracker.nextMissingFrom(this.clientReadPos, this.totalSize) - this.clientReadPos
      if (ahead < this.resumeAheadBytes) {
        this.wakeWorker()
      }
      return
    }

    const now = Date.now()
    const workerStalled =
      this.workerRunning &&
      this.lastWorkerProgressAt > 0 &&
      now - this.lastWorkerProgressAt > STALL_REANCHOR_MS

    // If the worker is already smoothly heading to `pos` within 4 MiB, do NOT abort it!
    const nearWorker =
      this.workerRunning &&
      this.workerAbort !== null &&
      !workerStalled &&
      pos >= this.workerPos &&
      pos - this.workerPos <= REANCHOR_AHEAD_TOLERANCE_BYTES &&
      pos <= this.workerRangeEnd

    if (nearWorker && (!isTailProbe || this.workerIsPriority)) {
      return
    }

    // If the worker is already actively serving a priority jump/tail probe and isn't stalled,
    // avoid abort ping-pong from a concurrent request; let the short jump finish first.
    if (
      this.workerRunning &&
      this.workerAbort !== null &&
      this.workerIsPriority &&
      !workerStalled &&
      this.priorityJump &&
      now - this.priorityJump.requestedAt < 3000
    ) {
      if (isTailProbe && pos >= this.priorityJump.start && end <= this.priorityJump.end) {
        return
      }
      if (!isTailProbe) {
        // Sequential playback will automatically resume right after this short tail probe completes.
        return
      }
    }

    if (isTailProbe) {
      const cappedEnd = Math.min(this.totalSize - 1, Math.max(pos, Math.min(end, pos + 4 * 1024 * 1024 - 1)))
      this.priorityJump = { start: pos, end: cappedEnd, requestedAt: now }
    } else {
      // Main stream seek/resume: clear any stale priority jump and re-anchor sequential worker.
      this.priorityJump = null
    }

    this.abortWorkerIntentionally()
    this.wakeWorker()
  }

  private wakeWorker(): void {
    const list = this.wakeResolvers.splice(0)
    for (const fn of list) fn()
  }

  private notifyData(): void {
    const list = this.dataWaiters.splice(0)
    for (const fn of list) fn()
  }

  private waitForWake(): Promise<void> {
    return new Promise((resolve) => {
      if (this.destroyed) {
        resolve()
        return
      }
      this.wakeResolvers.push(resolve)
    })
  }

  private waitForData(signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (this.destroyed || signal.aborted) {
        resolve()
        return
      }
      const onEvent = (): void => {
        signal.removeEventListener('abort', onEvent)
        const idx = this.dataWaiters.indexOf(onEvent)
        if (idx >= 0) this.dataWaiters.splice(idx, 1)
        resolve()
      }
      this.dataWaiters.push(onEvent)
      signal.addEventListener('abort', onEvent, { once: true })
    })
  }

  private startWorker(): void {
    if (this.workerRunning || this.destroyed) return
    this.workerRunning = true
    this.workerFinishedPromise = this.workerLoop().finally(() => {
      this.workerRunning = false
      this.workerAbort = null
      this.workerIsPriority = false
      this.notifyData()
    })
  }

  private async readWithStallTimeout(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    abort: AbortController,
    onStall: () => void
  ): Promise<ReadableStreamReadResult<Uint8Array>> {
    let timer: ReturnType<typeof setTimeout> | null = null
    try {
      return await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
        timer = setTimeout(() => {
          onStall()
          abort.abort()
          reject(new Error(`Flux fournisseur figé (aucune donnée pendant ${Math.round(this.readStallTimeoutMs / 1000)} s)`))
        }, this.readStallTimeoutMs)
        timer.unref?.()
        reader.read().then(resolve, reject)
      })
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  private async workerLoop(): Promise<void> {
    let consecutiveErrors = 0

    while (!this.destroyed) {
      let target: number
      let rangeEnd: number
      let isPriority = false

      // 1. Honor explicit priority jump (e.g. MKV Cues / MP4 moov tail probe) regardless of file size.
      const pj = this.priorityJump
      if (pj) {
        const missing = this.tracker.nextMissingFrom(pj.start, Math.min(this.totalSize, pj.end + 1))
        if (missing > pj.end || missing >= this.totalSize) {
          this.priorityJump = null
          continue
        }
        target = missing
        rangeEnd = Math.min(this.totalSize - 1, pj.end)
        isPriority = true
      } else {
        // 2. Normal sequential read-ahead from `clientReadPos` up to `maxAheadBytes`.
        target = this.tracker.nextMissingFrom(this.clientReadPos, this.totalSize)
        const ahead = target - this.clientReadPos
        if (target >= this.totalSize || ahead >= this.maxAheadBytes) {
          await this.waitForWake()
          continue
        }
        rangeEnd = this.totalSize - 1
      }

      if (this.destroyed) break

      const abort = new AbortController()
      this.workerAbort = abort
      this.workerIntentionalAbort = false
      this.workerPos = target
      this.workerRangeEnd = rangeEnd
      this.workerIsPriority = isPriority
      this.lastWorkerProgressAt = Date.now()

      const headers: Record<string, string> = {
        'user-agent': this.userAgent,
        accept: '*/*',
        range: `bytes=${target}-${rangeEnd}`
      }
      if (this.referrer) headers.referer = this.referrer

      let cleanupAbort: (() => void) | null = null
      let bytesReadThisConn = 0
      let stalled = false
      try {
        const fetched = await fetchUpstreamSafe(this.url, 'GET', headers, abort.signal)
        cleanupAbort = fetched.cleanup
        const upstream = fetched.res

        if (this.destroyed || (abort.signal.aborted && this.workerIntentionalAbort)) {
          await upstream.body?.cancel().catch(() => undefined)
          continue
        }

        if (PERMANENT_HTTP_STATUSES.has(upstream.status)) {
          await upstream.body?.cancel().catch(() => undefined)
          throw new PermanentVodError(`HTTP ${upstream.status} du fournisseur`)
        }
        if (upstream.status === 200 && target > 0) {
          await upstream.body?.cancel().catch(() => undefined)
          throw new PermanentVodError('Le fournisseur a ignoré la requête Range (HTTP 200)')
        }
        if (upstream.status !== 206 && !(upstream.status === 200 && target === 0)) {
          await upstream.body?.cancel().catch(() => undefined)
          throw new Error(`HTTP ${upstream.status} du fournisseur`)
        }
        if (upstream.status === 206) {
          const cr = parseContentRangeHeader(upstream.headers.get('content-range'))
          if (cr && cr.start !== target) {
            await upstream.body?.cancel().catch(() => undefined)
            throw new PermanentVodError(
              `Content-Range incohérent du fournisseur (reçu ${cr.start}, attendu ${target})`
            )
          }
        }
        if (!upstream.body) {
          throw new Error('Réponse vide du fournisseur')
        }

        const reader = upstream.body.getReader()
        let writePos = target
        try {
          for (;;) {
            if (this.destroyed || abort.signal.aborted) break
            const { done, value } = await this.readWithStallTimeout(reader, abort, () => {
              stalled = true
            })
            if (done) break
            if (!value || value.length === 0) continue

            const remaining = rangeEnd - writePos + 1
            if (remaining <= 0) break
            const slice = value.length > remaining ? value.subarray(0, remaining) : value
            const buf = Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength)

            if (this.destroyed) break
            await this.store.writeAt(writePos, buf)
            this.tracker.add(writePos, writePos + buf.length - 1)
            writePos += buf.length
            this.workerPos = writePos
            this.lastWorkerProgressAt = Date.now()
            bytesReadThisConn += buf.length

            if (bytesReadThisConn >= 256 * 1024) {
              consecutiveErrors = 0
              this.fatalError = null
            }
            this.notifyData()

            // Stop pulling once we've filled `maxAheadBytes` ahead of the active playback cursor.
            if (!isPriority && writePos - this.clientReadPos >= this.maxAheadBytes) {
              this.workerIntentionalAbort = true
              abort.abort()
              break
            }
            if (writePos > rangeEnd) {
              break
            }

            // Skip over already-cached regions (e.g. after a -10s / -60s backward seek)
            // instead of re-downloading hundreds of MiB already on disk!
            const cachedAhead = this.tracker.availableFrom(writePos)
            if (cachedAhead > 0) {
              const nextGap = this.tracker.nextMissingFrom(writePos, this.totalSize)
              if (
                nextGap >= this.totalSize ||
                (isPriority && nextGap > rangeEnd) ||
                (!isPriority && nextGap - this.clientReadPos >= this.maxAheadBytes) ||
                nextGap - writePos >= 2 * 1024 * 1024
              ) {
                this.workerIntentionalAbort = true
                abort.abort()
                break
              }
            }
          }
        } finally {
          await reader.cancel().catch(() => undefined)
          reader.releaseLock()
        }

        if (isPriority && writePos > rangeEnd && this.priorityJump === pj) {
          this.priorityJump = null
          consecutiveErrors = 0
          continue
        }

        // Guard against premature clean EOF (server closes TCP with 0 or few bytes before rangeEnd):
        // never spin in a 0ms tight loop flooding the provider!
        if (!this.destroyed && !this.workerIntentionalAbort && !stalled && writePos <= rangeEnd) {
          if (bytesReadThisConn === 0) {
            throw new Error('Connexion fournisseur fermée prématurément (0 octet)')
          }
          if (bytesReadThisConn < 256 * 1024) {
            throw new Error(`Connexion fournisseur interrompue prématurément (${bytesReadThisConn} octets)`)
          }
        }
      } catch (e) {
        if (this.destroyed) break
        if (abort.signal.aborted && this.workerIntentionalAbort && !stalled) {
          continue
        }

        const msg = sanitizeLogError(e)

        // Fail fast on fatal disk errors or permanent HTTP errors (no 12-attempt 75s storm).
        if (isFatalDiskError(e) || e instanceof PermanentVodError) {
          this.fatalError = `Tampon VOD interrompu : ${msg}`
          this.log?.('warn', `Tampon VOD (${this.title}) arrêté : ${msg}`)
          this.notifyData()
          if (isFatalDiskError(e)) {
            break
          }
          await this.waitForWake()
          consecutiveErrors = 0
          this.fatalError = null
          continue
        }

        consecutiveErrors++
        if (consecutiveErrors > MAX_RECONNECT_ATTEMPTS) {
          this.fatalError = `Tampon VOD interrompu : ${msg}`
          this.log?.(
            'warn',
            `Tampon VOD (${this.title}) abandonné après ${MAX_RECONNECT_ATTEMPTS} essais : ${msg}`
          )
          this.notifyData()
          await this.waitForWake()
          consecutiveErrors = 0
          this.fatalError = null
          continue
        }
        const delayMs =
          RECONNECT_BACKOFF_MS[Math.min(consecutiveErrors - 1, RECONNECT_BACKOFF_MS.length - 1)]!
        this.log?.(
          'warn',
          `Tampon VOD (${this.title}) : reconnexion à ${Math.round(this.workerPos / 1048576)} Mo (essai ${consecutiveErrors}/${MAX_RECONNECT_ATTEMPTS}) — ${msg}`
        )
        await this.sleepOrWake(delayMs)
      } finally {
        cleanupAbort?.()
        if (this.workerAbort === abort) {
          this.workerAbort = null
          this.workerIsPriority = false
        }
      }
    }
  }

  private sleepOrWake(delayMs: number): Promise<void> {
    return new Promise<void>((resolve) => {
      if (this.destroyed) {
        resolve()
        return
      }
      const onWake = (): void => {
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => {
        const idx = this.wakeResolvers.indexOf(onWake)
        if (idx >= 0) this.wakeResolvers.splice(idx, 1)
        resolve()
      }, delayMs)
      timer.unref?.()
      this.wakeResolvers.push(onWake)
    })
  }

  private maybeEvictOldBlocks(): void {
    const keepFrom = this.clientReadPos - this.keepBehindBytes
    if (keepFrom <= 0) return
    const minKeepBlockIdx = Math.floor(keepFrom / this.store.blockSize)
    if (minKeepBlockIdx <= 0) return
    void this.store.evictBelow(minKeepBlockIdx, this.tailPinBlockIdx, this.tracker)
  }

  /** Serve a `HEAD` or `GET` (with optional `Range`) straight from the disk-backed buffer. */
  async serveRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    this.lastAccessAt = Date.now()
    await this.readyPromise
    if (this.destroyed || req.destroyed || res.destroyed || res.writableEnded) return

    const range = parseByteRange(req.headers.range, this.totalSize)
    if (range === 'invalid') {
      res.writeHead(416, {
        'Content-Range': `bytes */${this.totalSize}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': MEDIA_CSP,
        'X-Content-Type-Options': 'nosniff'
      })
      res.end()
      return
    }

    const start = range ? range.start : 0
    const end = range ? range.end : this.totalSize - 1
    const length = end - start + 1
    const status = range ? 206 : 200

    const outHeaders: Record<string, string> = {
      'Content-Type': this.contentType,
      'Content-Length': String(length),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': MEDIA_CSP,
      'X-Content-Type-Options': 'nosniff'
    }
    if (range) {
      outHeaders['Content-Range'] = `bytes ${start}-${end}/${this.totalSize}`
    }

    res.writeHead(status, outHeaders)
    if (req.method === 'HEAD') {
      res.end()
      return
    }

    // Tail metadata reads (MP4 moov / MKV Cues near EOF) shouldn't move the main sequential cursor.
    const maxTailWindow = Math.min(8 * 1024 * 1024, Math.floor(this.totalSize / 4))
    const maxTailLen = Math.min(4 * 1024 * 1024, Math.floor(this.totalSize / 4))
    const isTailProbe =
      maxTailWindow > 0 &&
      start > 0 &&
      start >= this.totalSize - maxTailWindow &&
      length <= maxTailLen

    let myStreamGen = 0
    if (!isTailProbe) {
      myStreamGen = ++this.mainStreamGen
      this.clientReadPos = start
      this.maybeEvictOldBlocks()
    }
    // Clear transient fatalError when a brand-new client request asks to resume/retry
    if (this.fatalError && !this.fatalError.startsWith('Tampon VOD disque')) {
      this.fatalError = null
      this.wakeWorker()
    }
    this.prioritizeOffset(start, end, isTailProbe)

    const clientAbort = new AbortController()
    this.activeClientAborts.add(clientAbort)
    const onClose = (): void => {
      if (!res.writableEnded) clientAbort.abort()
    }
    res.once('close', onClose)
    req.once('aborted', onClose)

    this.activeReads++
    const readBuf = Buffer.allocUnsafe(SERVE_CHUNK_BYTES)
    let cursor = start
    try {
      while (cursor <= end && !this.destroyed && !clientAbort.signal.aborted && !res.destroyed) {
        this.lastAccessAt = Date.now()
        const avail = this.tracker.availableFrom(cursor)
        if (avail <= 0) {
          if (this.fatalError) {
            if (!res.destroyed && !res.writableEnded) res.destroy()
            return
          }
          this.prioritizeOffset(cursor, end, isTailProbe)
          await this.waitForData(clientAbort.signal)
          continue
        }

        const toRead = Math.min(avail, end - cursor + 1, readBuf.length)
        if (this.destroyed) break
        const bytesRead = await this.store.readAt(readBuf, toRead, cursor)
        if (bytesRead <= 0) {
          // Block may have just been evicted or not flushed yet; re-prioritize and wait.
          if (this.destroyed) break
          this.prioritizeOffset(cursor, end, isTailProbe)
          await this.waitForData(clientAbort.signal)
          continue
        }

        const chunk = Buffer.from(readBuf.subarray(0, bytesRead))
        cursor += bytesRead
        if (!isTailProbe && myStreamGen === this.mainStreamGen) {
          this.clientReadPos = cursor
          this.maybeEvictOldBlocks()
          // Wake worker once read-ahead drops below 75% of maxAheadBytes (never touch priorityJump!).
          const ahead = this.tracker.nextMissingFrom(cursor, this.totalSize) - cursor
          if (ahead < this.resumeAheadBytes) {
            this.wakeWorker()
          }
        }

        if (res.destroyed || res.writableEnded || clientAbort.signal.aborted) break
        if (!res.write(chunk)) {
          await new Promise<void>((resolve) => {
            const onDone = (): void => {
              res.off('drain', onDone)
              res.off('close', onDone)
              res.off('error', onDone)
              clientAbort.signal.removeEventListener('abort', onDone)
              resolve()
            }
            if (clientAbort.signal.aborted || res.destroyed || res.writableEnded) {
              resolve()
              return
            }
            res.once('drain', onDone)
            res.once('close', onDone)
            res.once('error', onDone)
            clientAbort.signal.addEventListener('abort', onDone, { once: true })
          })
        }
      }

      // Only send clean EOF if we actually delivered the full promised Content-Length;
      // otherwise destroy the socket so the player knows the stream was truncated.
      if (!res.writableEnded && !res.destroyed) {
        if (cursor > end && !this.destroyed && !clientAbort.signal.aborted) {
          res.end()
        } else {
          res.destroy()
        }
      }
    } finally {
      this.activeReads = Math.max(0, this.activeReads - 1)
      this.activeClientAborts.delete(clientAbort)
      res.off('close', onClose)
      req.off('aborted', onClose)
    }
  }

  /** Async cleanup: abort worker & paused clients immediately, close block handles, delete temp dir. */
  async destroy(): Promise<void> {
    if (this.destroyed) return
    this.destroyed = true
    this.abortWorkerIntentionally()
    for (const c of this.activeClientAborts) c.abort()
    this.wakeWorker()
    this.notifyData()
    await this.readyPromise.catch(() => undefined)
    await this.workerFinishedPromise.catch(() => undefined)
    // Wait briefly for in-flight disk reads to unwind after clientAbort woke them.
    const deadline = Date.now() + 1000
    while (this.activeReads > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 15))
    }
    await this.store.closeAll()
    await rm(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(
      () => undefined
    )
  }

  /** Synchronous best-effort cleanup for Electron `before-quit`. */
  disposeSync(): void {
    this.destroyed = true
    this.abortWorkerIntentionally()
    for (const c of this.activeClientAborts) c.abort()
    this.wakeWorker()
    this.notifyData()
    this.store.closeAllSync()
    try {
      rmSync(this.dir, { recursive: true, force: true })
    } catch {
      // Windows may still hold an async I/O handle until process exits; startup sweep removes it.
    }
  }
}

export class VodBufferManager {
  private active: VodReadAheadSession | null = null
  private probing: {
    key: string
    gen: number
    abort: AbortController
    promise: Promise<{ kind: 'session'; session: VodReadAheadSession } | { kind: 'unsupported' | 'aborted' }>
  } | null = null
  private generation = 0
  private reaperTimer: ReturnType<typeof setInterval> | null = null

  private readonly maxAheadBytes: number
  private readonly blockSizeBytes: number
  private readonly keepBehindBytes: number
  private readonly idleTimeoutMs: number
  private readonly readStallTimeoutMs: number
  private readonly tmpRoot: string
  private readonly log?: (level: 'info' | 'warn' | 'error', message: string) => void
  private readonly onIdleReap?: () => void
  private readonly onActiveChange?: (active: boolean) => void
  private readonly isClientStillActive?: () => boolean

  constructor(opts: VodBufferManagerOptions = {}) {
    this.maxAheadBytes = opts.maxAheadBytes ?? DEFAULT_MAX_AHEAD_BYTES
    this.blockSizeBytes = opts.blockSizeBytes ?? DEFAULT_BLOCK_SIZE_BYTES
    this.keepBehindBytes = opts.keepBehindBytes ?? DEFAULT_KEEP_BEHIND_BYTES
    this.idleTimeoutMs = opts.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS
    this.readStallTimeoutMs = opts.readStallTimeoutMs ?? DEFAULT_READ_STALL_TIMEOUT_MS
    this.tmpRoot = opts.tmpRoot ?? tmpdir()
    this.log = opts.log
    this.onIdleReap = opts.onIdleReap
    this.onActiveChange = opts.onActiveChange
    this.isClientStillActive = opts.isClientStillActive
  }

  hasActiveSession(): boolean {
    return this.active !== null && !this.active.isDestroyed()
  }

  isProbing(): boolean {
    return this.probing !== null
  }

  getActiveKey(): string | null {
    return this.active && !this.active.isDestroyed() ? this.active.key : null
  }

  getActiveBlockCount(): number {
    return this.active && !this.active.isDestroyed() ? this.active.getBlockCount() : 0
  }

  private setActive(session: VodReadAheadSession | null): void {
    const wasActive = this.active !== null && !this.active.isDestroyed()
    this.active = session
    const isNowActive = this.active !== null && !this.active.isDestroyed()
    if (wasActive !== isNowActive) {
      this.onActiveChange?.(isNowActive)
    }
  }

  /**
   * Serve a remote VOD request through the read-ahead disk buffer.
   * Returns:
   *  - `'served'` if handled from the disk buffer
   *  - `'unsupported'` if upstream doesn't support byte ranges / Content-Length (caller may fall back to proxy)
   *  - `'aborted'` if cancelled by stopAll / preemption / movie switch (caller MUST NOT fall back to proxy!)
   */
  async tryServe(
    input: VodBufferSourceInput,
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<VodServeResult> {
    const outcome = await this.getOrCreateSession(input)
    if (outcome.kind !== 'session') return outcome.kind
    if (outcome.session.isDestroyed()) return 'aborted'
    await outcome.session.serveRequest(req, res)
    return 'served'
  }

  private async getOrCreateSession(
    input: VodBufferSourceInput
  ): Promise<{ kind: 'session'; session: VodReadAheadSession } | { kind: 'unsupported' | 'aborted' }> {
    if (this.active && !this.active.isDestroyed() && this.active.key === input.key) {
      return { kind: 'session', session: this.active }
    }
    if (this.probing && this.probing.key === input.key) {
      return this.probing.promise
    }

    // Switching to a different movie: claim generation & abort any previous probe synchronously
    // BEFORE awaiting old session cleanup so concurrent requests for `input.key` share this probe
    // and never spawn duplicate upstream connections!
    const myGen = ++this.generation
    if (this.probing) {
      this.probing.abort.abort()
      this.probing = null
    }

    const oldActive = this.active
    if (oldActive) {
      this.setActive(null)
    }

    const probeAbort = new AbortController()
    const probePromise = (async (): Promise<
      { kind: 'session'; session: VodReadAheadSession } | { kind: 'unsupported' | 'aborted' }
    > => {
      if (oldActive) {
        await oldActive.destroy()
      }
      if (myGen !== this.generation || probeAbort.signal.aborted) {
        return { kind: 'aborted' }
      }
      const created = await this.createSession(input, myGen, probeAbort.signal)
      if (created.kind !== 'session') {
        return created
      }
      if (myGen !== this.generation || probeAbort.signal.aborted) {
        await created.session.destroy()
        return { kind: 'aborted' }
      }
      this.setActive(created.session)
      this.ensureReaper()
      this.log?.(
        'info',
        `Tampon VOD actif pour « ${input.title} » (${Math.round(created.session.totalSize / 1048576)} Mo, pré-chargement ${Math.round(this.maxAheadBytes / 1048576)} Mo)`
      )
      return { kind: 'session', session: created.session }
    })()

    this.probing = { key: input.key, gen: myGen, abort: probeAbort, promise: probePromise }
    try {
      return await probePromise
    } finally {
      if (this.probing?.promise === probePromise) {
        this.probing = null
      }
    }
  }

  private async createSession(
    input: VodBufferSourceInput,
    myGen: number,
    signal: AbortSignal
  ): Promise<{ kind: 'session'; session: VodReadAheadSession } | { kind: 'unsupported' | 'aborted' }> {
    const headers: Record<string, string> = {
      'user-agent': input.userAgent || 'tv2026',
      accept: '*/*',
      range: 'bytes=0-0'
    }
    if (input.referrer) headers.referer = input.referrer

    let cleanupAbort: (() => void) | null = null
    try {
      const fetched = await fetchUpstreamSafe(input.url, 'GET', headers, signal)
      cleanupAbort = fetched.cleanup
      const upstream = fetched.res
      if (myGen !== this.generation || signal.aborted) {
        await upstream.body?.cancel().catch(() => undefined)
        return { kind: 'aborted' }
      }
      if (upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => undefined)
        return { kind: 'unsupported' }
      }
      const cr = parseContentRangeHeader(upstream.headers.get('content-range'))
      if (!cr || cr.start !== 0 || cr.total <= 0) {
        await upstream.body?.cancel().catch(() => undefined)
        return { kind: 'unsupported' }
      }
      const contentType = safeMediaContentType(
        upstream.headers.get('content-type'),
        input.fallbackExt
      )

      // Read bounded first chunk (never unbounded `arrayBuffer()` in case server ignores Range end)
      let firstBytes: Buffer | null = null
      if (upstream.body) {
        const reader = upstream.body.getReader()
        try {
          const { done, value } = await reader.read()
          if (!done && value && value.length > 0) {
            const take = Math.min(value.length, cr.end - cr.start + 1, PROBE_MAX_BYTES)
            firstBytes = Buffer.from(value.subarray(0, take))
          }
        } finally {
          await reader.cancel().catch(() => undefined)
          reader.releaseLock()
        }
      }
      if (myGen !== this.generation || signal.aborted) return { kind: 'aborted' }

      const dir = await mkdtemp(join(this.tmpRoot, VOD_BUF_TMP_PREFIX))
      await chmod(dir, 0o700).catch(() => undefined)
      if (myGen !== this.generation || signal.aborted) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined)
        return { kind: 'aborted' }
      }

      const session = new VodReadAheadSession(
        input,
        { totalSize: cr.total, contentType, firstBytes },
        dir,
        {
          maxAheadBytes: this.maxAheadBytes,
          blockSizeBytes: this.blockSizeBytes,
          keepBehindBytes: this.keepBehindBytes,
          readStallTimeoutMs: this.readStallTimeoutMs,
          log: this.log
        }
      )
      return { kind: 'session', session }
    } catch {
      return signal.aborted || myGen !== this.generation
        ? { kind: 'aborted' }
        : { kind: 'unsupported' }
    } finally {
      cleanupAbort?.()
    }
  }

  private ensureReaper(): void {
    if (this.reaperTimer) return
    this.reaperTimer = setInterval(() => {
      const cur = this.active
      if (!cur || cur.isDestroyed()) {
        if (this.reaperTimer) {
          clearInterval(this.reaperTimer)
          this.reaperTimer = null
        }
        return
      }
      const idleMs = Date.now() - cur.getLastAccessAt()
      if (idleMs > this.idleTimeoutMs && !this.isClientStillActive?.()) {
        this.log?.('info', 'Tampon VOD : nettoyage automatique après inactivité')
        this.stopAll()
        this.onIdleReap?.()
      }
    }, Math.min(REAP_INTERVAL_MS, Math.max(500, Math.floor(this.idleTimeoutMs / 3))))
    this.reaperTimer.unref?.()
  }

  stopAll(): void {
    this.generation++
    if (this.probing) {
      this.probing.abort.abort()
      this.probing = null
    }
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
    const cur = this.active
    this.setActive(null)
    if (cur) {
      void cur.destroy()
    }
  }

  disposeForShutdown(): void {
    this.generation++
    if (this.probing) {
      this.probing.abort.abort()
      this.probing = null
    }
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
    const cur = this.active
    this.setActive(null)
    if (cur) {
      cur.disposeSync()
    }
  }
}
