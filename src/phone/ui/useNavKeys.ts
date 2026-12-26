/** Les touches de navigation : appui tenu, clavier et lecteur d'écran. */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useNav } from '../lib/nav'
import {
  createRepeat,
  drivenScreen,
  sendNav,
  type NavAction,
  type RemoteScreen,
  type Repeat
} from '../lib/remote'
import { phoneStore } from '../lib/store'

/** Le clic d'un appui suit le lâcher de près. */
const CLICK_WAIT_MS = 350

export interface NavKeys {
  /** Un envoi, sans répétition. */
  press(action: NavAction): void
  /** Les gestes d'un bouton du pavé. */
  bind(action: NavAction): {
    onPointerDown: (e: PointerEvent) => void
    onPointerUp: (e: PointerEvent) => void
    onPointerCancel: (e: PointerEvent) => void
    onLostPointerCapture: (e: PointerEvent) => void
    onClick: () => void
    onKeyDown: (e: KeyboardEvent) => void
  }
}

/**
 * `screen` : l'écran affiché. La répétition cesse quand il change, quand il
 * n'est plus joignable, sous une feuille, page cachée ou quittée.
 */
export function useNavKeys(screen: RemoteScreen, enabled: boolean): NavKeys {
  /** L'écran affiché au moment de l'appui : rien ne part vers un autre. */
  const [aimed] = useState<{ screen: RemoteScreen }>(() => ({ screen }))
  const [repeat] = useState((): Repeat =>
    createRepeat<number>({
      send: (action): Promise<void> | void => {
        if (drivenScreen(phoneStore.get()) !== aimed.screen) return repeat.cancel()
        return sendNav(aimed.screen, action)
      },
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (timer) => window.clearTimeout(timer)
    })
  )
  const finger = useRef<number | null>(null)
  /** Le clic qui suit un appui du doigt ne doit rien renvoyer. */
  const touched = useRef(false)
  const forget = useRef<number | undefined>(undefined)
  const { sheet } = useNav()
  const covered = sheet !== null

  useEffect(() => repeat.cancel, [repeat, screen, enabled, covered])
  useEffect(() => {
    const stop = (): void => repeat.cancel()
    document.addEventListener('visibilitychange', stop)
    window.addEventListener('blur', stop)
    return () => {
      document.removeEventListener('visibilitychange', stop)
      window.removeEventListener('blur', stop)
    }
  }, [repeat])

  const press = (action: NavAction): void => {
    aimed.screen = screen
    repeat.down(action)
    repeat.up()
  }
  /** Un clic qui n'est pas venu aussitôt ne viendra plus : le suivant compte. */
  const forgetSoon = (): void => {
    window.clearTimeout(forget.current)
    forget.current = window.setTimeout(() => (touched.current = false), CLICK_WAIT_MS)
  }
  const release = (e: PointerEvent): void => {
    if (finger.current !== e.pointerId) return
    finger.current = null
    repeat.up()
  }
  return {
    press,
    bind: (action) => ({
      onPointerDown(e) {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        window.clearTimeout(forget.current)
        finger.current = e.pointerId
        touched.current = true
        aimed.screen = screen
        repeat.down(action)
      },
      onPointerUp(e) {
        // Aussi pour un doigt qu'un second a remplacé : son clic peut encore venir.
        touched.current = true
        forgetSoon()
        release(e)
      },
      onLostPointerCapture(e) {
        forgetSoon()
        release(e)
      },
      onPointerCancel(e) {
        touched.current = false
        release(e)
      },
      onClick() {
        if (!touched.current) press(action)
      },
      onKeyDown(e) {
        touched.current = false
        // Une touche tenue ne doit pas cliquer en rafale.
        if (e.repeat) e.preventDefault()
      }
    })
  }
}
