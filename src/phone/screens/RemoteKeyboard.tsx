import { useState, type FormEvent, type ReactElement } from 'react'
import { api } from '../lib/api'
import { holdScreen, type RemoteScreen } from '../lib/remote'
import { phoneStore } from '../lib/store'
import { onScreen } from '../lib/target'

/** Le texte à chercher sur l'écran piloté, saisi avec le clavier du téléphone. */
export function RemoteKeyboard({
  screen,
  disabled,
  onDone
}: {
  screen: RemoteScreen
  disabled: boolean
  onDone: () => void
}): ReactElement {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const text = query.trim()
    if (!text || busy || disabled) return
    setBusy(true)
    holdScreen(screen)
    try {
      await api.post('/api/tv-search', { query: text, target: screen })
      phoneStore.set({
        toast: `Recherche envoyée ${screen === 'samsung' ? 'à la TV' : 'au PC'}`
      })
      onDone()
    } catch (error) {
      setBusy(false)
      phoneStore.set({ toast: (error as Error).message })
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex min-h-[66px] items-center gap-2">
      {/* 16 px : en dessous, iOS zoome sur la page. */}
      <input
        autoFocus
        type="search"
        enterKeyHint="send"
        autoComplete="off"
        maxLength={120}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label={`Texte à chercher ${onScreen(screen)}`}
        placeholder={`Chercher ${onScreen(screen)}…`}
        className="h-12 min-w-0 flex-1 rounded-xl bg-surface-overlay px-3.5 text-base"
      />
      <button
        type="submit"
        disabled={busy || disabled || !query.trim()}
        className="h-12 flex-none rounded-xl bg-accent px-4 font-bold text-accent-fg active:bg-accent-hover disabled:opacity-60"
      >
        Envoyer
      </button>
    </form>
  )
}
