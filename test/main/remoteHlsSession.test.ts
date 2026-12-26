import { execFileSync } from 'child_process'
import { createReadStream, mkdtempSync, rmSync, statSync, writeFileSync } from 'fs'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlayerStatus } from '@shared/index'
import { ConnectionLock } from '@main/lock/ConnectionLock'
import { resolveFfmpegBinary } from '@main/remoteServer/ffmpegBinary'
import {
  buildFfmpegHlsArgs,
  chooseHlsVideoMode,
  HlsTranscodeManager,
  isSafeHlsAssetName,
  pickDefaultAudioTrack,
  sanitizeFfmpegStderr,
  sanitizeHttpHeaderValue
} from '@main/remoteServer/hlsSession'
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

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tv2026-hls-test-'))
  tempDirs.push(dir)
  return dir
}

function generateSampleMkv(dir: string, ffmpegBin: string, durationSecs = 2): string {
  const out = join(dir, 'sample.mkv')
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=c=blue:s=320x180:d=${durationSecs}:r=25`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${durationSecs}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      out
    ],
    { timeout: 15_000 }
  )
  return out
}

async function serveFileOverHttp(filePath: string): Promise<string> {
  const size = statSync(filePath).size
  const srv = createServer((req, res) => {
    res.writeHead(200, {
      'Content-Type': 'video/x-matroska',
      'Content-Length': String(size)
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    createReadStream(filePath).pipe(res)
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
  stubHttpServers.push(srv)
  const port = (srv.address() as AddressInfo).port
  return `http://127.0.0.1:${port}/secretUser/secretPass/sample.mkv`
}

function makeDeps(opts: {
  localFile: string
  playerStatus?: () => PlayerStatus
  upstreamUrl?: () => string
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
            title: 'FR - Sample H264 (2026)',
            image: null,
            filePath: opts.localFile,
            sizeBytes: 10_000,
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
    getVodStream: (id) =>
      id === 43
        ? {
            streamId: 43,
            name: 'FR - Remote Movie',
            streamIcon: null,
            rating: 7.5,
            containerExtension: 'mkv',
            categoryId: '1',
            year: 2025,
            addedAt: 90
          }
        : null,
    getVodInfo: async () => null,
    catalogCounts: () => ({ categories: 0, streams: 1 }),

    listSeriesCategories: () => [],
    listSeries: () => ({ total: 0, page: 1, pageSize: 30, items: [] }),
    searchSeries: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getSeries: () => null,
    getSeriesInfo: async () => ({
      seriesId: 1,
      name: 'Test',
      cover: null,
      plot: null,
      rating: 0,
      year: null,
      genre: null,
      seasons: []
    }),
    seriesCounts: () => ({ categories: 0, series: 0 }),

    listLiveCategories: () => [],
    listLiveChannels: () => ({ total: 0, page: 1, pageSize: 30, items: [] }),
    searchLiveChannels: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getLiveChannel: () => null,
    liveCounts: () => ({ categories: 0, channels: 0 }),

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

    resolveMediaStream: opts.upstreamUrl ? () => ({ url: opts.upstreamUrl!() }) : undefined,
    streamLock: opts.lock
      ? {
          current: () => opts.lock!.current(),
          acquire: () => opts.lock!.acquire('playback'),
          release: (tok) => opts.lock!.release(tok)
        }
      : undefined
  }
}

async function startPairedServer(
  deps: RemoteServerDeps,
  hlsManager?: HlsTranscodeManager
): Promise<{ srv: RemoteServer; baseUrl: string; cookie: string }> {
  const srv = new RemoteServer(null, '127.0.0.1', hlsManager)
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

describe('HLS pure helpers', () => {
  it('strictly allowlists HLS asset names and strips CRLF in headers', () => {
    expect(isSafeHlsAssetName('index.m3u8')).toBe(true)
    expect(isSafeHlsAssetName('init.mp4')).toBe(true)
    expect(isSafeHlsAssetName('seg_00000.ts')).toBe(true)
    expect(isSafeHlsAssetName('seg_01234.m4s')).toBe(true)
    expect(isSafeHlsAssetName('../etc/passwd')).toBe(false)
    expect(isSafeHlsAssetName('seg_1.ts')).toBe(false)
    expect(isSafeHlsAssetName('index.html')).toBe(false)
    expect(isSafeHlsAssetName('sub/index.m3u8')).toBe(false)

    expect(sanitizeHttpHeaderValue('Ref\r\nX-Injected: bad\0')).toBe('Ref X-Injected: bad')
  })

  it('picks French audio track by default and selects optimal video remux/transcode mode', () => {
    expect(
      pickDefaultAudioTrack([
        { audioOrder: 0, language: 'eng', title: 'English', codec: 'ac3', channels: 6 },
        { audioOrder: 1, language: 'fre', title: 'VFF', codec: 'eac3', channels: 6 }
      ])
    ).toBe(1)
    expect(
      pickDefaultAudioTrack([
        { audioOrder: 0, language: null, title: 'Original', codec: 'aac', channels: 2 },
        { audioOrder: 1, language: null, title: 'Français (VF)', codec: 'ac3', channels: 6 }
      ])
    ).toBe(1)
    expect(pickDefaultAudioTrack([])).toBe(0)

    expect(chooseHlsVideoMode('h264', true)).toBe('copy-ts')
    expect(chooseHlsVideoMode('hevc', true)).toBe('copy-fmp4')
    expect(chooseHlsVideoMode('vp9', true)).toBe('transcode-h264')
    expect(chooseHlsVideoMode('h264', false)).toBe('transcode-h264')
  })

  it('builds safe ffmpeg argv for local copy-ts, local copy-fmp4 and remote live streams', () => {
    const localH264 = buildFfmpegHlsArgs({
      source: '/dl/film.mkv',
      outDir: '/tmp/hls',
      local: true,
      live: false,
      startSecs: 120,
      audioOrder: 1,
      videoMode: 'copy-ts'
    })
    expect(localH264.indexOf('-ss')).toBeLessThan(localH264.indexOf('-i'))
    expect(localH264).toContain('0:a:1?')
    expect(localH264).toContain('copy')
    expect(localH264).toContain('-readrate')
    expect(localH264).toContain('1.02')
    expect(localH264).toContain('delete_segments+independent_segments+temp_file')

    const remoteVod = buildFfmpegHlsArgs({
      source: 'https://provider.example/movie/u/p/42.mkv',
      outDir: '/tmp/hls-rvod',
      local: false,
      live: false,
      startSecs: 0,
      audioOrder: 0,
      videoMode: 'transcode-h264'
    })
    expect(remoteVod).toContain('-readrate')
    expect(remoteVod).toContain('1.02')

    const localHevc = buildFfmpegHlsArgs({
      source: '/dl/4k.mkv',
      outDir: '/tmp/hls',
      local: true,
      live: false,
      startSecs: 0,
      audioOrder: 0,
      videoMode: 'copy-fmp4'
    })
    expect(localHevc).toContain('hvc1')
    expect(localHevc).toContain('fmp4')
    expect(localHevc).toContain('init.mp4')

    const remoteLive = buildFfmpegHlsArgs({
      source: 'http://provider/live.ts',
      outDir: '/tmp/hls',
      local: false,
      live: true,
      startSecs: 99,
      audioOrder: 0,
      videoMode: 'transcode-h264',
      userAgent: 'MyUA\r\nBad',
      referrer: 'https://ref.test/\r\nX: 1'
    })
    expect(remoteLive).not.toContain('-ss')
    expect(remoteLive).toContain('-protocol_whitelist')
    expect(remoteLive).toContain('http,https,tcp,tls,crypto')
    expect(remoteLive).toContain('MyUA Bad')
    expect(remoteLive).toContain('Referer: https://ref.test/ X: 1\r\n')
    expect(remoteLive).toContain('delete_segments+independent_segments+temp_file')
    // A/V lip-sync lock flags for IPTV MPEG-TS/MKV streams (anti audio drift)
    expect(remoteLive).toContain('+genpts+discardcorrupt')
    expect(remoteLive).toContain('aresample=async=1:min_hard_comp=0.100:first_pts=0')
    expect(remoteLive).toContain('make_zero')
    expect(remoteLive[remoteLive.indexOf('-hls_time') + 1]).toBe('2')
    // Tizen remote Live anti-drift mode uses zero-CPU copy-ts video remux
    expect(chooseHlsVideoMode(null, false, 'tizen', true)).toBe('copy-ts')
    expect(chooseHlsVideoMode(null, false, 'safari', true)).toBe('transcode-h264')
    expect(localH264).not.toContain('-protocol_whitelist')
    expect(
      sanitizeFfmpegStderr('Error opening http://provider.test:8080/secretUser/secretPass/123.mkv')
    ).toBe('Error opening [url]')
  })
})

describe('RemoteServer Safari HLS integration', () => {
  it('returns 503 and hlsAvailable=false when ffmpeg is unavailable', async () => {
    const dir = makeTempDir()
    const missingMgr = new HlsTranscodeManager({ resolveFfmpeg: () => null })
    const { baseUrl, cookie } = await startPairedServer(
      makeDeps({ localFile: join(dir, 'nope.mkv') }),
      missingMgr
    )

    const stRes = await fetch(`${baseUrl}/api/state`, { headers: { Cookie: cookie } })
    const st = (await stRes.json()) as { hlsAvailable: boolean }
    expect(st.hlsAvailable).toBe(false)

    const startRes = await fetch(`${baseUrl}/api/hls/start`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'library', id: 10 })
    })
    expect(startRes.status).toBe(503)
  })

  it('persists phone watch progress via POST /api/progress', async () => {
    const dir = makeTempDir()
    const saved: unknown[] = []
    const deps = makeDeps({ localFile: join(dir, 'none.mkv') })
    deps.saveProgress = (entry) => saved.push(entry)
    const { baseUrl, cookie } = await startPairedServer(deps)

    const res = await fetch(`${baseUrl}/api/progress`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'movie',
        id: 43,
        positionSecs: 1200,
        durationSecs: 3600
      })
    })
    expect(res.status).toBe(200)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      kind: 'movie',
      itemId: 43,
      positionSecs: 1200,
      durationSecs: 3600,
      watched: false
    })

    // >= 92% marks item watched automatically
    const res2 = await fetch(`${baseUrl}/api/progress`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'movie',
        id: 43,
        positionSecs: 3400,
        durationSecs: 3600
      })
    })
    expect(res2.status).toBe(200)
    expect(saved[1]).toMatchObject({ watched: true })
  })

  const ffmpegBin = resolveFfmpegBinary()
  const runIfFfmpeg = ffmpegBin ? it : it.skip

  runIfFfmpeg(
    'remuxes a local H.264 MKV to HLS with CSP sandbox, survives TV live playback, and cleans up on stop/rotation',
    async () => {
      const dir = makeTempDir()
      const mkv = generateSampleMkv(dir, ffmpegBin!, 2)
      let tvState: PlayerStatus = { ...IDLE_PLAYER }
      const { srv, baseUrl, cookie } = await startPairedServer(
        makeDeps({ localFile: mkv, playerStatus: () => tvState })
      )

      // Unauthenticated start must fail with 401
      const unauth = await fetch(`${baseUrl}/api/hls/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'library', id: 10 })
      })
      expect(unauth.status).toBe(401)

      // Start local HLS session
      const startRes = await fetch(`${baseUrl}/api/hls/start`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'library', id: 10 })
      })
      expect(startRes.status).toBe(200)
      const data = (await startRes.json()) as {
        ok: boolean
        sessionId: string
        playlistUrl: string
        videoMode: string
        local: boolean
        durationSecs: number | null
      }
      expect(data.ok).toBe(true)
      expect(data.local).toBe(true)
      expect(data.videoMode).toBe('copy-ts')
      expect(data.durationSecs).toBeGreaterThanOrEqual(1)

      // Fetch playlist WITHOUT cookie (CoreMedia/iOS Safari behavior)
      const m3u8Res = await fetch(data.playlistUrl)
      expect(m3u8Res.status).toBe(200)
      expect(m3u8Res.headers.get('content-type')).toContain('application/vnd.apple.mpegurl')
      expect(m3u8Res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
      const m3u8Text = await m3u8Res.text()
      expect(m3u8Text).toContain('seg_00000.ts')

      // Fetch first TS segment
      const segRes = await fetch(`${baseUrl}/hls/${data.sessionId}/seg_00000.ts`)
      expect(segRes.status).toBe(200)
      expect(segRes.headers.get('content-type')).toBe('video/mp2t')
      expect(segRes.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
      const segBuf = Buffer.from(await segRes.arrayBuffer())
      expect(segBuf.length).toBeGreaterThan(100)

      // Disallowed asset filename → 400
      const badAsset = await fetch(`${baseUrl}/hls/${data.sessionId}/evil.html`)
      expect(badAsset.status).toBe(400)

      // Local HLS uses 0 provider connection → TV starting live stream MUST NOT interrupt it!
      tvState = { ...IDLE_PLAYER, state: 'playing', source: 'stream' }
      srv.notifyPlayerChanged()
      const stillAlive = await fetch(data.playlistUrl)
      expect(stillAlive.status).toBe(200)

      // Explicit stop destroys session immediately
      const stopRes = await fetch(`${baseUrl}/api/hls/stop`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: data.sessionId })
      })
      expect(stopRes.status).toBe(200)
      const afterStop = await fetch(data.playlistUrl)
      expect(afterStop.status).toBe(404)
    },
    20_000
  )

  runIfFfmpeg(
    'enforces ConnectionLock on remote HLS and immediately stops/releases lock when TV starts streaming',
    async () => {
      const dir = makeTempDir()
      const mkv = generateSampleMkv(dir, ffmpegBin!, 4)
      const upstreamUrl = await serveFileOverHttp(mkv)
      const lock = new ConnectionLock()
      let tvState: PlayerStatus = { ...IDLE_PLAYER }
      const { srv, baseUrl, cookie } = await startPairedServer(
        makeDeps({
          localFile: join(dir, 'none.mkv'),
          playerStatus: () => tvState,
          upstreamUrl: () => upstreamUrl,
          lock
        })
      )

      // TV streaming → 409
      tvState = { ...IDLE_PLAYER, state: 'playing', source: 'stream' }
      const busy = await fetch(`${baseUrl}/api/hls/start`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'movie', id: 43 })
      })
      expect(busy.status).toBe(409)

      // TV idle → starts remote HLS, returns playlist without leaking credentials
      tvState = { ...IDLE_PLAYER }
      const okRes = await fetch(`${baseUrl}/api/hls/start`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'movie', id: 43 })
      })
      expect(okRes.status).toBe(200)
      const body = (await okRes.json()) as { playlistUrl: string; local: boolean }
      expect(body.local).toBe(false)
      expect(body.playlistUrl).not.toContain('secretUser')

      // TV transitions to loading → remote HLS must be stopped and lock released immediately!
      tvState = { ...IDLE_PLAYER, state: 'loading', source: 'stream' }
      srv.notifyPlayerChanged()
      expect(lock.isBusy()).toBe(false)

      const gone = await fetch(body.playlistUrl)
      expect(gone.status).toBe(404)
    },
    20_000
  )

  runIfFfmpeg(
    'never leaks upstream URL or M3U credentials in 502 responses or logs when ffmpeg fails',
    async () => {
      const dir = makeTempDir()
      const srv404 = createServer((_req, res) => {
        res.writeHead(404)
        res.end('not found')
      })
      await new Promise<void>((resolve) => srv404.listen(0, '127.0.0.1', () => resolve()))
      stubHttpServers.push(srv404)
      const port = (srv404.address() as AddressInfo).port
      const secretUrl = `http://127.0.0.1:${port}/secretUser/secretPass/private.mkv`

      const logs: string[] = []
      const deps = makeDeps({
        localFile: join(dir, 'none.mkv'),
        upstreamUrl: () => secretUrl
      })
      deps.log = (_lvl, msg) => logs.push(msg)

      const { baseUrl, cookie } = await startPairedServer(deps)
      const failRes = await fetch(`${baseUrl}/api/hls/start`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'movie', id: 43 })
      })
      expect(failRes.status).toBe(502)
      const errText = await failRes.text()
      expect(errText).not.toContain('secretUser')
      expect(errText).not.toContain('secretPass')
      expect(errText).not.toContain(`127.0.0.1:${port}`)
      for (const line of logs) {
        expect(line).not.toContain('secretUser')
        expect(line).not.toContain('secretPass')
      }
    },
    20_000
  )
})

/** Un faux ffmpeg : il écrit sa playlist quand le fichier `ready` existe, puis attend. */
function fakeFfmpeg(): { bin: string; ready: () => void } {
  const dir = makeTempDir()
  const bin = join(dir, 'ffmpeg')
  const ready = join(dir, 'ready')
  writeFileSync(
    bin,
    `#!/bin/sh
for out; do :; done
while [ ! -e '${ready}' ]; do sleep 0.05; done
printf '#EXTM3U\nseg_00000.ts\n' > "$out"
exec sleep 30
`,
    { mode: 0o755 }
  )
  return { bin, ready: () => writeFileSync(ready, '') }
}

describe.skipIf(process.platform === 'win32')('arrêter une conversion', () => {
  const MOVIE = { type: 'movie', id: 43 }

  async function setup(playerStatus?: () => PlayerStatus) {
    const ffmpeg = fakeFfmpeg()
    const manager = new HlsTranscodeManager({ resolveFfmpeg: () => ffmpeg.bin })
    const { srv, baseUrl, cookie } = await startPairedServer(
      makeDeps({
        localFile: '/absent.mkv',
        upstreamUrl: () => 'http://127.0.0.1:9/film.mkv',
        lock: new ConnectionLock(),
        playerStatus
      }),
      manager
    )
    const post = async (path: string, body: object) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      return { status: res.status, body: (await res.json()) as Record<string, unknown> }
    }
    const preparing = (): Promise<void> =>
      vi.waitFor(() => expect(manager.getActiveSession()).not.toBeNull())
    return { ffmpeg, manager, srv, post, preparing }
  }

  it.each(['tizen', 'webos'])('sans nom, laisse celle de la TV (%s)', async (client) => {
    const { ffmpeg, manager, post, preparing } = await setup()
    // Pendant qu'elle se prépare, puis une fois partie.
    const started = post('/api/hls/start', { ...MOVIE, client })
    await preparing()
    expect((await post('/api/hls/stop', {})).body).toEqual({ ok: true, stopped: false })
    ffmpeg.ready()
    const { status, body } = await started
    expect(status).toBe(200)
    expect((await post('/api/hls/stop', {})).body).toEqual({ ok: true, stopped: false })
    expect(manager.getActiveSession()?.sessionId).toBe(body.sessionId)

    // La TV nomme toujours la sienne.
    const stop = await post('/api/hls/stop', { sessionId: body.sessionId })
    expect(stop.body).toEqual({ ok: true, stopped: true })
    expect(manager.getActiveSession()).toBeNull()
  })

  it('sans nom, laisse celle que la TV vient de demander', async () => {
    const { ffmpeg, manager, post } = await setup()
    // Avant même d'avoir une session : `start` cherche encore où écrire.
    const started = manager.start({
      source: 'http://127.0.0.1:9/film.mkv',
      local: false,
      live: false,
      title: 'Film',
      client: 'tizen'
    })
    expect(manager.getActiveSession()).toBeNull()
    expect(manager.isServingTv()).toBe(true)
    ffmpeg.ready()
    await post('/api/hls/stop', {})
    expect((await started).client).toBe('tizen')
  })

  it('sans nom, arrête celle du téléphone, même en préparation', async () => {
    const { ffmpeg, manager, post, preparing } = await setup()
    const started = post('/api/hls/start', MOVIE)
    await preparing()
    expect((await post('/api/hls/stop', {})).body).toEqual({ ok: true, stopped: true })
    expect(await started).toEqual({ status: 502, body: { error: 'Session interrompue.' } })
    ffmpeg.ready()
    expect((await post('/api/hls/start', MOVIE)).status).toBe(200)
    await post('/api/hls/stop', {})
    expect(manager.getActiveSession()).toBeNull()
  })

  it('quitter l’app et une lecture sur le PC arrêtent aussi celle de la TV', async () => {
    let status = IDLE_PLAYER
    const { ffmpeg, manager, srv, post } = await setup(() => status)
    ffmpeg.ready()
    await post('/api/hls/start', { ...MOVIE, client: 'tizen' })
    expect(manager.isServingTv()).toBe(true)
    status = { ...IDLE_PLAYER, state: 'playing', source: 'stream' }
    srv.notifyPlayerChanged()
    expect(manager.getActiveSession()).toBeNull()
    expect(manager.isServingTv()).toBe(false)

    status = IDLE_PLAYER
    await post('/api/hls/start', { ...MOVIE, client: 'tizen' })
    expect(manager.getActiveSession()).not.toBeNull()
    await srv.stop()
    expect(manager.getActiveSession()).toBeNull()

    await srv.configure({ enabled: true, port: 0 })
    await manager.start({
      source: 'http://127.0.0.1:9/film.mkv',
      local: false,
      live: false,
      title: 'Film',
      client: 'tizen'
    })
    srv.disposeForShutdown()
    expect(manager.getActiveSession()).toBeNull()
  })

  it('la TV prend la place du téléphone', async () => {
    const { ffmpeg, manager, post } = await setup()
    ffmpeg.ready()
    await post('/api/hls/start', MOVIE)
    expect(manager.getActiveSession()?.client).toBe('safari')
    expect((await post('/api/hls/start', { ...MOVIE, client: 'tizen' })).status).toBe(200)
    expect(manager.getActiveSession()?.client).toBe('tizen')
  })
})
