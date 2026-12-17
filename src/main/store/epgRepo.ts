/**
 * Local copy of the full programme guide (xmltv.php), for searching programme
 * titles/descriptions across all live channels ("find the Brugge–Anderlecht
 * match"). Only programmes not yet ended, on channels the user actually has,
 * are kept; the whole guide is replaced on each refresh.
 */

import { DEFAULT_SOURCE_ID } from '@shared/index'
import type { EpgEntry, GuideSearchHit } from '@shared/index'
import { getDb } from './db'
import { mapChannel, type ChannelRow } from './liveRepo'
import { toFtsQuery } from './ftsQuery'
import { nameSearch, normalizeForSearch } from './searchText'

export interface GuideProgrammeRow {
  channel: string
  startSecs: number
  endSecs: number
  title: string
  description: string | null
}

function normalizeSourceIds(sourceIds?: readonly string[]): string[] {
  if (!sourceIds) return [DEFAULT_SOURCE_ID]
  return [...new Set(sourceIds.filter(Boolean))]
}

function sourceInClause(col: string, sourceIds: readonly string[]): string {
  return `${col} IN (${sourceIds.map(() => '?').join(', ')})`
}

/** Guide ids of the user's live channels (trimmed), to filter the import. */
export function knownEpgChannelIds(sourceId = DEFAULT_SOURCE_ID): Set<string> {
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT TRIM(epg_channel_id) AS id FROM live_streams
       WHERE source_id = ? AND epg_channel_id IS NOT NULL AND TRIM(epg_channel_id) <> ''`
    )
    .all(sourceId) as { id: string }[]
  return new Set(rows.map((r) => r.id))
}

/**
 * Replace the guide for one source atomically: readers see the old guide until commit.
 * Returns the number of programmes stored.
 */
export function replaceGuide(
  programmes: Iterable<GuideProgrammeRow>,
  fetchedAt: number,
  sourceId = DEFAULT_SOURCE_ID
): number {
  const db = getDb()
  const insert = db.prepare(
    `INSERT INTO epg_programmes (source_id, epg_channel_id, start_secs, end_secs, title, description)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
  let n = 0
  db.transaction(() => {
    db.prepare('DELETE FROM epg_programmes WHERE source_id = ?').run(sourceId)
    for (const p of programmes) {
      insert.run(sourceId, p.channel, p.startSecs, p.endSecs, p.title, p.description)
      n++
    }
    db.prepare(`INSERT INTO epg_fts(epg_fts) VALUES ('rebuild')`).run()
    db.prepare(
      `INSERT INTO epg_meta (source_id, key, value) VALUES (?, 'fetched_at', ?)
       ON CONFLICT(source_id, key) DO UPDATE SET value = excluded.value`
    ).run(sourceId, String(fetchedAt))
  })()
  return n
}

/** When the local guide was downloaded (epoch ms), or null if never. */
export function guideFetchedAt(sourceId = DEFAULT_SOURCE_ID): number | null {
  const r = getDb()
    .prepare(`SELECT value FROM epg_meta WHERE source_id = ? AND key = 'fetched_at'`)
    .get(sourceId) as { value: string } | undefined
  const v = r ? Number(r.value) : NaN
  return Number.isFinite(v) ? v : null
}

/** Programmes not yet ended in the local guide. */
export function upcomingCount(nowSecs: number, sourceIds?: readonly string[]): number {
  const ids = normalizeSourceIds(sourceIds)
  if (ids.length === 0) return 0
  return (
    getDb()
      .prepare(
        `SELECT COUNT(*) AS n FROM epg_programmes
         WHERE ${sourceInClause('source_id', ids)} AND end_secs > ?`
      )
      .get(...ids, nowSecs) as {
      n: number
    }
  ).n
}

/**
 * Programmes on air or upcoming whose title/description OR channel name match `query`,
 * plus special prime-time shortcut `"ce soir"` (20:00–22:30 local time), in start order.
 */
export function searchGuide(
  query: string,
  nowSecs: number,
  limit: number,
  sourceIds?: readonly string[]
): { hits: GuideSearchHit[]; truncated: boolean } {
  const db = getDb()
  const normQ = normalizeForSearch(query)
  if (!normQ) return { hits: [], truncated: false }
  const ids = normalizeSourceIds(sourceIds)
  if (ids.length === 0) return { hits: [], truncated: false }

  type ProgRow = {
    id: number
    source_id: string
    epg_channel_id: string
    start_secs: number
    end_secs: number
    title: string
    description: string | null
  }

  const channelsFor = db.prepare(
    `SELECT * FROM live_streams WHERE source_id = ? AND TRIM(epg_channel_id) = ?
     ORDER BY number IS NULL, number, name COLLATE NOCASE`
  )
  const cache = new Map<string, ChannelRow[]>()
  const getChannels = (srcId: string, epgId: string): ChannelRow[] => {
    const key = `${srcId}\u0000${epgId}`
    let rows = cache.get(key)
    if (!rows) {
      rows = channelsFor.all(srcId, epgId) as ChannelRow[]
      cache.set(key, rows)
    }
    return rows
  }

  const pSrcClause = sourceInClause('p.source_id', ids)

  // Special shortcut: "ce soir" → tonight's prime-time programmes (20:00–22:30 local time).
  if (normQ === 'ce soir' || normQ === 'prime' || normQ === 'soiree') {
    const now = new Date(nowSecs * 1000)
    const primeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 0, 0)
    const primeEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 22, 30, 0)
    const winStart = Math.floor(primeStart.getTime() / 1000)
    const winEnd = Math.floor(primeEnd.getTime() / 1000)
    const rows = db
      .prepare(
        `SELECT p.id, p.source_id, p.epg_channel_id, p.start_secs, p.end_secs, p.title, p.description
         FROM epg_programmes p
         WHERE ${pSrcClause} AND p.start_secs >= ? AND p.start_secs <= ? AND p.end_secs > ?
           AND EXISTS (
             SELECT 1 FROM live_streams ls
             WHERE ls.source_id = p.source_id AND TRIM(ls.epg_channel_id) = p.epg_channel_id
           )
         ORDER BY p.start_secs, p.title
         LIMIT ?`
      )
      .all(...ids, winStart, winEnd, nowSecs, limit + 1) as ProgRow[]
    const truncated = rows.length > limit
    const hits: GuideSearchHit[] = []
    for (const p of rows.slice(0, limit)) {
      const chRows = getChannels(p.source_id, p.epg_channel_id)
      if (chRows.length === 0) continue
      hits.push({
        title: p.title,
        description: p.description,
        startSecs: p.start_secs,
        endSecs: p.end_secs,
        channels: chRows.map(mapChannel)
      })
    }
    return { hits, truncated }
  }

  const byId = new Map<number, ProgRow>()
  let truncated = false

  // 1. Match programmes by channel name (e.g. "TF1", "M6", "Arte", "Canal+").
  const chMatch = nameSearch('name', query)
  if (chMatch) {
    const epgPairs = db
      .prepare(
        `SELECT DISTINCT source_id, TRIM(epg_channel_id) AS epg_id
         FROM live_streams
         WHERE ${sourceInClause('source_id', ids)}
           AND epg_channel_id IS NOT NULL AND TRIM(epg_channel_id) != '' AND ${chMatch.clause}
         LIMIT 25`
      )
      .all(...ids, ...chMatch.params) as { source_id: string; epg_id: string }[]
    if (epgPairs.length > 0) {
      const horizonSecs = nowSecs + 18 * 3600
      const pairClauses = epgPairs.map(() => '(source_id = ? AND epg_channel_id = ?)').join(' OR ')
      const pairParams = epgPairs.flatMap((pair) => [pair.source_id, pair.epg_id])
      const chProgs = db
        .prepare(
          `SELECT id, source_id, epg_channel_id, start_secs, end_secs, title, description
           FROM epg_programmes
           WHERE (${pairClauses}) AND end_secs > ? AND start_secs <= ?
           ORDER BY start_secs, title
           LIMIT ?`
        )
        .all(...pairParams, nowSecs, horizonSecs, limit + 1) as ProgRow[]
      if (chProgs.length > limit) truncated = true
      for (const p of chProgs.slice(0, limit)) byId.set(p.id, p)
    }
  }

  // 2. Match programmes by FTS5 title & description.
  const ftsMatch = toFtsQuery(query)
  if (ftsMatch) {
    const programmes = db
      .prepare(
        `SELECT p.id, p.source_id, p.epg_channel_id, p.start_secs, p.end_secs, p.title, p.description
         FROM epg_fts f JOIN epg_programmes p ON p.id = f.rowid
         WHERE epg_fts MATCH ? AND ${pSrcClause} AND p.end_secs > ?
         ORDER BY p.start_secs, p.title
         LIMIT ?`
      )
      .all(ftsMatch, ...ids, nowSecs, limit + 1) as ProgRow[]
    if (programmes.length > limit) truncated = true
    for (const p of programmes.slice(0, limit)) byId.set(p.id, p)
  }

  const merged = [...byId.values()].sort(
    (a, b) => a.start_secs - b.start_secs || a.title.localeCompare(b.title)
  )
  if (merged.length > limit) truncated = true

  const hits: GuideSearchHit[] = []
  for (const p of merged.slice(0, limit)) {
    const rows = getChannels(p.source_id, p.epg_channel_id)
    if (rows.length === 0) continue
    hits.push({
      title: p.title,
      description: p.description,
      startSecs: p.start_secs,
      endSecs: p.end_secs,
      channels: rows.map(mapChannel)
    })
  }
  return { hits, truncated }
}

/**
 * Upcoming / on-air programmes for a single XMLTV channel id from the local
 * `epg_programmes` table. Used as short/full EPG in M3U mode.
 */
export function listForChannel(
  epgChannelId: string,
  nowSecs: number,
  limit?: number,
  sourceId = DEFAULT_SOURCE_ID
): EpgEntry[] {
  const id = epgChannelId.trim()
  if (!id) return []
  const sql =
    limit != null && limit > 0
      ? `SELECT id, start_secs, end_secs, title, description
         FROM epg_programmes
         WHERE source_id = ? AND epg_channel_id = ? AND end_secs > ?
         ORDER BY start_secs ASC
         LIMIT ?`
      : `SELECT id, start_secs, end_secs, title, description
         FROM epg_programmes
         WHERE source_id = ? AND epg_channel_id = ? AND end_secs > ?
         ORDER BY start_secs ASC`
  const stmt = getDb().prepare(sql)
  const rows = (
    limit != null && limit > 0
      ? stmt.all(sourceId, id, nowSecs, limit)
      : stmt.all(sourceId, id, nowSecs)
  ) as {
    id: number
    start_secs: number
    end_secs: number
    title: string
    description: string | null
  }[]
  return rows.map((r) => ({
    title: r.title,
    description: r.description,
    startSecs: r.start_secs,
    endSecs: r.end_secs,
    nowPlaying: r.start_secs <= nowSecs && r.end_secs > nowSecs,
    epgId: String(r.id)
  }))
}

/** Remove stored guide programmes and metadata for a single source (or all if omitted). */
export function clearGuide(sourceId?: string): void {
  const db = getDb()
  db.transaction(() => {
    if (sourceId) {
      db.prepare('DELETE FROM epg_programmes WHERE source_id = ?').run(sourceId)
      db.prepare('DELETE FROM epg_meta WHERE source_id = ?').run(sourceId)
    } else {
      db.prepare('DELETE FROM epg_programmes').run()
      db.prepare('DELETE FROM epg_meta').run()
    }
    db.prepare(`INSERT INTO epg_fts(epg_fts) VALUES ('rebuild')`).run()
  })()
}
