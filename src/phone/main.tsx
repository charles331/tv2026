import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startEvents } from './lib/events'
import { phonePlayer } from './lib/launch'
import { nav } from './lib/nav'
import { loadState, phoneStore } from './lib/store'
import './styles.css'

const events = startEvents({
  createSource: (url) => new EventSource(url),
  now: Date.now,
  onReconnect: (quiet) => void loadState(quiet),
  isHidden: () => document.hidden
})
void loadState()

/** Au retour sur la page : le direct peut être mort, et l'état a pu changer. */
function onForeground(): void {
  if (document.hidden) return
  events.wake()
  void loadState()
}
document.addEventListener('visibilitychange', onForeground)
window.addEventListener('pageshow', onForeground)
/** Rechargée ou fermée par le téléphone, la page se rouvre à la même hauteur. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) nav.save()
})
window.addEventListener('pagehide', () => {
  nav.save()
  phonePlayer.leave()
})
window.addEventListener('online', onForeground)
window.addEventListener('offline', () => phoneStore.set({ connected: false }))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
