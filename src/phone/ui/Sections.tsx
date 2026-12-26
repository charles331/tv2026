import type { ReactElement } from 'react'
import { cn } from '@renderer/components/ui/cn'
import { useNav, type Section } from '../lib/nav'

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'home', label: 'Accueil' },
  { id: 'movies', label: 'Films' },
  { id: 'series', label: 'Séries' },
  { id: 'live', label: 'Direct' },
  { id: 'mine', label: 'Mes titres' }
]

/** Les cinq rubriques, toutes visibles dès 320 px. Toucher celle qui est ouverte remonte en haut. */
export function Sections(): ReactElement {
  const { section, push } = useNav()
  return (
    <nav
      aria-label="Rubriques"
      className="flex justify-between px-2.5 max-[359px]:px-1 short:justify-center"
    >
      {SECTIONS.map(({ id, label }) => {
        const current = id === section
        return (
          <button
            key={id}
            type="button"
            aria-current={current ? 'page' : undefined}
            onClick={() => push({ page: 'section', section: id })}
            className={cn(
              'relative min-h-11 min-w-11 px-2 text-[15px] font-semibold whitespace-nowrap max-[359px]:px-1.5 max-[359px]:text-sm',
              current
                ? 'text-gray-100 after:absolute after:inset-x-2 after:bottom-1 after:h-[3px] after:rounded-full after:bg-accent max-[359px]:after:inset-x-1.5'
                : 'text-gray-400'
            )}
          >
            {label}
          </button>
        )
      })}
    </nav>
  )
}
