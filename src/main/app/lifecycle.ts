/**
 * Shared application-quit & tray-sync hooks so Tray "minimize to tray" never
 * blocks intentional quit requests (Tray menu, Power menu, phone remote, auto-updater).
 */
import { app } from 'electron'

let quitting = false
let traySyncFn: (() => void) | null = null

export function isAppQuitting(): boolean {
  return quitting
}

export function markAppQuitting(): void {
  quitting = true
}

export function requestAppQuit(): void {
  quitting = true
  app.quit()
}

export function registerTraySync(fn: () => void): void {
  traySyncFn = fn
}

export function syncAppTray(): void {
  traySyncFn?.()
}
