import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactElement,
  type ReactNode
} from 'react'
import { IconCheck, IconX } from '@renderer/components/ui/icons'
import { cn } from '@renderer/components/ui/cn'
import { useNav, type SheetName } from '../lib/nav'
import { IconButton } from './Button'
import { ToastMessage } from './Toast'
import { useAboveKeyboard } from './useAboveKeyboard'

/**
 * Ce qui entoure la feuille ouverte, et reste en place quand une autre la
 * remplace. À la fermeture, le focus revient à ce qui a ouvert la première, ou
 * au contenu de la page si ce bouton n'existe plus.
 */
export function SheetLayer({ children }: { children: ReactNode }): ReactElement {
  // Lu avant que la page derrière ne devienne inerte et ne perde son focus.
  const [opener] = useState(() => document.activeElement)
  useEffect(
    () => () => {
      const known = opener instanceof HTMLElement && opener !== document.body && opener.isConnected
      const target = known ? opener : document.querySelector<HTMLElement>('main')
      target?.focus({ preventScroll: true })
    },
    [opener]
  )
  return <>{children}</>
}

/** Au-delà, lâcher la feuille la ferme. */
const DISMISS_PX = 90

/**
 * Une feuille qui monte du bas. Se ferme par la croix, un appui à côté, un
 * glissement vers le bas, Échap ou le Retour du téléphone.
 */
export function Sheet({
  name,
  title,
  children
}: {
  name: SheetName
  title: string
  children: ReactNode
}): ReactElement {
  const { back } = useNav()
  const style = useAboveKeyboard()
  const panel = useRef<HTMLDivElement>(null)
  /** Le doigt qui tient la feuille ; les autres ne comptent pas. */
  const drag = useRef<{ pointerId: number; from: number } | null>(null)

  useEffect(() => panel.current?.focus({ preventScroll: true }), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') back()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [back])

  const moveTo = (y: number): void => {
    panel.current!.style.transform = y > 0 ? `translateY(${y}px)` : ''
  }
  const onDown = (e: PointerEvent<HTMLElement>): void => {
    if (drag.current || (e.target as Element).closest('button')) return
    drag.current = { pointerId: e.pointerId, from: e.clientY }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: PointerEvent): void => {
    if (drag.current?.pointerId === e.pointerId) moveTo(e.clientY - drag.current.from)
  }
  const onUp = (e: PointerEvent): void => {
    if (drag.current?.pointerId !== e.pointerId) return
    const distance = e.clientY - drag.current.from
    drag.current = null
    if (distance > DISMISS_PX) back()
    else moveTo(0)
  }
  const onCancel = (e: PointerEvent): void => {
    if (drag.current?.pointerId !== e.pointerId) return
    drag.current = null
    moveTo(0)
  }

  const titleId = `sheet-${name}`
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center" style={style}>
      <div
        data-backdrop
        onClick={back}
        className="backdrop-in absolute inset-0 bg-[rgba(8,7,13,0.72)]"
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="sheet-in relative flex max-h-[max(calc(100%-108px-env(safe-area-inset-top)),min(100%,170px))] w-full max-w-[560px] flex-col rounded-t-[28px] bg-surface-raised outline-none"
      >
        <div
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          className="flex flex-none touch-none items-center justify-between gap-2.5 pt-3.5 pr-3 pb-1.5 pl-5"
        >
          <h2 id={titleId} className="min-w-0 text-xl leading-tight font-bold">
            {title}
          </h2>
          <IconButton label="Fermer" onClick={back}>
            <IconX size={22} strokeWidth={2} />
          </IconButton>
        </div>
        <div
          data-sheet-body
          className="no-scrollbar min-h-0 overflow-y-auto overscroll-contain pb-safe-26"
        >
          {children}
        </div>
        {/* Au-dessus de la feuille, dans la place que sa hauteur lui laisse toujours :
            une ligne sous le doigt ne bouge pas. */}
        <ToastMessage className="pointer-events-none absolute inset-x-4 bottom-full mb-2" />
      </div>
    </div>
  )
}

/** Une ligne à toucher dans une feuille : icône, nom, précision. */
export function SheetRow({
  icon,
  title,
  detail,
  selected,
  trailing,
  onSelect
}: {
  icon?: ReactNode
  title: string
  detail?: string
  /** Pour un choix : dit si c'est celui en cours. Absent pour une action. */
  selected?: boolean
  trailing?: ReactNode
  onSelect: () => void
}): ReactElement {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex min-h-16 w-full items-center gap-3.5 px-5 py-2 text-left -outline-offset-3! active:bg-gray-800',
        selected && 'bg-surface-overlay'
      )}
    >
      {icon && <span className={cn('flex-none', selected && 'text-emerald-400')}>{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold wrap-anywhere">{title}</span>
        {detail && (
          <span className="line-clamp-2 text-[13px] wrap-anywhere text-gray-400">{detail}</span>
        )}
      </span>
      {selected ? (
        <IconCheck size={22} strokeWidth={2} className="flex-none text-emerald-400" />
      ) : (
        trailing
      )}
    </button>
  )
}
