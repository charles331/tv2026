/** L'écran de lecture choisi, et celui que pilote la télécommande. */
import type { PlayerStatus } from '@shared/types/player'
import type { TvStatus } from '@shared/types/phoneApi'

/** `samsung` est la valeur du protocole pour « la TV ». */
export type Screen = 'samsung' | 'pc' | 'phone'

export interface Target {
  screen: Screen
  /** Choisi il y a moins de 4 h : la TV qui s'allume ne le remplace pas. */
  explicit: boolean
}

export type ReadStorage = Pick<Storage, 'getItem'>
export type WriteStorage = Pick<Storage, 'setItem'>

const KEY = 'tv2026_target'
const KEY_TS = 'tv2026_target_ts'
const TTL_MS = 4 * 60 * 60 * 1000

const LABELS = { samsung: 'TV', pc: 'PC', phone: 'Téléphone' } as const
const PLACES = { samsung: 'sur la TV', pc: 'sur le PC', phone: 'sur ce téléphone' } as const

export function screenLabel(screen: Screen): (typeof LABELS)[Screen] {
  return LABELS[screen]
}

export function onScreen(screen: Screen): (typeof PLACES)[Screen] {
  return PLACES[screen]
}

/**
 * `localStorage`, lu à chaque appel : quand il est bloqué, son simple accès
 * jette, et `readTarget` / `writeTarget` l'absorbent.
 */
export const browserStorage: ReadStorage & WriteStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value)
}

export function readTarget(storage: ReadStorage, now: number): Target {
  try {
    const saved = storage.getItem(KEY)
    if (saved !== 'samsung' && saved !== 'pc' && saved !== 'phone') {
      return { screen: 'pc', explicit: false }
    }
    const at = Number(storage.getItem(KEY_TS) || '0')
    return { screen: saved, explicit: at > 0 && now - at < TTL_MS }
  } catch {
    return { screen: 'pc', explicit: false }
  }
}

export function writeTarget(storage: WriteStorage, screen: Screen, now: number): void {
  try {
    storage.setItem(KEY, screen)
    storage.setItem(KEY_TS, String(now))
  } catch {
    // Stockage bloqué : le choix vaut pour cette page.
  }
}

export function targetAfterTvOnline(
  current: Target,
  wasOnline: boolean,
  isOnline: boolean
): Target {
  if (current.explicit || wasOnline || !isOnline) return current
  return { screen: 'samsung', explicit: false }
}

const PC_ACTIVE: PlayerStatus['state'][] = ['loading', 'reconnecting', 'playing', 'paused']

/** Les écrans qui lisent en ce moment, la TV d'abord. */
export function activeScreens(state: {
  tv: TvStatus | null
  player: PlayerStatus | null
}): ('samsung' | 'pc')[] {
  const screens: ('samsung' | 'pc')[] = []
  if (state.tv?.online && state.tv.player.active) screens.push('samsung')
  if (state.player && PC_ACTIVE.includes(state.player.state)) screens.push('pc')
  return screens
}

/** L'écran que la télécommande pilote, tant qu'on n'en change pas sur place. */
export function remoteScreen(state: { target: Target; tv: TvStatus | null }): 'samsung' | 'pc' {
  const { screen } = state.target
  if (screen === 'samsung' || (screen === 'phone' && state.tv?.online)) return 'samsung'
  return 'pc'
}
