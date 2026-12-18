/**
 * Disk-backed read-ahead VOD buffer for remote LAN playback (Samsung TV / phone VLC).
 *
 * Why this exists:
 *  - Samsung TV's AVPlay only buffers ~15–30 seconds in TV RAM and stops reading TCP
 *    the moment you press Pause. Many IPTV CDNs drop idle or long-lived (~30 min) TCP
 *    connections, causing abrupt cuts when resuming or mid-movie.
 *  - This module keeps ONE sequential background upstream reader writing ahead into a
 *    sparse temp file (`0o700` dir under `os.tmpdir()`) up to `maxAheadBytes` (default
 *    512 MiB ≈ 8–17 min of 1080p ahead of playback — even while the TV is paused!).
 *  - All TV/phone HTTP Range requests (`HEAD`, `200`, `206`, MKV/MP4 tail-metadata probes,
 *    seeks) are served straight from the local PC disk at full LAN speed.
 *  - If the upstream IPTV CDN drops mid-movie, the background worker silently reconnects
 *    with `Range: bytes=<offset>-` while the TV continues reading from the local disk
 *    buffer with ZERO stutter or interruption.
 *  - Strict single-connection guarantee: at most ONE upstream HTTP connection is open
 *    at any time, and switching movies / stopping / PC playback preemption immediately
 *    aborts the worker and deletes the temp directory.
 */
import { readdirSync, rmSync } from 'fs'
import { chmod, mkdtemp, open, rm, type FileHandle } from 'fs/promises'
import type { IncomingMessage, ServerResponse } from 'http'
import { tmpdir } from 'os'
import { join } from 'path'
import { scrubSecrets } from '../log/scrub'
import { fetchUpstreamSafe, parseByteRange, safeMediaContentType } from './mediaStream'

const VOD_BUF_TMP_PREFIX = 'tv2026-vodbuf-'
const DEFAULT_MAX_AHEAD_BYTES = 512 * 1024 * 1024 // 512 MiB ahead of playback cursor
const DEFAULT_RESUME_AHEAD_RATIO = 0.75 // Resume pulling once ahead drops below 384 MiB
const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1000 // 15 min idle (covers long TV pauses)
const REAP_INTERVAL_MS = 30_000
const SERVE_CHUNK_BYTES = 256 * 1024
const REANCHOR_AHEAD_TOLERANCE_BYTES = 4 * 1024 * 1024 // Don't abort worker if seek is <= 4 MiB ahead
const MAX_RECONNECT_ATTEMPTS = 12
const RECONNECT_BACKOFF_MS = [1000, 2000, 3000, 5000, 8000]
const MEDIA_CSP = "default-src 'none'; sandbox"

/** Sorted, merged, inclusive byte intervals already written to disk. */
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

  /** Total bytes downloaded across all intervals (for diagnostics/tests). */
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
  idleTimeoutMs?: number
  tmpRoot?: string
  log?: (level: 'info' | 'warn' | 'error', message: string) => void
  onIdleReap?: () => void
  isClientStillActive?: () => boolean
}

interface ProbeInfo {
  totalSize: number
  contentType: string
  firstByte: Buffer | null
}

/** Parse `bytes 0-0/123456` → `123456`, or null if unknown (`*` / malformed). */
function parseTotalFromContentRange(header: string | null): number | null {
  if (!header) return null
  const m = /^bytes\s+\d+-\d+\/(\d+)$/i.exec(header.trim())
  if (!m?.[1]) return null
  const n = Number(m[1])
  return Number.isSafeInteger(n) && n > 0 ? n : null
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

class VodReadAheadSession {
  readonly key: string
  readonly totalSize: number
  readonly contentType: string
  readonly dir: string
  readonly filePath: string
  readonly tracker = new ByteRangeTracker()

  private readonly url: string
  private readonly userAgent: string
  private readonly referrer?: string
  private readonly title: string
  private readonly maxAheadBytes: number
  private readonly resumeAheadBytes: number
  private readonly log?: (level: 'info' | 'warn' | 'error', message: string) => void

  private fh: FileHandle | null = null
  private destroyed = false
  private fatalError: string | null = null
  private activeReads = 0
  private lastAccessAt = Date.now()

  // Playback cursor & worker coordination (STRICTLY 1 upstream fetch at a time)
  private clientReadPos = 0
  private desiredPos = 0
  private workerPos = 0
  private workerRunning = false
  private workerAbort: AbortController | null = null
  private workerFinishedPromise: Promise<void> = Promise.resolve()
  private wakeResolvers: Array<() => void> = []
  private dataWaiters: Array<() => void> = []
  private readonly readyPromise: Promise<void>

  constructor(
    input: VodBufferSourceInput,
    probe: ProbeInfo,
    dir: string,
    opts: { maxAheadBytes: number; log?: (level: 'info' | 'warn' | 'error', message: string) => void }
  ) {
    this.key = input.key
    this.url = input.url
    this.userAgent = input.userAgent || 'tv2026'
    this.referrer = input.referrer
    this.title = input.title
    this.totalSize = probe.totalSize
    this.contentType = probe.contentType
    this.dir = dir
    this.filePath = join(dir, 'buffer.bin')
    this.maxAheadBytes = Math.max(2 * 1024 * 1024, opts.maxAheadBytes)
    this.resumeAheadBytes = Math.floor(this.maxAheadBytes * DEFAULT_RESUME_AHEAD_RATIO)
    this.log = opts.log

    this.readyPromise = this.initFile(probe.firstByte)
  }

  private async initFile(firstByte: Buffer | null): Promise<void> {
    const fh = await open(this.filePath, 'w+')
    if (this.destroyed) {
      await fh.close().catch(() => undefined)
      return
    }
    this.fh = fh
    if (firstByte && firstByte.length > 0) {
      await fh.write(firstByte, 0, firstByte.length, 0)
      this.tracker.add(0, firstByte.length - 1)
    }
    this.startWorker()
  }

  getLastAccessAt(): number {
    return this.lastAccessAt
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  /** Request a jump/prioritization of the background worker if `pos` is not near its cursor. */
  private prioritizeOffset(pos: number, isTailProbe: boolean): void {
    if (this.destroyed || pos >= this.totalSize) return
    if (this.tracker.availableFrom(pos) > 0) {
      // Data is already on disk; still wake worker if read-ahead dropped below resume threshold.
      const ahead = this.tracker.nextMissingFrom(this.clientReadPos, this.totalSize) - this.clientReadPos
      if (ahead < this.resumeAheadBytes) {
        this.desiredPos = this.clientReadPos
        this.wakeWorker()
      }
      return
    }
    const nearWorker =
      this.workerRunning &&
      this.workerAbort !== null &&
      pos >= this.workerPos &&
      pos - this.workerPos <= REANCHOR_AHEAD_TOLERANCE_BYTES
    if (nearWorker && !isTailProbe) {
      return
    }
    this.desiredPos = pos
    if (this.workerAbort) {
      this.workerAbort.abort()
    }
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
      this.notifyData()
    })
  }

  private async workerLoop(): Promise<void> {
    let consecutiveErrors = 0

    while (!this.destroyed) {
      // Decide next missing byte to fetch:
      // 1. Honor explicit client jump (`desiredPos`) if still missing.
      // 2. Otherwise read ahead sequentially from `clientReadPos` up to `maxAheadBytes`.
      let target = this.tracker.nextMissingFrom(this.desiredPos, this.totalSize)
      const isJump =
        target < this.totalSize &&
        (target < this.clientReadPos || target > this.clientReadPos + this.maxAheadBytes)

      if (!isJump) {
        target = this.tracker.nextMissingFrom(this.clientReadPos, this.totalSize)
        const ahead = target - this.clientReadPos
        if (target >= this.totalSize || ahead >= this.maxAheadBytes) {
          // Buffer full (512 MiB ahead!) or EOF reached: close upstream socket & sleep.
          await this.waitForWake()
          continue
        }
      }

      if (this.destroyed) break

      // If this is a tail metadata probe (within last 2 MiB), cap range to EOF;
      // otherwise open-ended Range from `target` until we hit `maxAheadBytes` or re-anchor.
      const rangeEnd = isJump
        ? Math.min(this.totalSize - 1, target + 2 * 1024 * 1024 - 1)
        : this.totalSize - 1

      const abort = new AbortController()
      this.workerAbort = abort
      this.workerPos = target

      const headers: Record<string, string> = {
        'user-agent': this.userAgent,
        accept: '*/*',
        range: `bytes=${target}-${rangeEnd}`
      }
      if (this.referrer) headers.referer = this.referrer

      let cleanupAbort: (() => void) | null = null
      let bytesReadThisConn = 0
      try {
        const fetched = await fetchUpstreamSafe(this.url, 'GET', headers, abort.signal)
        cleanupAbort = fetched.cleanup
        const upstream = fetched.res

        if (this.destroyed || abort.signal.aborted) {
          await upstream.body?.cancel().catch(() => undefined)
          continue
        }

        if (upstream.status !== 206 && !(upstream.status === 200 && target === 0)) {
          await upstream.body?.cancel().catch(() => undefined)
          throw new Error(`HTTP ${upstream.status} du fournisseur`)
        }
        if (!upstream.body) {
          throw new Error('Réponse vide du fournisseur')
        }

        const reader = upstream.body.getReader()
        let writePos = target
        try {
          for (;;) {
            if (this.destroyed || abort.signal.aborted) break
            const { done, value } = await reader.read()
            if (done) break
            if (!value || value.length === 0) continue

            const remaining = rangeEnd - writePos + 1
            if (remaining <= 0) break
            const slice = value.length > remaining ? value.subarray(0, remaining) : value
            const buf = Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength)

            if (!this.fh || this.destroyed) break
            await this.fh.write(buf, 0, buf.length, writePos)
            this.tracker.add(writePos, writePos + buf.length - 1)
            writePos += buf.length
            this.workerPos = writePos
            bytesReadThisConn += buf.length

            if (bytesReadThisConn >= 256 * 1024) {
              consecutiveErrors = 0
              this.fatalError = null
            }
            this.notifyData()

            // Stop pulling once we've filled `maxAheadBytes` ahead of the active playback cursor
            if (!isJump && writePos - this.clientReadPos >= this.maxAheadBytes) {
              abort.abort()
              break
            }
            if (writePos > rangeEnd) {
              break
            }
          }
        } finally {
          await reader.cancel().catch(() => undefined)
          reader.releaseLock()
        }

        if (isJump && writePos > rangeEnd) {
          // Tail probe finished cleanly: return to reading ahead from main playback cursor!
          this.desiredPos = this.clientReadPos
        }
      } catch (e) {
        if (this.destroyed) break
        if (abort.signal.aborted) {
          // Intentional re-anchor or buffer-full pause — loop immediately!
          continue
        }
        consecutiveErrors++
        const msg = scrubSecrets(e instanceof Error ? e.message : String(e))
        if (consecutiveErrors > MAX_RECONNECT_ATTEMPTS) {
          this.fatalError = `Tampon VOD interrompu : ${msg}`
          this.log?.('warn', `Tampon VOD (${this.title}) abandonné après ${MAX_RECONNECT_ATTEMPTS} essais : ${msg}`)
          this.notifyData()
          // Wait until a fresh client request wakes us up to retry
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
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, delayMs)
          t.unref?.()
          this.wakeResolvers.push(() => {
            clearTimeout(t)
            resolve()
          })
        })
      } finally {
        cleanupAbort?.()
        if (this.workerAbort === abort) this.workerAbort = null
      }
    }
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

    // Small tail reads (MP4 moov / MKV Cues at EOF) shouldn't move the main sequential cursor.
    const isTailProbe =
      start > Math.max(0, this.totalSize - 4 * 1024 * 1024) && length <= 2 * 1024 * 1024
    if (!isTailProbe) {
      this.clientReadPos = start
    }
    this.prioritizeOffset(start, isTailProbe)

    const clientAbort = new AbortController()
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
          this.prioritizeOffset(cursor, isTailProbe)
          await this.waitForData(clientAbort.signal)
          continue
        }

        const toRead = Math.min(avail, end - cursor + 1, readBuf.length)
        if (!this.fh || this.destroyed) return
        const { bytesRead } = await this.fh.read(readBuf, 0, toRead, cursor)
        if (bytesRead <= 0) {
          await this.waitForData(clientAbort.signal)
          continue
        }

        const chunk = Buffer.from(readBuf.subarray(0, bytesRead))
        cursor += bytesRead
        if (!isTailProbe) {
          this.clientReadPos = cursor
          // Wake worker once read-ahead drops below 75% of maxAheadBytes
          const ahead = this.tracker.nextMissingFrom(cursor, this.totalSize) - cursor
          if (ahead < this.resumeAheadBytes) {
            this.desiredPos = cursor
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
      if (!res.writableEnded && !res.destroyed && !clientAbort.signal.aborted) {
        res.end()
      }
    } finally {
      this.activeReads = Math.max(0, this.activeReads - 1)
      res.off('close', onClose)
      req.off('aborted', onClose)
    }
  }

  /** Async cleanup: stop worker, wait for active disk reads, close file, delete temp dir. */
  async destroy(): Promise<void> {
    if (this.destroyed) return
    this.destroyed = true
    this.workerAbort?.abort()
    this.wakeWorker()
    this.notifyData()
    await this.readyPromise.catch(() => undefined)
    await this.workerFinishedPromise.catch(() => undefined)
    // Brief wait for any active client read to finish its current fh.read before closing fd.
    const deadline = Date.now() + 2000
    while (this.activeReads > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25))
    }
    const fh = this.fh
    this.fh = null
    if (fh) {
      await fh.close().catch(() => undefined)
    }
    await rm(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(
      () => undefined
    )
  }

  /** Synchronous best-effort cleanup for Electron `before-quit`. */
  disposeSync(): void {
    this.destroyed = true
    this.workerAbort?.abort()
    this.wakeWorker()
    this.notifyData()
    try {
      rmSync(this.dir, { recursive: true, force: true })
    } catch {
      // Windows may keep open fd until process exits; startup sweep removes it.
    }
  }
}

export class VodBufferManager {
  private active: VodReadAheadSession | null = null
  private probing: { key: string; promise: Promise<VodReadAheadSession | null> } | null = null
  private generation = 0
  private reaperTimer: ReturnType<typeof setInterval> | null = null

  private readonly maxAheadBytes: number
  private readonly idleTimeoutMs: number
  private readonly tmpRoot: string
  private readonly log?: (level: 'info' | 'warn' | 'error', message: string) => void
  private readonly onIdleReap?: () => void
  private readonly isClientStillActive?: () => boolean

  constructor(opts: VodBufferManagerOptions = {}) {
    this.maxAheadBytes = opts.maxAheadBytes ?? DEFAULT_MAX_AHEAD_BYTES
    this.idleTimeoutMs = opts.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS
    this.tmpRoot = opts.tmpRoot ?? tmpdir()
    this.log = opts.log
    this.onIdleReap = opts.onIdleReap
    this.isClientStillActive = opts.isClientStillActive
  }

  hasActiveSession(): boolean {
    return this.active !== null && !this.active.isDestroyed()
  }

  getActiveKey(): string | null {
    return this.active && !this.active.isDestroyed() ? this.active.key : null
  }

  /**
   * Serve a remote VOD request through the read-ahead disk buffer.
   * Returns `true` if handled, or `false` if upstream doesn't support byte ranges / Content-Length
   * (caller should fall back to direct `proxyUpstreamMedia`).
   */
  async tryServe(
    input: VodBufferSourceInput,
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<boolean> {
    const session = await this.getOrCreateSession(input)
    if (!session || session.isDestroyed()) return false
    await session.serveRequest(req, res)
    return true
  }

  private async getOrCreateSession(
    input: VodBufferSourceInput
  ): Promise<VodReadAheadSession | null> {
    if (this.active && !this.active.isDestroyed() && this.active.key === input.key) {
      return this.active
    }
    if (this.probing && this.probing.key === input.key) {
      return this.probing.promise
    }

    // Switching to a different movie: immediately stop the previous buffer first (1-connection rule!)
    if (this.active) {
      const old = this.active
      this.active = null
      await old.destroy()
    }

    const myGen = ++this.generation
    const probePromise = this.createSession(input, myGen)
    this.probing = { key: input.key, promise: probePromise }
    try {
      const created = await probePromise
      if (this.probing?.promise === probePromise) this.probing = null
      if (!created) return null
      if (myGen !== this.generation) {
        await created.destroy()
        return null
      }
      this.active = created
      this.ensureReaper()
      this.log?.(
        'info',
        `Tampon VOD actif pour « ${input.title} » (${Math.round(created.totalSize / 1048576)} Mo, pré-chargement ${Math.round(this.maxAheadBytes / 1048576)} Mo)`
      )
      return created
    } catch {
      if (this.probing?.promise === probePromise) this.probing = null
      return null
    }
  }

  private async createSession(
    input: VodBufferSourceInput,
    myGen: number
  ): Promise<VodReadAheadSession | null> {
    const abort = new AbortController()
    const headers: Record<string, string> = {
      'user-agent': input.userAgent || 'tv2026',
      accept: '*/*',
      range: 'bytes=0-0'
    }
    if (input.referrer) headers.referer = input.referrer

    let cleanupAbort: (() => void) | null = null
    try {
      const fetched = await fetchUpstreamSafe(input.url, 'GET', headers, abort.signal)
      cleanupAbort = fetched.cleanup
      const upstream = fetched.res
      if (myGen !== this.generation) {
        await upstream.body?.cancel().catch(() => undefined)
        return null
      }
      if (upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => undefined)
        return null
      }
      const totalSize = parseTotalFromContentRange(upstream.headers.get('content-range'))
      if (!totalSize || totalSize <= 0) {
        await upstream.body?.cancel().catch(() => undefined)
        return null
      }
      const contentType = safeMediaContentType(
        upstream.headers.get('content-type'),
        input.fallbackExt
      )
      const firstArr = await upstream.arrayBuffer().catch(() => null)
      const firstByte = firstArr && firstArr.byteLength > 0 ? Buffer.from(firstArr) : null
      if (myGen !== this.generation) return null

      const dir = await mkdtemp(join(this.tmpRoot, VOD_BUF_TMP_PREFIX))
      await chmod(dir, 0o700).catch(() => undefined)
      if (myGen !== this.generation) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined)
        return null
      }

      return new VodReadAheadSession(
        input,
        { totalSize, contentType, firstByte },
        dir,
        { maxAheadBytes: this.maxAheadBytes, log: this.log }
      )
    } catch {
      return null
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
    this.probing = null
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
    const cur = this.active
    this.active = null
    if (cur) {
      void cur.destroy()
    }
  }

  disposeForShutdown(): void {
    this.generation++
    this.probing = null
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
    const cur = this.active
    this.active = null
    if (cur) {
      cur.disposeSync()
    }
  }
}
