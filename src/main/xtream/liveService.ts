/**
 * Live service — orchestrates the XtreamClient live endpoints + SQLite cache.
 * Channels/categories are cached in SQLite (liveRepo); the short EPG is volatile
 * and served on demand with a tiny in-memory TTL cache (no persistence).
 */

import type { EpgEntry, GuideSearchResult, RefreshLiveResult } from '@shared/index'
import { epgRepo, liveRepo } from '../store'
import type { GuideProgrammeRow } from '../store/epgRepo'
import { getXtreamClient } from './index'
import { parseXmltvByteStream } from './xmltv'
import { appLog } from '../log/logger'
import { withRefreshLog } from './refreshLog'
import { isM3uSource, refreshM3uAll, resolveM3uEpgUrl } from '../m3u/m3uService'
import { getConnectionLogTag, getMasterConnectionId } from '../secrets/connectionsStore'

function resolveSid(sourceId?: string): string {
  return sourceId || getMasterConnectionId()
}

/** A populated live cache exists if it has at least one channel. */
export function isLivePopulated(sourceId?: string): boolean {
  const sid = resolveSid(sourceId)
  return liveRepo.liveCounts([sid]).channels > 0
}

/**
 * Refresh the live cache from the provider: categories + the full channel list.
 */
export async function refreshLive(force: boolean, sourceId?: string): Promise<RefreshLiveResult> {
  const sid = resolveSid(sourceId)
  if (!force && isLivePopulated(sid)) {
    const counts = liveRepo.liveCounts([sid])
    return { categories: counts.categories, channels: counts.channels, refreshedAt: Date.now() }
  }

  return withRefreshLog(
    'live',
    `Liste des chaînes${getConnectionLogTag(sid)}`,
    async () => {
      if (isM3uSource(sid)) {
        await refreshM3uAll(force, sid)
        await refreshGuide(sid).catch((e) =>
          appLog.warn(
            'live',
            `Guide des programmes non mis à jour : ${e instanceof Error ? e.message : String(e)}`
          )
        )
        const counts = liveRepo.liveCounts([sid])
        return { categories: counts.categories, channels: counts.channels, refreshedAt: Date.now() }
      }
      const client = getXtreamClient(sid)
      try {
        const categories = await client.getLiveCategories()
        liveRepo.upsertCategories(categories, sid)

        const channels = await client.getLiveStreams()
        liveRepo.upsertChannels(channels, sid)

        await refreshGuide(sid).catch((e) =>
          appLog.warn(
            'live',
            `Guide des programmes non mis à jour : ${e instanceof Error ? e.message : String(e)}`
          )
        )

        const counts = liveRepo.liveCounts([sid])
        return { categories: counts.categories, channels: counts.channels, refreshedAt: Date.now() }
      } finally {
        await client.close()
      }
    },
    (r) => `${r.channels} chaînes, ${r.categories} catégories`
  )
}

/** Short-EPG in-memory cache: the guide changes slowly; avoid hammering. */
const EPG_TTL_MS = 60_000
const epgCache = new Map<string, { at: number; entries: EpgEntry[] }>()

/**
 * Now/next programmes for one channel. Cached in memory for 60s.
 */
export async function getShortEpg(
  streamId: number,
  limit = 2,
  sourceId?: string
): Promise<EpgEntry[]> {
  const sid = resolveSid(sourceId)
  if (isM3uSource(sid)) {
    const ch = liveRepo.getChannel(streamId, sid)
    if (!ch?.epgChannelId) return []
    return epgRepo.listForChannel(ch.epgChannelId, Math.floor(Date.now() / 1000), limit, sid)
  }

  const key = `${sid}:${streamId}`
  const hit = epgCache.get(key)
  if (hit && Date.now() - hit.at < EPG_TTL_MS) return hit.entries

  const client = getXtreamClient(sid)
  try {
    const entries = await client.getShortEpg(streamId, limit)
    epgCache.set(key, { at: Date.now(), entries })
    return entries
  } finally {
    await client.close()
  }
}

/** Full-EPG in-memory cache: the full guide is larger; cache it for 5 min. */
const FULL_EPG_TTL_MS = 5 * 60_000
const fullEpgCache = new Map<string, { at: number; entries: EpgEntry[] }>()

/**
 * The complete programme guide for one channel (get_simple_data_table).
 */
export async function getFullEpg(streamId: number, sourceId?: string): Promise<EpgEntry[]> {
  const sid = resolveSid(sourceId)
  if (isM3uSource(sid)) {
    const ch = liveRepo.getChannel(streamId, sid)
    if (!ch?.epgChannelId) return []
    return epgRepo.listForChannel(ch.epgChannelId, Math.floor(Date.now() / 1000), undefined, sid)
  }

  const key = `${sid}:${streamId}`
  const hit = fullEpgCache.get(key)
  if (hit && Date.now() - hit.at < FULL_EPG_TTL_MS) return hit.entries

  const client = getXtreamClient(sid)
  try {
    const entries = await client.getFullEpg(streamId)
    fullEpgCache.set(key, { at: Date.now(), entries })
    return entries
  } finally {
    await client.close()
  }
}

/** Clear in-memory EPG caches for a single source (or all if omitted). */
export function clearEpgMemoryCache(sourceId?: string): void {
  if (!sourceId) {
    epgCache.clear()
    fullEpgCache.clear()
    return
  }
  const prefix = `${sourceId}:`
  for (const key of epgCache.keys()) {
    if (key.startsWith(prefix)) epgCache.delete(key)
  }
  for (const key of fullEpgCache.keys()) {
    if (key.startsWith(prefix)) fullEpgCache.delete(key)
  }
}

// ------------------------------------------------------------ guide search

/** A guide older than this is re-downloaded before searching. */
const GUIDE_MAX_AGE_MS = 6 * 60 * 60 * 1000
const GUIDE_TIMEOUT_MS = 180_000
const guideInFlightBySource = new Map<string, Promise<number>>()

/**
 * Download the provider's full XMLTV guide and replace the local copy for `sourceId`.
 */
export function refreshGuide(sourceId?: string): Promise<number> {
  const sid = resolveSid(sourceId)
  let p = guideInFlightBySource.get(sid)
  if (!p) {
    p = downloadGuide(sid).finally(() => {
      guideInFlightBySource.delete(sid)
    })
    guideInFlightBySource.set(sid, p)
  }
  return p
}

async function downloadGuide(sourceId: string): Promise<number> {
  const started = Date.now()
  let url: string
  if (isM3uSource(sourceId)) {
    const m3uEpg = resolveM3uEpgUrl(sourceId)
    if (!m3uEpg) return 0
    url = m3uEpg
  } else {
    const client = getXtreamClient(sourceId)
    url = client.buildXmltvUrl()
    void client.close().catch(() => undefined)
  }

  const known = epgRepo.knownEpgChannelIds(sourceId)
  const nowSecs = Math.floor(Date.now() / 1000)
  const kept: GuideProgrammeRow[] = []

  const res = await fetch(url, {
    headers: { 'user-agent': 'tv2026', accept: 'application/xml,text/xml,application/gzip,*/*' },
    signal: AbortSignal.timeout(GUIDE_TIMEOUT_MS)
  })
  if (!res.ok || !res.body) throw new Error(`guide indisponible (HTTP ${res.status})`)

  const reader = res.body.getReader()
  async function* bodyChunks(): AsyncGenerator<Uint8Array> {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value && value.length > 0) yield value
      }
    } finally {
      reader.releaseLock()
    }
  }

  const seen = await parseXmltvByteStream(bodyChunks(), (p) => {
    if (p.endSecs > nowSecs && known.has(p.channel)) kept.push(p)
  })
  if (seen === 0) throw new Error('guide vide ou illisible')

  const stored = epgRepo.replaceGuide(kept, Date.now(), sourceId)
  appLog.info(
    'live',
    `Guide des programmes${getConnectionLogTag(sourceId)} mis à jour : ${stored} programmes à venir (${seen} dans le fichier) en ${Math.round((Date.now() - started) / 100) / 10} s`
  )
  return stored
}

/**
 * Search programme titles/descriptions in the local guide (on air + upcoming),
 * re-downloading stale guides first for the active source(s).
 */
export async function searchGuide(
  query: string,
  limit = 150,
  sourceIds?: readonly string[]
): Promise<GuideSearchResult> {
  const ids = sourceIds && sourceIds.length > 0 ? [...sourceIds] : [getMasterConnectionId()]
  let firstError: unknown = null
  let anyAvailable = false

  for (const sid of ids) {
    const fetchedAt = epgRepo.guideFetchedAt(sid)
    if (fetchedAt != null) anyAvailable = true
    if (fetchedAt == null || Date.now() - fetchedAt > GUIDE_MAX_AGE_MS) {
      try {
        await refreshGuide(sid)
        anyAvailable = true
      } catch (e) {
        appLog.warn(
          'live',
          `Guide des programmes [${sid}] non mis à jour : ${e instanceof Error ? e.message : String(e)}`
        )
        if (!firstError) firstError = e
      }
    }
  }

  if (!anyAvailable && firstError) throw firstError

  const nowSecs = Math.floor(Date.now() / 1000)
  const { hits, truncated } = epgRepo.searchGuide(query, nowSecs, limit, ids)
  const primaryFetched = epgRepo.guideFetchedAt(ids[0])
  return {
    hits,
    truncated,
    guideFetchedAt: primaryFetched,
    guideProgrammes: epgRepo.upcomingCount(nowSecs, ids)
  }
}
