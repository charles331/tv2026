import type { ReactElement } from 'react'
import { cn } from '@renderer/components/ui/cn'
import { useNav } from '../lib/nav'
import { useToast } from '../lib/store'

/**
 * Le message du moment, à la place que lui donne `className`. Vide, la zone reste
 * en place : un lecteur d'écran n'annonce que ce qui change dans une zone connue.
 */
export function ToastMessage({
  className,
  silent = false
}: {
  className: string
  silent?: boolean
}): ReactElement {
  const toast = useToast()
  const message = silent ? null : toast
  return (
    <div role="status" className={cn(message && className)}>
      {message && (
        <p
          data-toast
          className="mx-auto w-fit max-w-[420px] rounded-[10px] bg-gray-100 px-3.5 py-2 text-center text-[13px] font-semibold wrap-anywhere text-gray-950"
        >
          {message}
        </p>
      )}
    </div>
  )
}

/** Au-dessus du bas de la page. Une feuille ouverte montre elle-même le message. */
export function Toast(): ReactElement {
  const { sheet } = useNav()
  return (
    <ToastMessage
      silent={sheet !== null}
      className="pointer-events-none fixed inset-x-4 bottom-[calc(160px+env(safe-area-inset-bottom))] z-30 short:bottom-20"
    />
  )
}
