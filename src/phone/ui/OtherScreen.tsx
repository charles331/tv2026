import type { ReactElement } from 'react'
import { IconButton } from './Button'
import { IconMore } from './icons'

/** Le « … » d'une ligne qui se lance au toucher : la lancer sur un autre écran, ou dans VLC. */
export function OtherScreen({
  name,
  onClick
}: {
  name: string
  onClick: () => void
}): ReactElement {
  return (
    <IconButton label={`Autre écran : ${name}`} onClick={onClick} className="text-gray-400">
      <IconMore size={22} />
    </IconButton>
  )
}
