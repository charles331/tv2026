/** L'état de la page, hors de React pour que la connexion et les actions l'écrivent. */
import { useState, useSyncExternalStore } from 'react'
import type { PlayerStatus } from '@shared/types/player'
import type { MediaPayload, PhoneState, RefreshState, TvStatus } from '@shared/types/phoneApi'
import { api } from './api'
import type { PlayRequest, VlcSheetData } from './launch'
import { titleKey } from './format'
import {
  activeScreens,
  browserStorage,
  readTarget,
  targetAfterTvOnline,
  type Screen,
  type Target
} from './target'

const TOAST_MS = 2800
/** Tant que l'état n'a jamais été lu, on réessaie : d'abord vite, puis à ce rythme au plus. */
const RETRY_FIRST_MS = 1000
const RETRY_MAX_MS = 15_000

export interface PendingLaunch {
  screen: Screen
  title: string
  /** Ce que l'écran lisait déjà : ce titre-là ne met pas fin à l'attente. */
  previous?: string | null
  /** `Date.now()` au-delà duquel on n'attend plus l'écran. */
  until: number
}

/** Un titre lancé ou vu sur un écran, avec le nom que cet écran affiche. */
export interface PlayedTitle {
  payload: MediaPayload
  title: string
  /** L'épisode suivant, s'il a été lancé d'ici : le PC ne le dit pas. */
  next?: PlayRequest
}

export type PowerAction = 'quit' | 'sleep' | 'shutdown'

export interface PhoneStoreState {
  connected: boolean
  /** La dernière réponse de `/api/state`, `player`, `tizen` et `refresh` suivant le direct. */
  server: PhoneState | null
  /** Pourquoi la lecture d'ouverture a échoué ; `null` dès que l'état est connu. */
  stateError: string | null
  tv: TvStatus | null
  player: PlayerStatus | null
  refresh: RefreshState | null
  /** Une demande de mise à jour est en route. */
  refreshSending: boolean
  /** L'ordre d'alimentation accepté par le PC ; `lost` : depuis, il ne répond plus. */
  power: { action: PowerAction; lost: boolean } | null
  /** Un ordre d'alimentation est en route. */
  powerSending: boolean
  target: Target
  sourceScope: string
  pending: PendingLaunch | null
  /**
   * Le dernier titre connu de chaque écran, gardé quand l'écran ne le dit plus :
   * il faut son identité pour poursuivre la lecture ailleurs.
   */
  lastPlayed: { samsung: PlayedTitle | null; pc: PlayedTitle | null }
  /**
   * Ce que montre la feuille `vlc`. Ici et non dans l'historique : l'adresse
   * contient un jeton, que le navigateur garderait.
   */
  vlc: VlcSheetData | null
  toast: string | null
}

export function initialState(): PhoneStoreState {
  return {
    connected: true,
    server: null,
    stateError: null,
    tv: null,
    player: null,
    refresh: null,
    refreshSending: false,
    power: null,
    powerSending: false,
    target: readTarget(browserStorage, Date.now()),
    sourceScope: 'master',
    pending: null,
    lastPlayed: { samsung: null, pc: null },
    vlc: null,
    toast: null
  }
}

let state = initialState()
const listeners = new Set<() => void>()
let toastTimer: ReturnType<typeof setTimeout> | undefined
let pendingTimer: ReturnType<typeof setTimeout> | undefined

export const phoneStore = {
  get: (): PhoneStoreState => state,
  /** `toast` s'efface seul après 2,8 s ; `pending` à son échéance. */
  set(patch: Partial<PhoneStoreState>): void {
    if ('toast' in patch) {
      clearTimeout(toastTimer)
      if (patch.toast) toastTimer = setTimeout(() => phoneStore.set({ toast: null }), TOAST_MS)
    }
    if ('pending' in patch) {
      clearTimeout(pendingTimer)
      if (patch.pending) {
        pendingTimer = setTimeout(
          () => phoneStore.set({ pending: null }),
          patch.pending.until - Date.now()
        )
      }
    }
    const keys = Object.keys(patch) as (keyof PhoneStoreState)[]
    if (keys.every((key) => Object.is(patch[key], state[key]))) return
    state = { ...state, ...patch }
    for (const listener of listeners) listener()
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
}

/** Le titre qu'un écran dit lire, ou `null` s'il ne lit pas ou ne le dit pas. */
export function playingTitle(screen: 'samsung' | 'pc'): string | null {
  if (!activeScreens(state).includes(screen)) return null
  return (screen === 'samsung' ? state.tv?.player.title : state.player?.title) || null
}

/** Retire « Lancement… » dès que l'écran visé lit le titre attendu. */
function settlePending(): void {
  const { pending } = state
  if (!pending || pending.screen === 'phone') return
  if (!activeScreens(state).includes(pending.screen)) return
  const title = playingTitle(pending.screen)
  if (!pending.previous || title === pending.title || title !== pending.previous) {
    phoneStore.set({ pending: null })
  }
}

export function rememberPlayed(screen: 'samsung' | 'pc', played: PlayedTitle): void {
  phoneStore.set({ lastPlayed: { ...state.lastPlayed, [screen]: played } })
}

/** Retient ce que la TV annonce : elle nomme son titre à chaque changement. */
function rememberTv({ player }: TvStatus): void {
  const { payload, title } = player
  if (!player.active || !payload) return
  const known = state.lastPlayed.samsung
  // Passée seule à l'épisode suivant, elle le nomme : la suite est celle d'après.
  const next = [known, known?.next].find((p) => p && sameTitle(p.payload, payload))?.next
  rememberPlayed('samsung', { payload, title, ...(next ? { next } : {}) })
}

/** Le même titre, dans la même source ; sans source, c'est la principale. */
function sameTitle(a: MediaPayload, b: MediaPayload): boolean {
  const master = state.server?.connections.find((c) => c.isMaster)?.id
  const key = (payload: MediaPayload): string =>
    payloadKey({ ...payload, sourceId: payload.sourceId ?? master })
  return key(a) === key(b)
}

/** Clé de ce qu'on lit : source et id, avec le genre. */
export const payloadKey = ({ type, id, sourceId }: MediaPayload): string =>
  titleKey({ kind: type, id, sourceId })

/**
 * Le PC ne nomme que le dernier titre lancé d'un téléphone. Passé seul à
 * l'épisode suivant, il garde l'ancien : on ne rattache donc pas ce titre au
 * nouveau nom.
 */
function rememberPc(payload: MediaPayload | null): void {
  const title = playingTitle('pc')
  if (!payload || !title) return
  const known = state.lastPlayed.pc
  if (known && payloadKey(known.payload) === payloadKey(payload)) return
  rememberPlayed('pc', { payload, title })
}

/** Compte les nouvelles du direct : une lecture partie avant ne les écrase pas. */
const liveCount = { player: 0, tv: 0, refresh: 0 }

/** `server` reste d'accord avec le champ que le direct vient de changer. */
function mirror(patch: Partial<PhoneState>): PhoneState | null {
  return state.server && { ...state.server, ...patch }
}

export function applyPlayer(player: PlayerStatus): void {
  liveCount.player++
  phoneStore.set({ player, server: mirror({ player }) })
  settlePending()
}

export function applyTv(tv: TvStatus): void {
  liveCount.tv++
  phoneStore.set({
    tv,
    server: mirror({ tizen: tv }),
    target: targetAfterTvOnline(state.target, Boolean(state.tv?.online), tv.online)
  })
  rememberTv(tv)
  settlePending()
}

/** La fin d'une mise à jour des catalogues suivie à l'écran est annoncée. */
export function applyRefresh(refresh: RefreshState): void {
  liveCount.refresh++
  const ended = Boolean(state.refresh?.running) && !refresh.running
  phoneStore.set({ refresh, server: mirror({ refresh }) })
  const message = refresh.summary || refresh.error
  if (ended && message) phoneStore.set({ toast: message })
}

/** Range une réponse de `/api/state`, sauf ce que le direct a changé depuis son départ. */
function applyState(snapshot: PhoneState, sentAt: typeof liveCount): void {
  const { connections, defaultSourceScope } = snapshot
  let sourceScope = state.sourceScope
  if (!state.server) {
    sourceScope = defaultSourceScope === 'mix' ? 'mix' : 'master'
  } else if (
    sourceScope !== 'master' &&
    sourceScope !== 'mix' &&
    !connections.some((c) => c.id === sourceScope)
  ) {
    sourceScope = 'master'
  }
  const newer = <T>(key: keyof typeof liveCount, live: T | null, read: T): T =>
    liveCount[key] === sentAt[key] ? read : (live ?? read)
  const player = newer('player', state.player, snapshot.player)
  const tv = newer('tv', state.tv, snapshot.tizen)
  const refresh = newer('refresh', state.refresh, snapshot.refresh)
  stopRetrying()
  phoneStore.set({
    connected: true,
    stateError: null,
    // Le dernier titre lancé sur le PC reste connu après son arrêt.
    server: {
      ...snapshot,
      player,
      tizen: tv,
      refresh,
      pcPayload: snapshot.pcPayload ?? state.server?.pcPayload ?? null
    },
    player,
    tv,
    refresh,
    target: targetAfterTvOnline(state.target, Boolean(state.tv?.online), tv.online),
    sourceScope
  })
  rememberTv(tv)
  rememberPc(snapshot.pcPayload)
  settlePending()
}

let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryDelay = RETRY_FIRST_MS

function stopRetrying(): void {
  clearTimeout(retryTimer)
  retryDelay = RETRY_FIRST_MS
}

/** Sans état, rien d'autre ne relancerait la lecture : le direct peut aller bien. */
function retryLater(): void {
  clearTimeout(retryTimer)
  retryTimer = setTimeout(() => void loadState(true), retryDelay)
  retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS)
}

async function readState(quiet: boolean): Promise<boolean> {
  const sentAt = { ...liveCount }
  let snapshot: PhoneState
  try {
    snapshot = await api.get<PhoneState>('/api/state')
  } catch (e) {
    const { message } = e as Error
    // Les reprises automatiques ne répètent pas le message ; un PC qu'on vient
    // d'éteindre n'a pas à en donner.
    if (!quiet && !state.power) phoneStore.set({ toast: message })
    if (!state.server) phoneStore.set({ stateError: message })
    return false
  }
  applyState(snapshot, sentAt)
  return true
}

let loading: Promise<boolean> | null = null
let stale = false
/** La lecture en cours n'a été demandée que par une reprise. */
let silent = false

/**
 * Relit `/api/state`. Demandé pendant une lecture, il en relance une ensuite :
 * la promesse rendue n'aboutit qu'après elle. Rend `false`, message affiché, si
 * le PC n'a pas répondu. Tant que l'état n'a jamais été lu, un échec en relance
 * une plus tard ; `quiet` : sans message.
 */
export function loadState(quiet = false): Promise<boolean> {
  if (loading) {
    stale = true
    silent &&= quiet
    return loading
  }
  silent = quiet
  // Une seule minuterie, et aucune pendant une lecture.
  clearTimeout(retryTimer)
  loading = (async () => {
    try {
      let read: boolean
      do {
        stale = false
        read = await readState(silent)
      } while (stale)
      if (!read && !state.server) retryLater()
      return read
    } finally {
      loading = null
    }
  })()
  return loading
}

/** Égalité de contenu des objets et tableaux simples ; `Object.is` pour le reste. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const proto = Object.getPrototypeOf(a)
  if (proto !== Object.getPrototypeOf(b)) return false
  if (proto !== Object.prototype && proto !== Array.prototype) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        key in b && same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    )
  )
}

/** Un sélecteur qui rend la valeur précédente tant que son contenu ne change pas. */
export function createSelection<S>(): <T>(state: S, selector: (state: S) => T) => T {
  let previous: { value: unknown } | null = null
  return <T>(current: S, selector: (state: S) => T): T => {
    const value = selector(current)
    if (previous && same(previous.value, value)) return previous.value as T
    previous = { value }
    return value
  }
}

/**
 * La valeur choisie dans l'état. Le sélecteur peut rendre un objet neuf
 * (tableaux et objets simples, pas de `Map` ni de `Set`).
 */
export function usePhone<T>(selector: (state: PhoneStoreState) => T): T {
  const [select] = useState(() => createSelection<PhoneStoreState>())
  const snapshot = (): T => select(state, selector)
  return useSyncExternalStore(phoneStore.subscribe, snapshot, snapshot)
}

/** Le message à afficher. Pour en montrer un : `phoneStore.set({ toast })`. */
export function useToast(): string | null {
  return usePhone((s) => s.toast)
}
