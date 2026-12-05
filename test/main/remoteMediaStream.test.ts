import { createServer, type IncomingMessage, type Server } from 'http'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import type { AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import vm from 'vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlayerStatus } from '@shared/index'
import { ConnectionLock } from '@main/lock/ConnectionLock'
import {
  parseByteRange,
  safeMediaContentType,
  safeUrlMediaFilename,
  videoMimeType
} from '@main/remoteServer/mediaStream'
import { renderMobileAppHtml } from '@main/remoteServer/mobileAppHtml'
import { RemoteServer, type RemoteServerDeps } from '@main/remoteServer/RemoteServer'

const IDLE_PLAYER: PlayerStatus = {
  state: 'idle',
  positionSecs: 0,
  durationSecs: null,
  volume: 80,
  muted: false,
  fullscreen: false,
  source: null,
  title: null,
  recording: false
}

const tempDirs: string[] = []
const activeServers: RemoteServer[] = []
const stubHttpServers: Server[] = []

function makeTempFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'tv2026-media-stream-'))
  tempDirs.push(dir)
  const filePath = join(dir, name)
  writeFileSync(filePath, content, 'utf8')
  return filePath
}

async function startUpstreamStub(
  bodyText: string,
  opts: {
    statusOverride?: number
    contentType?: string
    onRequest?: (req: IncomingMessage) => void
  } = {}
): Promise<{ url: string; close: () => Promise<void> }> {
  const buf = Buffer.from(bodyText, 'utf8')
  const ct = opts.contentType ?? 'video/x-matroska'
  const srv = createServer((req, res) => {
    opts.onRequest?.(req)
    if (opts.statusOverride) {
      res.writeHead(opts.statusOverride)
      res.end('upstream error')
      return
    }
    const range = req.headers.range
    if (range) {
      const parsed = parseByteRange(range, buf.length)
      if (parsed === 'invalid') {
        res.writeHead(416, { 'Content-Range': `bytes */${buf.length}` })
        res.end()
        return
      }
      if (parsed) {
        const slice = buf.subarray(parsed.start, parsed.end + 1)
        res.writeHead(206, {
          'Content-Type': ct,
          'Content-Length': String(slice.length),
          'Content-Range': `bytes ${parsed.start}-${parsed.end}/${buf.length}`,
          'Accept-Ranges': 'bytes'
        })
        if (req.method !== 'HEAD') res.write(slice)
        res.end()
        return
      }
    }
    res.writeHead(200, {
      'Content-Type': ct,
      'Content-Length': String(buf.length),
      'Accept-Ranges': 'bytes'
    })
    if (req.method !== 'HEAD') res.write(buf)
    res.end()
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  stubHttpServers.push(srv)
  const port = (srv.address() as AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}/secretUser/secretPass/movie.mkv`,
    close: () => new Promise<void>((resolve) => srv.close(() => resolve()))
  }
}

function makeDeps(opts: {
  localFile: string
  playerStatus?: () => PlayerStatus
  upstreamTarget?: () => { url: string; userAgent?: string; referrer?: string }
  lock?: ConnectionLock
}): RemoteServerDeps {
  const getPlayer = opts.playerStatus ?? (() => IDLE_PLAYER)
  return {
    platform: 'linux',
    emit: vi.fn() as unknown as RemoteServerDeps['emit'],
    getForbiddenUrlTokens: () => ['secretUser', 'secretPass'],
    log: vi.fn(),

    listLibrary: () => [],
    getLibraryItem: (id) =>
      id === 10
        ? {
            id: 10,
            kind: 'movie',
            source: 'download',
            streamId: 42,
            seriesId: null,
            seriesName: null,
            season: null,
            episode: null,
            title: 'FR - Film Local (2026)',
            image: null,
            filePath: opts.localFile,
            sizeBytes: 26,
            addedAt: 1000,
            containerExtension: 'mkv'
          }
        : null,
    findLibraryByStream: () => null,
    resolveLibraryFile: async (p) => (p === opts.localFile ? p : null),
    getCompletedDownloadPath: (id) => (id === 42 ? opts.localFile : null),
    listCompletedMovieIds: () => [42],

    listVodCategories: () => [],
    listVodStreams: () => ({ total: 0, page: 1, pageSize: 30, items: [] }),
    searchVodStreams: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getVodStream: (id) => {
      if (id === 42) {
        return {
          streamId: 42,
          name: 'FR - Film Local (2026)',
          streamIcon: null,
          rating: 0,
          containerExtension: 'mkv',
          categoryId: '1',
          year: 2026,
          addedAt: 100
        }
      }
      if (id === 43) {
        return {
          streamId: 43,
          name: 'FR - Film Distant',
          streamIcon: null,
          rating: 7.5,
          containerExtension: 'mkv',
          categoryId: '1',
          year: 2025,
          addedAt: 90
        }
      }
      return null
    },
    getVodInfo: async () => null,
    catalogCounts: () => ({ categories: 0, streams: 2 }),

    listSeriesCategories: () => [],
    listSeries: () => ({ total: 0, page: 1, pageSize: 30, items: [] }),
    searchSeries: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getSeries: () => null,
    getSeriesInfo: async (seriesId) => ({
      seriesId,
      name: 'Silo',
      cover: null,
      plot: null,
      rating: 8.2,
      year: 2024,
      genre: 'Sci-Fi',
      seasons: [
        {
          seasonNumber: 1,
          name: 'Saison 1',
          episodes: [
            {
              episodeId: 501,
              season: 1,
              episodeNum: 1,
              title: 'Jour de liberté',
              containerExtension: 'mkv',
              durationSecs: 3000,
              image: null
            }
          ]
        }
      ]
    }),
    seriesCounts: () => ({ categories: 0, series: 1 }),

    listLiveCategories: () => [],
    listLiveChannels: () => ({ total: 0, page: 1, pageSize: 30, items: [] }),
    searchLiveChannels: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getLiveChannel: (id) =>
      id === 99
        ? { streamId: 99, name: 'ARTE HD', icon: null, categoryId: '1', number: 7, epgChannelId: null, tvArchive: false, tvArchiveDuration: 0 }
        : null,
    liveCounts: () => ({ categories: 0, channels: 1 }),

    refreshMovies: async () => ({ categories: 0, streams: 0 }),
    refreshSeries: async () => ({ categories: 0, series: 0 }),
    refreshLive: async () => ({ categories: 0, channels: 0 }),

    listFavorites: () => [],
    addFavorite: vi.fn(),
    removeFavorite: vi.fn(),

    listProgress: () => [],
    getProgress: () => null,

    enqueueDownload: vi.fn(async () => ({ ok: false as const, message: 'unused' })),
    player: {
      getStatus: getPlayer,
      pause: async () => getPlayer(),
      resume: async () => getPlayer(),
      stopFromUser: async () => getPlayer(),
      seek: async () => getPlayer(),
      setVolume: async () => getPlayer(),
      setFullscreen: async () => getPlayer(),
      cycleAudio: async () => getPlayer(),
      cycleSubtitle: async () => getPlayer(),
      relayKey: async () => undefined
    },
    runPowerAction: () => ({ ok: true }),

    resolveMediaStream: opts.upstreamTarget ? () => opts.upstreamTarget!() : undefined,
    streamLock: opts.lock
      ? {
          current: () => opts.lock!.current(),
          acquire: () => opts.lock!.acquire('playback'),
          release: (tok) => opts.lock!.release(tok)
        }
      : undefined
  }
}

async function startPairedServer(deps: RemoteServerDeps): Promise<{
  srv: RemoteServer
  baseUrl: string
  cookie: string
}> {
  const srv = new RemoteServer(null, '127.0.0.1')
  activeServers.push(srv)
  srv.attach(deps)
  const st = await srv.configure({ enabled: true, port: 0 })
  const pairRes = await fetch(st.pairUrl!, { redirect: 'manual' })
  const cookie = pairRes.headers.get('set-cookie')!.split(';')[0]!
  return { srv, baseUrl: st.baseUrl!, cookie }
}

afterEach(async () => {
  for (const s of activeServers.splice(0)) await s.stop()
  for (const h of stubHttpServers.splice(0)) {
    await new Promise<void>((resolve) => h.close(() => resolve()))
  }
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('mediaStream pure helpers', () => {
  it('parses standard, open-ended, suffix and invalid HTTP Byte Ranges', () => {
    expect(parseByteRange(undefined, 100)).toBeNull()
    expect(parseByteRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 })
    expect(parseByteRange('bytes=90-999', 100)).toEqual({ start: 90, end: 99 })
    expect(parseByteRange('bytes=50-', 100)).toEqual({ start: 50, end: 99 })
    expect(parseByteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
    expect(parseByteRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 })
    expect(parseByteRange('bytes=100-120', 100)).toBe('invalid')
    expect(parseByteRange('bytes=20-10', 100)).toBe('invalid')
    expect(parseByteRange('bytes=-0', 100)).toBe('invalid')
    expect(parseByteRange('items=0-5', 100)).toBe('invalid')
    expect(parseByteRange('bytes=0-5', 0)).toBe('invalid')
  })

  it('maps video extensions to MIME types and builds clean VLC URL filenames', () => {
    expect(videoMimeType('/dl/movie.mkv')).toBe('video/x-matroska')
    expect(videoMimeType('mp4')).toBe('video/mp4')
    expect(videoMimeType('TS')).toBe('video/mp2t')
    expect(videoMimeType('unknown')).toBe('application/octet-stream')
    expect(safeUrlMediaFilename('Silo — S01E01 (Été)', '.MKV')).toBe('Silo_S01E01_Ete.mkv')
    expect(safeUrlMediaFilename('///', '')).toBe('video.mkv')
    expect(safeMediaContentType('text/html; charset=utf-8', 'mkv')).toBe('video/x-matroska')
    expect(safeMediaContentType('image/svg+xml', 'mp4')).toBe('video/mp4')
    expect(safeMediaContentType('video/mp4; codecs=avc1', 'mkv')).toBe('video/mp4')
  })
})

describe('RemoteServer VLC media links & streaming', () => {
  it('serves local files with 200, 206 Range, HEAD, 416 without cookies and revokes on token rotation', async () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    const localFile = makeTempFile('local.mkv', alphabet)
    // Even if TV is streaming another channel, local file serving must still work (0 provider connection).
    const tvStreaming: PlayerStatus = { ...IDLE_PLAYER, state: 'playing', source: 'stream' }
    const { srv, baseUrl, cookie } = await startPairedServer(
      makeDeps({ localFile, playerStatus: () => tvStreaming })
    )

    // Unpaired client cannot mint a link
    const unauth = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'library', id: 10 })
    })
    expect(unauth.status).toBe(401)

    // Paired client mints signed link
    const linkRes = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'library', id: 10 })
    })
    expect(linkRes.status).toBe(200)
    const link = (await linkRes.json()) as {
      ok: boolean
      streamUrl: string
      vlcIosUrl: string
      vlcAndroidUrl: string
      local: boolean
    }
    expect(link.ok).toBe(true)
    expect(link.local).toBe(true)
    expect(link.streamUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/media\/[^/]+\/.+\.mkv$/)
    expect(link.vlcIosUrl).toBe(
      `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(link.streamUrl)}&x-success=${encodeURIComponent(baseUrl + '/')}`
    )
    expect(link.vlcAndroidUrl).toContain('package=org.videolan.vlc;end')

    // External VLC (NO Cookie!) — HEAD
    const headRes = await fetch(link.streamUrl, { method: 'HEAD' })
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get('accept-ranges')).toBe('bytes')
    expect(headRes.headers.get('content-length')).toBe('26')
    expect(headRes.headers.get('content-type')).toBe('video/x-matroska')
    expect(await headRes.text()).toBe('')

    // Full GET
    const fullRes = await fetch(link.streamUrl)
    expect(fullRes.status).toBe(200)
    expect(await fullRes.text()).toBe(alphabet)

    // Partial 206 Range
    const rangeRes = await fetch(link.streamUrl, { headers: { Range: 'bytes=4-9' } })
    expect(rangeRes.status).toBe(206)
    expect(rangeRes.headers.get('content-range')).toBe('bytes 4-9/26')
    expect(rangeRes.headers.get('content-length')).toBe('6')
    expect(await rangeRes.text()).toBe('EFGHIJ')

    // Suffix Range
    const suffixRes = await fetch(link.streamUrl, { headers: { Range: 'bytes=-5' } })
    expect(suffixRes.status).toBe(206)
    expect(await suffixRes.text()).toBe('VWXYZ')

    // Unsatisfiable Range → 416
    const badRange = await fetch(link.streamUrl, { headers: { Range: 'bytes=999-1000' } })
    expect(badRange.status).toBe(416)
    expect(badRange.headers.get('content-range')).toBe('bytes */26')

    // Invalid token → 401
    const badTok = await fetch(`${baseUrl}/media/bad.token/video.mkv`)
    expect(badTok.status).toBe(401)

    // Rotating QR pairing token immediately revokes all existing VLC links
    srv.regenerateToken()
    const revoked = await fetch(link.streamUrl)
    expect(revoked.status).toBe(401)
  })

  it('proxies remote upstream streams with Range + M3U headers, enforces ConnectionLock and blocks 409 when TV streams', async () => {
    const localFile = makeTempFile('unused.mkv', '0123')
    const upstreamPayload = '0123456789abcdefghijklmnopqrstuvwxyz'
    const seenHeaders: Record<string, string | undefined>[] = []
    const upstream = await startUpstreamStub(upstreamPayload, {
      onRequest: (req) => {
        seenHeaders.push({
          ua: req.headers['user-agent'],
          referer: req.headers.referer,
          range: req.headers.range
        })
      }
    })

    const lock = new ConnectionLock()
    let tvState: PlayerStatus = { ...IDLE_PLAYER }
    const { srv, baseUrl, cookie } = await startPairedServer(
      makeDeps({
        localFile,
        playerStatus: () => tvState,
        upstreamTarget: () => ({
          url: upstream.url,
          userAgent: 'CustomM3UAgent/2.0',
          referrer: 'https://ref.example.test/'
        }),
        lock
      })
    )

    // 1. TV streaming → 409 conflict on remote episode
    tvState = { ...IDLE_PLAYER, state: 'playing', source: 'stream' }
    const busyRes = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'episode', id: 501, seriesId: 7 })
    })
    expect(busyRes.status).toBe(409)

    // 2. TV idle → mints link and proxies with Range + custom headers + ConnectionLock preemption
    tvState = { ...IDLE_PLAYER }
    const dlToken = await lock.acquire('download')
    const preempted = vi.fn(() => lock.release(dlToken))
    lock.onPreemptRequested((holder) => {
      if (holder === 'download') preempted()
    })

    const linkRes = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'episode', id: 501, seriesId: 7 })
    })
    expect(linkRes.status).toBe(200)
    const link = (await linkRes.json()) as { streamUrl: string; local: boolean; title: string }
    expect(link.local).toBe(false)
    expect(link.title).toBe('Silo S01E01')
    expect(link.streamUrl).not.toContain('secretUser')
    expect(link.streamUrl).not.toContain('secretPass')

    const proxyRes = await fetch(link.streamUrl, { headers: { Range: 'bytes=10-19' } })
    expect(proxyRes.status).toBe(206)
    expect(proxyRes.headers.get('content-range')).toBe(`bytes 10-19/${upstreamPayload.length}`)
    expect(await proxyRes.text()).toBe('abcdefghij')

    expect(preempted).toHaveBeenCalledTimes(1)
    expect(seenHeaders[0]).toEqual({
      ua: 'CustomM3UAgent/2.0',
      referer: 'https://ref.example.test/',
      range: 'bytes=10-19'
    })

    // 3. Stopping/rotating immediately releases the proxy ConnectionLock (no wait for grace timer)
    srv.regenerateToken()
    expect(lock.isBusy()).toBe(false)
  })

  it('returns 502 without leaking upstream credentials when provider fails', async () => {
    const localFile = makeTempFile('unused2.mkv', 'x')
    const upstream = await startUpstreamStub('', { statusOverride: 503 })
    const { baseUrl, cookie } = await startPairedServer(
      makeDeps({
        localFile,
        upstreamTarget: () => ({ url: upstream.url })
      })
    )

    const linkRes = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'movie', id: 43 })
    })
    const { streamUrl } = (await linkRes.json()) as { streamUrl: string }

    const res = await fetch(streamUrl)
    expect(res.status).toBe(502)
    const text = await res.text()
    expect(text).not.toContain('secretUser')
    expect(text).not.toContain('secretPass')
  })

  it('sanitizes malicious upstream Content-Type and enforces CSP sandbox on /media/*', async () => {
    const localFile = makeTempFile('local-csp.mkv', 'abcdef')
    const upstream = await startUpstreamStub('<script>alert(1)</script>', {
      contentType: 'text/html; charset=utf-8'
    })
    const { baseUrl, cookie } = await startPairedServer(
      makeDeps({
        localFile,
        upstreamTarget: () => ({ url: upstream.url })
      })
    )

    // Remote proxy response must rewrite text/html → video/x-matroska and set CSP sandbox
    const remoteLinkRes = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'movie', id: 43 })
    })
    const { streamUrl: remoteUrl } = (await remoteLinkRes.json()) as { streamUrl: string }
    const remoteRes = await fetch(remoteUrl)
    expect(remoteRes.status).toBe(200)
    expect(remoteRes.headers.get('content-type')).toBe('video/x-matroska')
    expect(remoteRes.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")

    // Local file response must also set CSP sandbox
    const localLinkRes = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'library', id: 10 })
    })
    const { streamUrl: localUrl } = (await localLinkRes.json()) as { streamUrl: string }
    const localRes = await fetch(localUrl)
    expect(localRes.status).toBe(200)
    expect(localRes.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
  })

  it('releases ConnectionLock immediately when TV starts streaming (no deadlock, even with 0 SSE clients)', async () => {
    const localFile = makeTempFile('unused3.mkv', 'x')
    const upstream = await startUpstreamStub('0123456789')
    const lock = new ConnectionLock()
    let tvState: PlayerStatus = { ...IDLE_PLAYER }
    const { srv, baseUrl, cookie } = await startPairedServer(
      makeDeps({
        localFile,
        playerStatus: () => tvState,
        upstreamTarget: () => ({ url: upstream.url }),
        lock
      })
    )

    const linkRes = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'movie', id: 43 })
    })
    const { streamUrl } = (await linkRes.json()) as { streamUrl: string }

    // Phone reads stream → RemoteServer now holds ConnectionLock during the 3s grace window
    const r1 = await fetch(streamUrl)
    expect(r1.status).toBe(200)
    expect(await r1.text()).toBe('0123456789')
    expect(lock.current()).toBe('playback')

    // TV transitions to loading a provider stream and calls notifyPlayerChanged() BEFORE acquire()
    tvState = { ...IDLE_PLAYER, state: 'loading', source: 'stream' }
    srv.notifyPlayerChanged()

    // Lock must be free immediately so PlayerController never deadlocks
    expect(lock.isBusy()).toBe(false)
    const tvTok = await lock.acquire('playback')
    lock.release(tvTok)
  })

  it('does not poison a new VLC lock acquisition after abortAllProxies() cancels an earlier waiter', async () => {
    const localFile = makeTempFile('unused4.mkv', 'x')
    const upstream = await startUpstreamStub('hello-vlc')
    const lock = new ConnectionLock()
    let tvState: PlayerStatus = { ...IDLE_PLAYER }
    const { srv, baseUrl, cookie } = await startPairedServer(
      makeDeps({
        localFile,
        playerStatus: () => tvState,
        upstreamTarget: () => ({ url: upstream.url }),
        lock
      })
    )

    const linkRes = await fetch(`${baseUrl}/api/media-link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'movie', id: 43 })
    })
    const { streamUrl } = (await linkRes.json()) as { streamUrl: string }

    // Hold lock with a download that yields slowly
    const dlTok = await lock.acquire('download')
    // Start request 1 which queues on lock.acquire('playback')
    const req1Promise = fetch(streamUrl)
    await new Promise((r) => setTimeout(r, 25))
    expect(lock.waiting).toBe(1)

    // TV briefly interrupts (abortAllProxies clears proxyLockAcquiring), then returns to idle
    tvState = { ...IDLE_PLAYER, state: 'loading', source: 'stream' }
    srv.notifyPlayerChanged()
    tvState = { ...IDLE_PLAYER }

    // Now start request 2 BEFORE download releases dlTok (so req1's stale acquire is still pending)
    const req2Promise = fetch(streamUrl)
    await new Promise((r) => setTimeout(r, 25))
    lock.release(dlTok)

    const [res1, res2] = await Promise.all([req1Promise, req2Promise])
    expect(res1.status).toBe(409)
    expect(res2.status).toBe(200)
    expect(await res2.text()).toBe('hello-vlc')
  })

  it('renders syntactically valid mobile app inline JavaScript with VLC controls', () => {
    const html = renderMobileAppHtml()
    const startTag = html.indexOf('<script')
    const bodyStart = html.indexOf('>', startTag) + 1
    const bodyEnd = html.indexOf('</script>', bodyStart)
    expect(startTag).toBeGreaterThan(-1)
    expect(bodyEnd).toBeGreaterThan(bodyStart)
    expect(() => new vm.Script(html.slice(bodyStart, bodyEnd))).not.toThrow()
    expect(html).toContain('id="vlcSheet"')
    expect(html).toContain('/api/media-link')
    expect(html).toContain('watchInVlc')
  })
})
