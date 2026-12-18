import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ByteRangeTracker,
  VodBufferManager,
  cleanupOrphanVodBufferDirs
} from '../../src/main/remoteServer/vodBuffer'

function startMockUpstream(
  data: Buffer,
  opts: { dropOnceAfterBytes?: number } = {}
): Promise<{ server: Server; url: string; getRequests: () => Array<string | undefined> }> {
  return new Promise((resolve) => {
    const seenRanges: Array<string | undefined> = []
    let droppedOnce = false
    const server = createServer((req, res) => {
      const rangeHeader = req.headers.range
      seenRanges.push(rangeHeader)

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
      res.writeHead(206, {
        'Content-Type': 'video/x-matroska',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${start}-${end}/${data.length}`,
        'Accept-Ranges': 'bytes'
      })

      // Simulate an abrupt mid-stream provider TCP drop (only on large GETs, not the 1-byte probe)
      if (
        opts.dropOnceAfterBytes &&
        !droppedOnce &&
        slice.length > opts.dropOnceAfterBytes
      ) {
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
  key = 'default:movie:42'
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
        .then((handled) => {
          if (!handled && !res.headersSent) {
            res.writeHead(502)
            res.end()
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
  it('merges overlapping and adjacent ranges accurately', () => {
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

  it('continues buffering ahead during a client pause, handles MKV/MP4 tail probes, and serves byte-exact video', async () => {
    // 3 MiB deterministic payload
    const total = 3 * 1024 * 1024
    const payload = Buffer.allocUnsafe(total)
    for (let i = 0; i < total; i++) payload[i] = (i * 31 + (i >> 8)) & 0xff

    const tmpRoot = mkdtempSync(join(tmpdir(), 'tv2026-vodbuf-test-'))
    const upstream = await startMockUpstream(payload)
    const manager = new VodBufferManager({ tmpRoot, maxAheadBytes: 4 * 1024 * 1024 })
    const proxy = await startProxyFrontend(manager, upstream.url)
    cleanups.push(
      () => manager.stopAll(),
      () => new Promise<void>((r) => proxy.server.close(() => r())),
      () => new Promise<void>((r) => upstream.server.close(() => r())),
      () => rmSync(tmpRoot, { recursive: true, force: true })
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

    // 2. While paused (no client requests), background worker keeps filling the buffer on disk!
    await new Promise((r) => setTimeout(r, 250))

    // 3. Client sends MKV/MP4 tail metadata probe (last 32 KiB)
    const tailStart = total - 32768
    const rTail = await fetch(`${proxy.baseUrl}/media`, {
      headers: { Range: `bytes=${tailStart}-${total - 1}` }
    })
    expect(rTail.status).toBe(206)
    const bufTail = Buffer.from(await rTail.arrayBuffer())
    expect(bufTail.equals(payload.subarray(tailStart))).toBe(true)

    // 4. Client resumes and reads full remainder from 65536 to EOF — served from local PC disk!
    const upstreamCountBeforeResume = upstream.getRequests().length
    const rRest = await fetch(`${proxy.baseUrl}/media`, {
      headers: { Range: `bytes=65536-${total - 1}` }
    })
    expect(rRest.status).toBe(206)
    const bufRest = Buffer.from(await rRest.arrayBuffer())
    expect(bufRest.equals(payload.subarray(65536))).toBe(true)
    // Zero extra upstream requests needed after pause filled the local buffer!
    expect(upstream.getRequests().length).toBe(upstreamCountBeforeResume)

    // 5. Stopping removes the temp directory cleanly
    manager.stopAll()
    await new Promise((r) => setTimeout(r, 100))
    expect(readdirSync(tmpRoot)).toEqual([])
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
      () => manager.stopAll(),
      () => new Promise<void>((r) => proxy.server.close(() => r())),
      () => new Promise<void>((r) => upstream.server.close(() => r())),
      () => rmSync(tmpRoot, { recursive: true, force: true })
    )

    // Client requests the entire 1.5 MiB in ONE continuous GET while upstream drops at 512 KiB!
    const res = await fetch(`${proxy.baseUrl}/media`)
    expect(res.status).toBe(200)
    const received = Buffer.from(await res.arrayBuffer())
    expect(received.length).toBe(total)
    expect(received.equals(payload)).toBe(true)
    // Upstream saw: 1-byte probe + initial fetch (dropped at 512 KiB) + automatic reconnect Range!
    expect(upstream.getRequests().length).toBeGreaterThanOrEqual(3)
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
