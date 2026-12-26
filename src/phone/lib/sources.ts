/** Les sources IPTV : la principale, les secondaires, ou toutes ensemble. */
import type { PhoneConnection } from '@shared/types/phoneApi'

export interface SourceChoice {
  /** La portée envoyée au PC : `master`, `mix`, ou l'id d'une secondaire. */
  value: string
  name: string
  kind: 'main' | 'secondary' | 'mix'
}

const ALL = 'Toutes les sources'

export function sourceChoices(connections: PhoneConnection[]): SourceChoice[] {
  const main = connections.find((c) => c.isMaster) ?? connections[0]
  if (!main) return []
  return [
    { value: 'master', name: main.name, kind: 'main' },
    ...connections
      .filter((c) => c !== main)
      .map((c): SourceChoice => ({ value: c.id, name: c.name, kind: 'secondary' })),
    { value: 'mix', name: ALL, kind: 'mix' }
  ]
}

/** La source en cours, dite dans le menu. */
export function sourceSummary(connections: PhoneConnection[], scope: string): string {
  const chosen = sourceChoices(connections).find((c) => c.value === scope)
  if (!chosen || chosen.kind !== 'main') return chosen?.name ?? ALL
  const others = connections.length - 1
  return `${chosen.name}, et ${others} secondaire${others > 1 ? 's' : ''}`
}
