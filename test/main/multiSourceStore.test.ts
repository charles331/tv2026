import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PlayerStatus } from '@shared/index'
import { RemoteServer, type RemoteServerDeps } from '../../src/main/remoteServer/RemoteServer'

const dir = mkdtempSync(join(tmpdir(), 'tv2026-multisrc-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

const { initDatabase, closeDatabase } = await import('../../src/main/store/db')
const catalogRepo = await import('../../src/main/store/catalogRepo')
const seriesRepo = await import('../../src/main/store/seriesRepo')
const liveRepo = await import('../../src/main/store/liveRepo')
const favoritesRepo = await import('../../src/main/store/favoritesRepo')
const progressRepo = await import('../../src/main/store/progressRepo')
const m3uRepo = await import('../../src/main/store/m3uRepo')

describe('SQLite v13 multi-source isolation (Master + Child)', () => {
  beforeAll(() => {
    initDatabase()
  })

  afterAll(() => {
    closeDatabase()
    rmSync(dir, { recursive: true, force: true })
  })

  it('stores colliding stream_ids across Master and Child with zero collision and zero search pollution', () => {
    // Master ('default') and Child ('child-1') both have streamId=42 and categoryId='cat-1'
    catalogRepo.upsertCategories(
      [{ categoryId: 'cat-1', categoryName: 'Action Master', parentId: 0 }],
      'default'
    )
    catalogRepo.upsertCategories(
      [{ categoryId: 'cat-1', categoryName: 'Action Child', parentId: 0 }],
      'child-1'
    )

    catalogRepo.upsertStreams(
      [
        {
          streamId: 42,
          name: 'Matrix Master',
          streamIcon: null,
          rating: 8.7,
          containerExtension: 'mkv',
          categoryId: 'cat-1',
          year: 1999,
          addedAt: 1000
        }
      ],
      'default'
    )
    catalogRepo.upsertStreams(
      [
        {
          streamId: 42,
          name: 'Matrix Child Exclusive',
          streamIcon: null,
          rating: 9.1,
          containerExtension: 'mp4',
          categoryId: 'cat-1',
          year: 2003,
          addedAt: 2000
        }
      ],
      'child-1'
    )

    // Master-only search returns ONLY Master (zero pollution!)
    const masterSearch = catalogRepo.searchStreams({ query: 'Matrix', page: 1, pageSize: 20 }, [
      'default'
    ])
    expect(masterSearch.total).toBe(1)
    expect(masterSearch.items[0]?.name).toBe('Matrix Master')
    expect(masterSearch.items[0]?.sourceId).toBe('default')

    // Child-only search returns ONLY Child
    const childSearch = catalogRepo.searchStreams({ query: 'Matrix', page: 1, pageSize: 20 }, [
      'child-1'
    ])
    expect(childSearch.total).toBe(1)
    expect(childSearch.items[0]?.name).toBe('Matrix Child Exclusive')
    expect(childSearch.items[0]?.sourceId).toBe('child-1')

    // Mix returns both with distinct sourceId
    const mixSearch = catalogRepo.searchStreams({ query: 'Matrix', page: 1, pageSize: 20 }, [
      'default',
      'child-1'
    ])
    expect(mixSearch.total).toBe(2)
    expect(mixSearch.items.map((x) => x.sourceId).sort()).toEqual(['child-1', 'default'])

    // Direct getStream disambiguates by sourceId
    expect(catalogRepo.getStream(42, 'default')?.name).toBe('Matrix Master')
    expect(catalogRepo.getStream(42, 'child-1')?.name).toBe('Matrix Child Exclusive')

    // Series & Live isolation (including composite FK (source_id, category_id))
    seriesRepo.upsertCategories([{ categoryId: 's1', categoryName: 'Séries M', parentId: 0 }], 'default')
    seriesRepo.upsertCategories([{ categoryId: 's1', categoryName: 'Séries C', parentId: 0 }], 'child-1')
    seriesRepo.upsertSeries(
      [
        {
          seriesId: 99,
          name: 'Fallout Master',
          cover: null,
          rating: 8.5,
          categoryId: 's1',
          year: 2024,
          lastModified: 100,
          plot: null,
          genre: null
        }
      ],
      'default'
    )
    seriesRepo.upsertSeries(
      [
        {
          seriesId: 99,
          name: 'Fallout Child',
          cover: null,
          rating: 8.5,
          categoryId: 's1',
          year: 2024,
          lastModified: 200,
          plot: null,
          genre: null
        }
      ],
      'child-1'
    )
    expect(seriesRepo.searchSeries({ query: 'Fallout', page: 1, pageSize: 10 }, ['default']).total).toBe(1)
    expect(
      seriesRepo.searchSeries({ query: 'Fallout', page: 1, pageSize: 10 }, ['default', 'child-1']).total
    ).toBe(2)

    liveRepo.upsertCategories([{ categoryId: 'l1', categoryName: 'Live M', parentId: 0 }], 'default')
    liveRepo.upsertCategories([{ categoryId: 'l1', categoryName: 'Live C', parentId: 0 }], 'child-1')
    liveRepo.upsertChannels(
      [
        {
          streamId: 7,
          name: 'TF1 Master',
          icon: null,
          number: 1,
          epgChannelId: 'tf1.fr',
          categoryId: 'l1',
          hasArchive: false
        }
      ],
      'default'
    )
    liveRepo.upsertCategories([{ categoryId: 'l1', categoryName: 'Live M', parentId: 0 }], 'default')
    liveRepo.upsertCategories([{ categoryId: 'l1', categoryName: 'Live C', parentId: 0 }], 'child-1')
    liveRepo.upsertChannels(
      [
        {
          streamId: 7,
          name: 'TF1 Child Backup',
          icon: null,
          number: 1,
          epgChannelId: 'tf1.fr',
          categoryId: 'l1',
          hasArchive: false
        }
      ],
      'child-1'
    )
    expect(liveRepo.searchChannels({ query: 'TF1', page: 1, pageSize: 10 }, ['default']).total).toBe(1)
    expect(liveRepo.searchChannels({ query: 'TF1', page: 1, pageSize: 10 }, ['child-1']).items[0]?.name).toBe(
      'TF1 Child Backup'
    )

    // Favorites & WatchProgress keep Master and Child separate for same item_id=42
    favoritesRepo.addFavorite({
      kind: 'movie',
      itemId: 42,
      name: 'Matrix Child Exclusive',
      image: null,
      sourceId: 'child-1'
    })
    expect(favoritesRepo.isFavorite('movie', 42, 'default')).toBe(false)
    expect(favoritesRepo.isFavorite('movie', 42, 'child-1')).toBe(true)

    progressRepo.saveProgress({
      kind: 'movie',
      itemId: 42,
      seriesId: null,
      name: 'Matrix Child Exclusive',
      image: null,
      containerExtension: null,
      positionSecs: 1200,
      durationSecs: 7200,
      watched: false,
      sourceId: 'child-1'
    })
    expect(progressRepo.getProgress('movie', 42, 'default')).toBeNull()
    expect(progressRepo.getProgress('movie', 42, 'child-1')?.positionSecs).toBe(1200)

    // M3U URLs isolated per sourceId
    m3uRepo.replaceStreamUrls(
      [{ kind: 'live', itemId: 7, url: 'https://master.example/7.m3u8' }],
      { playlistEpgUrl: null, refreshedAt: 1 },
      undefined,
      'default'
    )
    m3uRepo.replaceStreamUrls(
      [{ kind: 'live', itemId: 7, url: 'https://child.example/7.m3u8' }],
      { playlistEpgUrl: null, refreshedAt: 1 },
      undefined,
      'child-1'
    )
    expect(m3uRepo.getStreamUrl('live', 7, undefined, 'default')).toBe('https://master.example/7.m3u8')
    expect(m3uRepo.getStreamUrl('live', 7, undefined, 'child-1')).toBe('https://child.example/7.m3u8')

    // Clearing Child leaves Master 100% intact
    catalogRepo.clearAll('child-1')
    seriesRepo.clearAll('child-1')
    liveRepo.clearAll('child-1')
    m3uRepo.clearAll('child-1')
    expect(catalogRepo.getStream(42, 'child-1')).toBeNull()
    expect(catalogRepo.getStream(42, 'default')?.name).toBe('Matrix Master')
    expect(seriesRepo.getSeries(99, 'default')?.name).toBe('Fallout Master')
    expect(liveRepo.getChannel(7, 'default')?.name).toBe('TF1 Master')
    expect(m3uRepo.getStreamUrl('live', 7, undefined, 'default')).toBe('https://master.example/7.m3u8')
  })

  it('gracefully coerces orphan/unlisted provider categoryIds to null without throwing FOREIGN KEY constraint failed', () => {
    catalogRepo.upsertStreams(
      [
        {
          streamId: 5001,
          name: 'Orphan Cat Movie',
          streamIcon: null,
          rating: 7.5,
          containerExtension: 'mkv',
          categoryId: '999999-missing',
          year: 2025,
          addedAt: 1000
        }
      ],
      'default'
    )
    expect(catalogRepo.getStream(5001, 'default')?.categoryId).toBe('')

    seriesRepo.upsertSeries(
      [
        {
          seriesId: 5002,
          name: 'Orphan Cat Series',
          cover: null,
          rating: 8.0,
          categoryId: '999999-missing',
          year: 2025,
          lastModified: 1000,
          plot: null,
          genre: null
        }
      ],
      'default'
    )
    expect(seriesRepo.getSeries(5002, 'default')?.categoryId).toBe('')

    liveRepo.upsertChannels(
      [
        {
          streamId: 5003,
          name: 'Orphan Cat Live Channel',
          icon: null,
          number: 99,
          epgChannelId: null,
          categoryId: '999999-missing',
          hasArchive: false
        }
      ],
      'default'
    )
    expect(liveRepo.getChannel(5003, 'default')?.categoryId).toBe('')
  })

  it('scopes RemoteServer /api/state, /api/search, and /api/movie by source without polluting Master', async () => {
    // Re-seed both sources for RemoteServer test
    catalogRepo.upsertCategories([{ categoryId: 'cat-1', categoryName: 'Action Child', parentId: 0 }], 'child-1')
    catalogRepo.upsertStreams(
      [
        {
          streamId: 42,
          name: 'Inception Master',
          streamIcon: null,
          rating: 8.8,
          containerExtension: 'mkv',
          categoryId: 'cat-1',
          year: 2010,
          addedAt: 1000
        }
      ],
      'default'
    )
    catalogRepo.upsertStreams(
      [
        {
          streamId: 42,
          name: 'Inception Child 4K',
          streamIcon: null,
          rating: 8.9,
          containerExtension: 'mp4',
          categoryId: 'cat-1',
          year: 2010,
          addedAt: 2000
        }
      ],
      'child-1'
    )

    const idlePlayer: PlayerStatus = {
      state: 'idle',
      positionSecs: 0,
      durationSecs: null,
      volume: 100,
      muted: false,
      fullscreen: false,
      source: null,
      title: null,
      audioTrack: null,
      recording: false
    }

    const tokenDir = mkdtempSync(join(tmpdir(), 'tv2026-remote-ms-'))
    const deps: RemoteServerDeps = {
      platform: 'linux',
      emit: () => {},
      getForbiddenUrlTokens: () => [],
      log: () => {},
      listConnections: () => [
        { id: 'default', name: 'Principal', isMaster: true, includeInMix: true, maxConnections: 2 },
        { id: 'child-1', name: 'Backup 4K', isMaster: false, includeInMix: true, maxConnections: 1 }
      ],
      getMasterConnectionId: () => 'default',
      resolveSourceIds: (scope) => {
        if (!scope || scope === 'master') return ['default']
        if (scope === 'mix') return ['default', 'child-1']
        return [scope]
      },
      getDefaultSourceScope: () => 'master',
      listLibrary: () => [],
      getLibraryItem: () => null,
      findLibraryByStream: () => null,
      resolveLibraryFile: async () => null,
      getCompletedDownloadPath: () => null,
      listCompletedMovieIds: () => [],
      listVodCategories: (srcIds) => catalogRepo.listCategories(srcIds),
      listVodStreams: (req, srcIds) => catalogRepo.listStreams(req, srcIds),
      searchVodStreams: (req, srcIds) => catalogRepo.searchStreams(req, srcIds),
      getVodStream: (id, srcId) => catalogRepo.getStream(id, srcId),
      getVodInfo: async () => null,
      catalogCounts: (srcIds) => catalogRepo.catalogCounts(srcIds),
      listSeriesCategories: (srcIds) => seriesRepo.listCategories(srcIds),
      listSeries: (req, srcIds) => seriesRepo.listSeries(req, srcIds),
      searchSeries: (req, srcIds) => seriesRepo.searchSeries(req, srcIds),
      getSeries: (id, srcId) => seriesRepo.getSeries(id, srcId),
      getSeriesInfo: async () => {
        throw new Error('not used')
      },
      seriesCounts: (srcIds) => seriesRepo.seriesCounts(srcIds),
      listLiveCategories: (srcIds) => liveRepo.listCategories(srcIds),
      listLiveChannels: (req, srcIds) => liveRepo.listChannels(req, srcIds),
      searchLiveChannels: (req, srcIds) => liveRepo.searchChannels(req, srcIds),
      getLiveChannel: (id, srcId) => liveRepo.getChannel(id, srcId),
      liveCounts: (srcIds) => liveRepo.liveCounts(srcIds),
      refreshMovies: async () => ({ categories: 0, streams: 0 }),
      refreshSeries: async () => ({ categories: 0, series: 0 }),
      refreshLive: async () => ({ categories: 0, channels: 0 }),
      listFavorites: (kind) => favoritesRepo.listFavorites(kind),
      addFavorite: () => {},
      removeFavorite: () => {},
      listProgress: () => progressRepo.listProgress(),
      getProgress: (kind, id, srcId) => progressRepo.getProgress(kind, id, srcId),
      saveProgress: () => {},
      enqueueDownload: async () => ({ ok: false, message: 'disabled' }),
      player: {
        getStatus: () => idlePlayer,
        pause: async () => idlePlayer,
        resume: async () => idlePlayer,
        stopFromUser: async () => idlePlayer,
        seek: async () => idlePlayer,
        setVolume: async () => idlePlayer,
        setFullscreen: async () => idlePlayer,
        cycleAudio: async () => idlePlayer,
        cycleSubtitle: async () => idlePlayer,
        relayKey: async () => {}
      },
      runPowerAction: () => ({ ok: false, message: 'unsupported' })
    }

    const server = new RemoteServer(tokenDir, '127.0.0.1')
    server.attach(deps)
    await server.configure({ enabled: true, port: 0 })
    const status = server.getStatus()
    const base = status.baseUrl!
    const pairRes = await fetch(status.pairUrl!, { redirect: 'manual' })
    const rawCookie = pairRes.headers.get('set-cookie') ?? ''
    const cookie = rawCookie.split(';')[0] ?? ''
    const headers = { Cookie: cookie }

    try {
      // 1. /api/state exposes connections + defaultSourceScope
      const stateRes = await fetch(`${base}/api/state`, { headers })
      expect(stateRes.status).toBe(200)
      const state = (await stateRes.json()) as {
        defaultSourceScope: string
        connections: Array<{ id: string; name: string; isMaster: boolean }>
      }
      expect(state.defaultSourceScope).toBe('master')
      expect(state.connections.map((c) => c.id)).toEqual(['default', 'child-1'])
      expect(state.connections[0]?.isMaster).toBe(true)
      expect(state.connections[1]?.isMaster).toBe(false)

      // 2. Default /api/search?q=Inception returns ONLY Master (zero pollution, sourceName=null)
      const masterRes = await fetch(`${base}/api/search?q=Inception&scope=movie`, { headers })
      const masterData = (await masterRes.json()) as {
        movies: Array<{ id: number; title: string; sourceId: string; sourceName: string | null }>
      }
      expect(masterData.movies).toHaveLength(1)
      expect(masterData.movies[0]?.title).toBe('Inception Master')
      expect(masterData.movies[0]?.sourceName).toBeUndefined()

      // 3. /api/search?q=Inception&source=mix returns both, with sourceName ONLY on Child
      const mixRes = await fetch(`${base}/api/search?q=Inception&scope=movie&source=mix`, { headers })
      const mixData = (await mixRes.json()) as {
        movies: Array<{ id: number; title: string; sourceId: string; sourceName: string | null }>
      }
      expect(mixData.movies).toHaveLength(2)
      const mMaster = mixData.movies.find((m) => m.sourceId === 'default')
      const mChild = mixData.movies.find((m) => m.sourceId === 'child-1')
      expect(mMaster?.sourceName).toBeUndefined()
      expect(mChild?.sourceName).toBe('Backup 4K')

      // 4. /api/movie?id=42&sourceId=child-1 fetches the Child movie specifically
      const movieRes = await fetch(`${base}/api/movie?id=42&sourceId=child-1`, { headers })
      const movieData = (await movieRes.json()) as {
        title: string
        sourceId: string
        sourceName: string | null
      }
      expect(movieData.title).toBe('Inception Child 4K')
      expect(movieData.sourceId).toBe('child-1')
      expect(movieData.sourceName).toBe('Backup 4K')
    } finally {
      await server.stop()
      rmSync(tokenDir, { recursive: true, force: true })
    }
  })
})
