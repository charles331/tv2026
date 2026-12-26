/**
 * Le programme en cours des chaînes à l'écran. Le PC ne répond parfois qu'en
 * partie : on redemande les manquantes, de plus en plus espacé, et seulement tant
 * que leur ligne est visible et la page au premier plan. Un programme fini
 * s'efface et on demande le suivant.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { LiveNowItem, LiveNowResponse } from '@shared/types/phoneApi'
import { api } from './api'
import { phoneStore } from './store'

export interface ChannelRef {
  id: number
  sourceId?: string
}

export const channelKey = ({ id, sourceId }: ChannelRef): string => `${sourceId ?? ''}:${id}`

/** Ce que le serveur accepte en une demande. */
const MAX_CHANNELS = 20
/** Le temps qu'un défilement s'arrête. */
const SETTLE_MS = 200
/** Après chaque réponse sans le programme ; le dernier se répète. */
const RETRY_MS = [3_000, 10_000, 30_000, 60_000, 300_000]
/** Après une demande perdue : le PC n'a rien dit de ces chaînes. */
const FAILURE_MS = [3_000, 10_000, 30_000, 60_000]
const after = (delays: number[], count: number): number =>
  delays[Math.min(count, delays.length) - 1]!

/*
 * Horloges : les heures d'un programme sont celles du PC, et on les compare à
 * l'heure du téléphone, sans corriger l'écart. Quelques secondes ou minutes
 * d'écart effacent ou gardent un programme un peu tôt ou tard ; un programme reçu
 * déjà fini compte comme une chaîne sans programme, donc sans redemande en boucle.
 */

type Load = (keys: string[], signal: AbortSignal) => Promise<Map<string, LiveNowItem>>

export function createProgrammes({ load, isHidden }: { load: Load; isHidden: () => boolean }) {
  const listeners = new Set<() => void>()
  /** Les programmes connus, gardés d'une page à l'autre. */
  let known: ReadonlyMap<string, LiveNowItem> = new Map()
  /**
   * Les chaînes sans programme : quand redemander, après combien de réponses sans
   * lui (`tries`) ou de demandes perdues depuis (`failures`).
   */
  const missing = new Map<string, { tries: number; failures: number; at: number }>()

  const ended = (item: LiveNowItem): boolean => item.endSecs * 1000 <= Date.now()

  function update(change: (next: Map<string, LiveNowItem>) => void): void {
    const next = new Map(known)
    change(next)
    const same = next.size === known.size && [...next].every(([k, v]) => known.get(k) === v)
    if (same) return
    known = next
    listeners.forEach((listener) => listener())
  }

  const prune = (): void =>
    update((next) => next.forEach((item, key) => ended(item) && next.delete(key)))

  /** Les chaînes d'un écran : `want` dit lesquelles sont visibles. */
  function watch() {
    let wanted: string[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    let request: AbortController | null = null
    let stopped = false
    // En revenant sur une page : ce qui a fini depuis s'efface tout de suite.
    prune()

    const schedule = (delay: number): void => {
      clearTimeout(timer)
      timer = setTimeout(tick, delay)
    }

    /** La prochaine chose à faire : une chaîne à redemander, ou un programme qui finit. */
    function later(): void {
      const times = wanted.map((key) => {
        const item = known.get(key)
        return item ? item.endSecs * 1000 : (missing.get(key)?.at ?? Date.now())
      })
      if (times.length) schedule(Math.max(SETTLE_MS, Math.min(...times) - Date.now()))
    }

    function tick(): void {
      if (stopped || isHidden()) return
      prune()
      if (request) return
      const now = Date.now()
      const due = wanted
        .filter((key) => !known.has(key) && (missing.get(key)?.at ?? 0) <= now)
        .slice(0, MAX_CHANNELS)
      if (!due.length) return later()
      const controller = new AbortController()
      request = controller
      const answered = (found: Map<string, LiveNowItem>): void =>
        update((next) => {
          for (const key of due) {
            const item = found.get(key)
            if (item && !ended(item)) {
              next.set(key, item)
              missing.delete(key)
            } else {
              const tries = (missing.get(key)?.tries ?? 0) + 1
              missing.set(key, { tries, failures: 0, at: Date.now() + after(RETRY_MS, tries) })
            }
          }
        })
      const lost = (): void => {
        for (const key of due) {
          const tries = missing.get(key)?.tries ?? 0
          const failures = (missing.get(key)?.failures ?? 0) + 1
          missing.set(key, { tries, failures, at: Date.now() + after(FAILURE_MS, failures) })
        }
      }
      const settle = (apply: () => void): void => {
        if (controller.signal.aborted) return
        request = null
        apply()
        // Le reste de l'écran tout de suite, le reste du temps à son heure.
        tick()
      }
      void load(due, controller.signal).then(
        (found) => settle(() => answered(found)),
        () => settle(lost)
      )
    }

    const halt = (): void => {
      clearTimeout(timer)
      request?.abort()
      request = null
    }

    return {
      want(keys: readonly string[]): void {
        wanted = [...keys]
        if (!stopped) schedule(SETTLE_MS)
      },
      /** La page est cachée ou revient, ou le PC répond à nouveau. */
      wake(): void {
        if (stopped) return
        // Une demande partie avant est sans doute morte.
        halt()
        if (isHidden()) return
        // Ce qui s'est perdu se redemande tout de suite.
        missing.forEach((m) => m.failures && (m.at = 0))
        tick()
      },
      stop(): void {
        stopped = true
        halt()
      }
    }
  }

  return {
    get: () => known,
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    watch
  }
}

async function loadFromPc(keys: string[], signal: AbortSignal) {
  // Une chaîne sans source est de la source principale.
  const connections = phoneStore.get().server?.connections
  const master = connections?.find((c) => c.isMaster)?.id
  const asked = new Map<string, string>()
  for (const key of keys) {
    const ref = key.startsWith(':') ? master && master + key : key
    // L'état n'est pas encore lu : à redemander, et non « sans programme ».
    if (!ref) throw new Error('Source principale inconnue.')
    // Une seule chaîne d'une source supprimée ferait refuser toute la demande.
    const source = ref.slice(0, ref.lastIndexOf(':'))
    if (connections && !connections.some((c) => c.id === source)) continue
    asked.set(ref, key)
  }
  if (asked.size === 0) return new Map<string, LiveNowItem>()
  const { items } = await api.get<LiveNowResponse>(
    '/api/live/now',
    { ch: [...asked.keys()] },
    { signal }
  )
  return new Map(
    items.flatMap((item): [string, LiveNowItem][] => {
      const key = asked.get(channelKey(item))
      return key === undefined ? [] : [[key, item]]
    })
  )
}

/** Appelle `wake` quand le PC, perdu, répond à nouveau. */
export function wakeOnReconnect(wake: () => void): () => void {
  let connected = phoneStore.get().connected
  return phoneStore.subscribe(() => {
    const now = phoneStore.get().connected
    const back = now && !connected
    connected = now
    if (back) wake()
  })
}

const programmes = createProgrammes({ load: loadFromPc, isHidden: () => document.hidden })

/** Par `channelKey`, le programme en cours des chaînes `refs`, celles à l'écran. */
export function useLiveNow(refs: ChannelRef[]): ReadonlyMap<string, LiveNowItem> {
  const [watcher, setWatcher] = useState<ReturnType<typeof programmes.watch> | null>(null)
  const wanted = refs.map(channelKey).join('\n')

  useEffect(() => {
    const next = programmes.watch()
    const wake = (): void => next.wake()
    document.addEventListener('visibilitychange', wake)
    const offReconnect = wakeOnReconnect(wake)
    setWatcher(next)
    return () => {
      offReconnect()
      document.removeEventListener('visibilitychange', wake)
      next.stop()
    }
  }, [])

  useEffect(() => watcher?.want(wanted ? wanted.split('\n') : []), [watcher, wanted])

  return useSyncExternalStore(programmes.subscribe, programmes.get, programmes.get)
}

/**
 * Les chaînes visibles sous l'élément qui reçoit la référence : ses descendants
 * marqués `data-ch`, dans la partie affichée de la page.
 */
export function useVisibleChannels(): [(el: HTMLElement | null) => void, ChannelRef[]] {
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const [keys, setKeys] = useState('')

  useEffect(() => {
    if (!root) return
    const observed = new Set<Element>()
    const shown = new Set<Element>()
    const publish = (): void => {
      setKeys([...shown].map((el) => el.getAttribute('data-ch')).join('\n'))
    }
    const seen = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) shown.add(target)
          else shown.delete(target)
        }
        publish()
      },
      { root: root.closest('main') }
    )
    const observe = (): void =>
      root.querySelectorAll('[data-ch]').forEach((el) => {
        observed.add(el)
        seen.observe(el)
      })
    // Des lignes arrivent et partent avec le défilement d'une longue liste.
    const changed = new MutationObserver(() => {
      observed.forEach((el) => {
        if (el.isConnected) return
        seen.unobserve(el)
        observed.delete(el)
        shown.delete(el)
      })
      observe()
      publish()
    })
    changed.observe(root, { childList: true, subtree: true })
    observe()
    return () => {
      seen.disconnect()
      changed.disconnect()
      setKeys('')
    }
  }, [root])

  const refs = useMemo(
    () =>
      keys
        ? keys.split('\n').map((key) => {
            const cut = key.lastIndexOf(':')
            return { sourceId: key.slice(0, cut) || undefined, id: Number(key.slice(cut + 1)) }
          })
        : [],
    [keys]
  )
  return [useCallback((el: HTMLElement | null) => setRoot(el), []), refs]
}
