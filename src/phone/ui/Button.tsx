import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactElement } from 'react'
import { cn } from '@renderer/components/ui/cn'

const TONES = {
  /** L'action de l'écran : une seule par vue. */
  primary: 'min-h-[46px] bg-accent font-bold text-accent-fg active:bg-accent-hover',
  secondary: 'min-h-12 bg-surface-overlay text-sm font-semibold active:bg-gray-700'
} as const

const SHAPE =
  'flex items-center justify-center gap-2 rounded-xl px-4 text-center disabled:opacity-60'

type NativeProps = ButtonHTMLAttributes<HTMLButtonElement>

export function Button({
  tone = 'primary',
  className,
  ...rest
}: NativeProps & { tone?: keyof typeof TONES }): ReactElement {
  return <button type="button" {...rest} className={cn(SHAPE, TONES[tone], className)} />
}

/** Un lien vers une autre app, avec l'allure d'un bouton. */
export function ButtonLink({
  className,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement>): ReactElement {
  return <a {...rest} className={cn(SHAPE, TONES.primary, className)} />
}

/** Un bouton réduit à son icône : le libellé est obligatoire. */
export function IconButton({
  label,
  className,
  ...rest
}: Omit<NativeProps, 'aria-label'> & { label: string }): ReactElement {
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      className={cn(
        'grid size-11 flex-none place-items-center rounded-full active:bg-white/10 disabled:opacity-60',
        className
      )}
    />
  )
}
