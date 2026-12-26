/** Mettre en favori et télécharger sur le PC. Les échecs se disent dans la page. */
import type { FavoriteKind } from '@shared/types/favorites'
import type { FavoriteEntry, FavoritesResponse } from '@shared/types/phoneApi'
import { api } from './api'
import { titleKey } from './format'
import { busyWhile, patch, write } from './resource'
import { phoneStore } from './store'

export interface FavoriteTarget {
  kind: FavoriteKind
  id: number
  sourceId?: string
}

export const favoriteKey = (title: FavoriteTarget): string => `fav:${titleKey(title)}`

/** `id` : film, épisode, ou `série:saison`. */
export const downloadKey = (
  kind: 'movie' | 'episode' | 'season',
  id: number | string,
  sourceId?: string
): string => `dl:${titleKey({ kind, id, sourceId })}`

const say = (toast: string): void => phoneStore.set({ toast })
const source = (sourceId?: string): object => (sourceId ? { sourceId } : {})

async function attempt(key: string, run: () => Promise<string>): Promise<void> {
  await busyWhile(key, async () => {
    try {
      say(await run())
    } catch (e) {
      say((e as Error).message)
    }
  })
}

/**
 * `page` : la réponse qui l'affiche. `optimistic` montre le choix tout de suite et
 * rend de quoi l'annuler.
 */
export function setFavorite(
  page: string,
  { kind, id, sourceId }: FavoriteTarget,
  favorite: boolean,
  optimistic: () => () => void
): Promise<void> {
  return attempt(favoriteKey({ kind, id, sourceId }), async () => {
    await write(
      [page, 'favorites'],
      () => api.post('/api/favorite', { kind, id, favorite, ...source(sourceId) }),
      optimistic
    )
    return favorite ? 'Ajouté aux favoris' : 'Retiré des favoris'
  })
}

const LISTS = { movie: 'movies', series: 'series', live: 'live' } as const
type List = (typeof LISTS)[FavoriteKind]

/** Par liste : son ordre d'avant les retraits en attente, pour y remettre un refusé. */
const removals = new Map<List, { order: string[]; waiting: number }>()

const editList = (list: List, edit: (entries: FavoriteEntry[]) => FavoriteEntry[]): void =>
  patch<FavoritesResponse>('favorites', (data) => ({ ...data, [list]: edit(data[list]) }))

/**
 * Met ou retire une entrée des listes de favoris, affiché aussitôt. Un refus ne
 * défait que cette entrée : les autres changements restent.
 */
export async function setListedFavorite(entry: FavoriteEntry, favorite: boolean): Promise<void> {
  const list = LISTS[entry.kind]
  const key = titleKey(entry)
  const others = (entries: FavoriteEntry[]): FavoriteEntry[] =>
    entries.filter((f) => titleKey(f) !== key)
  let settled: (() => void) | undefined

  const remove = (): (() => void) => {
    const removal = removals.get(list) ?? { order: [], waiting: 0 }
    editList(list, (entries) => {
      if (removal.waiting === 0) removal.order = entries.map(titleKey)
      return others(entries)
    })
    removal.waiting++
    removals.set(list, removal)
    settled = () => void removal.waiting--
    return () =>
      editList(list, (entries) => {
        const rank = removal.order.indexOf(key)
        // Inconnue de cet ordre (ajoutée depuis) : à la fin.
        const after =
          rank < 0 ? -1 : entries.findIndex((f) => removal.order.indexOf(titleKey(f)) > rank)
        const next = others(entries)
        next.splice(after < 0 ? next.length : after, 0, entry)
        return next
      })
  }
  const add = (): (() => void) => {
    editList(list, (entries) => [...others(entries), entry])
    return () => editList(list, others)
  }

  await setFavorite('favorites', entry, favorite, favorite ? add : remove)
  settled?.()
}

/** `queued` inscrit « En file » dans ce qui est affiché, une fois le PC d'accord. */
function download<R>(
  page: string,
  key: string,
  body: object,
  queued: () => void,
  message: (reply: R) => string
): Promise<void> {
  return attempt(key, () =>
    write([page], async () => {
      const reply = await api.post<R>('/api/download', body)
      queued()
      return message(reply)
    })
  )
}

export const downloadMovie = (
  page: string,
  id: number,
  sourceId: string | undefined,
  queued: () => void
) =>
  download(
    page,
    downloadKey('movie', id, sourceId),
    { kind: 'movie', id, ...source(sourceId) },
    queued,
    () => 'Téléchargement ajouté à la file'
  )

export const downloadEpisode = (
  page: string,
  seriesId: number,
  episodeId: number,
  sourceId: string | undefined,
  queued: () => void
) =>
  download(
    page,
    downloadKey('episode', episodeId, sourceId),
    { kind: 'series', id: episodeId, seriesId, ...source(sourceId) },
    queued,
    () => 'Épisode ajouté à la file'
  )

export const downloadSeason = (
  page: string,
  seriesId: number,
  seasonNumber: number,
  sourceId: string | undefined,
  queued: () => void
) =>
  download<{ added: number }>(
    page,
    downloadKey('season', `${seriesId}:${seasonNumber}`, sourceId),
    { kind: 'season', seriesId, seasonNumber, ...source(sourceId) },
    queued,
    ({ added }) =>
      added === 0
        ? 'Déjà sur le PC ou en file'
        : added === 1
          ? '1 épisode ajouté à la file'
          : `${added} épisodes ajoutés à la file`
  )
