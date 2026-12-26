/** L'astuce « ajouter à l'écran d'accueil ». */
import { currentDevice, isStandalone } from './vlc'

const DISMISSED_KEY = 'tv2026_a2hs_dismissed'

/** Le téléphone à qui l'expliquer ; `null` une fois installée, et ailleurs. */
export function installPlatform(): 'ios' | 'android' | null {
  if (isStandalone()) return null
  const device = currentDevice()
  return device === 'other' ? null : device
}

export function installDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

export function dismissInstall(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, '1')
  } catch {
    // Stockage bloqué : l'astuce reviendra.
  }
}
