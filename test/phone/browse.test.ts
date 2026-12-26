import { describe, expect, it } from 'vitest'
import type { BrowseResponse, CatalogItem, ResumeItem } from '@shared/types/phoneApi'
import {
  browseParams,
  createBrowseList,
  mergePage,
  windowRange,
  type BrowseFilters
} from '@phone/lib/browse'
import { homeLive, isLiked, splitEpisode } from '@phone/lib/home'

const item = (sourceId: string, id: number): CatalogItem => ({
  id,
  sourceId,
  title: `${sourceId}${id}`,
  image: null,
  rating: null,
  year: null,
  local: false,
  lang: null
})

function response(
  items: CatalogItem[],
  page = 1,
  total = 90,
  categories: string[] = ['1', '2'],
  source = 'a'
): BrowseResponse {
  return {
    kind: 'movie',
    sortBy: 'addedAt',
    sortDir: 'desc',
    categories: categories.map((id) => ({ id, sourceId: source, name: `Cat ${id}`, count: 1 })),
    total,
    page,
    pageSize: 30,
    items
  }
}

const titles = (data: BrowseResponse | null): string[] => data?.items.map((i) => i.title) ?? []
const tick = (): Promise<void> => new Promise((done) => setTimeout(done))

/** Un PC dont chaque demande attend qu'on y réponde. */
function fakePc() {
  const calls: {
    params: Record<string, string>
    signal: AbortSignal
    ok: (r: BrowseResponse) => Promise<void>
    fail: (message: string) => Promise<void>
  }[] = []
  const list = createBrowseList(
    'movie',
    (params, signal) =>
      new Promise((resolve, reject) => {
        calls.push({
          params,
          signal,
          ok: (r) => (resolve(r), tick()),
          fail: (message) => (reject(new Error(message)), tick())
        })
      })
  )
  return { list, calls }
}

describe('browseParams', () => {
  it('envoie les filtres comme l’ancienne page', () => {
    const filters: BrowseFilters = {
      source: 'mix',
      categoryId: '12',
      categorySource: 'b',
      sort: 'rating:desc',
      audio: 'fr',
      subFr: true
    }
    expect(browseParams('movie', filters, 2)).toEqual({
      kind: 'movie',
      source: 'mix',
      categoryId: '12',
      categorySource: 'b',
      sortBy: 'rating',
      sortDir: 'desc',
      audio: 'fr',
      subFr: '1',
      page: '2',
      pageSize: '30'
    })
  })

  it('tait les filtres vides, et la langue pour le direct', () => {
    const none = { source: 'master', categoryId: '', sort: '', audio: '' as const, subFr: false }
    const bare = { source: 'master', page: '1', pageSize: '30' }
    expect(browseParams('series', none, 1)).toEqual({ kind: 'series', ...bare })
    expect(browseParams('live', { ...none, audio: 'vo', subFr: true }, 1)).toEqual({
      kind: 'live',
      ...bare
    })
  })
})

describe('mergePage', () => {
  it('ajoute une page sans doublon de source + id', () => {
    const first = mergePage(null, response([item('a', 7), item('b', 7)]))
    const both = mergePage(first, response([item('a', 7), item('a', 8)], 2, 91))
    expect(titles(both)).toEqual(['a7', 'b7', 'a8'])
    expect([both.page, both.total]).toEqual([2, 91])
  })
})

describe('liste d’un catalogue', () => {
  it('ignore une page arrivée après un changement de filtre', async () => {
    const { list, calls } = fakePc()
    list.open('master')
    await calls[0].ok(response([item('a', 1)]))
    list.more()
    list.filter({ audio: 'vo' })
    expect(calls[1].signal.aborted).toBe(true)
    await calls[2].ok(response([item('a', 3)]))
    await calls[1].ok(response([item('a', 2)], 2))
    expect(titles(list.get().data)).toEqual(['a3'])
    expect(calls[2].params).toMatchObject({ audio: 'vo', page: '1' })
  })

  it('ne demande qu’une page à la fois et s’arrête au total', async () => {
    const { list, calls } = fakePc()
    list.open('master')
    list.more()
    expect(calls).toHaveLength(1)
    await calls[0].ok(response([item('a', 1)], 1, 31))
    list.more()
    list.more()
    expect(calls).toHaveLength(2)
    await calls[1].ok(response([item('a', 2)], 2, 31))
    expect(list.get().done).toBe(true)
    list.more()
    expect(calls).toHaveLength(2)
  })

  it('s’arrête sur une page qui n’apporte que des doublons', async () => {
    const { list, calls } = fakePc()
    list.open('master')
    await calls[0].ok(response([item('a', 1)], 1, 900))
    list.more()
    await calls[1].ok(response([item('a', 1)], 2, 900))
    expect(list.get().done).toBe(true)
    list.more()
    expect(calls).toHaveLength(2)
  })

  it('garde ce qui est chargé après un échec, et reprend à la même page', async () => {
    const { list, calls } = fakePc()
    list.open('master')
    await calls[0].ok(response([item('a', 1)]))
    list.more()
    await calls[1].fail('PC injoignable.')
    expect(list.get()).toMatchObject({ error: 'PC injoignable.', loading: false })
    expect(titles(list.get().data)).toEqual(['a1'])
    list.more()
    expect(calls).toHaveLength(2)
    list.retry()
    expect(calls[2].params.page).toBe('2')
    await calls[2].ok(response([item('a', 2)], 2))
    expect(titles(list.get().data)).toEqual(['a1', 'a2'])
    expect(list.get().error).toBeNull()
  })

  it('garde ses filtres et ses pages, et repart de la page 1 quand la source change', async () => {
    const { list, calls } = fakePc()
    list.open('master')
    list.filter({ sort: 'name:asc' })
    await calls[1].ok(response([item('a', 1)]))
    list.open('master')
    expect(calls).toHaveLength(2)
    list.open('mix')
    expect(calls[2].params).toMatchObject({ source: 'mix', sortBy: 'name', page: '1' })
    expect(list.get().data).toBeNull()
  })

  it('ne relit pas pendant une mise à jour du catalogue, puis une fois à la fin', async () => {
    const { list, calls } = fakePc()
    list.open('master', 100)
    await calls[0].ok(response([item('a', 1)]))
    // La mise à jour commence : le PC ne dit plus de date.
    list.open('master', null)
    list.open('master', 100)
    expect(calls).toHaveLength(1)
    list.open('master', null)
    list.open('master', 200)
    expect(calls).toHaveLength(2)
  })

  it('après une mise à jour, garde tout à l’écran jusqu’à avoir relu autant de pages', async () => {
    const { list, calls } = fakePc()
    list.open('master', 100)
    await calls[0].ok(response([item('a', 1)]))
    list.more()
    await calls[1].ok(response([item('a', 2)], 2))
    list.open('master', 200)
    expect(titles(list.get().data)).toEqual(['a1', 'a2'])
    await calls[2].ok(response([item('a', 9)]))
    expect(titles(list.get().data)).toEqual(['a1', 'a2'])
    expect(calls[3].params.page).toBe('2')
    await calls[3].ok(response([item('a', 1)], 2))
    expect(titles(list.get().data)).toEqual(['a9', 'a1'])
    expect(calls).toHaveLength(4)
  })

  it('une relecture en échec garde la liste, et « Réessayer » la recommence', async () => {
    const { list, calls } = fakePc()
    list.open('master', 100)
    await calls[0].ok(response([item('a', 1)]))
    list.open('master', 200)
    await calls[1].fail('non')
    expect(titles(list.get().data)).toEqual(['a1'])
    list.retry()
    expect(calls[2].params.page).toBe('1')
    await calls[2].ok(response([item('a', 2)]))
    expect(titles(list.get().data)).toEqual(['a2'])
  })

  it('ne demande rien tant que la source n’est pas connue', () => {
    const { list, calls } = fakePc()
    list.open(null)
    expect(calls).toHaveLength(0)
  })

  it('redemande à la visite suivante quand rien n’a pu être lu', async () => {
    const { list, calls } = fakePc()
    list.open('master')
    await calls[0].fail('non')
    list.open('master')
    expect(calls).toHaveLength(2)
  })

  it('oublie la catégorie dès que la source change', async () => {
    const { list, calls } = fakePc()
    list.open('master')
    await calls[0].ok(response([]))
    list.filter({ categoryId: '2', categorySource: 'a' })
    await calls[1].ok(response([item('a', 1)]))
    list.open('mix')
    expect(list.get().filters).toMatchObject({ categoryId: '', categorySource: '' })
    expect(calls[2].params).not.toHaveProperty('categoryId')
    expect(calls[2].params).not.toHaveProperty('categorySource')
  })

  it('abandonne une catégorie disparue du catalogue, même si son id sert ailleurs', async () => {
    const { list, calls } = fakePc()
    list.open('mix', 100)
    await calls[0].ok(response([]))
    list.filter({ categoryId: '2', categorySource: 'a' })
    await calls[1].ok(response([item('a', 1)], 1, 1, ['2']))
    list.open('mix', 200)
    const other = response([], 1, 0)
    other.categories = [{ id: '2', sourceId: 'b', name: 'Autre', count: 1 }]
    await calls[2].ok(other)
    expect(list.get().filters.categoryId).toBe('')
    expect(calls[3].params).not.toHaveProperty('categoryId')
  })

  it('trie par défaut selon le catalogue', () => {
    const idle = (): Promise<BrowseResponse> => new Promise(() => {})
    expect(createBrowseList('movie', idle).get().filters.sort).toBe('addedAt:desc')
    expect(createBrowseList('series', idle).get().filters.sort).toBe('lastModified:desc')
    expect(createBrowseList('live', idle).get().filters.sort).toBe('number:asc')
  })
})

describe('windowRange', () => {
  it('ne rend que les rangées proches de l’écran', () => {
    // 1000 titres sur 3 colonnes, rangées de 200 px, 4000 px déjà passés.
    expect(windowRange({ above: 4000, height: 600, row: 200, rows: 334, margin: 800 })).toEqual({
      from: 16,
      to: 27
    })
  })

  it('reste dans la liste', () => {
    expect(windowRange({ above: -100, height: 600, row: 200, rows: 2, margin: 800 })).toEqual({
      from: 0,
      to: 2
    })
    expect(windowRange({ above: 9000, height: 600, row: 200, rows: 3, margin: 800 })).toEqual({
      from: 2,
      to: 3
    })
  })
})

const resume = (kind: ResumeItem['kind'], id: number, sourceId = 'a'): ResumeItem => ({
  kind,
  id,
  sourceId,
  seriesId: null,
  title: `${kind}${id}`,
  image: null,
  positionSecs: 0,
  durationSecs: null,
  local: false
})

describe('accueil', () => {
  const favorite = (id: number, available = true) => ({
    kind: 'live' as const,
    id,
    sourceId: 'a',
    title: `fav${id}`,
    image: null,
    available
  })

  it('montre les trois dernières chaînes regardées', () => {
    const items = [resume('movie', 1), ...[2, 3, 4, 5].map((id) => resume('live', id))]
    expect(homeLive(items, [favorite(9)])?.map((c) => c.id)).toEqual([2, 3, 4])
  })

  it('sinon trois favorites encore au catalogue', () => {
    const favorites = [favorite(1, false), favorite(2), favorite(3), favorite(4), favorite(5)]
    expect(homeLive([], favorites)?.map((c) => c.id)).toEqual([2, 3, 4])
    // Les reprises en échec ne privent pas des favorites.
    expect(homeLive(null, favorites)).toHaveLength(3)
  })

  it('ne sait pas encore tant que les favorites manquent', () => {
    expect(homeLive([], null)).toBeNull()
  })

  it('ne dit pas « pas favorite » tant que les favorites manquent', () => {
    expect(isLiked(favorite(1), null)).toBeUndefined()
    expect(isLiked(favorite(1), [favorite(1)])).toBe(true)
    expect(isLiked(favorite(1), [{ ...favorite(1), sourceId: 'b' }])).toBe(false)
  })

  it('sépare la série de son épisode', () => {
    expect(splitEpisode('Les Hauts Plateaux S02E04')).toEqual({
      title: 'Les Hauts Plateaux',
      episode: 'Saison 2, épisode 4'
    })
    expect(splitEpisode('Marée noire')).toEqual({ title: 'Marée noire', episode: null })
  })
})
