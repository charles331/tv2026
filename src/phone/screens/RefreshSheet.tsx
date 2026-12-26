/** « Mettre à jour le catalogue » : tout, ou un type à la fois. */
import { useState, type ReactElement } from 'react'
import { Spinner } from '@renderer/components/ui/Spinner'
import type { RefreshTarget } from '@shared/types/phoneApi'
import { useNav } from '../lib/nav'
import { lastUpdate, startRefresh } from '../lib/refresh'
import { usePhone } from '../lib/store'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'

const TARGETS: { target: RefreshTarget; label: string }[] = [
  { target: 'all', label: 'Tout mettre à jour' },
  { target: 'movie', label: 'Films' },
  { target: 'series', label: 'Séries' },
  { target: 'live', label: 'Direct' },
  { target: 'guide', label: 'Guide TV' }
]
/** Au-delà, la page a défilé : les nouveautés sont plus haut. */
const SCROLLED_PX = 200

/** La mise à jour dont on a déjà montré les nouveautés. */
let seen: number | null = null

export function RefreshSheet(): ReactElement {
  const nav = useNav()
  const refresh = usePhone((s) => s.refresh)
  const sending = usePhone((s) => s.refreshSending)
  const noGuide = usePhone((s) => s.server?.guideAvailable === false)
  const running = Boolean(refresh?.running)
  const finishedAt = running ? null : (refresh?.finishedAt ?? null)
  const ended = lastUpdate(finishedAt)
  const [scrolled] = useState(() => nav.current().scrollTop > SCROLLED_PX)
  const offerTop = scrolled && finishedAt !== null && finishedAt !== seen && refresh?.summary

  /** La liste s'est déjà relue sans bouger : il ne reste qu'à remonter la voir. */
  const showTop = (): void => {
    seen = finishedAt
    const off = nav.subscribe(() => {
      if (nav.current().sheet) return
      off()
      const main = document.querySelector('main')
      if (main) main.scrollTop = 0
    })
    nav.back()
  }

  return (
    <Sheet name="refresh" title="Mettre à jour le catalogue">
      <div className="flex flex-col gap-3 px-5 pt-1">
        <div role="status" className="flex flex-col gap-1 text-sm wrap-anywhere">
          {running && (
            <p className="flex items-center gap-2 font-semibold">
              <Spinner size={18} />
              {refresh?.step ?? 'Mise à jour en cours…'}
            </p>
          )}
          {!running && refresh?.summary && <p className="text-emerald-400">{refresh.summary}</p>}
          {!running && refresh?.error && <p className="text-amber-300">{refresh.error}</p>}
          {ended && <p className="text-gray-400">Terminée {ended}</p>}
        </div>
        {offerTop && <Button onClick={showTop}>Actualiser</Button>}
        <div className="grid grid-cols-2 gap-2">
          {TARGETS.map(({ target, label }) => {
            const current = running && refresh?.target === target
            return (
              <Button
                key={target}
                tone={target === 'all' && !offerTop ? 'primary' : 'secondary'}
                disabled={running || sending || (target === 'guide' && noGuide)}
                aria-label={current ? `${label}, en cours` : undefined}
                className={target === 'all' ? 'col-span-2' : undefined}
                onClick={() => void startRefresh(target)}
              >
                {current && <Spinner size={18} />}
                {label}
              </Button>
            )
          })}
        </div>
      </div>
    </Sheet>
  )
}
