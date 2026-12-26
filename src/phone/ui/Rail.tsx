import type { ReactElement, ReactNode } from 'react'

/** Un bloc titré, avec une action facultative à droite. */
export function Block({
  title,
  action,
  children
}: {
  title: string
  action?: { label: string; onClick: () => void }
  children: ReactNode
}): ReactElement {
  return (
    <section className="mt-[22px] first:mt-0">
      <div className="mb-2.5 flex min-h-11 items-center justify-between gap-3 px-4">
        <h2 className="text-[19px] leading-tight font-[750]">{title}</h2>
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="min-h-11 min-w-11 flex-none text-sm font-semibold text-accent-hover"
          >
            {action.label}
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

/** Des `TitleCard` côte à côte, qui défilent de gauche à droite. */
export function Rail({ children }: { children: ReactNode }): ReactElement {
  return (
    <div
      data-scroll-x
      className="no-scrollbar flex items-start gap-3 overflow-x-auto px-4 py-1 *:w-28 *:flex-none"
    >
      {children}
    </div>
  )
}
