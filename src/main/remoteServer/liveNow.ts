/**
 * Programme en cours de quelques chaînes, pour la page téléphone. Chaque demande
 * part chez le fournisseur IPTV, que tous les téléphones partagent : peu de
 * demandes à la fois, des réponses gardées, et jamais deux fois la même en cours.
 */
import type { EpgEntry, LiveNowItem } from '@shared/index'

export interface ChannelRef {
  id: number
  sourceId: string
}

export type { LiveNowItem }

type Programme = Pick<LiveNowItem, 'title' | 'startSecs' | 'endSecs'>

/** Le programme en cours et le suivant. */
const EPG_LIMIT = 2
const FAILURE_TTL_MS = 60_000
const NO_GUIDE_TTL_MS = 5 * 60_000
const MAX_CACHED = 500

/**
 * `maxParallel` vaut pour toutes les demandes réunies ; `timeoutMs` borne
 * l'attente de l'appelant. Une demande déjà partie continue, garde sa place
 * jusqu'à sa réponse, et celle-ci sert au prochain appel. Une demande encore
 * en file que plus personne n'attend ne part pas.
 */
export function createLiveNow(
  fetchEpg: (streamId: number, limit: number, sourceId?: string) => Promise<EpgEntry[]>,
  opts: { maxParallel?: number; timeoutMs?: number; now?: () => number } = {}
): (refs: ChannelRef[]) => Promise<LiveNowItem[]> {
  const { maxParallel = 3, timeoutMs = 4000, now = Date.now } = opts
  const cache = new Map<string, { until: number; programme: Programme | null }>()
  const pending = new Map<string, Promise<Programme | null>>()
  /** Par demande en cours : jusqu'à quand un appelant l'attend. */
  const wantedUntil = new Map<string, number>()
  const queue: (() => void)[] = []
  let running = 0

  function remember(key: string, until: number, programme: Programme | null): Programme | null {
    cache.delete(key)
    cache.set(key, { until, programme })
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!)
    return programme
  }

  async function ask(ref: ChannelRef, key: string): Promise<Programme | null> {
    // La place d'une demande finie passe directement à la suivante. On rend
    // toujours la main ici : `pending` est rempli avant le `finally`, même si
    // `fetchEpg` lève tout de suite.
    await new Promise<void>((resolve) => {
      if (running >= maxParallel) return void queue.push(resolve)
      running++
      resolve()
    })
    try {
      if (now() >= wantedUntil.get(key)!) return null
      const entries = await fetchEpg(ref.id, EPG_LIMIT, ref.sourceId)
      const nowSecs = now() / 1000
      for (const { title, startSecs, endSecs } of entries) {
        if (startSecs !== null && endSecs !== null && startSecs <= nowSecs && nowSecs < endSecs) {
          return remember(key, endSecs * 1000, { title, startSecs, endSecs })
        }
      }
      return remember(key, now() + NO_GUIDE_TTL_MS, null)
    } catch {
      // Pas de journal : le message peut contenir l'adresse du fournisseur.
      return remember(key, now() + FAILURE_TTL_MS, null)
    } finally {
      pending.delete(key)
      wantedUntil.delete(key)
      const next = queue.shift()
      if (next) next()
      else running--
    }
  }

  function lookup(ref: ChannelRef): Promise<Programme | null> {
    const key = `${ref.sourceId}:${ref.id}`
    const hit = cache.get(key)
    if (hit && now() < hit.until) return Promise.resolve(hit.programme)
    wantedUntil.set(key, now() + timeoutMs)
    let job = pending.get(key)
    if (!job) {
      job = ask(ref, key)
      pending.set(key, job)
    }
    return job
  }

  return async (refs) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs)
    })
    const found = await Promise.all(
      refs.map(async ({ id, sourceId }) => {
        const programme = await Promise.race([lookup({ id, sourceId }), deadline])
        return programme ? { id, sourceId, ...programme } : null
      })
    )
    clearTimeout(timer)
    return found.filter((item): item is LiveNowItem => item !== null)
  }
}
