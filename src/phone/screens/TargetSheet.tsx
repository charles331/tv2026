import type { ReactElement } from 'react'
import { IconExternal } from '@renderer/components/ui/icons'
import { launch, openInVlc, type PlayRequest } from '../lib/launch'
import { useNav } from '../lib/nav'
import { chooseScreen, screenStatus } from '../lib/screens'
import { usePhone } from '../lib/store'
import type { Screen } from '../lib/target'
import { ScreenIcon } from '../ui/ScreenIcon'
import { Sheet, SheetRow } from '../ui/Sheet'

const SCREENS: { screen: Screen; title: string }[] = [
  { screen: 'samsung', title: 'TV' },
  { screen: 'pc', title: 'PC' },
  { screen: 'phone', title: 'Ce téléphone' }
]

/**
 * Le choix de l'écran de lecture. Une TV éteinte reste là, et dit quoi faire.
 * `data.play` : ce qu'on veut voir, à lancer sur l'écran touché ; avec
 * `data.choose`, une fiche a son propre bouton et l'écran est seulement choisi.
 * VLC est ouvert une fois, jamais retenu comme écran.
 */
export function TargetSheet({ data }: { data?: unknown }): ReactElement {
  const { play, choose } = (data ?? {}) as { play?: PlayRequest; choose?: boolean }
  const { back } = useNav()
  const target = usePhone((s) => s.target.screen)
  const status = usePhone((s) => SCREENS.map(({ screen }) => screenStatus(screen, s)))
  return (
    <Sheet name="target" title="Regarder sur">
      {play && <p className="px-5 pb-2 text-sm wrap-anywhere text-gray-300">{play.title}</p>}
      {SCREENS.map(({ screen, title }, i) => (
        <SheetRow
          key={screen}
          icon={<ScreenIcon screen={screen} />}
          title={title}
          detail={status[i]}
          selected={screen === target}
          onSelect={() => {
            chooseScreen(screen)
            back()
            // Dans le geste : iOS refuse `play()` plus tard.
            if (play && !choose) void launch({ ...play, reask: true }, screen)
          }}
        />
      ))}
      {play && (
        <SheetRow
          icon={<IconExternal size={22} />}
          title="VLC sur ce téléphone"
          detail="Dans l’app VLC, cette fois seulement"
          onSelect={() => {
            back()
            void openInVlc(play)
          }}
        />
      )}
    </Sheet>
  )
}
