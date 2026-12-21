import vm from 'vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlayerStatus } from '@shared/index'
import { COOKIE_MAX_AGE_SECS } from '@main/remoteServer/auth'
import { renderMobileAppHtml, renderUnpairedHtml } from '@main/remoteServer/mobileAppHtml'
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

const servers: RemoteServer[] = []

function makeMinimalDeps(): RemoteServerDeps {
  return {
    platform: 'win32',
    emit: vi.fn() as unknown as RemoteServerDeps['emit'],
    getForbiddenUrlTokens: () => [],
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
            title: 'Test Movie',
            image: null,
            filePath: '/dl/test.mkv',
            sizeBytes: 1000,
            addedAt: 1,
            containerExtension: 'mkv'
          }
        : null,
    findLibraryByStream: () => null,
    resolveLibraryFile: async (p) => (p === '/dl/test.mkv' ? p : null),
    getCompletedDownloadPath: () => null,
    listCompletedMovieIds: () => [],
    listVodCategories: () => [],
    listVodStreams: () => ({ total: 0, page: 1, pageSize: 30, items: [] }),
    searchVodStreams: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getVodStream: () => null,
    getVodInfo: async () => null,
    catalogCounts: () => ({ categories: 0, streams: 0 }),
    listSeriesCategories: () => [],
    listSeries: () => ({ total: 0, page: 1, pageSize: 30, items: [] }),
    searchSeries: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getSeries: () => null,
    getSeriesInfo: async () => ({
      seriesId: 1,
      name: 'S',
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
      getStatus: () => IDLE_PLAYER,
      pause: async () => IDLE_PLAYER,
      resume: async () => IDLE_PLAYER,
      stopFromUser: async () => IDLE_PLAYER,
      seek: async () => IDLE_PLAYER,
      setVolume: async () => IDLE_PLAYER,
      setFullscreen: async () => IDLE_PLAYER,
      cycleAudio: async () => IDLE_PLAYER,
      cycleSubtitle: async () => IDLE_PLAYER,
      relayKey: async () => undefined
    },
    runPowerAction: () => ({ ok: true })
  }
}

afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop()
})

describe('RemoteServer permanent iOS PWA & PIN pairing', () => {
  it('serves opaque PNG icons, auth-gated manifest start_url, direct 200 /?pair= and sliding 365-day cookies', async () => {
    const srv = new RemoteServer(null, '127.0.0.1')
    servers.push(srv)
    srv.attach(makeMinimalDeps())
    const st = await srv.configure({ enabled: true, port: 0 })
    expect(st.pairingPin).toMatch(/^\d{6}$/)

    // 1. Public opaque PNG icons (PNG signature 89 50 4E 47)
    for (const p of ['/apple-touch-icon.png', '/icon-512.png']) {
      const r = await fetch(`${st.baseUrl}${p}`)
      expect(r.status).toBe(200)
      expect(r.headers.get('content-type')).toBe('image/png')
      const bytes = Buffer.from(await r.arrayBuffer())
      expect(bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true)
    }

    // 2. Unpaired manifest NEVER exposes the pairing token
    const unauthManRes = await fetch(`${st.baseUrl}/manifest.webmanifest`)
    expect(unauthManRes.status).toBe(200)
    const unauthMan = (await unauthManRes.json()) as { start_url: string; display: string; short_name: string }
    expect(unauthMan.start_url).toBe('/')
    expect(unauthMan.display).toBe('standalone')
    expect(unauthMan.short_name).toBe('TV2026')

    // 3. Paired Safari manifest embeds a derived /?pair=<pwaLaunchToken> (NEVER the raw master pairingToken)
    const pairRes = await fetch(st.pairUrl!, { redirect: 'manual' })
    const rawMasterToken = new URL(st.pairUrl!).searchParams.get('t')!
    const cookie = pairRes.headers.get('set-cookie')!.split(';')[0]!
    const authManRes = await fetch(`${st.baseUrl}/manifest.webmanifest`, { headers: { Cookie: cookie } })
    const authMan = (await authManRes.json()) as { start_url: string }
    expect(authMan.start_url).toMatch(/^\/\?pair=.+/)
    expect(authMan.start_url).not.toContain(rawMasterToken)

    // 4. Opening start_url directly (as an isolated iOS WebClip without cookies) returns 200 OK + 365d cookie + CSP nonce
    const webclipRes = await fetch(`${st.baseUrl}${authMan.start_url}`, { redirect: 'manual' })
    expect(webclipRes.status).toBe(200)
    expect(webclipRes.headers.get('content-security-policy')).toMatch(/script-src 'nonce-[^']+'/)
    const webclipCookie = webclipRes.headers.get('set-cookie') ?? ''
    expect(webclipCookie).toContain(`Max-Age=${COOKIE_MAX_AGE_SECS}`)
    expect(await webclipRes.text()).toContain('id="tabBrowse"')

    // 5. Authenticated GET / refreshes the sliding 365-day cookie
    const visitRes = await fetch(`${st.baseUrl}/`, { headers: { Cookie: cookie } })
    expect(visitRes.status).toBe(200)
    expect(visitRes.headers.get('set-cookie')).toContain(`Max-Age=${COOKIE_MAX_AGE_SECS}`)

    // 6. Invalid /?pair= WITHOUT valid cookie returns unpaired PIN screen without setting any cookie
    const badPair = await fetch(`${st.baseUrl}/?pair=invalid-token`)
    expect(badPair.status).toBe(200)
    expect(badPair.headers.get('set-cookie')).toBeNull()
    expect(await badPair.text()).toContain('id="pinForm"')

    // 7. Stale iOS Home Screen start_url (/?pair=old-token) WITH a valid cookie (re-paired via PIN after QR rotation)
    //    MUST still open the full mobile app instead of looping on the PIN screen!
    const staleStartUrlWithValidCookie = await fetch(`${st.baseUrl}/?pair=old-rotated-token`, {
      headers: { Cookie: cookie }
    })
    expect(staleStartUrlWithValidCookie.status).toBe(200)
    expect(staleStartUrlWithValidCookie.headers.get('set-cookie')).toContain(
      `Max-Age=${COOKIE_MAX_AGE_SECS}`
    )
    expect(await staleStartUrlWithValidCookie.text()).toContain('id="tabBrowse"')
  })

  it('pairs via 6-digit PIN with Bearer option, rate-limits brute force, and omits VLC x-success in standalone mode', async () => {
    const srv = new RemoteServer(null, '127.0.0.1')
    servers.push(srv)
    srv.attach(makeMinimalDeps())
    const st = await srv.configure({ enabled: true, port: 0 })
    const validPin = st.pairingPin!
    const wrongPin = validPin === '000000' ? '111111' : '000000'

    // 5 failed attempts → 6th is 429 rate-limited
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${st.baseUrl}/pair-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: wrongPin })
      })
      expect(r.status).toBe(403)
    }
    const throttled = await fetch(`${st.baseUrl}/pair-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: validPin })
    })
    expect(throttled.status).toBe(429)

    // Rotating token clears rate-limiter and rotates the PIN
    const st2 = srv.regenerateToken()
    expect(st2.pairingPin).toMatch(/^\d{6}$/)
    const pinOk = await fetch(`${st2.baseUrl}/pair-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: st2.pairingPin, bearer: true })
    })
    expect(pinOk.status).toBe(200)
    expect(pinOk.headers.get('set-cookie')).toContain(`Max-Age=${COOKIE_MAX_AGE_SECS}`)
    const pinBody = (await pinOk.json()) as { ok: boolean; sessionToken?: string; otaKey?: string }
    expect(pinBody.ok).toBe(true)
    expect(pinBody.sessionToken).toBeTruthy()
    expect(pinBody.otaKey).toMatch(/^[0-9a-f]{64}$/)

    // Bearer-only client NEVER receives a launch token in /manifest.webmanifest
    const bearerManRes = await fetch(`${st2.baseUrl}/manifest.webmanifest`, {
      headers: { Authorization: `Bearer ${pinBody.sessionToken}` }
    })
    const bearerMan = (await bearerManRes.json()) as { start_url: string }
    expect(bearerMan.start_url).toBe('/')

    // Bearer token authenticates /api/state AND /api/media-link
    const stateRes = await fetch(`${st2.baseUrl}/api/state`, {
      headers: { Authorization: `Bearer ${pinBody.sessionToken}` }
    })
    expect(stateRes.status).toBe(200)

    // Standalone PWA omits x-success from vlcIosUrl so VLC does not bounce into Safari
    const vlcStandalone = await fetch(`${st2.baseUrl}/api/media-link`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pinBody.sessionToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ type: 'library', id: 10, standalone: true })
    })
    const vlcBody = (await vlcStandalone.json()) as { vlcIosUrl: string }
    expect(vlcBody.vlcIosUrl).not.toContain('x-success=')
  })

  it('renders valid inline JS for both unpaired PIN page and mobile PWA', () => {
    for (const html of [renderUnpairedHtml(), renderMobileAppHtml()]) {
      const startTag = html.indexOf('<script')
      const bodyStart = html.indexOf('>', startTag) + 1
      const bodyEnd = html.indexOf('</script>', bodyStart)
      expect(startTag).toBeGreaterThan(-1)
      expect(bodyEnd).toBeGreaterThan(bodyStart)
      const js = html.slice(bodyStart, bodyEnd)
      expect(() => new vm.Script(js)).not.toThrow()
      expect(html).toContain('/manifest.webmanifest')
      expect(html).toContain('/apple-touch-icon.png')
    }
    const mobileHtml = renderMobileAppHtml()
    expect(mobileHtml).toContain('openLibraryMovie(Number(b.dataset.libPrimary)')
    expect(mobileHtml).not.toContain("playByTarget({ type: 'library', id: Number(b.dataset.libPrimary)")
    expect(mobileHtml).toContain('@media (min-width: 412px)')
    expect(mobileHtml).toContain('@media (min-width: 640px)')
    expect(mobileHtml).toContain('id="catPickerSheet"')
    expect(mobileHtml).toContain('id="scrollTopBtn"')
    expect(mobileHtml).toContain('IntersectionObserver')
    expect(mobileHtml).toContain("qs.set('subFr', '1')")
  })
})
