import type { ReactElement, ReactNode } from 'react'
import { IconPlay } from '@renderer/components/ui/icons'
import { launch, playLabel, type PlayRequest } from '../lib/launch'
import { useNav } from '../lib/nav'
import { usePhone } from '../lib/store'
import { ActionBar } from './ActionBar'
import { Button } from './Button'
import { ScreenIcon } from './ScreenIcon'

/**
 * Lancer sur l'écran choisi, que le bouton nomme. `label` remplace « Regarder »
 * et « Reprendre à » ; `children` : les actions propres à la fiche.
 */
export function PlayBar({
  request,
  label,
  children
}: {
  request: PlayRequest
  label?: string
  children?: ReactNode
}): ReactElement {
  const { openSheet } = useNav()
  const screen = usePhone((s) => s.target.screen)
  const resumeSecs = request.startSecs ?? 0
  return (
    <ActionBar
      main={
        <Button onClick={() => void launch(request)}>
          <IconPlay size={18} className="flex-none" />
          {label ?? playLabel(screen, resumeSecs)}
        </Button>
      }
    >
      <Button tone="secondary" onClick={() => openSheet('target', { play: request, choose: true })}>
        <ScreenIcon screen={screen} size={19} className="flex-none" />
        Autre écran
      </Button>
      {children}
      {resumeSecs > 0 && (
        <Button tone="secondary" onClick={() => void launch({ ...request, fromStart: true })}>
          Depuis le début
        </Button>
      )}
    </ActionBar>
  )
}
