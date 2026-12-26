/** L'heure pour ce qui avance à l'écran : une seule horloge, lente, pour toute la page. */
import { useSyncExternalStore } from 'react'

const TICK_MS = 30_000

const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

/** L'heure en secondes, par paliers de 30 s. */
export function clockSecs(): number {
  return (Math.floor(Date.now() / TICK_MS) * TICK_MS) / 1000
}

/** La minuterie ne tourne que tant que quelqu'un regarde. */
export function subscribeClock(listener: () => void): () => void {
  listeners.add(listener)
  timer ??= setInterval(() => listeners.forEach((run) => run()), TICK_MS)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    clearInterval(timer)
    timer = undefined
  }
}

export function useClock(): number {
  return useSyncExternalStore(subscribeClock, clockSecs, clockSecs)
}

/** L'avancement d'un programme, de 0 à 1, ou `null` si ses heures n'en donnent pas. */
export function programmeProgress(
  { startSecs, endSecs }: { startSecs: number; endSecs: number },
  atSecs: number
): number | null {
  const duration = endSecs - startSecs
  if (!(duration > 0)) return null
  return Math.min(1, Math.max(0, (atSecs - startSecs) / duration))
}
