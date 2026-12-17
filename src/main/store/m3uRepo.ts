/**
 * Repository for M3U direct stream URLs and playlist metadata.
 *
 * Callers pass optional `encrypt` / `decrypt` transforms so stream URLs (which
 * may embed provider credentials or tokens) are encrypted at rest with
 * AES-256-GCM backed by Electron `safeStorage`, while unit tests can exercise
 * the repo against an in-memory SQLite DB without Electron.
 */

import { DEFAULT_SOURCE_ID } from '@shared/index'
import { getDb } from './db'

export type M3uStreamKind = 'live' | 'movie' | 'series'

export interface M3uStreamUrlRow {
  kind: M3uStreamKind
  itemId: number
  url: string
  /** Optional sanitized HTTP User-Agent from `#EXTVLCOPT:http-user-agent=...`. */
  userAgent?: string | null
  /** Optional sanitized HTTP Referer URL from `#EXTVLCOPT:http-referrer=...`. */
  referrer?: string | null
}

export interface M3uStreamTarget {
  url: string
  userAgent: string | null
  referrer: string | null
}

export interface UrlTransform {
  encrypt?: (plain: string) => string
  decrypt?: (stored: string) => string
}

/** Atomically replace all stored M3U stream URLs and optional playlist EPG URL for one source. */
export function replaceStreamUrls(
  rows: Iterable<M3uStreamUrlRow>,
  meta: { playlistEpgUrl?: string | null; refreshedAt: number },
  transform?: UrlTransform,
  sourceId = DEFAULT_SOURCE_ID
): number {
  const db = getDb()
  const enc = transform?.encrypt ?? ((s: string) => s)
  const insert = db.prepare(
    `INSERT INTO m3u_stream_urls (source_id, kind, item_id, url, user_agent, referrer)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(source_id, kind, item_id) DO UPDATE SET
       url        = excluded.url,
       user_agent = excluded.user_agent,
       referrer   = excluded.referrer`
  )
  const upsertMeta = db.prepare(
    `INSERT INTO m3u_meta (source_id, key, value) VALUES (?, ?, ?)
     ON CONFLICT(source_id, key) DO UPDATE SET value = excluded.value`
  )
  let count = 0
  db.transaction(() => {
    db.prepare('DELETE FROM m3u_stream_urls WHERE source_id = ?').run(sourceId)
    for (const r of rows) {
      insert.run(
        sourceId,
        r.kind,
        r.itemId,
        enc(r.url),
        r.userAgent ?? null,
        r.referrer ? enc(r.referrer) : null
      )
      count++
    }
    upsertMeta.run(sourceId, 'refreshed_at', String(meta.refreshedAt))
    if (meta.playlistEpgUrl) {
      upsertMeta.run(sourceId, 'playlist_epg_url', enc(meta.playlistEpgUrl))
    } else {
      db.prepare(`DELETE FROM m3u_meta WHERE source_id = ? AND key = 'playlist_epg_url'`).run(
        sourceId
      )
    }
  })()
  return count
}

/** Look up one M3U stream URL + optional HTTP headers by kind and id, or null if absent. */
export function getStreamTarget(
  kind: M3uStreamKind,
  itemId: number,
  transform?: UrlTransform,
  sourceId = DEFAULT_SOURCE_ID
): M3uStreamTarget | null {
  const row = getDb()
    .prepare(
      'SELECT url, user_agent, referrer FROM m3u_stream_urls WHERE source_id = ? AND kind = ? AND item_id = ?'
    )
    .get(sourceId, kind, itemId) as
    | { url: string; user_agent: string | null; referrer: string | null }
    | undefined
  if (!row) return null
  const dec = transform?.decrypt ?? ((s: string) => s)
  return {
    url: dec(row.url),
    userAgent: row.user_agent ?? null,
    referrer: row.referrer ? dec(row.referrer) : null
  }
}

/** Look up one M3U stream URL by kind and id, or null if absent. */
export function getStreamUrl(
  kind: M3uStreamKind,
  itemId: number,
  transform?: UrlTransform,
  sourceId = DEFAULT_SOURCE_ID
): string | null {
  return getStreamTarget(kind, itemId, transform, sourceId)?.url ?? null
}

/** Playlist-declared XMLTV EPG URL (`#EXTM3U url-tvg="..."`), if any. */
export function getPlaylistEpgUrl(
  transform?: UrlTransform,
  sourceId = DEFAULT_SOURCE_ID
): string | null {
  const row = getDb()
    .prepare(`SELECT value FROM m3u_meta WHERE source_id = ? AND key = 'playlist_epg_url'`)
    .get(sourceId) as { value: string } | undefined
  if (!row) return null
  const dec = transform?.decrypt ?? ((s: string) => s)
  return dec(row.value)
}

/** Remove stored M3U URLs and metadata for a single source (or all if omitted). */
export function clearAll(sourceId?: string): void {
  const db = getDb()
  db.transaction(() => {
    if (sourceId) {
      db.prepare('DELETE FROM m3u_stream_urls WHERE source_id = ?').run(sourceId)
      db.prepare('DELETE FROM m3u_meta WHERE source_id = ?').run(sourceId)
    } else {
      db.prepare('DELETE FROM m3u_stream_urls').run()
      db.prepare('DELETE FROM m3u_meta').run()
    }
  })()
}
