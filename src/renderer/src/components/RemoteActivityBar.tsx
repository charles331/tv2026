import { useState, type ReactElement } from 'react'
import type { RemotePlaybackActivity } from '@shared/index'
import { formatClock } from '../lib/format'
import { api, unwrap } from '../lib/ipc'
import { remoteActivityDeviceLabel, useRemoteServerStatus } from '../lib/remoteStatus'
import { FocusButton } from './ui'

/**
 * Slim live status strip displayed at the top of the PC app whenever at least
 * one remote device (Samsung TV or phone) is actively playing media.
 * Renders nothing when no remote playback is in progress.
 */
export function RemoteActivityBar(): ReactElement | null {
  const status = useRemoteServerStatus()
  const activities = status?.activities ?? []
  if (!status?.running || activities.length === 0) return null

  return (
    <section
      aria-label="Lectures distantes en cours"
      className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-surface-raised/90 px-4 py-2 text-xs text-gray-200"
    >
      <span
        role="status"
        aria-live="polite"
        className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-gray-400"
      >
        {activities.length > 1 ? 'Lectures en cours' : 'Lecture en cours'}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {activities.map((act) => (
          <ActivityPill key={act.id} activity={act} />
        ))}
      </div>
    </section>
  )
}

function ActivityPill({ activity }: { activity: RemotePlaybackActivity }): ReactElement {
  const [stopping, setStopping] = useState(false)
  const [stopError, setStopError] = useState<string | null>(null)
  const paused = activity.state === 'paused'
  const deviceIcon = activity.device === 'samsung' ? '📺' : '📱'
  const deviceLabel = remoteActivityDeviceLabel(activity)
  const clock = formatActivityClock(activity)

  const handleStop = async (): Promise<void> => {
    setStopping(true)
    setStopError(null)
    try {
      unwrap(await api().remoteServer.stopActivity(activity.device))
    } catch {
      setStopError('Échec arrêt')
    } finally {
      setStopping(false)
    }
  }

  return (
    <div
      className="flex max-w-full items-center gap-2 rounded-full border border-white/10 bg-surface-sunken/90 px-3 py-1"
      title={`${deviceLabel} — ${activity.title}`}
    >
      <span
        className={
          'h-2 w-2 shrink-0 rounded-full ' +
          (paused ? 'bg-amber-400' : 'animate-pulse bg-emerald-400')
        }
        aria-hidden
      />
      <span className="shrink-0 font-medium text-gray-300">
        {deviceIcon} {deviceLabel}
      </span>
      <span className="text-gray-600" aria-hidden>
        ·
      </span>
      <span className="max-w-[24rem] truncate font-medium text-white">{activity.title}</span>
      {paused && (
        <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
          En pause
        </span>
      )}
      {activity.live ? (
        <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
          En direct
        </span>
      ) : activity.local ? (
        <span
          className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
          title="Lecture depuis la bibliothèque du PC (aucune connexion IPTV utilisée)"
        >
          Local
        </span>
      ) : (
        <span
          className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
          title="Streaming IPTV (utilise la connexion fournisseur)"
        >
          Streaming
        </span>
      )}
      {clock && <span className="shrink-0 font-mono text-[11px] text-gray-400">{clock}</span>}
      {stopError && <span className="shrink-0 text-[10px] text-rose-300">{stopError}</span>}
      <FocusButton
        type="button"
        onClick={() => void handleStop()}
        disabled={stopping}
        title={`Arrêter la lecture sur ${deviceLabel} et libérer la connexion`}
        className="ml-1 shrink-0 rounded-full border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200 transition hover:bg-rose-500/30 disabled:opacity-50"
      >
        {stopping ? 'Arrêt…' : '⏹ Arrêter'}
      </FocusButton>
    </div>
  )
}

function formatActivityClock(activity: RemotePlaybackActivity): string | null {
  if (activity.live) return null
  const pos = activity.positionSecs
  const dur = activity.durationSecs
  if (pos != null && pos > 0 && dur != null && dur > 0) {
    return `${formatClock(pos, dur)} / ${formatClock(dur, dur)}`
  }
  if (pos != null && pos > 0) return formatClock(pos)
  if (dur != null && dur > 0) return formatClock(dur, dur)
  return null
}
