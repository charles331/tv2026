import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowseResponse } from '@shared/types/phoneApi'
import { RemoteServer, type RemoteServerDeps } from '@main/remoteServer/RemoteServer'

const servers: RemoteServer[] = []
afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop()
})

/** La catégorie 5 existe dans les deux sources, sous deux noms. */
const categories = [
  { sourceId: 'a', categoryId: '5', categoryName: 'Action', parentId: 0, streamCount: 1 },
  { sourceId: 'b', categoryId: '5', categoryName: 'Enfants', parentId: 0, streamCount: 1 }
]
const films = ['a', 'b'].map((sourceId, i) => ({
  sourceId,
  streamId: i + 1,
  name: `Film ${sourceId}`,
  streamIcon: null,
  rating: null,
  containerExtension: 'mkv',
  categoryId: '5',
  year: null,
  addedAt: 1
}))

/** Seules les dépendances que `/api/browse?kind=movie` emploie. */
const deps = {
  platform: 'win32',
  emit: vi.fn(),
  log: vi.fn(),
  getForbiddenUrlTokens: () => [],
  getMasterConnectionId: () => 'a',
  listConnections: () => [],
  resolveSourceIds: (scope: string) =>
    scope === 'mix' ? ['a', 'b'] : scope === 'b' ? ['b'] : ['a'],
  listLibrary: () => [],
  listCompletedMovieIds: () => [],
  listVodCategories: (ids: readonly string[]) => categories.filter((c) => ids.includes(c.sourceId)),
  listVodStreams: (req: { categoryId: string | null }, ids: readonly string[]) => {
    const items = films.filter(
      (f) => ids.includes(f.sourceId) && (!req.categoryId || f.categoryId === req.categoryId)
    )
    return { total: items.length, page: 1, pageSize: 30, items }
  }
} as unknown as RemoteServerDeps

async function browse(query: string): Promise<BrowseResponse> {
  const srv = new RemoteServer(null, '127.0.0.1')
  servers.push(srv)
  srv.attach(deps)
  const st = await srv.configure({ enabled: true, port: 0 })
  const paired = await fetch(st.pairUrl!, { redirect: 'manual' })
  const Cookie = paired.headers.get('set-cookie')!.split(';')[0]!
  const r = await fetch(`${st.baseUrl}/api/browse?kind=movie&${query}`, { headers: { Cookie } })
  expect(r.status).toBe(200)
  return (await r.json()) as BrowseResponse
}

const titles = (data: BrowseResponse): string[] => data.items.map((i) => i.title)

describe('/api/browse : catégories de deux sources', () => {
  it('dit la source de chaque catégorie et nomme chaque titre d’après la sienne', async () => {
    const data = await browse('source=mix')
    expect(data.categories.map((c) => [c.sourceId, c.id, c.name])).toEqual([
      ['a', '5', 'Action'],
      ['b', '5', 'Enfants']
    ])
    expect(data.items.map((i) => 'categoryName' in i && i.categoryName)).toEqual([
      'Action',
      'Enfants'
    ])
  })

  it('`categorySource` limite la catégorie à sa source, sans réduire la liste des catégories', async () => {
    const data = await browse('source=mix&categoryId=5&categorySource=b')
    expect(titles(data)).toEqual(['Film b'])
    expect(data.categories).toHaveLength(2)
  })

  it('sans `categorySource`, comme avant', async () => {
    expect(titles(await browse('source=mix&categoryId=5'))).toEqual(['Film a', 'Film b'])
  })

  it('sans catégorie, `categorySource` ne change rien', async () => {
    expect(titles(await browse('source=mix&categorySource=b'))).toEqual(['Film a', 'Film b'])
  })

  it('une source inconnue est traitée comme `source` : la principale', async () => {
    expect(titles(await browse('source=mix&categoryId=5&categorySource=zz'))).toEqual(['Film a'])
  })
})
