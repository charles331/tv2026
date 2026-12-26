import { beforeEach, describe, expect, it, vi } from 'vitest'

const post = vi.fn()
let A: typeof import('@phone/lib/actions')
let R: typeof import('@phone/lib/resource')
let S: typeof import('@phone/lib/store')

beforeEach(async () => {
  vi.resetModules()
  post.mockReset()
  post.mockResolvedValue({ ok: true })
  vi.doMock('@phone/lib/api', () => ({ api: { post, get: vi.fn() } }))
  A = await import('@phone/lib/actions')
  R = await import('@phone/lib/resource')
  S = await import('@phone/lib/store')
})

const load = (data: object) =>
  R.refresh('k', () => Promise.resolve(data), new AbortController().signal)
const toast = () => S.phoneStore.get().toast
const mark = () => {
  R.patch<{ done: boolean }>('k', () => ({ done: true }))
}
const title = { kind: 'movie' as const, id: 7, sourceId: 'b' }

describe('favoris', () => {
  const flip = () => {
    mark()
    return () => R.patch<{ done: boolean }>('k', () => ({ done: false }))
  }

  it('désigne le titre par source et id, et affiche le choix tout de suite', async () => {
    await load({ done: false })
    const run = A.setFavorite('k', title, true, flip)
    expect(R.peek('k').data).toEqual({ done: true })
    expect(R.isBusy(A.favoriteKey(title))).toBe(true)
    await run
    expect(post).toHaveBeenCalledWith('/api/favorite', {
      kind: 'movie',
      id: 7,
      sourceId: 'b',
      favorite: true
    })
    expect(toast()).toBe('Ajouté aux favoris')
  })

  it('revient en arrière et dit pourquoi quand le PC refuse', async () => {
    await load({ done: false })
    post.mockRejectedValue(new Error('Film introuvable.'))
    await A.setFavorite('k', title, true, flip)
    expect(R.peek('k').data).toEqual({ done: false })
    expect(toast()).toBe('Film introuvable.')
  })
})

describe('téléchargements', () => {
  it('met un film en file dans sa source', async () => {
    await load({ done: false })
    await A.downloadMovie('k', 7, 'b', mark)
    expect(post).toHaveBeenCalledWith('/api/download', { kind: 'movie', id: 7, sourceId: 'b' })
    expect(R.peek('k').data).toEqual({ done: true })
    expect(toast()).toBe('Téléchargement ajouté à la file')
  })

  it('met un seul épisode en file, sans la saison', async () => {
    await A.downloadEpisode('k', 3, 204, 'a', () => {})
    expect(post.mock.calls).toEqual([
      ['/api/download', { kind: 'series', id: 204, seriesId: 3, sourceId: 'a' }]
    ])
    expect(toast()).toBe('Épisode ajouté à la file')
  })

  it('dit combien d’épisodes de la saison sont partis', async () => {
    post.mockResolvedValue({ ok: true, added: 5, skipped: 1 })
    await A.downloadSeason('k', 3, 2, 'a', () => {})
    expect(post).toHaveBeenCalledWith('/api/download', {
      kind: 'season',
      seriesId: 3,
      seasonNumber: 2,
      sourceId: 'a'
    })
    expect(toast()).toBe('5 épisodes ajoutés à la file')
    post.mockResolvedValue({ ok: true, added: 0, skipped: 6 })
    await A.downloadSeason('k', 3, 2, 'a', () => {})
    expect(toast()).toBe('Déjà sur le PC ou en file')
  })

  it('ne marque rien quand le PC refuse', async () => {
    await load({ done: false })
    post.mockRejectedValue(new Error('Disque plein.'))
    await A.downloadEpisode('k', 3, 204, 'a', mark)
    expect(R.peek('k').data).toEqual({ done: false })
    expect(toast()).toBe('Disque plein.')
  })
})

describe('favoris retirés des listes', () => {
  const entry = (name: string, id: number) => ({
    kind: 'movie' as const,
    id,
    sourceId: 'a',
    title: name,
    image: null,
    available: false
  })
  const [a, b, c] = [entry('A', 1), entry('B', 2), entry('C', 3)]
  const titles = () =>
    R.peek<{ movies: { title: string }[] }>('favorites').data!.movies.map((f) => f.title)

  /** Retire A puis B, et rend de quoi répondre à chacune des deux demandes. */
  async function removeTwo() {
    await R.refresh(
      'favorites',
      () => Promise.resolve({ movies: [a, b, c], series: [], live: [] }),
      new AbortController().signal
    )
    const replies: ((ok: boolean) => void)[] = []
    post.mockImplementation(
      () =>
        new Promise((resolve, reject) =>
          replies.push((ok) => (ok ? resolve({ ok }) : reject(new Error('Refusé.'))))
        )
    )
    const runs = [A.setListedFavorite(a, false), A.setListedFavorite(b, false)]
    expect(titles()).toEqual(['C'])
    return async (first: boolean, second: boolean, order: number[] = [0, 1]) => {
      for (const i of order) {
        replies[i]!([first, second][i]!)
        await runs[i]
      }
    }
  }

  it('deux refus : les deux reviennent à leur place', async () => {
    const answer = await removeTwo()
    await answer(false, false)
    expect(titles()).toEqual(['A', 'B', 'C'])
  })

  it('deux refus dans l’autre ordre', async () => {
    const answer = await removeTwo()
    await answer(false, false, [1, 0])
    expect(titles()).toEqual(['A', 'B', 'C'])
  })

  it('seul le premier est refusé : lui seul revient', async () => {
    const answer = await removeTwo()
    await answer(false, true)
    expect(titles()).toEqual(['A', 'C'])
  })

  it('refusé, un ajouté depuis revient à la fin, pas en tête', async () => {
    await R.refresh(
      'favorites',
      () => Promise.resolve({ movies: [a, b], series: [], live: [] }),
      new AbortController().signal
    )
    let refuseA!: () => void
    post.mockImplementationOnce(
      () => new Promise((_, reject) => (refuseA = () => reject(new Error('Refusé.'))))
    )
    const first = A.setListedFavorite(a, false)
    post.mockResolvedValueOnce({ ok: true })
    await A.setListedFavorite(c, true)
    post.mockRejectedValueOnce(new Error('Refusé.'))
    await A.setListedFavorite(c, false)
    expect(titles()).toEqual(['B', 'C'])
    refuseA()
    await first
    expect(titles()).toEqual(['A', 'B', 'C'])
  })

  it('un ajout refusé ne laisse rien', async () => {
    await R.refresh(
      'favorites',
      () => Promise.resolve({ movies: [c], series: [], live: [] }),
      new AbortController().signal
    )
    post.mockRejectedValue(new Error('Refusé.'))
    await A.setListedFavorite(a, true)
    expect(titles()).toEqual(['C'])
  })
})
