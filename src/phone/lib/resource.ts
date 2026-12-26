/**
 * Les réponses du PC que montrent les pages, gardées par clé (source + id) : en
 * revenant sur une page, elle s'affiche tout de suite à la même hauteur, puis se
 * relit. Une réponse ne remplit que sa clé, jamais la page d'à côté.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

export interface Resource<T = unknown> {
  data?: T
  /** Seulement tant qu'il n'y a rien à montrer. */
  error?: string
  /** Numéro de la dernière lecture réussie : distingue le neuf du gardé. */
  read?: number
}

const EMPTY: Resource = {}
const cache = new Map<string, Resource>()
const busy = new Set<string>()
const listeners = new Set<() => void>()
/** Les envois en cours, et les pages que chacun concerne. */
const writes = new Map<Promise<unknown>, readonly string[]>()
/** Avance à chaque changement fait ici à une page : sa lecture partie avant est périmée. */
const versions = new Map<string, number>()
let reads = 0
/** Change avec tout ce qu'affichent les abonnés. */
let revision = 0

function notify(): void {
  revision++
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const touch = (key: string): void => void versions.set(key, (versions.get(key) ?? 0) + 1)
const pending = (key: string): Promise<unknown>[] =>
  [...writes].filter(([, keys]) => keys.includes(key)).map(([sent]) => sent)

export const peek = <T>(key: string): Resource<T> => (cache.get(key) ?? EMPTY) as Resource<T>

export async function refresh<T>(
  key: string,
  read: () => Promise<T>,
  signal: AbortSignal
): Promise<void> {
  for (;;) {
    await Promise.allSettled(pending(key))
    if (signal.aborted) return
    const at = versions.get(key)
    let next: Resource<T>
    try {
      next = { data: await read(), read: ++reads }
    } catch (e) {
      const kept = peek<T>(key)
      next = kept.data === undefined ? { error: (e as Error).message } : kept
    }
    if (signal.aborted) return
    if (at !== versions.get(key) || pending(key).length > 0) continue
    cache.set(key, next)
    return notify()
  }
}

/** Change ce qui est déjà lu, sans rien demander. */
export function patch<T>(key: string, change: (data: T) => T): void {
  const kept = peek<T>(key)
  if (kept.data === undefined) return
  touch(key)
  cache.set(key, { ...kept, data: change(kept.data) })
  notify()
}

/**
 * Envoie un changement au PC, qui touche les pages `keys`. `optimistic` l'affiche tout de suite et rend de
 * quoi revenir en arrière si le PC refuse.
 */
export async function write<T>(
  keys: readonly string[],
  send: () => Promise<T>,
  optimistic?: () => () => void
): Promise<T> {
  const undo = optimistic?.()
  keys.forEach(touch)
  const sent = send()
  writes.set(sent, keys)
  try {
    return await sent
  } catch (e) {
    undo?.()
    throw e
  } finally {
    keys.forEach(touch)
    writes.delete(sent)
  }
}

export const isBusy = (key: string): boolean => busy.has(key)

/** Un envoi à la fois par clé, et son état survit à la page. */
export async function busyWhile(key: string, run: () => Promise<unknown>): Promise<void> {
  if (busy.has(key)) return
  busy.add(key)
  notify()
  try {
    await run()
  } finally {
    busy.delete(key)
    notify()
  }
}

/** Redessine à chaque envoi qui commence ou finit ; `isBusy` dit lequel. */
export function useSending(): void {
  useSyncExternalStore(
    subscribe,
    () => revision,
    () => revision
  )
}

/**
 * La réponse de `key`, relue à l'arrivée sur la page, au retour au premier plan
 * et quand `stamp` change. `read` à `null` : pas encore de quoi demander.
 */
export function useResource<T>(
  key: string,
  read: ((signal: AbortSignal) => Promise<T>) | null,
  stamp: string
): Resource<T> & { retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const snapshot = (): Resource<T> => peek<T>(key)
  const value = useSyncExternalStore(subscribe, snapshot, snapshot)

  useEffect(() => {
    const retry = (): void => {
      if (!document.hidden) setAttempt((n) => n + 1)
    }
    document.addEventListener('visibilitychange', retry)
    return () => document.removeEventListener('visibilitychange', retry)
  }, [])

  const waiting = read === null
  useEffect(() => {
    if (!read) return
    const controller = new AbortController()
    void refresh(key, () => read(controller.signal), controller.signal)
    return () => controller.abort()
    // `read` ne dépend que de `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, stamp, attempt, waiting])

  /** Relit. Après un échec, l'attente s'affiche à nouveau. */
  const retry = useCallback(() => {
    if (peek(key).error !== undefined) {
      cache.delete(key)
      notify()
    }
    setAttempt((n) => n + 1)
  }, [key])
  return { ...value, retry }
}
