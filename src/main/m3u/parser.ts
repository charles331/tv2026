/**
 * Pure M3U / M3U8 IPTV playlist parser and classifier (no Node/Electron deps).
 *
 * Parses `#EXTM3U` header attributes (`url-tvg` / `x-tvg-url`), `#EXTINF`
 * entries (`tvg-id`, `tvg-name`, `tvg-logo`, `tvg-chno`, `group-title`), and
 * `#EXTGRP` lines, then classifies each valid HTTP(S) stream into:
 *  - `series` (automatically grouped by series name into seasons + episodes)
 *  - `movie`  (VOD paths or video file extensions like .mkv/.mp4/.avi)
 *  - `live`   (live channels: .m3u8, .ts, extensionless streams, etc.)
 *
 * IDs are deterministic positive 31-bit integers (FNV-1a with collision
 * probing) so refreshing the same playlist preserves favorites, watch progress
 * and downloaded flags.
 */

import type {
  Episode,
  LiveCategory,
  LiveStream,
  Season,
  SeriesCategory,
  SeriesInfo,
  SeriesStream,
  VodCategory,
  VodStream
} from '@shared/index'
import type { M3uStreamUrlRow } from '../store/m3uRepo'
import { maskUrlForDisplay } from './maskUrl'

export interface ParsedM3uPlaylist {
  /** First valid HTTP(S) XMLTV EPG URL declared in `#EXTM3U url-tvg="..."`, if any. */
  epgUrl: string | null
  movieCategories: VodCategory[]
  movies: VodStream[]
  seriesCategories: SeriesCategory[]
  series: SeriesStream[]
  seriesInfos: SeriesInfo[]
  liveCategories: LiveCategory[]
  liveChannels: LiveStream[]
  /** Direct HTTP(S) stream URLs keyed by `(kind, itemId)` (for `series`, `itemId` is `episodeId`). */
  streamUrls: M3uStreamUrlRow[]
}

const DEFAULT_CATEGORY = 'Sans catégorie'

const VOD_EXTENSIONS = new Set([
  'mkv',
  'mp4',
  'avi',
  'm4v',
  'mov',
  'webm',
  'wmv',
  'flv',
  'mpg',
  'mpeg',
  'divx',
  'ogv'
])

/** Deterministic positive 31-bit FNV-1a hash with linear probing for uniqueness. */
function stableId(key: string, used: Set<number>): number {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  // Keep in 1..0x7fffffff (signed 32-bit positive integer for SQLite/JS).
  let id = (h & 0x7fffffff) || 1
  while (used.has(id)) {
    id = id >= 0x7fffffff ? 1 : id + 1
  }
  used.add(id)
  return id
}

/** Stable category id derived from kind + normalized category name. */
function makeCategoryId(prefix: 'm' | 's' | 'l', name: string): string {
  let h = 0x811c9dc5
  const norm = name.trim().toLowerCase()
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `m3u-${prefix}-${(h >>> 0).toString(36)}`
}

/** Validate HTTP(S) URL; reject file://, javascript:, mpv flags, etc. */
function isHttpUrl(raw: string): boolean {
  if (!/^https?:\/\//i.test(raw)) return false
  try {
    const u = new URL(raw)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.length > 0
  } catch {
    return false
  }
}

/** Sanitize a free-form HTTP header value (User-Agent): strip control chars, bound length. */
function sanitizeHeaderValue(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512) return null
  // Reject ASCII control characters to prevent HTTP header / mpv arg smuggling.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null
  return trimmed
}

/** Sanitize a Referer header value: must be a clean http(s) URL without control chars. */
function sanitizeReferrer(raw: string | undefined | null): string | null {
  const clean = sanitizeHeaderValue(raw)
  return clean && isHttpUrl(clean) ? clean : null
}

/** Extract clean file extension (lowercase, without dot) from a URL pathname, or null. */
function extractUrlExtension(rawUrl: string): string | null {
  try {
    const pathname = new URL(rawUrl).pathname
    const lastSegment = pathname.split('/').pop() ?? ''
    const dot = lastSegment.lastIndexOf('.')
    if (dot <= 0 || dot === lastSegment.length - 1) return null
    const ext = lastSegment.slice(dot + 1).toLowerCase()
    return /^[a-z0-9]{1,8}$/.test(ext) ? ext : null
  } catch {
    return null
  }
}

/** Extract release year from a title like "Dune (2021)" or "Dune [2021]". */
function extractYear(name: string): number | null {
  const m = /[([]((?:19|20)\d{2})[)\]]/.exec(name)
  if (!m) return null
  const y = Number(m[1])
  return y >= 1900 && y <= 2100 ? y : null
}

/** Parse key="value" / key='value' / key=value attributes from a tag header. */
function parseAttributes(text: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,]*))/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const key = m[1]!.toLowerCase()
    const val = (m[2] ?? m[3] ?? m[4] ?? '').trim()
    attrs[key] = val
  }
  return attrs
}

/**
 * Split `#EXTINF:<duration> [attrs],<title>` cleanly without breaking on
 * commas inside quoted attribute values (e.g. `group-title="News, Sports"`).
 */
function parseExtInf(line: string): { attrs: Record<string, string>; title: string } {
  const body = line.slice('#EXTINF:'.length)
  let quote: '"' | "'" | null = null
  let commaIdx = -1
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === ',') {
      commaIdx = i
      break
    }
  }
  const metaPart = commaIdx >= 0 ? body.slice(0, commaIdx) : body
  const title = commaIdx >= 0 ? body.slice(commaIdx + 1).trim() : ''
  return { attrs: parseAttributes(metaPart), title }
}

/** Parse first valid HTTP(S) EPG URL from `#EXTM3U url-tvg="..."` / `x-tvg-url="..."`. */
function parseHeaderEpgUrl(line: string): string | null {
  const attrs = parseAttributes(line.slice('#EXTM3U'.length))
  const raw = attrs['url-tvg'] || attrs['x-tvg-url'] || attrs['tvg-url'] || ''
  if (!raw) return null
  for (const part of raw.split(',')) {
    const candidate = part.trim()
    if (isHttpUrl(candidate)) return candidate
  }
  return null
}

interface ParsedEpisodeTitle {
  seriesName: string
  season: number
  episodeNum: number
  episodeTitle: string
}

/**
 * Detect series episode patterns in a title:
 *  - "Breaking Bad S01E02" / "Breaking Bad - S1 E2 - Cat's in the Bag"
 *  - "Breaking Bad 1x02"
 *  - "Breaking Bad Saison 1 Episode 2" / "Season 1 Episode 2"
 */
function parseEpisodeTitle(title: string): ParsedEpisodeTitle | null {
  const patterns = [
    /^(.+?)[\s._-]+S(\d{1,2})\s*E(\d{1,3})(?:[\s._:-]+(.*))?$/i,
    /^(.+?)[\s._-]+(\d{1,2})x(\d{1,3})(?:[\s._:-]+(.*))?$/i,
    /^(.+?)[\s._-]+(?:saison|season)\s*(\d{1,2})[\s._-]+(?:[eé]pisode|ep\.?)\s*(\d{1,3})(?:[\s._:-]+(.*))?$/i
  ]
  for (const re of patterns) {
    const m = re.exec(title.trim())
    if (!m) continue
    const seriesName = m[1]!.replace(/[\s._-]+$/, '').trim()
    const season = Number(m[2])
    const episodeNum = Number(m[3])
    if (!seriesName || !Number.isInteger(season) || !Number.isInteger(episodeNum)) continue
    if (season < 0 || season > 99 || episodeNum < 0 || episodeNum > 999) continue
    const rest = (m[4] ?? '').trim()
    const tag = `S${String(season).padStart(2, '0')}E${String(episodeNum).padStart(2, '0')}`
    return {
      seriesName,
      season: season === 0 ? 1 : season,
      episodeNum,
      episodeTitle: rest ? `${tag} — ${rest}` : tag
    }
  }
  return null
}

/** Classify one entry as series / movie / live using URL structure, extension and title. */
function classifyEntry(
  url: string,
  title: string,
  tvgId: string | null
): { kind: 'series'; ep: ParsedEpisodeTitle } | { kind: 'movie' } | { kind: 'live' } {
  const ext = extractUrlExtension(url)
  const hasVodExt = ext !== null && VOD_EXTENSIONS.has(ext)
  let lowerPath = ''
  try {
    lowerPath = new URL(url).pathname.toLowerCase()
  } catch {
    lowerPath = url.toLowerCase()
  }

  const isSeriesPath = /\/series\//.test(lowerPath)
  const isMoviePath = /\/(movie|movies|vod)\//.test(lowerPath)

  // Series: path says /series/, or episode tag S01E02 / 1x02 on a non-EPG / VOD URL.
  if (isSeriesPath || hasVodExt || !tvgId) {
    const ep = parseEpisodeTitle(title)
    if (ep) return { kind: 'series', ep }
  }

  if (isSeriesPath) {
    // /series/ URL without standard SxxExx tag: treat as S01E01 under its title.
    return {
      kind: 'series',
      ep: { seriesName: title, season: 1, episodeNum: 1, episodeTitle: title }
    }
  }

  if (isMoviePath || hasVodExt) {
    return { kind: 'movie' }
  }

  return { kind: 'live' }
}

function fallbackTitleFromUrl(rawUrl: string): string {
  try {
    const seg = new URL(rawUrl).pathname.split('/').filter(Boolean).pop()
    if (seg) {
      const cleaned = decodeURIComponent(seg).replace(/\.[a-z0-9]{1,8}$/i, '').trim()
      if (cleaned) return cleaned
    }
  } catch {
    // ignore and fall back to masked URL below
  }
  // Never store raw URLs (which may embed credentials/tokens) as plaintext titles.
  return maskUrlForDisplay(rawUrl)
}

interface SeriesAccumulator {
  seriesId: number
  name: string
  categoryId: string
  cover: string | null
  year: number | null
  seasons: Map<number, Episode[]>
}

/** Parse a full M3U / M3U8 playlist string into structured TV2026 catalogue entities. */
export function parseM3u(content: string): ParsedM3uPlaylist {
  // Strip UTF-8 BOM if present.
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content
  const lines = text.split(/\r?\n/)

  let epgUrl: string | null = null

  const movieCatMap = new Map<string, VodCategory>()
  const seriesCatMap = new Map<string, SeriesCategory>()
  const liveCatMap = new Map<string, LiveCategory>()

  const movies: VodStream[] = []
  const liveChannels: LiveStream[] = []
  const seriesMap = new Map<string, SeriesAccumulator>()
  const streamUrls: M3uStreamUrlRow[] = []

  const usedMovieIds = new Set<number>()
  const usedSeriesIds = new Set<number>()
  const usedEpisodeIds = new Set<number>()
  const usedLiveIds = new Set<number>()

  let pendingAttrs: Record<string, string> | null = null
  let pendingTitle = ''
  let pendingExtGrp: string | null = null
  let pendingUserAgent: string | null = null
  let pendingReferrer: string | null = null

  const ensureMovieCat = (name: string): string => {
    const clean = name.trim() || DEFAULT_CATEGORY
    const id = makeCategoryId('m', clean)
    if (!movieCatMap.has(id)) {
      movieCatMap.set(id, { categoryId: id, categoryName: clean, parentId: 0 })
    }
    return id
  }

  const ensureSeriesCat = (name: string): string => {
    const clean = name.trim() || DEFAULT_CATEGORY
    const id = makeCategoryId('s', clean)
    if (!seriesCatMap.has(id)) {
      seriesCatMap.set(id, { categoryId: id, categoryName: clean, parentId: 0 })
    }
    return id
  }

  const ensureLiveCat = (name: string): string => {
    const clean = name.trim() || DEFAULT_CATEGORY
    const id = makeCategoryId('l', clean)
    if (!liveCatMap.has(id)) {
      liveCatMap.set(id, { categoryId: id, categoryName: clean, parentId: 0 })
    }
    return id
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    if (line.startsWith('#EXTM3U')) {
      if (!epgUrl) epgUrl = parseHeaderEpgUrl(line)
      continue
    }

    if (line.startsWith('#EXTINF:')) {
      const parsed = parseExtInf(line)
      pendingAttrs = parsed.attrs
      pendingTitle = parsed.title
      pendingExtGrp = null
      pendingUserAgent = sanitizeHeaderValue(parsed.attrs['http-user-agent'])
      pendingReferrer = sanitizeReferrer(
        parsed.attrs['http-referrer'] ?? parsed.attrs['http-referer']
      )
      continue
    }

    if (line.startsWith('#EXTGRP:')) {
      const grp = line.slice('#EXTGRP:'.length).trim()
      if (grp) pendingExtGrp = grp
      continue
    }

    if (line.startsWith('#EXTVLCOPT:')) {
      const opt = line.slice('#EXTVLCOPT:'.length).trim()
      const eq = opt.indexOf('=')
      if (eq > 0) {
        const key = opt.slice(0, eq).trim().toLowerCase()
        const val = opt.slice(eq + 1)
        if (key === 'http-user-agent') {
          pendingUserAgent = sanitizeHeaderValue(val)
        } else if (key === 'http-referrer' || key === 'http-referer') {
          pendingReferrer = sanitizeReferrer(val)
        }
      }
      continue
    }

    if (line.startsWith('#')) {
      // Other directives (#KODIPROP, comments): keep pending EXTINF intact.
      continue
    }

    // Stream URL line.
    const url = line
    const attrs = pendingAttrs ?? {}
    const title = pendingTitle || attrs['tvg-name'] || fallbackTitleFromUrl(url)
    const group = attrs['group-title'] || pendingExtGrp || DEFAULT_CATEGORY
    const logo = attrs['tvg-logo'] && isHttpUrl(attrs['tvg-logo']) ? attrs['tvg-logo'] : null
    const tvgId = attrs['tvg-id']?.trim() || null
    const chnoRaw = attrs['tvg-chno']?.trim()
    const chno = chnoRaw && /^\d+$/.test(chnoRaw) ? Number(chnoRaw) : null
    const userAgent = pendingUserAgent
    const referrer = pendingReferrer

    // Reset pending metadata regardless of URL validity.
    pendingAttrs = null
    pendingTitle = ''
    pendingExtGrp = null
    pendingUserAgent = null
    pendingReferrer = null

    if (!isHttpUrl(url)) continue

    const ext = extractUrlExtension(url)
    const classified = classifyEntry(url, title, tvgId)
    const headersPatch = {
      ...(userAgent ? { userAgent } : {}),
      ...(referrer ? { referrer } : {})
    }

    if (classified.kind === 'movie') {
      const categoryId = ensureMovieCat(group)
      const streamId = stableId(`movie:${url}`, usedMovieIds)
      movies.push({
        streamId,
        name: title,
        streamIcon: logo,
        rating: null,
        containerExtension: ext ?? 'mkv',
        categoryId,
        year: extractYear(title),
        addedAt: null
      })
      streamUrls.push({ kind: 'movie', itemId: streamId, url, ...headersPatch })
    } else if (classified.kind === 'series') {
      const { ep } = classified
      const categoryId = ensureSeriesCat(group)
      const seriesKey = `${categoryId}:${ep.seriesName.toLowerCase()}`
      let acc = seriesMap.get(seriesKey)
      if (!acc) {
        const seriesId = stableId(`series:${seriesKey}`, usedSeriesIds)
        acc = {
          seriesId,
          name: ep.seriesName,
          categoryId,
          cover: logo,
          year: extractYear(ep.seriesName),
          seasons: new Map()
        }
        seriesMap.set(seriesKey, acc)
      } else if (!acc.cover && logo) {
        acc.cover = logo
      }

      const episodeId = stableId(`episode:${url}`, usedEpisodeIds)
      let eps = acc.seasons.get(ep.season)
      if (!eps) {
        eps = []
        acc.seasons.set(ep.season, eps)
      }
      eps.push({
        episodeId,
        title: ep.episodeTitle,
        season: ep.season,
        episodeNum: ep.episodeNum,
        containerExtension: ext ?? 'mkv',
        durationSecs: null,
        plot: null,
        rating: null,
        image: logo
      })
      streamUrls.push({ kind: 'series', itemId: episodeId, url, ...headersPatch })
    } else {
      const categoryId = ensureLiveCat(group)
      const streamId = stableId(`live:${url}`, usedLiveIds)
      liveChannels.push({
        streamId,
        name: title,
        icon: logo,
        number: chno,
        epgChannelId: tvgId,
        categoryId,
        hasArchive: false
      })
      streamUrls.push({ kind: 'live', itemId: streamId, url, ...headersPatch })
    }
  }

  // Finalize grouped series & pre-built SeriesInfo cache entries.
  const series: SeriesStream[] = []
  const seriesInfos: SeriesInfo[] = []
  for (const acc of seriesMap.values()) {
    const seasons: Season[] = [...acc.seasons.entries()]
      .sort(([a], [b]) => a - b)
      .map(([seasonNumber, episodes]) => ({
        seasonNumber,
        name: `Saison ${seasonNumber}`,
        episodes: episodes.sort((a, b) => a.episodeNum - b.episodeNum)
      }))

    series.push({
      seriesId: acc.seriesId,
      name: acc.name,
      cover: acc.cover,
      rating: null,
      categoryId: acc.categoryId,
      year: acc.year,
      lastModified: null,
      plot: null,
      genre: null
    })
    seriesInfos.push({
      seriesId: acc.seriesId,
      name: acc.name,
      plot: null,
      cast: null,
      director: null,
      genre: null,
      year: acc.year,
      rating: null,
      cover: acc.cover,
      backdropUrls: [],
      trailer: null,
      seasons
    })
  }

  return {
    epgUrl,
    movieCategories: [...movieCatMap.values()],
    movies,
    seriesCategories: [...seriesCatMap.values()],
    series,
    seriesInfos,
    liveCategories: [...liveCatMap.values()],
    liveChannels,
    streamUrls
  }
}
