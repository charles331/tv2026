/**
 * Subscribe to the live LAN remote-control server status (connected phones,
 * Samsung TV online state, and active remote playback sessions).
 */
import { useEffect, useState } from 'react'
import type { RemotePlaybackActivity, RemoteServerStatus } from '@shared/index'
import { api } from './ipc'

export function useRemoteServerStatus(): RemoteServerStatus | null {
  const [status, setStatus] = useState<RemoteServerStatus | null>(null)
  useEffect(() => {
    let active = true
    void api()
      .remoteServer.status()
      .then((r) => {
        if (active && r.ok) setStatus(r.data)
      })
    const off = api().remoteServer.onStatus((next) => setStatus(next))
    return () => {
      active = false
      off()
    }
  }, [])
  return status
}

/** Human-readable French device label for one remote playback session. */
export function remoteActivityDeviceLabel(activity: RemotePlaybackActivity): string {
  if (activity.device === 'samsung') return 'TV Samsung'
  return activity.player === 'vlc' ? 'Téléphone (VLC)' : 'Téléphone (Safari)'
}
