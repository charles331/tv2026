import type { ReactElement } from 'react'
import { useConnections } from '../lib/connections'
import { FocusButton } from './ui'

/**
 * Compact source-scope switcher (`Master` / each `Child` / `Mix`) shown in the
 * toolbar of Films, Séries, Direct and Search screens.
 *
 * Hidden completely when only 1 connection exists so single-account users see
 * zero extra chrome.
 */
export function SourceScopeBar({ className = '' }: { className?: string }): ReactElement | null {
  const { connections, hasMultiple, scope, setScope } = useConnections()
  if (!hasMultiple) return null

  const master = connections.find((c) => c.isMaster) ?? connections[0]
  const children = connections.filter((c) => !c.isMaster)

  const pillClass = (active: boolean): string =>
    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ' +
    (active
      ? 'bg-accent text-white shadow-sm'
      : 'text-gray-300 hover:bg-white/[0.08] hover:text-white')

  return (
    <div
      className={
        'inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-white/10 bg-surface-sunken p-1 ' +
        className
      }
      role="group"
      aria-label="Source IPTV active"
    >
      <FocusButton
        type="button"
        onClick={() => setScope('master')}
        className={pillClass(scope === 'master')}
        aria-pressed={scope === 'master'}
        title={`Connexion principale : ${master?.name ?? 'Principal'}`}
      >
        ★ {master?.name ?? 'Principal'}
      </FocusButton>
      {children.map((c) => (
        <FocusButton
          key={c.id}
          type="button"
          onClick={() => setScope(c.id)}
          className={pillClass(scope === c.id)}
          aria-pressed={scope === c.id}
          title={`Connexion secondaire : ${c.name}`}
        >
          {c.name}
        </FocusButton>
      ))}
      <FocusButton
        type="button"
        onClick={() => setScope('mix')}
        className={pillClass(scope === 'mix')}
        aria-pressed={scope === 'mix'}
        title="Fusionner Master + connexions secondaires incluses dans le Mix"
      >
        Mix
      </FocusButton>
    </div>
  )
}

/**
 * Subtle badge identifying items coming from a secondary (Child) IPTV source.
 * Never rendered for Master items or when only 1 connection exists.
 */
export function SourceBadge({
  sourceId,
  className = ''
}: {
  sourceId?: string
  className?: string
}): ReactElement | null {
  const { childLabel } = useConnections()
  const label = childLabel(sourceId)
  if (!label) return null
  return (
    <span
      className={
        'inline-flex max-w-[110px] items-center truncate rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200 ring-1 ring-sky-400/30 backdrop-blur ' +
        className
      }
      title={`Source : ${label}`}
    >
      {label}
    </span>
  )
}
