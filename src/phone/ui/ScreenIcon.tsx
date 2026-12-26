import type { ReactElement } from 'react'
import type { Screen } from '../lib/target'
import { IconPc, IconPhone, IconTvScreen } from './icons'

const ICONS = { samsung: IconTvScreen, pc: IconPc, phone: IconPhone }

export function ScreenIcon({
  screen,
  ...rest
}: {
  screen: Screen
  size?: number
  className?: string
}): ReactElement {
  const Icon = ICONS[screen]
  return <Icon {...rest} />
}
