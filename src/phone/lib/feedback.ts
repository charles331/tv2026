/**
 * « Signaler un problème » : le texte en cours et son envoi, gardés hors de la
 * feuille pour survivre à sa fermeture.
 */
import { useSyncExternalStore } from 'react'
import type { FeedbackCategory, SendFeedbackResponse } from '@shared/types/feedback'
import { api } from './api'
import { nav } from './nav'
import { safeMessage } from './safeMessage'
import { phoneStore } from './store'

const MIN_LENGTH = 5
/** Le PC passe par un relai sur internet. */
const TIMEOUT_MS = 30_000

export type FeedbackResult =
  | { kind: 'sent'; issueNumber?: number; issueUrl?: string }
  /** Le relai n'a pas pris le retour : il reste le formulaire de GitHub. */
  | { kind: 'fallback'; url?: string }
  | { kind: 'error'; message: string }

export interface Feedback {
  category: FeedbackCategory
  title: string
  message: string
  /** Joindre le journal du PC. */
  logs: boolean
  sending: boolean
  result: FeedbackResult | null
}

let state: Feedback = {
  category: 'bug',
  title: '',
  message: '',
  logs: true,
  sending: false,
  result: null
}
const listeners = new Set<() => void>()

function set(patch: Partial<Feedback>): void {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const feedback = (): Feedback => state
export const useFeedback = (): Feedback => useSyncExternalStore(subscribe, feedback, feedback)

export function editFeedback(
  patch: Partial<Pick<Feedback, 'category' | 'title' | 'message' | 'logs'>>
): void {
  set({ ...patch, ...(state.result?.kind === 'error' ? { result: null } : {}) })
}

export const resetFeedbackResult = (): void => set({ result: null })

const link = (url: unknown): string | undefined =>
  typeof url === 'string' && url.startsWith('https://') ? url : undefined

/** Envoie le texte en cours, une fois à la fois. Il n'est vidé qu'une fois arrivé. */
export async function sendFeedback(): Promise<void> {
  if (state.sending) return
  const { category, title, message, logs } = state
  if (message.trim().length < MIN_LENGTH) {
    set({ result: { kind: 'error', message: `Écris au moins ${MIN_LENGTH} caractères.` } })
    return
  }
  set({ sending: true, result: null })
  let result: FeedbackResult
  try {
    const sent = await api.post<SendFeedbackResponse>(
      '/api/feedback',
      {
        category,
        title: title.trim(),
        message: message.trim(),
        includeLogs: logs,
        source: 'iphone-remote'
      },
      { timeoutMs: TIMEOUT_MS }
    )
    result =
      sent.mode === 'relay'
        ? { kind: 'sent', issueNumber: sent.issueNumber, issueUrl: link(sent.issueUrl) }
        : { kind: 'fallback', url: link(sent.fallbackUrl) }
  } catch (e) {
    result = {
      kind: 'error',
      message: safeMessage(
        e,
        'Le PC n’a pas répondu. Ton retour est peut-être parti : vérifie avant de le renvoyer. Ton texte est gardé.'
      )
    }
  }
  // Seulement ce qui est arrivé : ce qu'on a écrit pendant l'envoi reste.
  const unchanged = state.title === title && state.message === message
  set({
    sending: false,
    result,
    ...(result.kind === 'sent' && unchanged ? { title: '', message: '' } : {})
  })
  if (nav.current().sheet?.name !== 'feedback') {
    const failed = result.kind === 'error' ? result.message : 'Le retour n’est pas parti.'
    phoneStore.set({ toast: result.kind === 'sent' ? 'Retour envoyé, merci !' : failed })
  }
}
