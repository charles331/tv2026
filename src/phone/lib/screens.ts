/** Ce que fait chaque écran, dit à l'utilisateur, et le choix de l'un d'eux. */
import type { PlayerStatus } from '@shared/types/player'
import { fmtTime } from './format'
import { phoneStore, type PhoneStoreState } from './store'
import { activeScreens, browserStorage, onScreen, writeTarget, type Screen } from './target'

export interface NowPlaying {
  screen: 'samsung' | 'pc'
  title: string
  /** « En lecture sur la TV » */
  label: string
  playing: boolean
  /** Le temps écoulé ; `null` en direct ou sans durée. */
  elapsed: string | null
}

type Screens = Pick<PhoneStoreState, 'connected' | 'server' | 'tv' | 'player'>

const ACTIVITY: Partial<Record<PlayerStatus['state'], string>> = {
  loading: 'Chargement',
  reconnecting: 'Reconnexion',
  paused: 'En pause'
}

export function playingOn(screen: 'samsung' | 'pc', { tv, player }: Screens): NowPlaying {
  const shown = screen === 'samsung' ? tv?.player : player
  const { state, title } = shown ?? {}
  const live = screen === 'samsung' && tv?.player.live
  return {
    screen,
    title: title || 'Lecture en cours',
    label: `${(state && ACTIVITY[state]) ?? 'En lecture'} ${onScreen(screen)}`,
    playing: state === 'playing',
    elapsed: shown?.durationSecs && !live ? fmtTime(shown.positionSecs) : null
  }
}

/** La lecture à montrer en bas de la page : la TV d'abord, sinon le PC. */
export function nowPlaying(state: Screens): NowPlaying | null {
  const [screen] = activeScreens(state)
  return screen ? playingOn(screen, state) : null
}

/** L'état d'un écran, dans la feuille de choix. */
export function screenStatus(screen: Screen, state: Screens): string {
  const { connected, server, tv, player } = state
  if (screen === 'phone') {
    return server?.hlsAvailable === false ? 'Dans VLC' : 'Dans Zapp ou dans VLC'
  }
  const active = activeScreens(state).includes(screen) ? playingOn(screen, state) : null
  const verb = active?.playing ? 'lit ' : 'en pause : '
  if (screen === 'samsung') {
    if (!connected) return 'État inconnu'
    if (!tv) return 'Vérification…'
    if (!tv.online) return 'Hors ligne. Ouvre Zapp sur la TV.'
    return active ? `Allumée, ${verb}${active.title}` : 'Allumée'
  }
  if (!connected) return 'Injoignable'
  if (!player) return 'Vérification…'
  if (!active) return 'Prêt'
  const activity = ACTIVITY[player.state]
  return activity ? `${activity} : ${active.title}` : `Lit ${active.title}`
}

export function chooseScreen(screen: Screen): void {
  writeTarget(browserStorage, screen, Date.now())
  phoneStore.set({ target: { screen, explicit: true } })
}
