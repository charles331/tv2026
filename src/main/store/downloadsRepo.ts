/**
 * Typed repository for download_queue + download_history.
 * download-engineer drives state transitions through these functions.
 */

import { DEFAULT_SOURCE_ID } from '@shared/index'
import type { DownloadItem, DownloadKind, DownloadStatus } from '@shared/index'
import { getDb } from './db'

interface QueueRow {
  id: number
  source_id: string
  stream_id: number
  kind: DownloadKind
  name: string
  file_name: string
  dest_path: string
  container_extension: string
  status: DownloadStatus
  total_bytes: number | null
  received_bytes: number
  queue_position: number
  error: string | null
  created_at: number
  updated_at: number
  image: string | null
  series_id: number | null
  series_name: string | null
  season: number | null
  episode_num: number | null
}

function mapItem(r: QueueRow): DownloadItem {
  const progress =
    r.total_bytes && r.total_bytes > 0
      ? Math.min(1, r.received_bytes / r.total_bytes)
      : null
  return {
    id: r.id,
    sourceId: r.source_id ?? DEFAULT_SOURCE_ID,
    streamId: r.stream_id,
    kind: r.kind ?? 'movie',
    name: r.name,
    fileName: r.file_name,
    destPath: r.dest_path,
    containerExtension: r.container_extension,
    status: r.status,
    totalBytes: r.total_bytes,
    receivedBytes: r.received_bytes,
    progress,
    queuePosition: r.queue_position,
    error: r.error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    image: r.image ?? null,
    seriesId: r.series_id ?? null,
    seriesName: r.series_name ?? null,
    season: r.season ?? null,
    episodeNum: r.episode_num ?? null
  }
}

export interface NewDownload {
  sourceId?: string
  streamId: number
  kind: DownloadKind
  name: string
  fileName: string
  destPath: string
  containerExtension: string
  image?: string | null
  seriesId?: number
  seriesName?: string
  season?: number
  episodeNum?: number
}

export function addDownload(d: NewDownload): DownloadItem {
  const db = getDb()
  const sourceId = d.sourceId ?? DEFAULT_SOURCE_ID
  // Dedupe: if an active (queued/downloading/retrying/paused) or still-listed
  // completed download for the same source + stream + kind already exists, return it
  // instead of enqueuing a duplicate — avoids two queue rows / two .part files
  // for one stream (e.g. a per-episode click racing a "download the whole
  // season" run). 'retrying' counts as active: it is going to run on its own.
  // 'failed'/'canceled' rows are intentionally NOT matched, so they stay re-addable.
  const existing = db
    .prepare(
      `SELECT id FROM download_queue
       WHERE source_id = ? AND stream_id = ? AND kind = ?
         AND status IN ('queued','downloading','retrying','paused','completed')
       ORDER BY id ASC LIMIT 1`
    )
    .get(sourceId, d.streamId, d.kind) as { id: number } | undefined
  if (existing) return getDownload(existing.id)!

  const now = Date.now()
  const nextPos =
    ((db.prepare('SELECT MAX(queue_position) AS m FROM download_queue').get() as {
      m: number | null
    }).m ?? 0) + 1
  const info = db
    .prepare(
      `INSERT INTO download_queue
         (source_id, stream_id, kind, name, file_name, dest_path, container_extension, status,
          received_bytes, queue_position, created_at, updated_at,
          image, series_id, series_name, season, episode_num)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      sourceId,
      d.streamId,
      d.kind,
      d.name,
      d.fileName,
      d.destPath,
      d.containerExtension,
      nextPos,
      now,
      now,
      d.image ?? null,
      d.seriesId ?? null,
      d.seriesName ?? null,
      d.season ?? null,
      d.episodeNum ?? null
    )
  return getDownload(Number(info.lastInsertRowid))!
}

export function getDownload(id: number): DownloadItem | null {
  const row = getDb()
    .prepare('SELECT * FROM download_queue WHERE id = ?')
    .get(id) as QueueRow | undefined
  return row ? mapItem(row) : null
}

export function listDownloads(): DownloadItem[] {
  const rows = getDb()
    .prepare('SELECT * FROM download_queue ORDER BY queue_position ASC, id ASC')
    .all() as QueueRow[]
  return rows.map(mapItem)
}

export function updateStatus(id: number, status: DownloadStatus, error?: string | null): void {
  getDb()
    .prepare('UPDATE download_queue SET status = ?, error = ?, updated_at = ? WHERE id = ?')
    .run(status, error ?? null, Date.now(), id)
}

export function updateProgress(id: number, receivedBytes: number, totalBytes: number | null): void {
  getDb()
    .prepare(
      'UPDATE download_queue SET received_bytes = ?, total_bytes = ?, updated_at = ? WHERE id = ?'
    )
    .run(receivedBytes, totalBytes, Date.now(), id)
}

export function reorder(orderedIds: number[]): DownloadItem[] {
  const db = getDb()
  const stmt = db.prepare('UPDATE download_queue SET queue_position = ?, updated_at = ? WHERE id = ?')
  const now = Date.now()
  const tx = db.transaction((ids: number[]) => {
    ids.forEach((id, idx) => stmt.run(idx + 1, now, id))
  })
  tx(orderedIds)
  return listDownloads()
}

/** Move a completed/canceled item into history and remove it from the queue. */
export function archiveToHistory(id: number, finalStatus: 'completed' | 'canceled'): void {
  const db = getDb()
  const tx = db.transaction(() => {
    const row = db.prepare('SELECT * FROM download_queue WHERE id = ?').get(id) as
      | QueueRow
      | undefined
    if (!row) return
    db.prepare(
      `INSERT INTO download_history
         (source_id, stream_id, kind, name, file_name, dest_path, total_bytes, status, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      row.source_id ?? DEFAULT_SOURCE_ID,
      row.stream_id,
      row.kind ?? 'movie',
      row.name,
      row.file_name,
      row.dest_path,
      row.total_bytes,
      finalStatus,
      Date.now()
    )
    db.prepare('DELETE FROM download_queue WHERE id = ?').run(id)
  })
  tx()
}

/** Remove completed/canceled/failed items from the queue. Returns count removed. */
export function clearFinished(): number {
  const info = getDb()
    .prepare(`DELETE FROM download_queue WHERE status IN ('completed','canceled','failed')`)
    .run()
  return info.changes
}

/** True if a completed download exists in history for the given stream + kind. */
export function isDownloaded(
  streamId: number,
  kind: DownloadKind = 'movie',
  sourceId = DEFAULT_SOURCE_ID
): boolean {
  const row = getDb()
    .prepare(
      `SELECT 1 FROM download_history
       WHERE source_id = ? AND stream_id = ? AND kind = ? AND status = 'completed' LIMIT 1`
    )
    .get(sourceId, streamId, kind)
  return Boolean(row)
}

/**
 * Which source each downloaded file comes from, oldest record first (the newest
 * wins). `paths` restricts to these destination paths.
 */
export function listCompletedSources(paths?: string[]): { path: string; sourceId: string }[] {
  const nocase = process.platform === 'win32' ? ' COLLATE NOCASE' : ''
  const only = paths ? ` AND dest_path${nocase} IN (${paths.map(() => '?').join(',')})` : ''
  return getDb()
    .prepare(
      `SELECT path, source_id AS sourceId FROM (
         SELECT dest_path AS path, source_id, updated_at AS ts FROM download_queue
           WHERE status = 'completed'${only}
         UNION ALL
         SELECT dest_path, source_id, completed_at FROM download_history
           WHERE status = 'completed'${only}
       )
       ORDER BY ts`
    )
    .all(...(paths ?? []), ...(paths ?? [])) as { path: string; sourceId: string }[]
}

/**
 * Return the recorded destination path of a completed download for this stream,
 * or null if none. Checks both the active queue (status 'completed') and the
 * history table; the most recently completed wins. Does NOT verify the file
 * exists on disk — the caller (handler) does that check.
 */
export function getCompletedPath(
  streamId: number,
  kind: DownloadKind = 'movie',
  sourceId = DEFAULT_SOURCE_ID
): string | null {
  const row = getDb()
    .prepare(
      `SELECT dest_path FROM (
         SELECT dest_path, updated_at AS ts FROM download_queue
           WHERE source_id = ? AND stream_id = ? AND kind = ? AND status = 'completed'
         UNION ALL
         SELECT dest_path, completed_at AS ts FROM download_history
           WHERE source_id = ? AND stream_id = ? AND kind = ? AND status = 'completed'
       )
       ORDER BY ts DESC
       LIMIT 1`
    )
    .get(sourceId, streamId, kind, sourceId, streamId, kind) as { dest_path: string } | undefined
  return row?.dest_path ?? null
}

/**
 * All stream ids that have a completed download recorded — across the active
 * queue (status 'completed') AND the archived history. This is the persistent
 * source of truth for "already downloaded?", surviving app restarts and the
 * archiving that removes finished items from the queue. The set is kind-agnostic
 * (movie stream ids and series episode ids share the renderer's "downloaded"
 * set, mirroring the queue-derived behaviour).
 */
export function listCompletedStreamIds(sourceId?: string): number[] {
  const db = getDb()
  const rows = (
    sourceId
      ? db
          .prepare(
            `SELECT stream_id FROM download_queue WHERE source_id = ? AND status = 'completed'
             UNION
             SELECT stream_id FROM download_history WHERE source_id = ? AND status = 'completed'`
          )
          .all(sourceId, sourceId)
      : db
          .prepare(
            `SELECT stream_id FROM download_queue WHERE status = 'completed'
             UNION
             SELECT stream_id FROM download_history WHERE status = 'completed'`
          )
          .all()
  ) as { stream_id: number }[]
  return rows.map((r) => r.stream_id)
}

/**
 * On startup, downloads left in 'downloading' from a previous run can't still
 * be active — reset them to 'paused' so the engine can resume cleanly.
 *
 * 'retrying' rows go back to 'queued' instead: the retry schedule lives in
 * memory, and launching the app is itself a deliberate "try again", so the item
 * gets a fresh budget rather than staying stuck behind a timer that is gone.
 */
export function reconcileOnStartup(): void {
  const now = Date.now()
  const db = getDb()
  db.prepare(
    `UPDATE download_queue SET status = 'paused', updated_at = ? WHERE status = 'downloading'`
  ).run(now)
  db.prepare(
    `UPDATE download_queue SET status = 'queued', error = NULL, updated_at = ? WHERE status = 'retrying'`
  ).run(now)
}

/** Finished downloads ever made (download_history), for the library backfill. */
export function listCompletedHistory(): {
  streamId: number
  kind: DownloadKind
  name: string
  destPath: string
  totalBytes: number | null
  completedAt: number
}[] {
  return getDb()
    .prepare(
      `SELECT stream_id AS streamId, kind, name, dest_path AS destPath,
              total_bytes AS totalBytes, completed_at AS completedAt
       FROM download_history WHERE status = 'completed'`
    )
    .all() as ReturnType<typeof listCompletedHistory>
}
