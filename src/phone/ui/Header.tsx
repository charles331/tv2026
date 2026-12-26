import type { ReactElement, ReactNode } from 'react'
import logo from '../../../docs/brand/zapp-logo.svg'
import { useNav } from '../lib/nav'
import { usePhone } from '../lib/store'
import { screenLabel } from '../lib/target'
import { IconButton } from './Button'
import { IconChevronLeft, IconMore } from './icons'
import { ScreenIcon } from './ScreenIcon'

/** L'écran de lecture choisi ; ouvre la feuille qui le change. */
export function TargetButton(): ReactElement {
  const { openSheet } = useNav()
  const screen = usePhone((s) => s.target.screen)
  const off = usePhone(
    (s) => !s.connected || (s.target.screen === 'samsung' && s.tv?.online === false)
  )
  return (
    <button
      type="button"
      aria-label={`Écran de lecture : ${screenLabel(screen)}`}
      onClick={() => openSheet('target')}
      className="flex h-11 flex-none items-center gap-2 rounded-full bg-surface-overlay px-3.5 text-sm font-semibold whitespace-nowrap active:bg-gray-700"
    >
      <ScreenIcon
        screen={screen}
        size={19}
        className={off ? 'text-gray-400' : 'text-emerald-400'}
      />
      {screenLabel(screen)}
    </button>
  )
}

/** Le haut des rubriques. `children` : la barre des rubriques. */
export function Header({ children }: { children?: ReactNode }): ReactElement {
  const { openSheet } = useNav()
  return (
    <header className="flex flex-wrap items-center gap-x-2.5 short:flex-nowrap">
      <div className="flex h-14 min-w-0 flex-1 items-center gap-2.5 pl-4 short:flex-none">
        <img src={logo} alt="" width={32} height={32} className="flex-none" />
        <h1 className="truncate text-[21px] font-extrabold">Zapp</h1>
      </div>
      <div className="flex h-14 flex-none items-center gap-2.5 pr-4 short:order-last">
        <TargetButton />
        <IconButton label="Menu" onClick={() => openSheet('menu')}>
          <IconMore />
        </IconButton>
      </div>
      {children && (
        <div className="min-w-0 basis-full short:flex-1 short:basis-auto">{children}</div>
      )}
    </header>
  )
}

/** Le haut des autres pages : Retour, un titre s'il le faut, l'écran de lecture. */
export function BackHeader({
  title,
  children = <TargetButton />
}: {
  title?: string
  children?: ReactNode
}): ReactElement {
  const { back } = useNav()
  return (
    <header className="flex h-14 items-center gap-2.5 pr-4 pl-1.5">
      <IconButton label="Retour" onClick={back}>
        <IconChevronLeft />
      </IconButton>
      {title ? (
        <h1 className="min-w-0 flex-1 truncate text-[21px] font-extrabold">{title}</h1>
      ) : (
        <span className="flex-1" />
      )}
      {children}
    </header>
  )
}
