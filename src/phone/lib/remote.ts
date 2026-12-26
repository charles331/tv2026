/** La télécommande : écran piloté, commandes proposées, répétition du pavé. */
import { useSyncExternalStore } from 'react'
import type { PlayerStatus } from '@shared/types/player'
import type { TvPlayerState } from '@shared/types/phoneApi'
import type { RemoteNavAction } from '@shared/types/remoteServer'
import { api } from './api'
import { nav } from './nav'
import { applyPlayer, phoneStore, usePhone, type PhoneStoreState } from './store'
import { activeScreens, remoteScreen } from './target'

export type NavAction = RemoteNavAction
export type RemoteScreen = 'samsung' | 'pc'

// --- Répétition du pavé ---

const REPEAT_DELAY_MS = 360
const REPEAT_EVERY_MS = 130
/** Appuis gardés pendant qu'une demande est en route. */
const QUEUE_MAX = 3
/** Au-delà, un appui en attente ne part plus : un OK tardif validerait autre chose. */
const QUEUE_STALE_MS = 1500
const REPEATED: ReadonlySet<NavAction> = new Set(['up', 'down', 'left', 'right'])

export interface Repeat {
  /** Envoie l'action, puis répète une flèche tant qu'elle est tenue. */
  down(action: NavAction): void
  up(): void
  /** `up()`, et oublie les appuis en attente : la page ou l'écran a changé. */
  cancel(): void
}

/**
 * Une seule demande en route : une répétition qui arrive entre-temps est perdue,
 * un appui attend son tour. `send` qui échoue arrête tout.
 */
export function createRepeat<Timer>({
  send,
  setTimer,
  clearTimer
}: {
  send: (action: NavAction) => unknown
  setTimer: (run: () => void, ms: number) => Timer
  clearTimer: (timer: Timer) => void
}): Repeat {
  let timer: { id: Timer } | null = null
  let busy = false
  let queue: { action: NavAction; at: number }[] = []

  const up = (): void => {
    if (timer) clearTimer(timer.id)
    timer = null
  }
  const cancel = (): void => {
    up()
    queue = []
  }
  const run = (action: NavAction): void => {
    const sent = send(action)
    if (!(sent instanceof Promise)) return
    busy = true
    sent.then(
      () => {
        busy = false
        queue = queue.filter((tap) => Date.now() - tap.at <= QUEUE_STALE_MS)
        const next = queue.shift()
        if (next) run(next.action)
      },
      () => {
        busy = false
        cancel()
      }
    )
  }
  const wait = (action: NavAction, ms: number): void => {
    timer = {
      id: setTimer(() => {
        wait(action, REPEAT_EVERY_MS)
        if (!busy) run(action)
      }, ms)
    }
  }

  return {
    down(action) {
      up()
      // La première répétition est armée avant l'envoi, qui peut tout annuler.
      if (REPEATED.has(action)) wait(action, REPEAT_DELAY_MS)
      if (!busy) run(action)
      else if (queue.length < QUEUE_MAX) queue.push({ action, at: Date.now() })
    },
    up,
    cancel
  }
}

/** Les envois d'un curseur : un à la fois, et seule la dernière valeur en attente part. */
export function createLatest<T>(send: (value: T) => Promise<unknown>): (value: T) => void {
  let busy = false
  let waiting: { value: T } | null = null
  const run = (value: T): void => {
    busy = true
    const next = (): void => {
      busy = false
      const after = waiting
      waiting = null
      if (after) run(after.value)
    }
    send(value).then(next, next)
  }
  return (value) => {
    if (busy) waiting = { value }
    else run(value)
  }
}

// --- Commandes proposées ---

/** Ce qu'on sait de la lecture d'un écran. La TV seule dit `live`. */
export interface Playback {
  state: string
  live?: boolean
  durationSecs: number | null
}

export type RemoteAction =
  | 'seekBar'
  | 'toggle'
  /** Sauts en arrière et en avant. */
  | 'skip'
  /** Chaîne précédente et suivante, à la place des sauts. */
  | 'zap'
  | 'stop'
  | 'audio'
  | 'subtitle'
  | 'resync'
  | 'liveSync'
  /** Titre précédent et suivant. */
  | 'episode'
  | 'fullscreen'
  | 'volume'

/** Le PC ne dit pas qu'il est en direct : c'est une lecture sans durée. */
export function playbackKind(screen: RemoteScreen, player: Playback): 'vod' | 'live' | 'unknown' {
  if (screen === 'samsung') return player.live ? 'live' : 'vod'
  if (player.durationSecs) return 'vod'
  return player.state === 'loading' ? 'unknown' : 'live'
}

/** `player` : `null` quand l'écran ne lit rien. */
export function remoteActions(screen: RemoteScreen, player: Playback | null): RemoteAction[] {
  const actions: RemoteAction[] = screen === 'pc' ? ['volume'] : []
  if (!player) return actions
  actions.push('toggle', 'stop', 'audio', 'subtitle')
  const kind = playbackKind(screen, player)
  if (kind === 'vod' && player.durationSecs) actions.push('seekBar')
  if (screen === 'samsung') {
    actions.push('skip', 'resync')
    if (kind === 'live') actions.push('liveSync')
  } else {
    actions.push('fullscreen')
    if (kind === 'vod') actions.push('skip', 'episode')
    if (kind === 'live') actions.push('zap')
  }
  return actions
}

/** En direct (TV seulement), les sauts sont égaux : on revient ou on rattrape. */
export function skipSteps(player: Playback): [number, number] {
  return player.live ? [-30, 30] : [-10, 30]
}

// --- Position demandée ---

const HELD_MS = 8000
/** Écart, en secondes, sous lequel l'écran est considéré arrivé. */
const NEAR_SECS = 3

/**
 * Faut-il encore montrer la position demandée `hold.to`, et non `position`,
 * celle que l'écran annonce ? Oui tant qu'il est ailleurs, pendant 8 s au plus.
 */
export function stillHeld(
  hold: { to: number; at: number },
  position: number,
  now: number
): boolean {
  const elapsed = now - hold.at
  if (elapsed >= HELD_MS) return false
  const behind = position < hold.to - NEAR_SECS
  return behind || position > hold.to + elapsed / 1000 + NEAR_SECS
}

// --- Écran piloté ---

/** Choisi sur la télécommande ; gardé d'une ouverture à l'autre. */
let pilot: RemoteScreen | null = null
/** Celui qu'une commande vient de viser : il ne change plus sous le doigt. */
let held: RemoteScreen | null = null
const listeners = new Set<() => void>()

function setScreens(nextChoice: RemoteScreen | null, nextHeld: RemoteScreen | null): void {
  if (nextChoice === pilot && nextHeld === held) return
  pilot = nextChoice
  held = nextHeld
  listeners.forEach((listener) => listener())
}

/** Le choix de l'utilisateur, qui lâche aussi l'écran tenu. */
export function choosePilot(screen: RemoteScreen | null): void {
  setScreens(screen, null)
}

/** Une commande part vers `screen` : il reste montré tant qu'on reste sur la télécommande. */
export function holdScreen(screen: RemoteScreen): void {
  setScreens(pilot, screen)
}

/** L'écran tenu, sinon le choix fait ici, sinon celui qui lit, sinon celui où l'on lance. */
export function drivenScreen(state: PhoneStoreState, chosen = held ?? pilot): RemoteScreen {
  if (chosen) return chosen
  const active = activeScreens(state)
  return active.length === 1 ? active[0]! : remoteScreen(state)
}

/** Ce que lit `screen`, ou rien. */
export function playingOnScreen(
  state: PhoneStoreState,
  screen: RemoteScreen
): TvPlayerState | PlayerStatus | null {
  if (!activeScreens(state).includes(screen)) return null
  return screen === 'samsung' ? state.tv!.player : state.player!
}

const stopped = (screen: RemoteScreen, before: PhoneStoreState, after: PhoneStoreState): boolean =>
  activeScreens(before).includes(screen) && !activeScreens(after).includes(screen)

/**
 * Ce que devient le choix quand l'état change : il suit un écran choisi dans la
 * feuille ouverte depuis la télécommande, tombe quand un écran de lecture est
 * choisi ailleurs, quand le sien cesse de lire, et quand le sien ne lit rien
 * alors que l'autre s'y met.
 */
export function nextPilot(
  chosen: RemoteScreen | null,
  before: PhoneStoreState,
  after: PhoneStoreState,
  onRemote: boolean
): RemoteScreen | null {
  const { target } = after
  if (target !== before.target && target.explicit) {
    return onRemote && target.screen !== 'phone' ? target.screen : null
  }
  if (!chosen || stopped(chosen, before, after)) return null
  const other = chosen === 'pc' ? 'samsung' : 'pc'
  const overtaken =
    !activeScreens(after).includes(chosen) &&
    !activeScreens(before).includes(other) &&
    activeScreens(after).includes(other)
  return overtaken ? null : chosen
}

let seen = phoneStore.get()
phoneStore.subscribe(() => {
  const before = seen
  seen = phoneStore.get()
  const chose = seen.target !== before.target && seen.target.explicit
  setScreens(
    nextPilot(pilot, before, seen, nav.current().route.page === 'remote'),
    held && !chose && !stopped(held, before, seen) ? held : null
  )
})
nav.subscribe(() => {
  if (nav.current().route.page !== 'remote') setScreens(pilot, null)
})

function subscribePilot(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const shownChoice = (): RemoteScreen | null => held ?? pilot

/** L'écran que la télécommande affiche, et donc celui qui reçoit ses commandes. */
export function useDrivenScreen(): RemoteScreen {
  const chosen = useSyncExternalStore(subscribePilot, shownChoice, shownChoice)
  return usePhone((state) => drivenScreen(state, chosen))
}

// --- Envois ---

/** Court : un ordre du pavé arrivé tard ne vaut plus rien. */
const NAV_TIMEOUT_MS = 4000

/** Une TV hors ligne ou un PC muet n'obéira pas : les boutons se désactivent. */
export function reachable(state: PhoneStoreState, screen: RemoteScreen): boolean {
  return state.connected && (screen === 'pc' || state.tv?.online === true)
}

const say = (error: unknown): void => phoneStore.set({ toast: (error as Error).message })

/** Commande la lecture. Rend `false`, message affiché, si elle est refusée. */
export function sendPlayer(screen: RemoteScreen, action: string, value?: number): Promise<boolean> {
  holdScreen(screen)
  return postPlayer(screen, action, value)
}

/**
 * Les envois du curseur de volume. L'écran est tenu au geste : une valeur partie
 * après son tour ne ramène pas au PC quand on est passé à la TV.
 */
export function createVolume(): (value: number) => void {
  const send = createLatest((value: number) => postPlayer('pc', 'volume', value))
  return (value) => {
    holdScreen('pc')
    send(value)
  }
}

async function postPlayer(screen: RemoteScreen, action: string, value?: number): Promise<boolean> {
  try {
    const { player } = await api.post<{ player?: PlayerStatus }>('/api/player', {
      action,
      target: screen,
      ...(value === undefined ? {} : { value })
    })
    // La TV répond avant d'avoir obéi : son nouvel état arrive par le direct.
    if (player) applyPlayer(player)
    return true
  } catch (e) {
    say(e)
    return false
  }
}

/** Une touche du pavé. Rejette après le message, pour arrêter la répétition. */
export async function sendNav(screen: RemoteScreen, action: NavAction): Promise<void> {
  holdScreen(screen)
  navigator.vibrate?.(12)
  try {
    await api.post('/api/nav', { action, target: screen }, { timeoutMs: NAV_TIMEOUT_MS })
  } catch (e) {
    say(e)
    throw e
  }
}
