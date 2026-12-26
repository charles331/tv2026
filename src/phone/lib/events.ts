/**
 * Le direct du PC (`/events`). Un téléphone rangé coupe le flux sans le dire :
 * on le remplace au réveil, ou après un long silence (le PC envoie des `ping`).
 */
import type { PlayerStatus } from '@shared/types/player'
import type { RefreshState, TvStatus } from '@shared/types/phoneApi'
import { applyPlayer, applyRefresh, applyTv, phoneStore } from './store'

const OPEN = 1
const CLOSED = 2
const CHECK_MS = 10_000
const SILENCE_MS = 40_000
const WAKE_SILENCE_MS = 25_000
/** `visibilitychange`, `pageshow` et `online` arrivent souvent ensemble. */
const FRESH_MS = 1_000

/** Ce qu'on utilise d'un `EventSource`. */
export interface EventSourceLike {
  readonly readyState: number
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void
  close(): void
}

export interface EventsDeps {
  createSource(url: string): EventSourceLike
  now(): number
  /**
   * Appelé après chaque remplacement du flux, pour relire l'état. `quiet` : la page
   * réessaie seule, et le bandeau dit déjà que le PC ne répond pas.
   */
  onReconnect(quiet: boolean): void
  /** Une page cachée ne se reconnecte pas. */
  isHidden?(): boolean
}

/** Refait le flux tout de suite, à la demande (« Réessayer »). */
export let reconnectNow: () => void = () => {}

export function startEvents({ createSource, now, onReconnect, isHidden }: EventsDeps): {
  stop(): void
  wake(): void
} {
  let source: EventSourceLike
  let createdAt = 0
  let lastActivity = 0
  let stopped = false

  const connect = (): void => {
    const next = createSource('/events')
    source = next
    createdAt = now()
    lastActivity = createdAt

    const listen = <T>(type: string, apply?: (data: T) => void): void => {
      next.addEventListener(type, (event) => {
        if (source !== next) return
        lastActivity = now()
        phoneStore.set({ connected: true })
        if (!apply) return
        let data: T
        try {
          data = JSON.parse(event.data) as T
        } catch {
          return
        }
        apply(data)
      })
    }
    listen('open')
    listen('ping')
    listen<PlayerStatus>('player', applyPlayer)
    listen<TvStatus>('tizen', applyTv)
    listen<RefreshState>('refresh', applyRefresh)
    next.addEventListener('error', () => {
      if (source === next) phoneStore.set({ connected: false })
    })
  }

  const reconnect = (quiet: boolean): void => {
    source.close()
    connect()
    onReconnect(quiet)
  }

  connect()
  reconnectNow = () => {
    if (!stopped) reconnect(false)
  }
  const timer = setInterval(() => {
    if (isHidden?.()) return
    if (source.readyState === CLOSED || now() - lastActivity > SILENCE_MS) reconnect(true)
  }, CHECK_MS)

  return {
    stop(): void {
      stopped = true
      clearInterval(timer)
      source.close()
    },
    wake(): void {
      if (stopped || isHidden?.()) return
      if (source.readyState !== CLOSED && now() - createdAt < FRESH_MS) return
      if (source.readyState !== OPEN || now() - lastActivity > WAKE_SILENCE_MS) reconnect(true)
    }
  }
}
