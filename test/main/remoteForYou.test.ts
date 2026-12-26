import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EpgEntry, PlayerStatus, RecoItem } from '@shared/index'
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

function makeDeps(overrides: Partial<RemoteServerDeps> = {}): RemoteServerDeps {
  return {
    platform: 'win32',
    emit: vi.fn() as unknown as RemoteServerDeps['emit'],
    getForbiddenUrlTokens: () => [],
    log: vi.fn(),
    listConnections: () => [
      { id: 'a', name: 'Principale', isMaster: true, includeInMix: true, maxConnections: 1 },
      { id: 'b', name: 'Seconde', isMaster: false, includeInMix: true, maxConnections: 1 }
    ],
    getMasterConnectionId: () => 'a',
    listLibrary: () => [],
    getLibraryItem: () => null,
    findLibraryByStream: () => null,
    resolveLibraryFile: async () => null,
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
    getSeriesInfo: vi.fn(),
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
    runPowerAction: () => ({ ok: true }),
    ...overrides
  }
}

async function start(overrides?: Partial<RemoteServerDeps>): Promise<{
  get: (path: string) => Promise<{ status: number; body: { items?: unknown[] } }>
  anonymous: (path: string) => Promise<number>
}> {
  const srv = new RemoteServer(null, '127.0.0.1')
  servers.push(srv)
  srv.attach(makeDeps(overrides))
  const st = await srv.configure({ enabled: true, port: 0 })
  const paired = await fetch(st.pairUrl!, { redirect: 'manual' })
  const Cookie = paired.headers.get('set-cookie')!.split(';')[0]!
  return {
    get: async (path) => {
      const r = await fetch(`${st.baseUrl}${path}`, { headers: { Cookie } })
      return { status: r.status, body: await r.json() }
    },
    anonymous: async (path) => (await fetch(`${st.baseUrl}${path}`)).status
  }
}

afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop()
})

const suggestion: RecoItem = {
  sourceId: 'a',
  kind: 'movie',
  itemId: 7,
  name: 'Titre',
  image: 'http://iptv.test/logo/motdepasse/7.jpg',
  rating: 7,
  year: 2025,
  categoryId: '1',
  categoryName: 'Films',
  containerExtension: 'mkv',
  addedAt: 1,
  reasonKind: 'taste',
  reason: 'Parce que tu regardes souvent Films'
}

const resolveSourceIds = (scope: string): string[] => (scope === 'mix' ? ['a', 'b'] : ['a'])

describe('GET /api/for-you', () => {
  it('renvoie les suggestions nettoyées de la portée demandée', async () => {
    const forYou = vi.fn(() => [suggestion])
    const api = await start({
      forYou,
      resolveSourceIds,
      getForbiddenUrlTokens: () => ['motdepasse']
    })
    const { status, body } = await api.get('/api/for-you?source=mix&kind=movie')
    expect(status).toBe(200)
    expect(forYou).toHaveBeenCalledWith({ kind: 'movie', limit: 24 }, ['a', 'b'])
    expect(body).toEqual({
      items: [
        {
          kind: 'movie',
          id: 7,
          sourceId: 'a',
          title: 'Titre',
          image: null,
          reason: 'Parce que tu regardes souvent Films'
        }
      ]
    })
  })

  it('ignore un type inconnu et suit la portée par défaut', async () => {
    const forYou = vi.fn(() => [])
    const api = await start({ forYou, resolveSourceIds, getDefaultSourceScope: () => 'mix' })
    await api.get('/api/for-you?kind=live')
    expect(forYou).toHaveBeenCalledWith({ limit: 24 }, ['a', 'b'])
  })

  it('se limite à la source principale sans registre des portées', async () => {
    const forYou = vi.fn(() => [])
    const api = await start({ forYou })
    await api.get('/api/for-you?source=mix')
    expect(forYou).toHaveBeenCalledWith({ limit: 24 }, ['a'])
  })
})

describe('GET /api/live/now', () => {
  const onAir = (): EpgEntry[] => {
    const nowSecs = Math.floor(Date.now() / 1000)
    return [
      {
        title: 'Journal',
        description: null,
        startSecs: nowSecs - 60,
        endSecs: nowSecs + 3600,
        nowPlaying: true,
        epgId: null,
        hasArchive: false
      }
    ]
  }

  it('distingue la même chaîne dans deux sources', async () => {
    const getShortEpg = vi.fn(async () => onAir())
    const api = await start({ getShortEpg })
    const { status, body } = await api.get('/api/live/now?ch=a:5&ch=b:5')
    expect(status).toBe(200)
    expect(body).toMatchObject({
      items: [
        { id: 5, sourceId: 'a', title: 'Journal' },
        { id: 5, sourceId: 'b', title: 'Journal' }
      ]
    })
  })

  it('garde la réponse d’une requête à l’autre', async () => {
    const getShortEpg = vi.fn(async () => onAir())
    const api = await start({ getShortEpg })
    await api.get('/api/live/now?ch=a:5')
    await api.get('/api/live/now?ch=a:5')
    expect(getShortEpg).toHaveBeenCalledTimes(1)
  })

  it('coupe la référence au dernier « : »', async () => {
    const getShortEpg = vi.fn(async () => onAir())
    const api = await start({
      getShortEpg,
      listConnections: () => [
        { id: 'x:y', name: 'Deux-points', isMaster: true, includeInMix: true, maxConnections: 1 }
      ]
    })
    const { status, body } = await api.get('/api/live/now?ch=x:y:5')
    expect(status).toBe(200)
    expect(body).toMatchObject({ items: [{ id: 5, sourceId: 'x:y' }] })
    expect(getShortEpg).toHaveBeenCalledWith(5, expect.any(Number), 'x:y')
  })

  it('refuse plus de 20 chaînes ou une référence mal formée', async () => {
    const getShortEpg = vi.fn(async () => onAir())
    const api = await start({ getShortEpg })
    const many = (n: number): string =>
      Array.from({ length: n }, (_, i) => `ch=a:${i + 1}`).join('&')
    expect((await api.get(`/api/live/now?${many(21)}`)).status).toBe(400)
    expect(getShortEpg).not.toHaveBeenCalled()
    for (const bad of [
      '5',
      ':5',
      'a:',
      'a:0',
      'a:-1',
      'a:1.5',
      'a:1e3',
      'a:99999999999999999999',
      'inconnue:5'
    ]) {
      expect((await api.get(`/api/live/now?ch=a:1&ch=${bad}`)).status, bad).toBe(400)
    }
    expect(getShortEpg).not.toHaveBeenCalled()
    expect((await api.get(`/api/live/now?${many(20)}`)).body.items).toHaveLength(20)
  })
})

describe('accès aux deux routes', () => {
  const paths = ['/api/for-you', '/api/live/now?ch=a:5']

  it('sans cookie : 401', async () => {
    const forYou = vi.fn(() => [suggestion])
    const getShortEpg = vi.fn(async () => [])
    const api = await start({ forYou, getShortEpg })
    for (const p of paths) expect(await api.anonymous(p)).toBe(401)
    expect(forYou).not.toHaveBeenCalled()
    expect(getShortEpg).not.toHaveBeenCalled()
  })

  it('sans dépendance : liste vide', async () => {
    const api = await start()
    for (const p of paths) {
      expect(await api.get(p)).toEqual({ status: 200, body: { items: [] } })
    }
  })
})
