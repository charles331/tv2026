/** Comment garder Zapp sur l'écran d'accueil du téléphone, dit une fois. */
import { useState, type ReactElement } from 'react'
import { IconX } from '@renderer/components/ui/icons'
import { dismissInstall, installDismissed, installPlatform } from '../lib/install'
import { IconButton } from './Button'

const STEPS = {
  ios: 'touche Partager, puis «\u00a0Sur l’écran d’accueil\u00a0».',
  android: 'ouvre le menu de Chrome (⋮), puis «\u00a0Ajouter à l’écran d’accueil\u00a0».'
} as const

/** Dans le contenu qui défile : elle ne couvre rien. */
export function InstallHint(): ReactElement | null {
  const [platform] = useState(() => (installDismissed() ? null : installPlatform()))
  const [dismissed, setDismissed] = useState(false)
  if (!platform || dismissed) return null
  return (
    <aside
      aria-label="Ajouter à l’écran d’accueil"
      className="mx-4 mb-3 flex items-center gap-2 rounded-xl bg-surface-overlay py-1.5 pr-1 pl-3.5"
    >
      <p className="min-w-0 flex-1 text-[13px]">
        <strong>Garde Zapp sous la main :</strong> {STEPS[platform]}
      </p>
      <IconButton
        label="Masquer l’astuce"
        onClick={() => {
          dismissInstall()
          setDismissed(true)
        }}
      >
        <IconX size={20} />
      </IconButton>
    </aside>
  )
}
