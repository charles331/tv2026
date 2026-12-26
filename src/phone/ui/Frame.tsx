import {
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactElement,
  type ReactNode
} from 'react'
import { reconnectNow } from '../lib/events'
import { useNav } from '../lib/nav'
import { powerMessage } from '../lib/power'
import { usePhone } from '../lib/store'

/**
 * Le cadre d'une page : un haut et un bas fixes, et le contenu qui défile entre
 * les deux. Rend sa hauteur de défilement à une page où l'on revient, même si
 * son contenu n'arrive qu'après.
 */
export function Frame({
  top,
  bottom,
  style,
  fill = false,
  children
}: {
  top: ReactNode
  bottom?: ReactNode
  /** Une autre hauteur que l'écran : au-dessus du clavier. */
  style?: CSSProperties
  /** Le contenu prend au moins toute la hauteur, pour s'y répartir. */
  fill?: boolean
  children: ReactNode
}): ReactElement {
  const { pageId, current, setScroll } = useNav()
  const connected = usePhone((s) => s.connected)
  const power = usePhone((s) => s.power)
  const scroller = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const restoring = useRef(false)

  useLayoutEffect(() => {
    const el = scroller.current!
    const target = current().scrollTop
    el.scrollTop = target
    restoring.current = el.scrollTop < target - 1
    if (!restoring.current) return

    // Le contenu est encore trop court : on réessaie quand il grandit, sauf si
    // l'utilisateur a commencé à faire défiler.
    const observer = new ResizeObserver(() => {
      el.scrollTop = target
      if (el.scrollTop >= target - 1) stop()
    })
    const stop = (): void => {
      restoring.current = false
      observer.disconnect()
      gestures.forEach((type) => el.removeEventListener(type, stop))
    }
    const gestures = ['pointerdown', 'wheel', 'keydown']
    gestures.forEach((type) => el.addEventListener(type, stop, { passive: true }))
    observer.observe(content.current!)
    return stop
  }, [pageId, current])

  // Le bouton touché a disparu avec la page d'avant : le lecteur d'écran repart d'ici.
  useEffect(() => {
    if (document.activeElement === document.body) scroller.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="flex h-visible flex-col overflow-hidden" style={style}>
      <div className="flex-none px-safe pt-safe">
        {top}
        <div role="status">
          {/* Un PC éteint sur demande n'est pas une panne. */}
          {power ? (
            <p className="mx-4 mb-2 rounded-xl bg-surface-overlay px-4 py-2 text-sm font-semibold">
              {powerMessage(power)}
            </p>
          ) : (
            !connected && (
              <div className="mx-4 mb-2 flex items-center gap-3 rounded-xl bg-red-800 pl-4 text-sm font-semibold text-red-50">
                <p className="min-w-0 flex-1 py-2">PC injoignable. Nouvelle tentative…</p>
                <button
                  type="button"
                  onClick={() => reconnectNow()}
                  className="min-h-11 flex-none rounded-xl px-4 font-bold underline -outline-offset-3!"
                >
                  Réessayer
                </button>
              </div>
            )
          )}
        </div>
      </div>
      <main
        ref={scroller}
        tabIndex={-1}
        onScroll={(e) => {
          if (!restoring.current) setScroll(e.currentTarget.scrollTop)
        }}
        className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-safe outline-none"
      >
        <div ref={content} className={fill ? 'flex min-h-full flex-col pt-1 pb-5' : 'pt-1 pb-5'}>
          {children}
        </div>
      </main>
      {bottom && <div className="flex-none">{bottom}</div>}
    </div>
  )
}
