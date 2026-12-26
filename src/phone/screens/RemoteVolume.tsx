import { useState, type ReactElement } from 'react'
import { IconVolume, IconVolumeMute } from '@renderer/components/ui/icons'
import { createVolume, sendPlayer } from '../lib/remote'
import { usePhone } from '../lib/store'
import { IconButton } from '../ui/Button'
import { Slider } from '../ui/Slider'
import { useAsked } from '../ui/useAsked'

const VOLUME_HELD_MS = 1500

const keepVolume = (asked: { to: number }, announced: number): boolean => asked.to !== announced

/** Le volume du PC : la TV se règle avec sa télécommande. */
export function RemoteVolume({ disabled }: { disabled: boolean }): ReactElement {
  const volume = usePhone((s) => Math.round(s.player?.volume ?? 100))
  const muted = usePhone((s) => s.player?.muted === true)
  const [shownVolume, ask] = useAsked(volume, keepVolume, VOLUME_HELD_MS)
  /** Pendant le glissement et au lâcher, dans l'ordre. */
  const [push] = useState(createVolume)
  const step = (label: string, sign: string, by: number): ReactElement => (
    <IconButton
      label={label}
      disabled={disabled}
      onClick={() => {
        ask(null)
        void sendPlayer('pc', 'volumeDelta', by)
      }}
      className="bg-surface-raised text-xl font-bold"
    >
      {sign}
    </IconButton>
  )
  const Speaker = muted ? IconVolumeMute : IconVolume
  return (
    <div role="group" aria-label="Volume du PC" className="flex items-center gap-2">
      <IconButton
        label={muted ? 'Remettre le son' : 'Couper le son'}
        aria-pressed={muted}
        disabled={disabled}
        onClick={() => void sendPlayer('pc', 'mute')}
        className="bg-surface-raised"
      >
        <Speaker size={20} />
      </IconButton>
      {step('Baisser le volume', '−', -5)}
      <Slider
        label="Volume"
        value={shownVolume}
        max={100}
        disabled={disabled}
        valueText={(v) => `${v} %`}
        onDrag={push}
        onCommit={(to) => {
          ask({ to, at: Date.now() })
          push(to)
        }}
      />
      <span aria-hidden className="w-10 flex-none text-right text-xs text-gray-400 tabular-nums">
        {shownVolume} %
      </span>
      {step('Monter le volume', '+', 5)}
    </div>
  )
}
