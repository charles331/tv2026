/**
 * Live TV domain types — channels, categories and short EPG (now/next).
 *
 * Live playback streams from `/live/USER/PASS/{streamId}.{ext}` (default `.ts`).
 * Live is playback-only (no download) and consumes the single provider
 * connection, so it acquires the ConnectionLock like any other stream.
 *
 * EPG titles/descriptions arrive base64-encoded from the provider; the client
 * decodes them. The short EPG is volatile and fetched on demand (not persisted).
 */

import type { SourceScope } from './settings'

/** A live category (same shape as a VOD/series category). */
export interface LiveCategory {
  sourceId?: string
  categoryId: string
  categoryName: string
  parentId: number
  /** Number of channels in this category, if known (from cache aggregation). */
  channelCount?: number
}

/** A live TV channel as listed in a category. */
export interface LiveStream {
  sourceId?: string
  streamId: number
  name: string
  /** Channel logo URL. */
  icon: string | null
  /** Channel number shown in the guide (provider `num`), if any. */
  number: number | null
  /** EPG channel id used to fetch the programme guide, if any. */
  epgChannelId: string | null
  categoryId: string
  /** Whether catch-up/archive is available for this channel. */
  hasArchive: boolean
}

/** One programme in the EPG (short now/next or full guide). */
export interface EpgEntry {
  title: string
  description: string | null
  /** Unix epoch seconds. */
  startSecs: number | null
  endSecs: number | null
  /** True for the programme currently on air. */
  nowPlaying: boolean
  /** Provider EPG id (`id`/`epg_id`) if present — not guaranteed stable. */
  epgId: string | null
  /**
   * The provider says it keeps a recording of this programme (catch-up). Not a
   * guarantee: some channels announce an archive and return nothing.
   */
  hasArchive?: boolean
  /**
   * Start exactly as the provider wrote it ("YYYY-MM-DD HH:MM:SS", in ITS
   * timezone) — the catch-up URL wants that, not a time we would recompute.
   */
  startText?: string | null
}

/** Listing request for live channels, with optional category filter. */
export interface ListLiveRequest {
  categoryId?: string | null
  sourceScope?: SourceScope
  page: number
  pageSize: number
  sortBy?: 'name' | 'number'
  sortDir?: 'asc' | 'desc'
}

/** Free-text search across cached channel names. */
export interface SearchLiveRequest {
  query: string
  categoryId?: string | null
  sourceScope?: SourceScope
  page: number
  pageSize: number
  /** Sort field (default: name). */
  sortBy?: ListLiveRequest['sortBy']
  sortDir?: 'asc' | 'desc'
}

/** The channels before / after one channel in its category (zapping). */
export interface ChannelNeighbors {
  previous: LiveStream | null
  next: LiveStream | null
}

/** Short-EPG request: now + next programmes for one channel. */
export interface ShortEpgRequest {
  streamId: number
  sourceId?: string
  /** How many upcoming programmes to return (default 2 = now + next). */
  limit?: number
}

/** Full-EPG request: the complete guide for one channel. */
export interface FullEpgRequest {
  streamId: number
  sourceId?: string
}

/** One programme found by a search inside the live guides. */
export interface GuideSearchHit {
  title: string
  description: string | null
  /** Unix epoch seconds. */
  startSecs: number
  endSecs: number
  /** Channels broadcasting it (HD/FHD/4K variants often share one guide id). */
  channels: LiveStream[]
}

export interface GuideSearchResult {
  hits: GuideSearchHit[]
  /** True when more programmes matched than were returned. */
  truncated: boolean
  /** When the local guide was downloaded (epoch ms), null if never. */
  guideFetchedAt: number | null
  /** Upcoming programmes in the local guide (all channels). */
  guideProgrammes: number
}

/** Result of refreshing the live cache from the provider. */
export interface RefreshLiveResult {
  categories: number
  channels: number
  /** Unix epoch ms of this refresh. */
  refreshedAt: number
}
