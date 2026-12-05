/**
 * Prevents the OS from sleeping / blanking the display while TV2026 is
 * actively playing video (especially helpful on Linux Wayland/GNOME/KDE where
 * mpv's own screensaver inhibition can be unreliable).
 *
 * Driven by PlayerController state transitions: held during `loading`,
 * `playing` and `reconnecting`; released on `paused`, `ended`, `idle`, `error`
 * and app shutdown so a paused video never pins the display awake forever.
 */

import * as electron from 'electron'

let blockerId: number | null = null
let systemBlockerId: number | null = null
const systemReasons = new Set<string>()

function getBlocker(): typeof electron.powerSaveBlocker | null {
  try {
    return electron.powerSaveBlocker ?? null
  } catch {
    return null
  }
}

/** Enable or release the display-sleep blocker (idempotent, never throws). */
export function setPlaybackKeepAwake(active: boolean): void {
  const psb = getBlocker()
  if (!psb) return
  if (active) {
    if (blockerId !== null) return
    try {
      blockerId = psb.start('prevent-display-sleep')
    } catch {
      blockerId = null
    }
    return
  }

  if (blockerId === null) return
  const id = blockerId
  blockerId = null
  try {
    if (psb.isStarted(id)) {
      psb.stop(id)
    }
  } catch {
    // Process exiting or already released.
  }
}

/**
 * Enable or release a system-sleep blocker (`prevent-app-suspension`) keyed by
 * reason (e.g. `'remote-server'`, `'remote-media'`, `'remote-hls'`).
 * Allows the display/TV to turn off while keeping Windows awake to serve the
 * phone remote and active iPhone streams.
 */
export function setSystemKeepAwake(reason: string, active: boolean): void {
  if (active) systemReasons.add(reason)
  else systemReasons.delete(reason)

  const psb = getBlocker()
  if (!psb) return

  if (systemReasons.size > 0) {
    if (systemBlockerId !== null) return
    try {
      systemBlockerId = psb.start('prevent-app-suspension')
    } catch {
      systemBlockerId = null
    }
    return
  }

  if (systemBlockerId === null) return
  const id = systemBlockerId
  systemBlockerId = null
  try {
    if (psb.isStarted(id)) {
      psb.stop(id)
    }
  } catch {
    // Process exiting or already released.
  }
}

/** Release all active keep-awake blockers on graceful shutdown. */
export function releaseAllKeepAwake(): void {
  setPlaybackKeepAwake(false)
  systemReasons.clear()
  const psb = getBlocker()
  if (psb && systemBlockerId !== null) {
    const id = systemBlockerId
    systemBlockerId = null
    try {
      if (psb.isStarted(id)) psb.stop(id)
    } catch {
      // ignore
    }
  } else {
    systemBlockerId = null
  }
}

/** True when a display-sleep blocker is currently held (for unit tests). */
export function isPlaybackKeepAwakeActive(): boolean {
  return blockerId !== null
}

/** True when a system-sleep blocker is currently held (for unit tests). */
export function isSystemKeepAwakeActive(): boolean {
  return systemBlockerId !== null
}
