import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LibraryItem, PlayerStatus, SeriesInfo } from '@shared/index'
import type { LibraryResponse } from '@shared/types/phoneApi'
import { RemoteServer, type RemoteServerDeps } from '@main/remoteServer/RemoteServer'

// La CI n'installe pas le binaire d'Electron : l'importer pour de vrai y échoue.
vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/app' } }))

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

/** Série 3 : les épisodes de la source « a » sont 10x, ceux de la source « b » 30x. */
function seriesInfo(sourceId: string): SeriesInfo {
  const base = sourceId === 'b' ? 300 : 100
  return {
    sourceId,
    seriesId: 3,
    name: `Série ${sourceId}`,
    plot: null,
    cast: null,
    director: null,
    genre: null,
    year: null,
    rating: null,
    cover: null,
    backdropUrls: [],
    trailer: null,
    seasons: [
      {
        seasonNumber: 1,
        name: null,
        episodes: [1, 2].map((n) => ({
          episodeId: base + n,
          title: `E${n}`,
          season: 1,
          episodeNum: n,
          containerExtension: 'mkv',
          durationSecs: 1500,
          plot: null,
          rating: null,
          image: null
        }))
      }
    ]
  }
}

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
    getSeriesInfo: async (_id, sourceId) => seriesInfo(sourceId ?? 'a'),
    getCachedSeriesInfo: (_id, sourceId) => seriesInfo(sourceId ?? 'a'),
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

async function library(
  overrides: Partial<RemoteServerDeps>
): Promise<{ data: LibraryResponse; text: string }> {
  const srv = new RemoteServer(null, '127.0.0.1')
  servers.push(srv)
  srv.attach(makeDeps(overrides))
  const st = await srv.configure({ enabled: true, port: 0 })
  const paired = await fetch(st.pairUrl!, { redirect: 'manual' })
  const Cookie = paired.headers.get('set-cookie')!.split(';')[0]!
  const r = await fetch(`${st.baseUrl}/api/library`, { headers: { Cookie } })
  expect(r.status).toBe(200)
  const text = await r.text()
  return { data: JSON.parse(text) as LibraryResponse, text }
}

afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop()
})

function file(id: number, kind: LibraryItem['kind'], filePath: string): LibraryItem {
  return {
    id,
    kind,
    source: 'scan',
    streamId: null,
    seriesId: null,
    seriesName: kind === 'episode' ? 'Série' : null,
    season: 1,
    episode: id,
    title: `Fichier ${id}`,
    image: null,
    filePath,
    sizeBytes: 1,
    addedAt: id,
    containerExtension: 'mkv'
  }
}

/** Comme sous Windows : dossiers en `D:\`, casse indifférente. */
const items = [
  file(1, 'movie', 'D:\\NAS\\Films\\un.mkv'),
  file(2, 'movie', 'C:\\Videos\\deux.mkv'),
  file(3, 'episode', 'd:\\nas\\series\\trois.mkv'),
  file(4, 'episode', 'C:\\Videos\\quatre.mkv'),
  file(5, 'file', 'D:\\NAS\\cinq.mkv'),
  // Un dossier voisin qui commence pareil n'est pas dans « D:\NAS ».
  file(6, 'recording', 'D:\\NAS2\\six.mkv')
]
const dirs = () => ({ downloadDir: 'C:\\Videos', extraLibraryDirs: ['D:\\NAS'] })
const flags = (list: { libraryId: number; nas: boolean }[]) => list.map((f) => [f.libraryId, f.nas])

describe('/api/library : fichiers du NAS', () => {
  it('marque les fichiers d’un dossier supplémentaire, sans changer `source`', async () => {
    const { data, text } = await library({ listLibrary: () => items, getLibraryDirs: dirs })
    expect(flags(data.movies)).toEqual([
      [1, true],
      [2, false]
    ])
    expect(flags(data.series[0]!.episodes)).toEqual([
      [3, true],
      [4, false]
    ])
    expect(flags(data.others)).toEqual([
      [5, true],
      [6, false]
    ])
    expect(new Set([...data.movies, ...data.others].map((f) => f.source))).toEqual(
      new Set(['scan'])
    )
    // Aucun chemin ne sort du PC.
    expect(text).not.toMatch(/NAS|Videos|filePath/)
  })

  it('sans dossier supplémentaire, rien n’est marqué', async () => {
    const { data } = await library({ listLibrary: () => items })
    expect([...data.movies, ...data.others].some((f) => f.nas)).toBe(false)
  })
})
