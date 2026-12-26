/**
 * Un bouton pour remonter, à poser après le contenu. Il flotte au bas de la page
 * une fois le premier écran passé ; à la fin, il a sa propre place et ne couvre
 * pas le dernier titre.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { IconButton } from './Button'
import { IconArrowUp } from './icons'

export function BackToTop(): ReactElement {
  const bar = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const scroller = bar.current!.closest('main')!
    const update = (): void => setShown(scroller.scrollTop > scroller.clientHeight)
    update()
    scroller.addEventListener('scroll', update, { passive: true })
    return () => scroller.removeEventListener('scroll', update)
  }, [])

  const up = (): void => {
    const scroller = bar.current!.closest('main')!
    scroller.scrollTop = 0
    // Le bouton disparaît : le lecteur d'écran repart du contenu.
    scroller.focus({ preventScroll: true })
  }

  return (
    <div ref={bar} className="pointer-events-none sticky bottom-3 mt-2 flex h-11 justify-end px-3">
      {shown && (
        <IconButton
          label="Remonter en haut"
          onClick={up}
          className="pointer-events-auto border border-gray-700 bg-surface-overlay shadow-lg"
        >
          <IconArrowUp />
        </IconButton>
      )}
    </div>
  )
}
