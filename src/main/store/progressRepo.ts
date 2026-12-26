/**
 * Typed repository for the `watch_progress` table: resume positions and
 * "watched" flags of movies and episodes, plus the recently watched live
 * channels. A row carries a snapshot (name/image/…), like favorites.
 */

import { DEFAULT_SOURCE_ID, sameTitle, sourceProgress } from '@shared/index'
import type { ProgressKind, WatchProgress } from '@shared/index'
import { getDb } from './db'

interface ProgressRow {
  source_id: string
  kind: ProgressKind
  item_id: number
  position_secs: number
  duration_secs: number | null
  watched: number
  updated_at: number
  name: string
  image: string | null
  container_extension: string | null
  series_id: number | null
  from_file: number
}

/** Each row, told whether a download from its own source exists for the item. */
const SELECT_ROWS = `SELECT p.*, (p.source_id <> '${DEFAULT_SOURCE_ID}' AND (
    EXISTS (SELECT 1 FROM download_history d WHERE d.source_id = p.source_id
      AND d.stream_id = p.item_id AND d.kind = p.kind AND d.status = 'completed')
    OR EXISTS (SELECT 1 FROM download_queue q WHERE q.source_id = p.source_id
      AND q.stream_id = p.item_id AND q.kind = p.kind AND q.status = 'completed')
  )) AS from_file FROM watch_progress p`

/** Live channels kept in the "recently watched" list. */
const RECENT_CHANNELS_KEPT = 30

function mapRow(r: ProgressRow): WatchProgress {
  return {
    sourceId: r.source_id,
    kind: r.kind,
    itemId: r.item_id,
    positionSecs: r.position_secs,
    durationSecs: r.duration_secs,
    watched: r.watched === 1,
    updatedAt: r.updated_at,
    name: r.name,
    image: r.image,
    containerExtension: r.container_extension,
    seriesId: r.series_id,
    ...(r.from_file ? { fromFile: true } : {})
  }
}

/** Insert or replace the progress of one item (stamped now unless it happened earlier, on the TV). */
export function saveProgress(p: Omit<WatchProgress, 'updatedAt'> & { updatedAt?: number }): void {
  const db = getDb()
  const sourceId = p.sourceId ?? DEFAULT_SOURCE_ID
  db.prepare(
    `INSERT INTO watch_progress
       (source_id, kind, item_id, position_secs, duration_secs, watched, updated_at,
        name, image, container_extension, series_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(source_id, kind, item_id) DO UPDATE SET
       position_secs = excluded.position_secs,
       duration_secs = COALESCE(excluded.duration_secs, watch_progress.duration_secs),
       watched = excluded.watched,
       updated_at = excluded.updated_at,
       name = excluded.name,
       image = COALESCE(excluded.image, watch_progress.image),
       container_extension = COALESCE(excluded.container_extension, watch_progress.container_extension),
       series_id = COALESCE(excluded.series_id, watch_progress.series_id)`
  ).run(
    sourceId,
    p.kind,
    p.itemId,
    p.positionSecs,
    p.durationSecs,
    p.watched ? 1 : 0,
    p.updatedAt ?? Date.now(),
    p.name,
    p.image,
    p.containerExtension,
    p.seriesId
  )
  if (p.kind === 'live') {
    // Keep only the most recent channels across all sources.
    db.prepare(
      `DELETE FROM watch_progress WHERE kind = 'live' AND rowid NOT IN (
         SELECT rowid FROM watch_progress WHERE kind = 'live'
         ORDER BY updated_at DESC LIMIT ?)`
    ).run(RECENT_CHANNELS_KEPT)
  }
}

/** Every progress row, most recent first (a small table: only what was played). */
export function listProgress(): WatchProgress[] {
  const rows = getDb()
    .prepare(`${SELECT_ROWS} ORDER BY p.updated_at DESC LIMIT 2000`)
    .all() as ProgressRow[]
  return rows.map(mapRow)
}

/** The row of one source, as stored. */
function storedRow(kind: ProgressKind, itemId: number, sourceId: string): WatchProgress | null {
  const row = getDb()
    .prepare(`${SELECT_ROWS} WHERE p.source_id = ? AND p.kind = ? AND p.item_id = ?`)
    .get(sourceId, kind, itemId) as ProgressRow | undefined
  return row ? mapRow(row) : null
}

/** Progress under a source, read by the shared rule (`sourceProgress`). */
export function getProgress(
  kind: ProgressKind,
  itemId: number,
  sourceId = DEFAULT_SOURCE_ID
): WatchProgress | null {
  const read = (s = DEFAULT_SOURCE_ID): WatchProgress | null => storedRow(kind, itemId, s)
  return sourceProgress(read, sourceId) ?? null
}

/**
 * Forget an item under a source. A title downloaded from it also forgets the
 * older unsourced row standing for the same file, which would else come back.
 */
export function removeProgress(
  kind: ProgressKind,
  itemId: number,
  sourceId = DEFAULT_SOURCE_ID
): void {
  const remove = (s: string): void => {
    getDb()
      .prepare('DELETE FROM watch_progress WHERE source_id = ? AND kind = ? AND item_id = ?')
      .run(s, kind, itemId)
  }
  const own = storedRow(kind, itemId, sourceId)
  const twin = own?.fromFile ? storedRow(kind, itemId, DEFAULT_SOURCE_ID) : null
  getDb().transaction(() => {
    remove(sourceId)
    if (own && twin && sameTitle(own, twin)) remove(DEFAULT_SOURCE_ID)
  })()
}
