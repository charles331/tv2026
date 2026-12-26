import type { ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/components/ui/cn'
import { IconCheck } from '@renderer/components/ui/icons'
import { OtherScreen } from './OtherScreen'

/** Un épisode : toute la ligne le lance ; `trailing` est à part, à droite. */
export function EpisodeRow({
  number,
  name,
  detail,
  seen,
  current,
  trailing,
  onPlay,
  onOtherScreen
}: {
  number: number | null
  name: string
  detail: string
  seen: boolean
  /** Celui que lance le grand bouton. */
  current: boolean
  trailing?: ReactNode
  onPlay: () => void
  onOtherScreen: () => void
}): ReactElement {
  return (
    <div className={cn('flex items-center gap-2 pr-3', current && 'bg-surface-raised')}>
      <button
        type="button"
        aria-current={current || undefined}
        onClick={onPlay}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left -outline-offset-3!"
      >
        <span
          className={cn(
            'min-w-[26px] flex-none font-bold tabular-nums',
            current ? 'text-accent-hover' : 'text-gray-400'
          )}
        >
          {number}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'line-clamp-2 text-[15px] leading-[1.35] font-semibold hyphens-auto wrap-anywhere',
              seen && 'text-gray-400'
            )}
          >
            {name}
          </span>
          <span className="block text-[13px] text-gray-400">{detail}</span>
        </span>
        {seen && <IconCheck size={20} strokeWidth={2} className="flex-none text-emerald-400" />}
      </button>
      <div className="flex flex-none items-center">
        <OtherScreen
          name={number === null ? name : `l’épisode ${number}, ${name}`}
          onClick={onOtherScreen}
        />
        {trailing}
      </div>
    </div>
  )
}
