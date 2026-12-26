import type { ReactElement } from 'react'
import { Spinner } from '@renderer/components/ui/Spinner'
import { ErrorState } from './States'

/** En attendant une réponse, ou quand elle n'est pas venue. */
export function PageState({
  error,
  onRetry
}: {
  error?: string
  onRetry: () => void
}): ReactElement {
  if (error) return <ErrorState message={error} onRetry={onRetry} />
  return (
    <div role="status" aria-label="Chargement" className="flex justify-center py-12 text-gray-400">
      <Spinner size={28} />
    </div>
  )
}
