/** La langue et les sous-titres français d'une liste de films ou de séries. */
import type { ReactElement } from 'react'
import type { BrowseFilters } from '../lib/browse'
import { Chip, Chips } from './Chips'

const AUDIO: readonly { value: BrowseFilters['audio']; label: string }[] = [
  { value: '', label: 'Toutes' },
  { value: 'fr', label: 'VF' },
  { value: 'vo', label: 'VO' },
  { value: 'multi', label: 'Multi' }
]

export function LanguageChips({
  audio,
  subFr,
  onChange
}: Pick<BrowseFilters, 'audio' | 'subFr'> & {
  onChange: (patch: Partial<Pick<BrowseFilters, 'audio' | 'subFr'>>) => void
}): ReactElement {
  return (
    <Chips
      label="Langue"
      options={AUDIO}
      value={audio}
      onChange={(next) => onChange({ audio: next })}
    >
      <Chip pressed={subFr} onClick={() => onChange({ subFr: !subFr })}>
        ST FR
      </Chip>
    </Chips>
  )
}
