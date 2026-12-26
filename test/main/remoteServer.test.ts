import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EventContract, PlayerStatus, PlayRequest } from '@shared/index'
import { EventChannels } from '@shared/index'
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

function makeHarness(overrides: Partial<RemoteServerDeps> = {}) {
  const events: { channel: string; payload: unknown }[] = []
  let playerState: PlayerStatus = { ...IDLE_PLAYER }
  const favs = new Map<string, boolean>()
  const playerMocks = {
    getStatus: vi.fn(() => playerState),
    pause: vi.fn(async () => {
      playerState = { ...playerState, state: 'paused' }
      return playerState
    }),
    resume: vi.fn(async () => {
      playerState = { ...playerState, state: 'playing' }
      return playerState
    }),
    stopFromUser: vi.fn(async () => {
      playerState = { ...IDLE_PLAYER }
      return playerState
    }),
    seek: vi.fn(async (pos: number) => {
      playerState = { ...playerState, positionSecs: pos }
      return playerState
    }),
    setVolume: vi.fn(async (volume: number, muted?: boolean) => {
      playerState = { ...playerState, volume, muted: muted ?? playerState.muted }
      return playerState
    }),
    setFullscreen: vi.fn(async (fullscreen: boolean) => {
      playerState = { ...playerState, fullscreen }
      return playerState
    }),
    cycleAudio: vi.fn(async () => playerState),
    cycleSubtitle: vi.fn(async () => playerState),
    relayKey: vi.fn(async () => undefined)
  }

  const runPowerAction = vi.fn(() => ({ ok: true as const }))
  const enqueueDownload = vi.fn(async () => ({
    ok: true as const,
    item: {
      id: 77,
      kind: 'movie' as const,
      streamId: 42,
      name: 'FR - Dune',
      fileName: 'FR - Dune.mkv',
      destPath: '/dl/Films/FR - Dune.mkv',
      containerExtension: 'mkv',
      image: null,
      seriesId: null,
      seriesName: null,
      season: null,
      episodeNum: null,
      status: 'queued' as const,
      totalBytes: null,
      receivedBytes: 0,
      queuePosition: 0,
      error: null,
      createdAt: 1,
      updatedAt: 1
    }
  }))

  const listVodStreams = vi.fn(() => ({
    total: 2,
    page: 1,
    pageSize: 30,
    items: [
      {
        streamId: 42,
        name: 'FR - Film Local (2026)',
        streamIcon: 'https://image.tmdb.org/t/p/w600/ok.jpg',
        rating: 0,
        containerExtension: 'mkv',
        categoryId: '1',
        year: 2026,
        addedAt: 100
      },
      {
        streamId: 43,
        name: 'FR - Film Secret',
        streamIcon: 'http://panel.test/secretUser/secretPass/leak.jpg',
        rating: 7.6,
        containerExtension: 'ts',
        categoryId: '1',
        year: 2025,
        addedAt: 90
      }
    ]
  }))
  const refreshMovies = vi.fn(async () => ({ categories: 2, streams: 42 }))
  const refreshSeries = vi.fn(async () => ({ categories: 1, series: 10 }))
  const refreshLive = vi.fn(async () => ({ categories: 3, channels: 50 }))

  const deps: RemoteServerDeps = {
    platform: 'win32',
    phoneBundle: {
      indexHtml: Buffer.from('<!doctype html><title>Zapp</title>'),
      assets: new Map()
    },
    emit: ((channel: keyof EventContract, payload: EventContract[keyof EventContract]) => {
      events.push({ channel, payload })
    }) as RemoteServerDeps['emit'],
    getForbiddenUrlTokens: () => ['secretUser', 'secretPass'],
    log: vi.fn(),

    listLibrary: () => [
      {
        id: 10,
        kind: 'movie',
        source: 'download',
        streamId: 42,
        seriesId: null,
        seriesName: null,
        season: null,
        episode: null,
        title: 'FR - Film Local (2026)',
        image: 'https://image.tmdb.org/t/p/w600/ok.jpg',
        filePath: '/dl/Films/local.mkv',
        sizeBytes: 4_500_000_000,
        addedAt: 1000,
        containerExtension: 'mkv'
      }
    ],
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
            image: 'https://image.tmdb.org/t/p/w600/ok.jpg',
            filePath: '/dl/Films/local.mkv',
            sizeBytes: 4_500_000_000,
            addedAt: 1000,
            containerExtension: 'mkv'
          }
        : null,
    findLibraryByStream: () => null,
    resolveLibraryFile: async (p) => (p === '/dl/Films/local.mkv' ? p : null),
    getCompletedDownloadPath: (id) => (id === 42 ? '/dl/Films/local.mkv' : null),
    listCompletedMovieIds: () => [42],

    listVodCategories: () => [{ categoryId: '1', categoryName: '|FR| ✪ FILMS 2026', parentId: 0, streamCount: 2 }],
    listVodStreams,
    searchVodStreams: ({ query }) => ({
      total: query.includes('local') ? 1 : 0,
      page: 1,
      pageSize: 20,
      items: query.includes('local')
        ? [
            {
              streamId: 42,
              name: 'FR - Film Local (2026)',
              streamIcon: 'https://image.tmdb.org/t/p/w600/ok.jpg',
              rating: 8,
              containerExtension: 'mkv',
              categoryId: '1',
              year: 2026,
              addedAt: 100
            }
          ]
        : []
    }),
    getVodStream: (id) =>
      id === 42
        ? {
            streamId: 42,
            name: 'FR - Film Local (2026)',
            streamIcon: 'https://image.tmdb.org/t/p/w600/ok.jpg',
            rating: 0,
            containerExtension: 'mkv',
            categoryId: '1',
            year: 2026,
            addedAt: 100
          }
        : null,
    getVodInfo: async (id) =>
      id === 42
        ? {
            streamId: 42,
            name: 'FR - Film Local (2026)',
            title: 'Film Local',
            year: 2026,
            plot: 'Un synopsis complet.',
            cast: 'Acteur A, Acteur B',
            director: 'Réalisateur X',
            genre: 'Sci-Fi',
            durationSecs: 7500,
            rating: 7.2,
            posterUrl: 'https://image.tmdb.org/t/p/w600/ok.jpg',
            backdropUrls: [],
            trailer: null,
            containerExtension: 'mkv',
            sizeBytes: null,
            bitrate: null,
            tmdbId: 999,
            tmdbRating: 8.1,
            tmdbVoteCount: 2450,
            imdbId: 'tt1234567'
          }
        : null,
    catalogCounts: () => ({ categories: 1, streams: 2 }),

    listSeriesCategories: () => [{ categoryId: '10', categoryName: '|FR| ✪ SERIES 2026', parentId: 0 }],
    listSeries: () => ({
      total: 1,
      page: 1,
      pageSize: 30,
      items: [
        {
          seriesId: 7,
          name: 'Silo (2023)-MULTI 4K',
          cover: 'https://image.tmdb.org/t/p/w600/silo.jpg',
          rating: 8.2,
          categoryId: '10',
          year: 2023,
          lastModified: 100,
          plot: 'Un silo souterrain.',
          genre: 'Sci-Fi'
        }
      ]
    }),
    searchSeries: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getSeries: (id) =>
      id === 7
        ? {
            seriesId: 7,
            name: 'Silo (2023)-MULTI 4K',
            cover: null,
            rating: 8.2,
            categoryId: '10',
            year: 2023,
            lastModified: 100,
            plot: null,
            genre: null
          }
        : null,
    getSeriesInfo: async (id) => ({
      seriesId: id,
      name: 'Silo (2023)-MULTI 4K',
      plot: 'Un silo souterrain.',
      cast: null,
      director: null,
      genre: 'Sci-Fi',
      year: 2023,
      rating: 8.2,
      cover: 'https://image.tmdb.org/t/p/w600/silo.jpg',
      backdropUrls: [],
      trailer: null,
      seasons: [
        {
          seasonNumber: 1,
          name: 'Saison 1',
          episodes: [
            {
              episodeId: 1001,
              title: 'FR - Silo S01E01',
              season: 1,
              episodeNum: 1,
              containerExtension: 'mkv',
              durationSecs: 3000,
              plot: null,
              rating: null,
              image: null
            }
          ]
        }
      ]
    }),
    seriesCounts: () => ({ categories: 1, series: 1 }),

    listLiveCategories: () => [{ categoryId: '29', categoryName: '|FR| ✪ TNT HD', parentId: 0 }],
    listLiveChannels: () => ({
      total: 1,
      page: 1,
      pageSize: 30,
      items: [
        {
          streamId: 269,
          name: '|FR| TF1 HD',
          icon: 'http://logo.test/tf1.png',
          number: 1,
          epgChannelId: null,
          categoryId: '29',
          hasArchive: false
        }
      ]
    }),
    searchLiveChannels: () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
    getLiveChannel: (id) =>
      id === 269
        ? {
            streamId: 269,
            name: '|FR| TF1 HD',
            icon: 'http://logo.test/tf1.png',
            number: 1,
            epgChannelId: null,
            categoryId: '29',
            hasArchive: false
          }
        : null,
    liveCounts: () => ({ categories: 1, channels: 1 }),

    refreshMovies,
    refreshSeries,
    refreshLive,

    listFavorites: () => [],
    addFavorite: (r) => {
      favs.set(`${r.kind}:${r.itemId}`, true)
    },
    removeFavorite: (kind, id) => {
      favs.delete(`${kind}:${id}`)
    },

    listProgress: () => [
      {
        kind: 'movie',
        itemId: 42,
        positionSecs: 600,
        durationSecs: 6000,
        watched: false,
        updatedAt: 1000,
        name: 'FR - Film Local (2026)',
        image: null,
        containerExtension: 'mkv',
        seriesId: null
      }
    ],
    getProgress: (kind, id) =>
      kind === 'movie' && id === 42
        ? {
            kind: 'movie',
            itemId: 42,
            positionSecs: 600,
            durationSecs: 6000,
            watched: false,
            updatedAt: 1000,
            name: 'FR - Film Local (2026)',
            image: null,
            containerExtension: 'mkv',
            seriesId: null
          }
        : null,

    enqueueDownload,
    player: playerMocks,
    runPowerAction,
    ...overrides
  }

  return {
    deps,
    events,
    favs,
    playerMocks,
    listVodStreams,
    refreshMovies,
    refreshSeries,
    refreshLive,
    runPowerAction,
    enqueueDownload,
    setPlayerState: (next: Partial<PlayerStatus>) => {
      playerState = { ...playerState, ...next }
    }
  }
}

const servers: RemoteServer[] = []
afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop()
})

describe('RemoteServer HTTP + SSE + QR auth', () => {
  it('enforces QR pairing, serves the phone page, sanitizes catalog, and revokes on token rotation', async () => {
    const h = makeHarness()
    const srv = new RemoteServer(null, '127.0.0.1')
    servers.push(srv)
    srv.attach(h.deps)

    const status = await srv.configure({ enabled: true, port: 0 })
    expect(status.running).toBe(true)
    expect(status.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(status.pairUrl).toContain('/pair?t=')
    expect(status.qrSvg).toContain('<svg ')
    const base = status.baseUrl!

    // Unauthenticated: / shows pairing prompt, /api/* returns 401
    const unauthRoot = await fetch(`${base}/`)
    expect(unauthRoot.status).toBe(200)
    expect(await unauthRoot.text()).toContain('Relie ce téléphone')
    expect((await fetch(`${base}/api/state`)).status).toBe(401)
    expect((await fetch(`${base}/pair?t=wrong-token`, { redirect: 'manual' })).status).toBe(403)

    // Valid QR pairing issues HttpOnly cookie and redirects to /
    const pairRes = await fetch(status.pairUrl!, { redirect: 'manual' })
    expect(pairRes.status).toBe(302)
    expect(pairRes.headers.get('location')).toBe('/')
    const setCookie = pairRes.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Strict')
    const cookie = setCookie.split(';')[0]!

    // Authenticated root serves the phone page (its sections: `npm run test:phone`)
    const appHtml = await (await fetch(`${base}/`, { headers: { Cookie: cookie } })).text()
    expect(appHtml).toBe('<!doctype html><title>Zapp</title>')

    // Browse strips FR prefix, hides 0 rating, and strips credential-bearing image URLs
    const browse = (await (
      await fetch(`${base}/api/browse?kind=movie`, { headers: { Cookie: cookie } })
    ).json()) as {
      categories: { name: string }[]
      items: { id: number; title: string; rating: number | null; image: string | null; local: boolean }[]
    }
    expect(browse.categories[0]!.name).toBe('✪ FILMS 2026')
    expect(browse.items[0]!.title).toBe('Film Local (2026)')
    expect(browse.items[0]!.rating).toBeNull()
    expect(browse.items[0]!.local).toBe(true)
    expect(browse.items[1]!.image).toBeNull() // credential-bearing URL stripped!
    expect(browse.items[1]!.rating).toBe(7.6)

    // Library, search, series detail
    const lib = (await (await fetch(`${base}/api/library`, { headers: { Cookie: cookie } })).json()) as {
      movies: { libraryId: number; title: string }[]
    }
    expect(lib.movies[0]!.libraryId).toBe(10)
    expect(lib.movies[0]!.title).toBe('Film Local (2026)')

    const search = (await (
      await fetch(`${base}/api/search?q=local`, { headers: { Cookie: cookie } })
    ).json()) as { movies: { id: number }[] }
    expect(search.movies).toHaveLength(1)

    const series = (await (
      await fetch(`${base}/api/series?id=7`, { headers: { Cookie: cookie } })
    ).json()) as { seasons: { episodes: { id: number; title: string; local: boolean }[] }[] }
    expect(series.seasons[0]!.episodes[0]!.id).toBe(1001)
    expect(series.seasons[0]!.episodes[0]!.title).toBe('Silo S01E01')
    expect(series.seasons[0]!.episodes[0]!.local).toBe(false)

    // Full movie detail fetches getVodInfo (plot, TMDB rating, IMDb id, director, cast)
    const movie = (await (
      await fetch(`${base}/api/movie?id=42`, { headers: { Cookie: cookie } })
    ).json()) as {
      plot: string | null
      tmdbRating: number | null
      tmdbVoteCount: number | null
      imdbId: string | null
      director: string | null
    }
    expect(movie.plot).toBe('Un synopsis complet.')
    expect(movie.tmdbRating).toBe(8.1)
    expect(movie.tmdbVoteCount).toBe(2450)
    expect(movie.imdbId).toBe('tt1234567')
    expect(movie.director).toBe('Réalisateur X')

    // Rotating token immediately invalidates previous session cookie
    const rotated = srv.regenerateToken()
    expect(rotated.pairUrl).not.toBe(status.pairUrl)
    expect((await fetch(`${base}/api/state`, { headers: { Cookie: cookie } })).status).toBe(401)
  })

  it('handles play (by ID, preferring local), nav, player, power confirmation, and SSE updates', async () => {
    const h = makeHarness()
    const srv = new RemoteServer(null, '127.0.0.1')
    servers.push(srv)
    srv.attach(h.deps)

    const status = await srv.configure({ enabled: true, port: 0 })
    const base = status.baseUrl!
    const pairRes = await fetch(status.pairUrl!, { redirect: 'manual' })
    const cookie = (pairRes.headers.get('set-cookie') ?? '').split(';')[0]!
    const post = (path: string, body: unknown) =>
      fetch(`${base}${path}`, {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })

    // Play movie 42 → resolves local file & resume position, emits REMOTE_WEB_PLAY
    expect((await post('/api/play', { type: 'movie', id: 42 })).status).toBe(200)
    const playEv = h.events.find((e) => e.channel === EventChannels.REMOTE_WEB_PLAY)
    expect(playEv).toBeDefined()
    const req = playEv!.payload as PlayRequest
    expect(req.kind).toBe('local')
    expect(req.filePath).toBe('/dl/Films/local.mkv')
    // resumeStart() intentionally rewinds 5 s before the saved position (600 -> 595).
    expect(req.startSecs).toBe(595)

    // Nav in UI mode emits REMOTE_WEB_NAV
    expect((await post('/api/nav', { action: 'right' })).status).toBe(200)
    expect(h.events.some((e) => e.channel === EventChannels.REMOTE_WEB_NAV)).toBe(true)

    // Nav in TV playback mode relays directly to mpv (and back stops playback)
    h.setPlayerState({ state: 'playing', tvSession: true })
    expect((await post('/api/nav', { action: 'ok' })).status).toBe(200)
    expect(h.playerMocks.relayKey).toHaveBeenCalledWith('ENTER')
    expect((await post('/api/nav', { action: 'back' })).status).toBe(200)
    expect(h.playerMocks.stopFromUser).toHaveBeenCalledTimes(1)

    // Player controls
    expect((await post('/api/player', { action: 'volume', value: 55 })).status).toBe(200)
    expect(h.playerMocks.setVolume).toHaveBeenCalledWith(55, false)
    expect((await post('/api/player', { action: 'next' })).status).toBe(200)
    expect(h.events.some((e) => e.channel === EventChannels.PLAYER_REMOTE)).toBe(true)

    // Power requires explicit confirm: true
    expect((await post('/api/power', { action: 'shutdown' })).status).toBe(400)
    expect(h.runPowerAction).not.toHaveBeenCalled()
    expect((await post('/api/power', { action: 'shutdown', confirm: true })).status).toBe(200)
    expect(h.runPowerAction).toHaveBeenCalledWith('shutdown')

    // Favorite & download (movie + whole season)
    expect((await post('/api/favorite', { kind: 'movie', id: 42, favorite: true })).status).toBe(200)
    expect(h.favs.has('movie:42')).toBe(true)
    expect((await post('/api/download', { kind: 'movie', id: 42 })).status).toBe(200)
    expect(h.enqueueDownload).toHaveBeenCalledWith({ kind: 'movie', streamId: 42, seriesId: undefined })
    const seasonDlRes = await post('/api/download', { kind: 'season', seriesId: 7, seasonNumber: 1 })
    expect(seasonDlRes.status).toBe(200)
    expect(await seasonDlRes.json()).toEqual({ ok: true, added: 1, skipped: 0 })
    expect(h.enqueueDownload).toHaveBeenCalledWith({ kind: 'series', streamId: 1001, seriesId: 7 })

    // SSE pushes initial player state + live updates on notifyPlayerChanged()
    const ac = new AbortController()
    const sse = await fetch(`${base}/events`, { headers: { Cookie: cookie }, signal: ac.signal })
    expect(sse.status).toBe(200)
    const reader = sse.body!.getReader()
    const first = new TextDecoder().decode((await reader.read()).value)
    expect(first).toContain('event: player')
    expect(srv.getStatus().connectedClients).toBe(1)

    h.setPlayerState({ state: 'playing', title: 'Silo S01E01', positionSecs: 42 })
    srv.notifyPlayerChanged()
    const second = new TextDecoder().decode((await reader.read()).value)
    expect(second).toContain('Silo S01E01')

    ac.abort()
  })

  it('forwards validated sortBy/sortDir on /api/browse and runs /api/refresh sequentially', async () => {
    let releaseMovies!: () => void
    const moviesGate = new Promise<void>((r) => {
      releaseMovies = r
    })
    const h = makeHarness({
      refreshMovies: vi.fn(async () => {
        await moviesGate
        return { categories: 3, streams: 120 }
      }),
      refreshSeries: vi.fn(async () => {
        throw new Error('serveur séries indisponible')
      })
    })
    const srv = new RemoteServer(null, '127.0.0.1')
    servers.push(srv)
    srv.attach(h.deps)

    const status = await srv.configure({ enabled: true, port: 0 })
    const base = status.baseUrl!
    const pairRes = await fetch(status.pairUrl!, { redirect: 'manual' })
    const cookie = (pairRes.headers.get('set-cookie') ?? '').split(';')[0]!

    // Custom sort forwarded cleanly; invalid sort falls back safely to addedAt:desc
    await fetch(`${base}/api/browse?kind=movie&sortBy=rating&sortDir=desc`, { headers: { Cookie: cookie } })
    expect(h.listVodStreams).toHaveBeenLastCalledWith(
      expect.objectContaining({ sortBy: 'rating', sortDir: 'desc' })
    )
    await fetch(`${base}/api/browse?kind=movie&sortBy=DROP_TABLE&sortDir=sideways`, {
      headers: { Cookie: cookie }
    })
    expect(h.listVodStreams).toHaveBeenLastCalledWith(
      expect.objectContaining({ sortBy: 'addedAt', sortDir: 'desc' })
    )

    // Refresh 'all': starts async (202), blocks concurrent refresh (409), isolates series failure
    const r1 = await fetch(`${base}/api/refresh`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'all' })
    })
    expect(r1.status).toBe(202)
    const r2 = await fetch(`${base}/api/refresh`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'movie' })
    })
    expect(r2.status).toBe(409)

    releaseMovies()
    // Wait for async refresh pipeline to finish
    for (let i = 0; i < 40; i++) {
      const st = (await (await fetch(`${base}/api/state`, { headers: { Cookie: cookie } })).json()) as {
        refresh: { running: boolean; summary: string | null; error: string | null }
      }
      if (!st.refresh.running) {
        expect(st.refresh.summary).toContain('120 films')
        expect(st.refresh.summary).toContain('50 chaînes')
        expect(st.refresh.error).toContain('séries')
        break
      }
      await new Promise((r) => setTimeout(r, 15))
    }
    expect(h.events.some((e) => e.channel === EventChannels.REMOTE_WEB_CATALOG_REFRESHED)).toBe(true)

    // Reject non-numeric seasonNumber (null must not coerce to 0)
    const badSeason = await fetch(`${base}/api/download`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'season', seriesId: 7, seasonNumber: null })
    })
    expect(badSeason.status).toBe(400)
  })

  it('serializes overlapping configure() calls without leaving an orphan server', async () => {
    const h = makeHarness()
    const srv = new RemoteServer(null, '127.0.0.1')
    servers.push(srv)
    srv.attach(h.deps)

    const p1 = srv.configure({ enabled: true, port: 0 })
    const p2 = srv.configure({ enabled: false, port: 0 })
    const [, finalStatus] = await Promise.all([p1, p2])
    expect(finalStatus.running).toBe(false)
    expect(srv.getStatus().running).toBe(false)
  })
})
