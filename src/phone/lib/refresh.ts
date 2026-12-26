/** La mise à jour du catalogue, lancée d'ici. Le direct en donne l'avancement. */
import type { RefreshState, RefreshTarget } from '@shared/types/phoneApi'
import { api } from './api'
import { fmtClock } from './format'
import { applyRefresh, loadState, phoneStore } from './store'

/** Une seule demande à la fois, d'où qu'elle parte. */
export async function startRefresh(target: RefreshTarget): Promise<void> {
  const before = phoneStore.get()
  if (before.refreshSending || before.refresh?.running) return
  phoneStore.set({ refreshSending: true })
  try {
    const { refresh } = await api.post<{ refresh?: RefreshState }>('/api/refresh', { target })
    // Le direct a pu parler avant cette réponse : il a raison.
    if (refresh && phoneStore.get().refresh === before.refresh) applyRefresh(refresh)
  } catch (e) {
    phoneStore.set({ toast: (e as Error).message })
    // Refusée, par exemple parce qu'une autre tourne : voir où le PC en est.
    void loadState()
  } finally {
    phoneStore.set({ refreshSending: false })
  }
}

/** « à 21:10 », « le 23/12 à 09:05 » ; `null` si le PC ne connaît pas l'heure. */
export function lastUpdate(finishedAt: number | null | undefined, now = Date.now()): string | null {
  if (!finishedAt) return null
  const at = new Date(finishedAt)
  const clock = `à ${fmtClock(finishedAt / 1000)}`
  if (at.toDateString() === new Date(now).toDateString()) return clock
  const two = (n: number): string => String(n).padStart(2, '0')
  return `le ${two(at.getDate())}/${two(at.getMonth() + 1)} ${clock}`
}
