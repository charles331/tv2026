/** L'accueil : les chaînes à proposer, et la légende du titre à reprendre. */
import type { FavoriteEntry, ResumeItem } from '@shared/types/phoneApi'
import { titleKey } from './format'

const LIVE_COUNT = 3

/**
 * Les dernières chaînes regardées, sinon des favorites. `null` : pas encore
 * connu. `resume` à `null` (pas lu ou en échec) laisse la place aux favorites.
 */
export function homeLive(
  resume: ResumeItem[] | null,
  favorites: FavoriteEntry[] | null
): FavoriteEntry[] | null {
  const recent = (resume ?? [])
    .filter((item) => item.kind === 'live')
    .map(({ id, sourceId, sourceName, title, image }): FavoriteEntry => {
      return { kind: 'live', id, sourceId, sourceName, title, image, available: true }
    })
  if (recent.length > 0) return recent.slice(0, LIVE_COUNT)
  return favorites && favorites.filter((f) => f.available).slice(0, LIVE_COUNT)
}

/** `undefined` : les favorites manquent, on ne sait pas. */
export const isLiked = (
  entry: FavoriteEntry,
  favorites: FavoriteEntry[] | null
): boolean | undefined => favorites?.some((f) => titleKey(f) === titleKey(entry))

/** « Série S02E04 » devient le nom de la série et « Saison 2, épisode 4 ». */
export function splitEpisode(name: string): { title: string; episode: string | null } {
  const found = /^(.+?) S(\d+)E(\d+)$/.exec(name)
  if (!found) return { title: name, episode: null }
  const [, title = name, season, episode] = found
  return { title, episode: `Saison ${Number(season)}, épisode ${Number(episode)}` }
}
