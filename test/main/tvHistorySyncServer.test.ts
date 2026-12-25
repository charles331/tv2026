import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { EventChannels } from '@shared/index'
import { RemoteServer, type RemoteServerDeps } from '../../src/main/remoteServer/RemoteServer'

const dir = mkdtempSync(join(tmpdir(), 'tv2026-tvsync-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

const { initDatabase, closeDatabase } = await import('../../src/main/store/db')
const favoritesRepo = await import('../../src/main/store/favoritesRepo')
const progressRepo = await import('../../src/main/store/progressRepo')

const server = new RemoteServer(dir, '127.0.0.1')
const emit = vi.fn()

beforeAll(() => initDatabase())
afterAll(async () => {
  await server.stop()
  closeDatabase()
  rmSync(dir, { recursive: true, force: true })
})

it('shares history and favorites with the paired TV only, for the connection it uses', async () => {
  const row = { kind: 'movie' as const, durationSecs: 6000, watched: false, image: null, containerExtension: 'mkv', seriesId: null }
  progressRepo.saveProgress({ ...row, sourceId: 'main', itemId: 1, positionSecs: 900, name: 'PC' })
  progressRepo.saveProgress({ ...row, sourceId: 'other', itemId: 2, positionSecs: 900, name: 'Autre source' })
  favoritesRepo.addFavorite({ sourceId: 'main', kind: 'live', itemId: 4, name: 'Chaîne' })

  server.attach({
    platform: 'linux',
    emit,
    log: vi.fn(),
    getForbiddenUrlTokens: () => ['secretpw'],
    getMasterConnectionId: () => 'main',
    getXtreamCredentials: () => ({ baseUrl: 'http://iptv', username: 'u', password: 'secretpw' }),
    getVodStream: (id: number) => ({ streamId: id, sourceId: 'main', name: 'Film', streamIcon: null, containerExtension: 'mkv' }),
    listFavorites: favoritesRepo.listFavorites,
    addFavorite: favoritesRepo.addFavorite,
    removeFavorite: favoritesRepo.removeFavorite,
    listProgress: progressRepo.listProgress,
    getProgress: progressRepo.getProgress,
    saveProgress: progressRepo.saveProgress
  } as unknown as RemoteServerDeps)
  const { baseUrl, pairingPin } = await server.configure({ enabled: true, port: 0 })
  const pair = await fetch(`${baseUrl}/pair-pin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: pairingPin, bearer: true })
  })
  const { sessionToken } = (await pair.json()) as { sessionToken: string }
  const cookie = (pair.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  const post = (path: string, body: unknown, auth: Record<string, string>): Promise<Response> =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify(body)
    })
  const tv = { Authorization: `Bearer ${sessionToken}` }

  expect((await post('/api/tizen/sync', {}, { Cookie: cookie })).status).toBe(403)

  const now = Date.now()
  const res = await post(
    '/api/tizen/sync',
    {
      now,
      progress: [
        { kind: 'movie', id: 5, title: 'Vu sur la TV', positionSecs: 700, durationSecs: 6000, updatedAt: now - 60_000, image: 'http://img/secretpw.jpg' }
      ],
      favorites: [
        { kind: 'series', id: 6, favorite: true, title: 'Série', at: now - 60_000 },
        { kind: 'live', id: 4, favorite: false, at: now + 1000 }
      ]
    },
    tv
  )
  const data = (await res.json()) as { applied: number; progress: { id: number }[]; favorites: Record<string, { id: number }[]> }
  expect(data.applied).toBe(3)
  expect(data.progress.map((p) => p.id)).toEqual([1, 5])
  expect(data.favorites).toMatchObject({ movie: [], series: [{ id: 6 }], live: [] })
  const stored = progressRepo.getProgress('movie', 5, 'main')
  expect(stored).toMatchObject({ positionSecs: 700, name: 'Vu sur la TV', image: null })
  expect(Math.abs(stored!.updatedAt - (now - 60_000))).toBeLessThan(5000)
  expect(emit).toHaveBeenCalledWith(EventChannels.PROGRESS_CHANGED, {})
  expect(emit).toHaveBeenCalledWith(EventChannels.FAVORITES_CHANGED, {})

  // A playback in PC mode answers the row the TV copies.
  const saved = await post('/api/progress', { type: 'movie', id: 1, positionSecs: 1500, durationSecs: 6000 }, tv)
  expect(await saved.json()).toMatchObject({ ok: true, entry: { kind: 'movie', id: 1, positionSecs: 1500 } })
})
