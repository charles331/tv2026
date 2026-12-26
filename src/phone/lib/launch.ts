/** Lancer un titre sur la TV, le PC ou le téléphone, et passer d'un écran à l'autre. */
import type { MediaLinkResponse, MediaPayload } from '@shared/types/phoneApi'
import type { PlayerStatus } from '@shared/types/player'
import { api, ApiError } from './api'
import { fmtTime } from './format'
import { nav } from './nav'
import { canPlayHls, createPhonePlayer } from './phonePlayer'
import {
  applyPlayer,
  loadState,
  payloadKey,
  phoneStore,
  playingTitle,
  rememberPlayed,
  type PendingLaunch,
  type PhoneStoreState
} from './store'
import { activeScreens, onScreen, type Screen } from './target'
import { currentDevice, isStandalone, pickVlcLink } from './vlc'

export interface PlayRequest {
  payload: MediaPayload
  title: string
  /** Pour le téléphone ; la TV et le PC relisent la position enregistrée. */
  startSecs?: number
  /** À imposer aussi à la TV ou au PC, qui ne la retrouveraient pas. */
  atSecs?: number
  fromStart?: boolean
  /** L'épisode suivant, et le sien, et ainsi de suite. */
  next?: PlayRequest
  /** Un fichier sans fiche : si la TV est éteinte, la feuille des écrans le garde. */
  reask?: boolean
}

/** Ce que montre la feuille `vlc`. */
export interface VlcSheetData {
  title: string
  /** Le lien à ouvrir, et l'adresse à copier. */
  url: string
  streamUrl: string
  local: boolean
  next?: PlayRequest
}

const LAUNCH_WAIT_MS = 12_000
const STOP_WAIT_MS = 5_000
/** Deux appuis aussi proches sont le même. */
const DOUBLE_TAP_MS = 1_000

const TV_OFFLINE = 'La TV est hors ligne. Ouvre Zapp sur la TV, puis réessaie.'
const INTERRUPTED = 'Lecture arrêtée : un autre écran utilise la connexion IPTV.'
const NO_VIDEO_HERE =
  'La vidéo ne peut pas être lue dans ce navigateur. Choisis « Ouvrir dans VLC ».'
const UNKNOWN_TITLE = 'Zapp ne sait pas quel titre reprendre ici. Lance-le depuis sa fiche.'

/** La lecture dans la page. L'écran `PhonePlayer` lui apporte la vidéo. */
export const phonePlayer = createPhonePlayer({
  post: (...args) => api.post(...args),
  now: () => Date.now()
})

/** « Regarder sur la TV », « Reprendre à 38:05 sur le PC ». */
export function playLabel(screen: Screen, resumeSecs: number): string {
  const verb = resumeSecs > 0 ? `Reprendre à ${fmtTime(resumeSecs)}` : 'Regarder'
  return `${verb} ${onScreen(screen)}`
}

/** Le lecteur de la page peut servir ; sinon, le téléphone passe par VLC. */
export function canPlayHere(state: Pick<PhoneStoreState, 'server'>): boolean {
  return state.server?.hlsAvailable !== false && canPlayHls()
}

/** Avance à chaque lancement : le dernier choisi l'emporte. */
let turn = 0
let recent: { key: string; at: number; running: boolean; done: Promise<void> } | null = null

const say = (toast: string): void => phoneStore.set({ toast })

/**
 * Lance un titre, sur l'écran choisi par défaut. Les échecs se disent dans la page.
 * `atSecs` : position exacte sur la TV ou le PC, pour y poursuivre une lecture.
 */
export function launch(
  req: PlayRequest,
  screen: Screen = phoneStore.get().target.screen,
  atSecs?: number
): Promise<void> {
  const { type, id, seriesId, sourceId } = req.payload
  const key = JSON.stringify([screen, type, id, seriesId, sourceId, req.fromStart === true])
  if (recent?.key === key && (recent.running || Date.now() - recent.at < DOUBLE_TAP_MS)) {
    return recent.done
  }
  const mine = { key, at: Date.now(), running: true, done: Promise.resolve() }
  recent = mine
  const run = screen === 'phone' ? launchHere(req) : launchOn(screen, req, atSecs)
  mine.done = run.then((ok) => {
    mine.running = false
    // Un échec se retente aussitôt.
    if (!ok && recent === mine) recent = null
  })
  return mine.done
}

/** La TV enchaîne seule : elle reçoit l'épisode suivant. Le PC le trouve lui-même. */
function playBody(
  req: PlayRequest,
  screen: 'samsung' | 'pc',
  atSecs: number | undefined = req.atSecs
): object {
  const { next } = req
  return {
    ...req.payload,
    target: screen,
    ...(req.fromStart ? { fromStart: true } : {}),
    ...(atSecs === undefined ? {} : { startSecs: atSecs }),
    ...(screen === 'samsung' && next
      ? {
          nextEp: {
            payload: next.payload,
            title: next.title,
            ...(next.startSecs ? { startSecs: Math.floor(next.startSecs) } : {})
          }
        }
      : {})
  }
}

async function launchOn(
  screen: 'samsung' | 'pc',
  req: PlayRequest,
  atSecs?: number
): Promise<boolean> {
  const mine = ++turn
  const pending: PendingLaunch = {
    screen,
    title: req.title,
    previous: playingTitle(screen),
    until: Date.now() + LAUNCH_WAIT_MS
  }
  phoneStore.set({ pending })
  try {
    // La position d'abord, que l'écran va relire ; puis la connexion, qu'il va prendre.
    await phonePlayer.halt()
    if (mine !== turn) {
      if (phoneStore.get().pending === pending) phoneStore.set({ pending: null })
      return true
    }
    const reply = await api.post<{ title?: string | null }>(
      '/api/play',
      playBody(req, screen, atSecs)
    )
    const title = reply.title || req.title
    rememberPlayed(screen, {
      payload: req.payload,
      title,
      ...(req.next ? { next: req.next } : {})
    })
    // L'écran a pu aller plus vite que la réponse.
    if (phoneStore.get().pending === pending) {
      phoneStore.set({ pending: { ...pending, title, until: Date.now() + LAUNCH_WAIT_MS } })
    }
    if (mine !== turn) return true
    say(`Lancement ${onScreen(screen)} : ${title}`)
    if (phonePlayer.get()) {
      await phonePlayer.stop()
      if (nav.current().route.page === 'player') nav.back()
    }
    return true
  } catch (e) {
    if (phoneStore.get().pending === pending) phoneStore.set({ pending: null })
    say((e as Error).message)
    const offline = screen === 'samsung' && e instanceof ApiError && e.status === 409
    if (offline && mine === turn) {
      nav.openSheet('target', ...(req.reask ? [{ play: req }] : []))
    }
    return false
  }
}

async function launchHere(req: PlayRequest): Promise<boolean> {
  if (!canPlayHere(phoneStore.get())) return openVlc(req)
  turn++
  if (nav.current().route.page !== 'player') nav.push({ page: 'player' })
  await phonePlayer.start(req)
  return true
}

async function openVlc(req: PlayRequest): Promise<boolean> {
  const mine = ++turn
  try {
    await phonePlayer.halt()
    const link = await api.post<MediaLinkResponse>('/api/media-link', {
      ...req.payload,
      standalone: isStandalone()
    })
    if (mine !== turn) return true
    const device = currentDevice()
    const url = pickVlcLink(link, device)
    if (!url) throw new Error('Lien de lecture invalide.')
    void phonePlayer.halt('La vidéo est ouverte dans VLC.')
    const data: VlcSheetData = {
      title: link.title || req.title,
      url,
      streamUrl: link.streamUrl,
      local: link.local,
      ...(req.next ? { next: req.next } : {})
    }
    phoneStore.set({ vlc: data })
    nav.openSheet('vlc')
    // La feuille reste derrière, pour réessayer ou copier l'adresse.
    if (device !== 'other') location.href = url
    return true
  } catch (e) {
    say((e as Error).message)
    return false
  }
}

/** « Ouvrir dans VLC », quel que soit l'écran choisi. */
export async function openInVlc(req: PlayRequest): Promise<void> {
  await openVlc(req)
}

let moving = false
/** Un seul passage d'écran à la fois ; `run` peut rendre une suite qui ne bloque plus le suivant. */
async function move(run: () => Promise<void | (() => Promise<void>)>): Promise<void> {
  if (moving) return
  moving = true
  let then: void | (() => Promise<void>)
  try {
    then = await run()
  } finally {
    moving = false
  }
  await then?.()
}

/** Envoie à la TV la lecture du téléphone, au même endroit. */
export function continueOnTv(): Promise<void> {
  return move(async () => {
    const before = phonePlayer.get()
    if (!before || !(await loadState())) return
    if (!phoneStore.get().tv?.online) return say(TV_OFFLINE)
    const here = phonePlayer.get()
    // Fermée ou remplacée pendant la lecture de l'état.
    if (here?.request !== before.request) return
    const { payload, next } = here.request
    // Finie ici, la vidéo reprend du début plutôt que sur sa dernière image.
    const ended = here.phase === 'ended' && !here.live
    await launch(
      { payload, title: here.title, next, fromStart: ended },
      'samsung',
      ended || here.live ? undefined : here.positionSecs
    )
  })
}

/**
 * Le titre qu'un écran lit, pour le poursuivre ici ; `null` si rien ne permet
 * de le savoir. Un écran passé à un autre titre sans dire lequel n'en a pas.
 */
export function continuePayload(
  state: Pick<PhoneStoreState, 'tv' | 'player' | 'lastPlayed'>,
  screen: 'samsung' | 'pc'
): MediaPayload | null {
  if (!activeScreens(state).includes(screen)) return null
  if (screen === 'samsung' && state.tv?.player.payload) return state.tv.player.payload
  const last = state.lastPlayed[screen]
  const title = (screen === 'samsung' ? state.tv : state)?.player?.title
  return last && (!title || title === last.title) ? last.payload : null
}

function whenStopped(screen: 'samsung' | 'pc'): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer)
      unsubscribe()
      resolve()
    }
    const check = (): void => {
      if (!activeScreens(phoneStore.get()).includes(screen)) finish()
    }
    const timer = setTimeout(finish, STOP_WAIT_MS)
    const unsubscribe = phoneStore.subscribe(check)
    check()
  })
}

/** Poursuit ici ce que lit un écran ; par défaut, celui qui lit, la TV d'abord. */
export function continueOnPhone(
  screen: 'samsung' | 'pc' | undefined = activeScreens(phoneStore.get())[0]
): Promise<void> {
  return move(async () => {
    const state = phoneStore.get()
    if (!screen || !activeScreens(state).includes(screen)) return
    // Avant d'arrêter l'écran, qui sinon perdrait sa lecture pour rien.
    if (!canPlayHere(state)) return say(NO_VIDEO_HERE)
    const payload = continuePayload(state, screen)
    if (!payload) return say(UNKNOWN_TITLE)

    const player = (screen === 'samsung' ? state.tv! : state).player!
    const positionSecs = Math.floor(player.positionSecs)
    const durationSecs = player.durationSecs || null
    const title = player.title || 'Lecture en cours'
    const last = state.lastPlayed[screen]
    const next = last && payloadKey(last.payload) === payloadKey(payload) ? last.next : undefined
    const mine = ++turn
    const pending: PendingLaunch = {
      screen: 'phone',
      title,
      until: Date.now() + LAUNCH_WAIT_MS
    }
    const settle = (): void => {
      if (phoneStore.get().pending === pending) phoneStore.set({ pending: null })
    }
    phoneStore.set({ pending })
    try {
      const reply = await api.post<{ player?: PlayerStatus }>('/api/player', {
        action: 'stop',
        target: screen
      })
      if (reply.player) applyPlayer(reply.player)
    } catch (e) {
      // 409 : l'écran vient de s'éteindre, la connexion est libre.
      if (!(e instanceof ApiError && e.status === 409)) {
        settle()
        return say((e as Error).message)
      }
    }
    await whenStopped(screen)
    settle()
    if (mine !== turn) return
    if (nav.current().route.page !== 'player') nav.push({ page: 'player' })
    return () =>
      phonePlayer.start(
        { payload, title, startSecs: positionSecs, next },
        { screen, positionSecs, durationSecs }
      )
  })
}

/** Rien n'est parti ici : rend la lecture à l'écran d'où elle vient, au même endroit. */
export async function resumeOnOrigin(): Promise<void> {
  const here = phonePlayer.get()
  if (!here?.origin) return
  const { screen, positionSecs } = here.origin
  const { payload, title, next } = here.request
  await launch({ payload, title, next }, screen, here.live ? undefined : positionSecs)
}

/** Une source sert autant d'écrans qu'elle a de connexions, une seule le plus souvent. */
function sharesConnection(state: PhoneStoreState, other: MediaPayload | null | undefined): boolean {
  // Source inconnue : comme avant, on suppose la même.
  if (!other) return true
  const connections = state.server?.connections ?? []
  const master = connections.find((c) => c.isMaster)?.id
  const here = phonePlayer.get()?.request.payload.sourceId ?? master
  const capacity = connections.find((c) => c.id === here)?.maxConnections ?? 1
  return here === (other.sourceId ?? master) && capacity <= 1
}

const STREAMING: PlayerStatus['state'][] = ['loading', 'reconnecting', 'playing']
const pcStreams = ({ player }: PhoneStoreState): boolean =>
  player?.source === 'stream' && STREAMING.includes(player.state)
/** La TV lit par la connexion dont la lecture d'ici a besoin. */
const tvTakes = (state: PhoneStoreState): boolean =>
  Boolean(state.tv?.online && state.tv.player.active && !state.tv.player.local) &&
  sharesConnection(state, continuePayload(state, 'samsung'))

/** Le PC a déjà coupé la vidéo d'ici, ou va le faire : le dire plutôt qu'une panne. */
let seen = phoneStore.get()
phoneStore.subscribe(() => {
  const before = seen
  const state = phoneStore.get()
  seen = state
  const here = phonePlayer.get()
  if (!here || here.local || here.phase === 'stopped') return
  // Le PC ne dit jamais la sienne.
  const pc = pcStreams(state) && !pcStreams(before)
  const tv = tvTakes(state) && !tvTakes(before)
  if (pc || tv) void phonePlayer.halt(INTERRUPTED)
})

/** Quitter la page du lecteur, par n'importe quel retour, arrête la lecture. */
let page = nav.current().route.page
nav.subscribe(() => {
  const before = page
  page = nav.current().route.page
  if (before !== 'player' || page === 'player') return
  recent = null
  void phonePlayer.stop()
})
