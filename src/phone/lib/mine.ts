/** « Mes titres » : filtres et tris de la bibliothèque, légende d'une reprise. */
import type { LibraryResponse, ResumeItem } from '@shared/types/phoneApi'
import { fmtDur, fmtTime } from './format'

export type LibraryFilter = 'all' | 'downloads' | 'nas'
export type LibrarySort = 'recent' | 'name' | 'size'

/** `52 min`, `1 h 02`. */
export const fmtLength = (secs: number | null | undefined): string =>
  fmtDur(secs).replace('h', ' h ')

/** Des fichiers sur le NAS et d'autres sur le PC : sinon, rien à filtrer. */
export function hasBothOrigins({ movies, series, others }: LibraryResponse): boolean {
  const files = [...movies, ...series.flatMap((s) => s.episodes), ...others]
  return files.some((f) => f.nas) && files.some((f) => !f.nas)
}

export function libraryView(
  { movies, series, others }: LibraryResponse,
  filter: LibraryFilter,
  sort: LibrarySort
): LibraryResponse {
  const kept = ({ nas }: { nas: boolean }): boolean =>
    filter === 'all' || nas === (filter === 'nas')
  const sorted = <T extends { title: string; addedAt?: number }>(
    items: T[],
    size: (item: T) => number | null
  ): T[] =>
    [...items].sort((a, b) => {
      if (sort === 'name') return a.title.localeCompare(b.title, 'fr')
      if (sort === 'size') return (size(b) ?? 0) - (size(a) ?? 0)
      return (b.addedAt ?? 0) - (a.addedAt ?? 0)
    })
  return {
    movies: sorted(movies.filter(kept), (m) => m.sizeBytes),
    // Une série est montrée dès qu'un de ses épisodes convient.
    series: sorted(
      series.filter((s) => filter === 'all' || s.episodes.some(kept)),
      (s) => s.totalSizeBytes
    ),
    others: sorted(others.filter(kept), (o) => o.sizeBytes)
  }
}

/** Sous l'affiche d'une reprise. */
export function resumeCaption({ nextUp, positionSecs, durationSecs }: ResumeItem): string {
  if (nextUp) return 'Épisode suivant'
  const left = durationSecs ? durationSecs - positionSecs : 0
  return left >= 60 ? `Reste ${fmtLength(left)}` : `À ${fmtTime(positionSecs)}`
}
