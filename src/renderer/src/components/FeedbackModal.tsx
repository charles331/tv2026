import { useEffect, useState, type FormEvent, type ReactElement } from 'react'
import type { FeedbackCategory, SendFeedbackResponse } from '@shared/index'
import { setFocus } from '@noriginmedia/norigin-spatial-navigation'
import { api, describeError, unwrap } from '../lib/ipc'
import { FocusZone, useBackHandler, useReturnFocus } from '../lib/remote/focus'
import { Button, Field, FocusButton, FocusCheckbox, IconExternal, IconX, TextInput } from './ui'

const CATEGORIES: Array<{ id: FeedbackCategory; label: string }> = [
  { id: 'bug', label: '🐛 Bug' },
  { id: 'sync', label: '🔊 Décalage son/image' },
  { id: 'feature', label: '💡 Idée' },
  { id: 'other', label: '💬 Autre' }
]

/**
 * Voluntary user feedback modal (Windows & Ubuntu/Linux).
 * Submits to the free Cloudflare -> GitHub Issues relay without requiring a
 * GitHub account, and falls back to a pre-filled GitHub Issue link when offline.
 */
export function FeedbackModal({ onClose }: { onClose: () => void }): ReactElement {
  useReturnFocus()
  useBackHandler(onClose)

  const [category, setCategory] = useState<FeedbackCategory>('bug')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [includeLogs, setIncludeLogs] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<SendFeedbackResponse | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setFocus('feedback-cat-bug')
  }, [])

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (message.trim().length < 5) {
      setError('Veuillez décrire brièvement votre retour (5 caractères minimum).')
      return
    }
    setSending(true)
    setError(null)
    try {
      const outcome = unwrap(
        await api().logs.sendFeedback({
          category,
          title: title.trim() || undefined,
          message: message.trim(),
          includeLogs,
          source: 'app-pc'
        })
      )
      setResult(outcome)
    } catch (err) {
      setError(describeError(err))
    } finally {
      setSending(false)
    }
  }

  const handleCopyFallback = async (): Promise<void> => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.markdown)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Envoyer un retour"
    >
      <FocusZone
        focusKey="feedback-modal"
        boundary
        className="fade-in w-full max-w-lg rounded-2xl border border-white/10 bg-surface-raised p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Envoyer un retour</h2>
            <p className="mt-0.5 text-xs text-gray-400">
              Signalez un bug, un décalage son/image ou une idée — 100 % volontaire, aucun
              identifiant IPTV envoyé.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Fermer">
            <IconX size={16} />
          </Button>
        </div>

        {result ? (
          <div className="mt-5 space-y-4">
            {result.mode === 'relay' ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
                <p className="font-medium">
                  Merci ! Votre retour a bien été enregistré sur GitHub
                  {result.issueNumber ? ` (ticket #${result.issueNumber})` : ''}.
                </p>
                {result.issueUrl && (
                  <a
                    href={result.issueUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300 underline hover:text-emerald-100"
                  >
                    <IconExternal size={13} /> Voir le ticket sur GitHub
                  </a>
                )}
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
                <p className="font-medium">Rapport prêt à être envoyé sur GitHub</p>
                {result.relayError && (
                  <p className="text-xs text-amber-200/80">{result.relayError}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={result.fallbackUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover"
                  >
                    <IconExternal size={13} /> Ouvrir le ticket pré-rempli sur GitHub
                  </a>
                  <Button variant="secondary" size="sm" onClick={() => void handleCopyFallback()}>
                    {copied ? 'Rapport copié ✓' : 'Copier le rapport'}
                  </Button>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button variant="primary" onClick={onClose}>
                Fermer
              </Button>
            </div>
          </div>
        ) : (
          <form className="mt-4 space-y-4" onSubmit={(e) => void handleSubmit(e)}>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Catégorie">
              {CATEGORIES.map((c) => (
                <FocusButton
                  key={c.id}
                  focusKey={`feedback-cat-${c.id}`}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={
                    'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ' +
                    (category === c.id
                      ? 'bg-accent/25 text-accent-hover ring-1 ring-accent/50'
                      : 'bg-white/[0.06] text-gray-300 hover:bg-white/[0.12]')
                  }
                  aria-pressed={category === c.id}
                >
                  {c.label}
                </FocusButton>
              ))}
            </div>

            <Field label="Résumé (optionnel)">
              <TextInput
                type="text"
                maxLength={120}
                placeholder="Ex. Décalage son sur Direct TV Samsung après 10 min"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>

            <Field label="Description" hint="Expliquez ce qui s’est passé ou votre suggestion.">
              <textarea
                rows={4}
                maxLength={4000}
                required
                placeholder="Détaillez le contexte (chaîne/film, appareil utilisé, ce que vous avez fait)…"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-surface-sunken px-3 py-2 text-sm text-gray-100 placeholder-gray-500 focus:border-accent focus:outline-none"
              />
            </Field>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-gray-300">
              <FocusCheckbox
                className="mt-0.5 h-4 w-4 accent-accent"
                checked={includeLogs}
                onChange={(e) => setIncludeLogs(e.target.checked)}
              />
              <span>
                Joindre les 30 dernières lignes du journal technique (toutes les URLs, mots de
                passe et identifiants sont automatiquement masqués).
              </span>
            </label>

            {error && <p className="text-xs text-red-300">{error}</p>}

            <div className="flex justify-end gap-3 pt-1">
              <Button type="button" variant="ghost" onClick={onClose}>
                Annuler
              </Button>
              <Button type="submit" variant="primary" loading={sending}>
                Envoyer le retour
              </Button>
            </div>
          </form>
        )}
      </FocusZone>
    </div>
  )
}
