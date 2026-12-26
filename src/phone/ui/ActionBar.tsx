import type { ReactElement, ReactNode } from 'react'

/** Le bas d'une fiche : le bouton principal, et ses actions secondaires dessous. */
export function ActionBar({
  main,
  children
}: {
  main: ReactNode
  children?: ReactNode
}): ReactElement {
  return (
    <div className="rounded-t-3xl bg-surface-raised px-safe">
      <div className="mx-auto flex max-w-[860px] flex-col gap-2 px-4 pt-3 pb-safe-22 short:flex-row short:items-center short:pt-2 short:pb-safe-8">
        <div className="*:min-h-[54px] *:w-full *:text-base max-[359px]:*:px-2 max-[359px]:*:text-sm short:min-w-0 short:flex-1 short:*:min-h-12 short:*:text-sm">
          {main}
        </div>
        {children && (
          <div className="flex flex-wrap gap-2 *:min-w-0 *:flex-1 *:basis-[7.5rem] *:px-2 short:flex-none short:flex-nowrap short:*:basis-auto short:*:px-3 short:*:whitespace-nowrap">
            {children}
          </div>
        )}
      </div>
    </div>
  )
}
