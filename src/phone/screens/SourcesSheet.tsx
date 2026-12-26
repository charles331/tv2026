/** Quelle source IPTV montrer : la principale, une secondaire, ou toutes. */
import type { ReactElement } from 'react'
import { useNav } from '../lib/nav'
import { sourceChoices } from '../lib/sources'
import { phoneStore, usePhone } from '../lib/store'
import { IconSources } from '../ui/icons'
import { Sheet, SheetRow } from '../ui/Sheet'

const DETAILS = {
  main: 'La source principale',
  secondary: 'Source secondaire',
  mix: 'Leurs titres ensemble'
} as const

export function SourcesSheet(): ReactElement {
  const { back } = useNav()
  const connections = usePhone((s) => s.server?.connections ?? [])
  const scope = usePhone((s) => s.sourceScope)
  return (
    <Sheet name="sources" title="Sources">
      {sourceChoices(connections).map(({ value, name, kind }) => (
        <SheetRow
          key={value}
          icon={<IconSources />}
          title={name}
          detail={DETAILS[kind]}
          selected={value === scope}
          onSelect={() => {
            phoneStore.set({ sourceScope: value })
            back()
          }}
        />
      ))}
    </Sheet>
  )
}
