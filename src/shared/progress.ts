/**
 * Watch-progress rules, shared by the main process (what to store) and the
 * renderer (what to offer). Pure functions: no I/O.
 */

import type { Episode, SeriesInfo } from './types/series'
import type { WatchProgress } from './types/progress'
import { DEFAULT_SOURCE_ID } from './types/settings'
import { displayName } from './displayName'

/** Under one minute there is nothing worth resuming. */
export const RESUME_MIN_SECS = 60
/** Past this share of the runtime (end credits) the item counts as watched. */
export const WATCHED_RATIO = 0.9
/** Resume a little before the saved position, to pick the scene back up. */
export const RESUME_REWIND_SECS = 5

/**
 * What to store for a playback position, or null when it is not worth storing
 * (first minute). `ended` = mpv reached the end of the file.
 */
export function progressUpdate(
  positionSecs: number,
  durationSecs: number | null,
  ended: boolean
): { positionSecs: number; watched: boolean } | null {
  const watched =
    ended || (durationSecs != null && durationSecs > 0 && positionSecs / durationSecs >= WATCHED_RATIO)
  if (watched) return { positionSecs: 0, watched: true }
  if (positionSecs < RESUME_MIN_SECS) return null
  return { positionSecs: Math.floor(positionSecs), watched: false }
}

type ReadProgress = (sourceId?: string) => WatchProgress | null | undefined

/**
 * Ids collide between sources: a row stored without one ('default') is the same
 * title only with the same series, or else the same name. Both rows are already
 * of the same kind and item id.
 */
export function sameTitle(
  a: Pick<WatchProgress, 'seriesId' | 'name'>,
  b: Pick<WatchProgress, 'seriesId' | 'name'>
): boolean {
  if (a.seriesId != null && b.seriesId != null) return a.seriesId === b.seriesId
  const name = (p: { name: string }): string => displayName(p.name).trim().toLowerCase()
  return name(a) === name(b)
}

/** What is known of the item whose progress is asked. */
export interface KnownItem {
  seriesId?: number | null
  title: string
}

/**
 * Progress of a library file, or of an episode reached from one: under its
 * source, or in the row stored without one (files of unknown source, and
 * positions saved before the source was kept). With both, the most recent wins
 * if it is the same title. An unsourced row alone is judged against `item`:
 * a 'file' wrote it most likely itself, under whatever name, so only another
 * series rejects it; a 'neighbor' was never played here and must be `sameTitle`.
 */
export function fileProgress(
  read: ReadProgress,
  sourceId: string | undefined,
  item: KnownItem,
  match: 'file' | 'neighbor' = 'file'
): WatchProgress | undefined {
  const unsourced = read(undefined) ?? undefined
  if (!sourceId || sourceId === DEFAULT_SOURCE_ID) return unsourced
  const own = read(sourceId)
  if (!own) {
    if (!unsourced) return undefined
    const accepted =
      match === 'neighbor'
        ? sameTitle({ seriesId: item.seriesId ?? null, name: item.title }, unsourced)
        : item.seriesId == null ||
          unsourced.seriesId == null ||
          item.seriesId === unsourced.seriesId
    return accepted ? unsourced : undefined
  }
  if (!unsourced || unsourced.updatedAt <= own.updatedAt || !sameTitle(own, unsourced)) return own
  return {
    ...unsourced,
    sourceId,
    image: unsourced.image ?? own.image,
    seriesId: unsourced.seriesId ?? own.seriesId,
    fromFile: own.fromFile
  }
}

const knownFrom = (row: WatchProgress): KnownItem => ({ seriesId: row.seriesId, title: row.name })

/** Progress under a source; a title downloaded from it is read as its file is. */
export function sourceProgress(read: ReadProgress, sourceId?: string): WatchProgress | undefined {
  const own = read(sourceId) ?? undefined
  return own?.fromFile ? fileProgress(read, sourceId, knownFrom(own)) : own
}

/**
 * The rows of « Reprendre »: one per file, where an unsourced row and a source's
 * row stand for the same one. Nothing is deleted.
 */
export function resumeRows(rows: WatchProgress[]): WatchProgress[] {
  const key = (p: WatchProgress, sourceId = p.sourceId ?? DEFAULT_SOURCE_ID): string =>
    `${sourceId}:${p.kind}:${p.itemId}`
  const byKey = new Map(rows.map((r) => [key(r), r]))
  const shown = new Set<string>()
  const merged = rows.map((r) => {
    if (!r.fromFile) return r
    const twin = byKey.get(key(r, DEFAULT_SOURCE_ID))
    if (twin && sameTitle(r, twin)) shown.add(key(twin))
    const read = (s = DEFAULT_SOURCE_ID): WatchProgress | undefined => byKey.get(key(r, s))
    return fileProgress(read, r.sourceId, knownFrom(r))!
  })
  return merged.filter((r) => !shown.has(key(r))).sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Position to resume from, or null to start from the beginning. */
export function resumeStart(progress: WatchProgress | null | undefined): number | null {
  if (!progress || progress.watched || progress.positionSecs < RESUME_MIN_SECS) return null
  return Math.max(0, progress.positionSecs - RESUME_REWIND_SECS)
}

/** Share already played (0..1), for a progress bar. */
export function progressRatio(progress: WatchProgress | null | undefined): number {
  if (!progress) return 0
  if (progress.watched) return 1
  if (!progress.durationSecs || progress.durationSecs <= 0) return 0
  return Math.min(1, Math.max(0, progress.positionSecs / progress.durationSecs))
}

/**
 * The episodes around `episodeId` in viewing order: seasons ascending, then
 * episode number. `next` after a season's last episode is the first of the
 * following season. Both null when the episode is unknown.
 */
export function episodeNeighbors(
  info: SeriesInfo,
  episodeId: number
): { previous: Episode | null; next: Episode | null } {
  const ordered = [...info.seasons]
    .sort((a, b) => a.seasonNumber - b.seasonNumber)
    .flatMap((s) => [...s.episodes].sort((a, b) => a.episodeNum - b.episodeNum))
  const index = ordered.findIndex((e) => e.episodeId === episodeId)
  if (index < 0) return { previous: null, next: null }
  return { previous: ordered[index - 1] ?? null, next: ordered[index + 1] ?? null }
}

/**
 * The items around `id` in an ordered list, wrapping around at both ends (the
 * way a TV remote zaps). Both null when `id` is absent or alone.
 */
export function wrapNeighbors<T>(
  ordered: T[],
  idOf: (item: T) => number,
  id: number
): { previous: T | null; next: T | null } {
  const index = ordered.findIndex((item) => idOf(item) === id)
  if (index < 0 || ordered.length < 2) return { previous: null, next: null }
  return {
    previous: ordered[(index - 1 + ordered.length) % ordered.length]!,
    next: ordered[(index + 1) % ordered.length]!
  }
}
