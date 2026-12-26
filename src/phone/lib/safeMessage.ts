import { ApiError } from './api'

/**
 * Le message d'un refus, écrit pour l'utilisateur. Une panne du PC (500 et plus,
 * ou une erreur venue d'ailleurs) rend `fallback` : rien d'interne ne s'affiche.
 */
export function safeMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.status >= 400 && error.status < 500
    ? error.message
    : fallback
}
