import type { ReactElement } from 'react'
import { cn } from '@renderer/components/ui/cn'
import type { NavAction } from '../lib/remote'
import { IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp } from './icons'
import type { NavKeys } from './useNavKeys'

const ARROWS = [
  { action: 'up', label: 'Haut', Icon: IconChevronUp, place: 'top-1 left-[76px]' },
  { action: 'left', label: 'Gauche', Icon: IconChevronLeft, place: 'top-[76px] left-1' },
  { action: 'right', label: 'Droite', Icon: IconChevronRight, place: 'top-[76px] right-1' },
  { action: 'down', label: 'Bas', Icon: IconChevronDown, place: 'bottom-1 left-[76px]' }
] as const

/**
 * Le pavé rond. Aucun geste du navigateur dessus : ni défilement, ni zoom au
 * double appui, ni menu ou sélection à l'appui long.
 */
export function Pad({ keys, disabled }: { keys: NavKeys; disabled: boolean }): ReactElement {
  const key = (action: NavAction, className: string) => ({
    type: 'button' as const,
    disabled,
    className: cn(
      'absolute grid place-items-center rounded-full active:bg-white/10 disabled:opacity-40',
      className
    ),
    ...keys.bind(action)
  })
  return (
    <div
      role="group"
      aria-label="Pavé de navigation"
      onContextMenu={(e) => e.preventDefault()}
      className="relative mx-auto size-[216px] flex-none touch-none rounded-full bg-surface-raised select-none [-webkit-touch-callout:none]"
    >
      {ARROWS.map(({ action, label, Icon, place }) => (
        <button key={action} {...key(action, cn('size-16', place))} aria-label={label}>
          <Icon size={28} />
        </button>
      ))}
      <button
        {...key('ok', 'top-16 left-16 size-[88px] bg-surface-overlay text-lg font-extrabold')}
      >
        OK
      </button>
    </div>
  )
}
