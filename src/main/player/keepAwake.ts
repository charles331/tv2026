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

/** True when a display-sleep blocker is currently held (for unit tests). */
export function isPlaybackKeepAwakeActive(): boolean {
  return blockerId !== null
}
