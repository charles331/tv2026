/**
 * Typed repository for the cached catalogue:
 * vod_categories, vod_streams, vod_info_cache.
 * xtream-api-specialist calls upsert* after fetching from the provider;
 * the renderer reads via list/search through the IPC handlers.
 */

import { DEFAULT_SOURCE_ID } from '@shared/index'
import type {
  ListStreamsRequest,
  Page,
  SearchRequest,
  VodCategory,
  VideoInfo,
  VodInfo,
  VodStream
} from '@shared/index'
import { getDb } from './db'
import { nameRelevanceOrder, nameSearch } from './searchText'

interface CategoryRow {
  source_id: string
  category_id: string
  category_name: string
  parent_id: number
  stream_count?: number
}

interface StreamRow {
  source_id: string
  stream_id: number
  name: string
  stream_icon: string | null
  rating: number | null
  container_extension: string
  category_id: string | null
  year: number | null
  added_at: number | null
  downloaded?: number
  file_size?: number | null
  file_duration?: number | null
  file_width?: number | null
  file_height?: number | null
  file_codec?: string | null
}

function normalizeSourceIds(sourceIds?: readonly string[]): string[] {
  if (!sourceIds) return [DEFAULT_SOURCE_ID]
  return [...new Set(sourceIds.filter(Boolean))]
}

function sourceInClause(col: string, sourceIds: readonly string[]): string {
  return `${col} IN (${sourceIds.map(() => '?').join(', ')})`
}

function mapCategory(r: CategoryRow): VodCategory {
  return {
    sourceId: r.source_id,
    categoryId: r.category_id,
    categoryName: r.category_name,
    parentId: r.parent_id,
    streamCount: r.stream_count
  }
}

function mapStream(r: StreamRow): VodStream {
  return {
    sourceId: r.source_id,
    streamId: r.stream_id,
    name: r.name,
    streamIcon: r.stream_icon,
    rating: r.rating,
    containerExtension: r.container_extension,
    categoryId: r.category_id ?? '',
    year: r.year,
    addedAt: r.added_at,
    downloaded: r.downloaded ? Boolean(r.downloaded) : false,
    fileSizeBytes: r.file_size ?? null,
    fileDurationSecs: r.file_duration ?? null,
    fileVideo:
      r.file_width && r.file_height && r.file_codec
        ? { width: r.file_width, height: r.file_height, codec: r.file_codec }
        : null
  }
}

// --- categories ---

export function upsertCategories(
  categories: VodCategory[],
  sourceId = DEFAULT_SOURCE_ID
): void {
  const db = getDb()
  const now = Date.now()
  const stmt = db.prepare(
    `INSERT INTO vod_categories (source_id, category_id, category_name, parent_id, updated_at)
     VALUES (@sourceId, @categoryId, @categoryName, @parentId, @now)
     ON CONFLICT(source_id, category_id) DO UPDATE SET
       category_name = excluded.category_name,
       parent_id     = excluded.parent_id,
       updated_at    = excluded.updated_at`
  )
  const tx = db.transaction((items: VodCategory[]) => {
    for (const c of items) {
      stmt.run({
        sourceId: c.sourceId ?? sourceId,
        categoryId: c.categoryId,
        categoryName: c.categoryName,
        parentId: c.parentId,
        now
      })
    }
  })
  tx(categories)
}

export function listCategories(sourceIds?: readonly string[]): VodCategory[] {
  const ids = normalizeSourceIds(sourceIds)
  if (ids.length === 0) return []
  const rows = getDb()
    .prepare(
      `SELECT c.source_id, c.category_id, c.category_name, c.parent_id,
              (SELECT COUNT(*) FROM vod_streams s
               WHERE s.source_id = c.source_id AND s.category_id = c.category_id) AS stream_count
       FROM vod_categories c
       WHERE ${sourceInClause('c.source_id', ids)}
       ORDER BY c.category_name COLLATE NOCASE`
    )
    .all(...ids) as CategoryRow[]
  return rows.map(mapCategory)
}

// --- streams ---

export function upsertStreams(streams: VodStream[], sourceId = DEFAULT_SOURCE_ID): void {
  const db = getDb()
  const now = Date.now()
  const stmt = db.prepare(
    `INSERT INTO vod_streams
       (source_id, stream_id, name, stream_icon, rating, container_extension, category_id, year, added_at, updated_at)
     VALUES
       (@sourceId, @streamId, @name, @streamIcon, @rating, @containerExtension, @categoryId, @year, @addedAt, @now)
     ON CONFLICT(source_id, stream_id) DO UPDATE SET
       name                = excluded.name,
       stream_icon         = excluded.stream_icon,
       rating              = excluded.rating,
       container_extension = excluded.container_extension,
       category_id         = excluded.category_id,
       year                = excluded.year,
       added_at            = excluded.added_at,
       updated_at          = excluded.updated_at`
  )
  const tx = db.transaction((items: VodStream[]) => {
    const knownCatsBySource = new Map<string, Set<string>>()
    const getKnownCats = (sid: string): Set<string> => {
      let set = knownCatsBySource.get(sid)
      if (!set) {
        const rows = db
          .prepare('SELECT category_id FROM vod_categories WHERE source_id = ?')
          .all(sid) as { category_id: string }[]
        set = new Set(rows.map((r) => r.category_id))
        knownCatsBySource.set(sid, set)
      }
      return set
    }
    for (const s of items) {
      const sid = s.sourceId ?? sourceId
      const catId = s.categoryId && getKnownCats(sid).has(s.categoryId) ? s.categoryId : null
      stmt.run({
        sourceId: sid,
        streamId: s.streamId,
        name: s.name,
        streamIcon: s.streamIcon,
        rating: s.rating,
        containerExtension: s.containerExtension,
        categoryId: catId,
        year: s.year,
        addedAt: s.addedAt,
        now
      })
    }
  })
  tx(streams)
}

const SORT_COLUMNS: Record<NonNullable<ListStreamsRequest['sortBy']>, string> = {
  name: 's.name COLLATE NOCASE',
  addedAt: 's.added_at',
  rating: 's.rating',
  year: 's.year'
}

export function listStreams(
  req: ListStreamsRequest,
  sourceIds?: readonly string[]
): Page<VodStream> {
  const db = getDb()
  const page = Math.max(1, req.page)
  const pageSize = Math.min(200, Math.max(1, req.pageSize))
  const ids = normalizeSourceIds(sourceIds)
  if (ids.length === 0) return { items: [], page, pageSize, total: 0 }
  const offset = (page - 1) * pageSize
  const sortKey = req.sortBy ?? 'name'
  const sortCol = Object.hasOwn(SORT_COLUMNS, sortKey) ? SORT_COLUMNS[sortKey] : 's.name COLLATE NOCASE'
  const dir = req.sortDir === 'desc' ? 'DESC' : 'ASC'

  const clauses = [sourceInClause('s.source_id', ids)]
  const params: (string | number)[] = [...ids]
  if (req.categoryId) {
    clauses.push('s.category_id = ?')
    params.push(req.categoryId)
  }
  const where = `WHERE ${clauses.join(' AND ')}`

  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM vod_streams s ${where}`).get(...params) as { n: number }
  ).n

  const rows = db
    .prepare(
      `SELECT s.*,
              EXISTS(SELECT 1 FROM download_history h
                     WHERE h.source_id = s.source_id AND h.stream_id = s.stream_id
                       AND h.kind = 'movie' AND h.status = 'completed') AS downloaded,
              fc.size_bytes AS file_size, fc.duration_secs AS file_duration,
              fc.width AS file_width, fc.height AS file_height, fc.video_codec AS file_codec
       FROM vod_streams s
       LEFT JOIN vod_file_check fc ON fc.source_id = s.source_id AND fc.stream_id = s.stream_id
       ${where}
       ORDER BY ${sortCol} ${dir}
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as StreamRow[]

  return { items: rows.map(mapStream), page, pageSize, total }
}

/** One catalogue movie by id (with its file-check data), or null if not cached. */
export function getStream(streamId: number, sourceId = DEFAULT_SOURCE_ID): VodStream | null {
  const row = getDb()
    .prepare(
      `SELECT s.*,
              EXISTS(SELECT 1 FROM download_history h
                     WHERE h.source_id = s.source_id AND h.stream_id = s.stream_id
                       AND h.kind = 'movie' AND h.status = 'completed') AS downloaded,
              fc.size_bytes AS file_size, fc.duration_secs AS file_duration,
              fc.width AS file_width, fc.height AS file_height, fc.video_codec AS file_codec
       FROM vod_streams s
       LEFT JOIN vod_file_check fc ON fc.source_id = s.source_id AND fc.stream_id = s.stream_id
       WHERE s.source_id = ? AND s.stream_id = ?`
    )
    .get(sourceId, streamId) as StreamRow | undefined
  return row ? mapStream(row) : null
}

export function searchStreams(
  req: SearchRequest,
  sourceIds?: readonly string[]
): Page<VodStream> {
  const db = getDb()
  const page = Math.max(1, req.page)
  const pageSize = Math.min(200, Math.max(1, req.pageSize))
  const ids = normalizeSourceIds(sourceIds)
  if (ids.length === 0) return { items: [], page, pageSize, total: 0 }
  const offset = (page - 1) * pageSize
  // Accent-insensitive, words in any order (see searchText.ts).
  const match = nameSearch('s.name', req.query)
  if (!match) return { items: [], page, pageSize, total: 0 }
  const sortKey = req.sortBy ?? 'name'
  const sortCol = Object.hasOwn(SORT_COLUMNS, sortKey) ? SORT_COLUMNS[sortKey] : 's.name COLLATE NOCASE'
  const dir = req.sortDir === 'desc' ? 'DESC' : 'ASC'

  const catClause = req.categoryId ? 'AND s.category_id = ?' : ''
  const srcClause = sourceInClause('s.source_id', ids)
  const baseParams: (string | number)[] = [...ids, ...match.params]
  if (req.categoryId) baseParams.push(req.categoryId)

  const total = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM vod_streams s WHERE ${srcClause} AND ${match.clause} ${catClause}`
      )
      .get(...baseParams) as { n: number }
  ).n

  const rel = nameRelevanceOrder('s.name', req.query)
  const orderClause = rel ? `${rel.expr}, ${sortCol} ${dir}` : `${sortCol} ${dir}`
  const rows = db
    .prepare(
      `SELECT s.*,
              EXISTS(SELECT 1 FROM download_history h
                     WHERE h.source_id = s.source_id AND h.stream_id = s.stream_id
                       AND h.kind = 'movie' AND h.status = 'completed') AS downloaded,
              fc.size_bytes AS file_size, fc.duration_secs AS file_duration,
              fc.width AS file_width, fc.height AS file_height, fc.video_codec AS file_codec
       FROM vod_streams s
       LEFT JOIN vod_file_check fc ON fc.source_id = s.source_id AND fc.stream_id = s.stream_id
       WHERE ${srcClause} AND ${match.clause} ${catClause}
       ORDER BY ${orderClause}
       LIMIT ? OFFSET ?`
    )
    .all(...baseParams, ...(rel?.params ?? []), pageSize, offset) as StreamRow[]

  return { items: rows.map(mapStream), page, pageSize, total }
}

// --- info cache ---

export function cacheVodInfo(info: VodInfo, sourceId = DEFAULT_SOURCE_ID): void {
  const sid = info.sourceId ?? sourceId
  getDb()
    .prepare(
      `INSERT INTO vod_info_cache (source_id, stream_id, info_json, fetched_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(source_id, stream_id) DO UPDATE SET
         info_json = excluded.info_json, fetched_at = excluded.fetched_at`
    )
    .run(sid, info.streamId, JSON.stringify({ ...info, sourceId: sid }), Date.now())
}

/** Returns cached VodInfo if present and fresher than maxAgeMs (if provided). */
export function getCachedVodInfo(
  streamId: number,
  maxAgeMs?: number,
  sourceId = DEFAULT_SOURCE_ID
): VodInfo | null {
  const row = getDb()
    .prepare('SELECT info_json, fetched_at FROM vod_info_cache WHERE source_id = ? AND stream_id = ?')
    .get(sourceId, streamId) as { info_json: string; fetched_at: number } | undefined
  if (!row) return null
  if (maxAgeMs !== undefined && Date.now() - row.fetched_at > maxAgeMs) return null
  try {
    const parsed = JSON.parse(row.info_json) as VodInfo
    return { ...parsed, sourceId }
  } catch {
    return null
  }
}

// --- file checks (quality) ---

export interface FileCheckRow {
  sizeBytes: number
  durationSecs: number | null
  checkedAt: number
  video: VideoInfo | null
}

export function getFileCheck(streamId: number, sourceId = DEFAULT_SOURCE_ID): FileCheckRow | null {
  const r = getDb()
    .prepare(
      `SELECT size_bytes, duration_secs, checked_at, width, height, video_codec
       FROM vod_file_check WHERE source_id = ? AND stream_id = ?`
    )
    .get(sourceId, streamId) as
    | {
        size_bytes: number
        duration_secs: number | null
        checked_at: number
        width: number | null
        height: number | null
        video_codec: string | null
      }
    | undefined
  if (!r) return null
  return {
    sizeBytes: r.size_bytes,
    durationSecs: r.duration_secs,
    checkedAt: r.checked_at,
    video:
      r.width && r.height && r.video_codec ? { width: r.width, height: r.height, codec: r.video_codec } : null
  }
}

/** Store the real resolution/codec read from the file ("Analyser"). */
export function saveFileVideo(
  streamId: number,
  video: VideoInfo,
  sourceId = DEFAULT_SOURCE_ID
): void {
  getDb()
    .prepare(
      'UPDATE vod_file_check SET width = ?, height = ?, video_codec = ? WHERE source_id = ? AND stream_id = ?'
    )
    .run(video.width, video.height, video.codec, sourceId, streamId)
}

export function saveFileCheck(
  streamId: number,
  row: Omit<FileCheckRow, 'video'>,
  sourceId = DEFAULT_SOURCE_ID
): void {
  getDb()
    .prepare(
      `INSERT INTO vod_file_check (source_id, stream_id, size_bytes, duration_secs, checked_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(source_id, stream_id) DO UPDATE SET size_bytes = excluded.size_bytes,
         duration_secs = excluded.duration_secs, checked_at = excluded.checked_at`
    )
    .run(sourceId, streamId, row.sizeBytes, row.durationSecs, row.checkedAt)
}

/** Counts for refresh reporting. */
export function catalogCounts(sourceIds?: readonly string[]): { categories: number; streams: number } {
  const db = getDb()
  const ids = normalizeSourceIds(sourceIds)
  if (ids.length === 0) return { categories: 0, streams: 0 }
  const clause = sourceInClause('source_id', ids)
  return {
    categories: (
      db.prepare(`SELECT COUNT(*) AS n FROM vod_categories WHERE ${clause}`).get(...ids) as {
        n: number
      }
    ).n,
    streams: (
      db.prepare(`SELECT COUNT(*) AS n FROM vod_streams WHERE ${clause}`).get(...ids) as {
        n: number
      }
    ).n
  }
}

/** Every movie as a match candidate for the Bibliothèque scan (id, name, year, poster). */
export function listMovieCandidates(sourceIds?: readonly string[]): {
  streamId: number
  name: string
  year: number | null
  image: string | null
  sourceId?: string
}[] {
  const db = getDb()
  if (sourceIds && sourceIds.length > 0) {
    const ids = normalizeSourceIds(sourceIds)
    return db
      .prepare(
        `SELECT stream_id AS streamId, name, year, stream_icon AS image, source_id AS sourceId
         FROM vod_streams WHERE ${sourceInClause('source_id', ids)}`
      )
      .all(...ids) as ReturnType<typeof listMovieCandidates>
  }
  return db
    .prepare('SELECT stream_id AS streamId, name, year, stream_icon AS image, source_id AS sourceId FROM vod_streams')
    .all() as ReturnType<typeof listMovieCandidates>
}

/** Clear cached VOD categories, streams and detail cache for a single source (or all if omitted). */
export function clearAll(sourceId?: string): void {
  const db = getDb()
  db.transaction(() => {
    if (sourceId) {
      db.prepare('DELETE FROM vod_info_cache WHERE source_id = ?').run(sourceId)
      db.prepare('DELETE FROM vod_file_check WHERE source_id = ?').run(sourceId)
      db.prepare('DELETE FROM vod_streams WHERE source_id = ?').run(sourceId)
      db.prepare('DELETE FROM vod_categories WHERE source_id = ?').run(sourceId)
    } else {
      db.prepare('DELETE FROM vod_info_cache').run()
      db.prepare('DELETE FROM vod_file_check').run()
      db.prepare('DELETE FROM vod_streams').run()
      db.prepare('DELETE FROM vod_categories').run()
    }
  })()
}
