import type { ReactElement, ReactNode } from 'react'
import { Button } from './Button'
import { TitleGrid } from './TitleCard'

/** Il n'y a rien à montrer : dire pourquoi, ou quoi faire. */
export function Empty({ children }: { children: ReactNode }): ReactElement {
  return (
    <p className="mx-auto max-w-[36ch] px-6 py-10 text-center text-balance text-gray-300">
      {children}
    </p>
  )
}

export function ErrorState({
  message,
  onRetry
}: {
  message: string
  onRetry: () => void
}): ReactElement {
  return (
    <div role="alert" className="flex flex-col items-center gap-4 px-6 py-10 text-center">
      <p className="max-w-[36ch] text-balance wrap-anywhere text-gray-300">{message}</p>
      <Button tone="secondary" onClick={onRetry}>
        Réessayer
      </Button>
    </div>
  )
}

/** Une grille d'affiches qui arrive. */
export function PosterSkeletons({ count }: { count: number }): ReactElement {
  return (
    <div role="status" aria-label="Chargement">
      <TitleGrid>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} aria-hidden="true">
            <div className="aspect-[2/3] overflow-hidden rounded-[10px] bg-surface-overlay">
              <div className="shimmer size-full" />
            </div>
            <div className="mt-2 h-3.5 w-4/5 rounded bg-surface-overlay" />
          </div>
        ))}
      </TitleGrid>
    </div>
  )
}
