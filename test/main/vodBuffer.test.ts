import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ByteRangeTracker,
  VodBufferManager,
  cleanupOrphanVodBufferDirs,
  type VodServeResult
} from '../../src/main/remoteServer/vodBuffer'

async function waitUntil(pred: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (pred()) return
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error('waitUntil timed out')
}

interface MockUpstreamOptions {
  dropOnceAfterBytes?: number
  stallOnceAfterBytes?: number
  prematureZeroByteOnce?: boolean
  ignoreRange?: boolean
  probeDelayMs?: number
}

function startMockUpstream(
  data: Buffer,
  opts: MockUpstreamOptions = {}
): Promise<{ server: Server; url: string; getRequests: () => Array<string | undefined> }> {
  return new Promise((resolve) => {
    const seenRanges: Array<string | undefined> = []
    let droppedOnce = false
    let stalledOnce = false
    let zeroByteOnce = false
    const server = createServer((req, res) => {
      const rangeHeader = req.headers.range
      seenRanges.push(rangeHeader)

      if (opts.ignoreRange) {
        res.writeHead(200, {
          'Content-Type': 'video/x-matroska',
          'Content-Length': String(data.length)
        })
        res.end(data)
        return
      }

      const m = rangeHeader ? /^bytes=(\d+)-(\d*)$/.exec(rangeHeader) : null
      if (!m) {
        res.writeHead(200, {
          'Content-Type': 'video/x-matroska',
          'Content-Length': String(data.length),
          'Accept-Ranges': 'bytes'
        })
        res.end(data)
        return
      }
      const start = Number(m[1])
      const end = m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1
      const slice = data.subarray(start, end + 1)

      if (opts.probeDelayMs && start === 0 && end === 0) {
        const timer = setTimeout(() => {
          if (res.destroyed) return
          res.writeHead(206, {
            'Content-Type': 'video/x-matroska',
            'Content-Length': String(slice.length),
            'Content-Range': `bytes ${start}-${end}/${data.length}`,
            'Accept-Ranges': 'bytes'
          })
          res.end(slice)
        }, opts.probeDelayMs)
        req.once('close', () => clearTimeout(timer))
        return
      }

      // Simulate a premature clean EOF (chunked 0-byte response before rangeEnd) on first full fetch
      if (opts.prematureZeroByteOnce && !zeroByteOnce && slice.length > 1) {
        zeroByteOnce = true
        res.writeHead(206, {
          'Content-Type': 'video/x-matroska',
          'Content-Range': `bytes ${start}-${end}/${data.length}`,
          'Accept-Ranges': 'bytes'
        })
        res.end()
        return
      }

      res.writeHead(206, {
        'Content-Type': 'video/x-matroska',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${start}-${end}/${data.length}`,
        'Accept-Ranges': 'bytes'
      })

      // Simulate a half-open stalled TCP socket after sending initial chunk
      if (opts.stallOnceAfterBytes && !stalledOnce && slice.length > opts.stallOnceAfterBytes) {
        stalledOnce = true
        res.write(slice.subarray(0, opts.stallOnceAfterBytes))
        // Intentionally never end() — wait for client stall watchdog to abort
        return
      }

      // Simulate an abrupt mid-stream provider TCP drop (only on large GETs, not the 1-byte probe)
      if (opts.dropOnceAfterBytes && !droppedOnce && slice.length > opts.dropOnceAfterBytes) {
        droppedOnce = true
        res.write(slice.subarray(0, opts.dropOnceAfterBytes))
        setTimeout(() => res.destroy(), 10)
        return
      }
      res.end(slice)
    })
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port
      resolve({
        server,
        url: `http://127.0.0.1:${port}/movie.mkv`,
        getRequests: () => seenRanges
      })
    })
  })
}

function startProxyFrontend(
  manager: VodBufferManager,
  sourceUrl: string,
  key = 'default:movie:42',
  onResult?: (outcome: VodServeResult) => void
): Promise<{ server: Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      void manager
        .tryServe(
          {
            key,
            url: sourceUrl,
            fallbackExt: 'mkv',
            title: 'Test Movie'
          },
          req,
          res
        )
        .then((outcome) => {
          onResult?.(outcome)
          if (outcome === 'unsupported' && !res.headersSent) {
            res.writeHead(502)
            res.end()
          } else if (outcome === 'aborted' && !res.destroyed && !res.writableEnded) {
            res.destroy()
          }
        })
    })
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` })
    })
  })
}

describe('ByteRangeTracker', () => {
  it('merges overlapping/adjacent ranges and supports evicting old intervals', () => {
    const t = new ByteRangeTracker()
    t.add(0, 99)
    t.add(200, 299)
    expect(t.availableFrom(0)).toBe(100)
    expect(t.availableFrom(100)).toBe(0)
    expect(t.nextMissingFrom(0, 500)).toBe(100)

    t.add(100, 199)
    expect(t.availableFrom(0)).toBe(300)
    expect(t.nextMissingFrom(0, 500)).toBe(300)
    expect(t.totalDownloaded()).toBe(300)

    // Evict middle/prefix block [0..99] and [150..199]
    t.remove(0, 99)
    expect(t.availableFrom(0)).toBe(0)
    expect(t.availableFrom(100)).toBe(200)
    expect(t.totalDownloaded()).toBe(200)

    t.remove(150, 199)
    expect(t.availableFrom(100)).toBe(50)
    expect(t.availableFrom(150)).toBe(0)
    expect(t.availableFrom(200)).toBe(100)
    expect(t.totalDownloaded()).toBe(150)
  })
})

describe('VodBufferManager (PC disk read-ahead buffer)', () => {
  const cleanups: Array<() => Promise<void> | void> = []

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!
      await fn()
    }
  })

  it('continues buffering ahead during a client pause, handles MKV/MP4 tail probes without cancel storm, and serves byte-exact video', async () => {
    // 3 MiB deterministic payload (<= maxAheadBytes to also verify no <=512 MiB tail-probe storm!)
    const total = 3 * 1024 * 1024
    const payload = Buffer.allocUnsafe(total)
    for (let i = 0; i < total; i++) payload[i] = (i * 31 + (i >> 8)) & 0xff

    const tmpRoot = mkdtempSync(join(tmpdir(), 'tv2026-vodbuf-test-'))
    const upstream = await startMockUpstream(payload)
    const activeEvents: boolean[] = []
    const manager = new VodBufferManager({
      tmpRoot,
      maxAheadBytes: 4 * 1024 * 1024,
      onActiveChange: (active) => activeEvents.push(active)
    })
    const proxy = await startProxyFrontend(manager, upstream.url)
    // Register in reverse LIFO order: stop manager first, close servers, remove tmpRoot last!
    cleanups.push(
      () => rmSync(tmpRoot, { recursive: true, force: true }),
      () => new Promise<void>((r) => upstream.server.close(() => r())),
      () => new Promise<void>((r) => proxy.server.close(() => r())),
      () => manager.stopAll()
    )

    // 1. Client reads first 64 KiB, then pauses!
    const r1 = await fetch(`${proxy.baseUrl}/media`, {
      headers: { Range: 'bytes=0-65535' }
    })
    expect(r1.status).toBe(206)
    expect(r1.headers.get('content-range')).toBe(`bytes 0-65535/${total}`)
    expect(r1.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    const buf1 = Buffer.from(await r1.arrayBuffer())
    expect(buf1.equals(payload.subarray(0, 65536))).toBe(true)
    expect(activeEvents).toEqual([true])

    // 2. Client sends MKV/MP4 tail metadata probe (last 32 KiB) right away (even on <=512 MiB file)
    const tailStart = total - 32768
    const rTail = await fetch(`${proxy.baseUrl}/media`, {
      headers: { Range: `bytes=${tailStart}-${total - 1}` }
    })
    expect(rTail.status).toBe(206)
    const bufTail = Buffer.from(await rTail.arrayBuffer())
    expect(bufTail.equals(payload.subarray(tailStart))).toBe(true)

    // 3. Client resumes and reads full remainder from 65536 to EOF — served cleanly from local PC disk!
    const rRest = await fetch(`${proxy.baseUrl}/media`, {
      headers: { Range: `bytes=65536-${total - 1}` }
    })
    expect(rRest.status).toBe(206)
    const bufRest = Buffer.from(await rRest.arrayBuffer())
    expect(bufRest.equals(payload.subarray(65536))).toBe(true)
    // Strictly bounded upstream request count (probe + initial + optional tail jump, NO cancel storm!)
    expect(upstream.getRequests().length).toBeLessThanOrEqual(4)

    // 4. Stopping removes the temp directory cleanly and notifies onActiveChange(false)
    manager.stopAll()
    await waitUntil(() => readdirSync(tmpRoot).length === 0)
    expect(activeEvents).toEqual([true, false])
  })

  it('evicts old watched blocks on disk to keep storage strictly bounded (no NTFS sparse growth)', async () => {
    // 2 MiB file with 256 KiB blocks (8 blocks total) and 256 KiB keep-behind
    const total = 2 * 1024 * 1024
    const payload = Buffer.allocUnsafe(total)
    for (let i = 0; i < total; i++) payload[i] = (i * 13 + 3) & 0xff

    const tmpRoot = mkdtempSync(join(tmpdir(), 'tv2026-vodbuf-evict-'))
    const upstream = await startMockUpstream(payload)
    const manager = new VodBufferManager({
      tmpRoot,
      blockSizeBytes: 256 * 1024,
      keepBehindBytes: 256 * 1024,
      maxAheadBytes: 512 * 1024
    })
    const proxy = await startProxyFrontend(manager, upstream.url, 'default:movie:evict')
    cleanups.push(
      () => rmSync(tmpRoot, { recursive: true, force: true }),
      () => new Promise<void>((r) => upstream.server.close(() => r())),
      () => new Promise<void>((r) => proxy.server.close(() => r())),
      () => manager.stopAll()
    )

    // Stream the entire 2 MiB sequentially
    const res = await fetch(`${proxy.baseUrl}/media`)
    expect(res.status).toBe(200)
    const received = Buffer.from(await res.arrayBuffer())
    expect(received.equals(payload)).toBe(true)

    // After reading to EOF, early blocks (blk_0..blk_5) must have been evicted on disk!
    await waitUntil(() => manager.getActiveBlockCount() <= 3)
    expect(manager.getActiveBlockCount()).toBeLessThanOrEqual(3)
  })

  it('transparently reconnects upstream after a mid-stream CDN drop without interrupting client playback', async () => {
    const total = 1536 * 1024 // 1.5 MiB
    const payload = Buffer.allocUnsafe(total)
    for (let i = 0; i < total; i++) payload[i] = (i * 17 + 7) & 0xff

    const tmpRoot = mkdtempSync(join(tmpdir(), 'tv2026-vodbuf-drop-'))
    const upstream = await startMockUpstream(payload, { dropOnceAfterBytes: 512 * 1024 })
    const manager = new VodBufferManager({ tmpRoot, maxAheadBytes: 4 * 1024 * 1024 })
    const proxy = await startProxyFrontend(manager, upstream.url, 'default:movie:99')
    cleanups.push(
      () => rmSync(tmpRoot, { recursive: true, force: true }),
      () => new Promise<void>((r) => upstream.server.close(() => r())),
      () => new Promise<void>((r) => proxy.server.close(() => r())),
      () => manager.stopAll()
    )

    // Client requests the entire 1.5 MiB in ONE continuous GET while upstream drops at 512 KiB!
    const res = await fetch(`${proxy.baseUrl}/media`)
    expect(res.status).toBe(200)
    const received = Buffer.from(await res.arrayBuffer())
    expect(received.length).toBe(total)
    expect(received.equals(payload)).toBe(true)
    expect(upstream.getRequests().length).toBeGreaterThanOrEqual(3)
  })

  it('recovers from a half-open stalled upstream socket via the read stall watchdog', async () => {
    const total = 512 * 1024
    const payload = Buffer.allocUnsafe(total)
    for (let i = 0; i < total; i++) payload[i] = (i * 7 + 11) & 0xff

    const tmpRoot = mkdtempSync(join(tmpdir(), 'tv2026-vodbuf-stall-'))
    const upstream = await startMockUpstream(payload, { stallOnceAfterBytes: 128 * 1024 })
    const manager = new VodBufferManager({
      tmpRoot,
      maxAheadBytes: 1024 * 1024,
      readStallTimeoutMs: 500
    })
    const proxy = await startProxyFrontend(manager, upstream.url, 'default:movie:stall')
    cleanups.push(
      () => rmSync(tmpRoot, { recursive: true, force: true }),
      () => new Promise<void>((r) => upstream.server.close(() => r())),
      () => new Promise<void>((r) => proxy.server.close(() => r())),
      () => manager.stopAll()
    )

    const res = await fetch(`${proxy.baseUrl}/media`)
    expect(res.status).toBe(200)
    const received = Buffer.from(await res.arrayBuffer())
    expect(received.equals(payload)).toBe(true)
    expect(upstream.getRequests().length).toBeGreaterThanOrEqual(3)
  })

  it('backs off cleanly on premature 0-byte EOF instead of spinning in a 0ms flood', async () => {
    const total = 512 * 1024
    const payload = Buffer.allocUnsafe(total)
    for (let i = 0; i < total; i++) payload[i] = (i * 19 + 5) & 0xff

    const tmpRoot = mkdtempSync(join(tmpdir(), 'tv2026-vodbuf-eof-'))
    const upstream = await startMockUpstream(payload, { prematureZeroByteOnce: true })
    const manager = new VodBufferManager({ tmpRoot, maxAheadBytes: 1024 * 1024 })
    const proxy = await startProxyFrontend(manager, upstream.url, 'default:movie:eof')
    cleanups.push(
      () => rmSync(tmpRoot, { recursive: true, force: true }),
      () => new Promise<void>((r) => upstream.server.close(() => r())),
      () => new Promise<void>((r) => proxy.server.close(() => r())),
      () => manager.stopAll()
    )

    const res = await fetch(`${proxy.baseUrl}/media`)
    expect(res.status).toBe(200)
    const received = Buffer.from(await res.arrayBuffer())
    expect(received.equals(payload)).toBe(true)
    // Probe + 0-byte premature EOF + 1 clean retry = exactly 3 requests
    expect(upstream.getRequests().length).toBe(3)
  })

  it('distinguishes unsupported upstreams from aborted probes (so stopAll never falls back to direct proxy)', async () => {
    const payload = Buffer.alloc(64 * 1024, 0xab)
    const tmpRoot = mkdtempSync(join(tmpdir(), 'tv2026-vodbuf-outcome-'))

    // 1. Upstream ignoring Range -> 'unsupported'
    const noRangeUpstream = await startMockUpstream(payload, { ignoreRange: true })
    const outcomes: VodServeResult[] = []
    const mgr1 = new VodBufferManager({ tmpRoot })
    const proxy1 = await startProxyFrontend(mgr1, noRangeUpstream.url, 'k1', (o) => outcomes.push(o))
    cleanups.push(
      () => rmSync(tmpRoot, { recursive: true, force: true }),
      () => new Promise<void>((r) => noRangeUpstream.server.close(() => r())),
      () => new Promise<void>((r) => proxy1.server.close(() => r())),
      () => mgr1.stopAll()
    )

    const r1 = await fetch(`${proxy1.baseUrl}/media`)
    expect(r1.status).toBe(502)
    expect(outcomes).toEqual(['unsupported'])

    // 2. stopAll() during slow probe -> 'aborted' (and isProbing() reports true while in-flight)
    const slowUpstream = await startMockUpstream(payload, { probeDelayMs: 500 })
    const outcomes2: VodServeResult[] = []
    const mgr2 = new VodBufferManager({ tmpRoot })
    const proxy2 = await startProxyFrontend(mgr2, slowUpstream.url, 'k2', (o) => outcomes2.push(o))
    cleanups.push(
      () => new Promise<void>((r) => slowUpstream.server.close(() => r())),
      () => new Promise<void>((r) => proxy2.server.close(() => r())),
      () => mgr2.stopAll()
    )

    const reqPromise = fetch(`${proxy2.baseUrl}/media`).catch(() => null)
    await waitUntil(() => mgr2.isProbing())
    expect(mgr2.isProbing()).toBe(true)
    mgr2.stopAll()
    await reqPromise
    await waitUntil(() => outcomes2.length === 1)
    expect(outcomes2).toEqual(['aborted'])
    expect(mgr2.isProbing()).toBe(false)
  })

  it('sweeps orphaned tv2026-vodbuf-* temp directories on startup', () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), 'tv2026-vodbuf-sweep-'))
    const orphan = join(tmpRoot, 'tv2026-vodbuf-old123')
    const unrelated = join(tmpRoot, 'other-dir')
    mkdirSync(orphan)
    mkdirSync(unrelated)
    try {
      cleanupOrphanVodBufferDirs(tmpRoot)
      expect(existsSync(orphan)).toBe(false)
      expect(existsSync(unrelated)).toBe(true)
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true })
    }
  })
})
