/** La feuille des catégories d'une liste, avec une recherche quand elles sont nombreuses. */
import { useState, useSyncExternalStore, type ReactElement } from 'react'
import { catalogues, isChosen, type BrowseKind } from '../lib/browse'
import { matches } from '../lib/format'
import { useNav } from '../lib/nav'
import { usePhone } from '../lib/store'
import { Sheet, SheetRow } from '../ui/Sheet'
import { Empty } from '../ui/States'
import { ALL_CATEGORIES } from './Catalogue'

/** Au-delà, on propose de chercher. */
const SEARCH_FROM = 9

export function CategorySheet({ data }: { data?: unknown }): ReactElement {
  const list = catalogues[(data as { kind: BrowseKind }).kind]
  const noun = list.kind === 'live' ? 'chaîne' : 'titre'
  const { categories, filters } = useSyncExternalStore(list.subscribe, list.get, list.get)
  const { back } = useNav()
  const [query, setQuery] = useState('')
  const searchable = categories.length >= SEARCH_FROM
  const found = categories.filter((c) => matches(c.name, query))
  const connections = usePhone((s) => s.server?.connections ?? [])
  // Plusieurs sources : chaque ligne dit la sienne.
  const several = new Set(categories.map((c) => c.sourceId)).size > 1
  const sourceName = (id?: string): string | undefined =>
    several ? connections.find((c) => c.id === id)?.name : undefined
  const choose = (categoryId: string, categorySource = ''): void => {
    list.filter({ categoryId, categorySource })
    back()
  }

  return (
    <Sheet name="category" title="Catégorie">
      {/* La hauteur ne fond pas pendant la saisie : le champ resterait sous le clavier. */}
      <div className={searchable ? 'min-h-[55vh]' : undefined}>
        {searchable && (
          <div className="sticky top-0 bg-surface-raised px-4 py-2">
            <input
              type="search"
              aria-label="Chercher une catégorie"
              placeholder="Chercher une catégorie…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 w-full rounded-full bg-surface-overlay px-4 text-base"
            />
          </div>
        )}
        {!query && (
          <SheetRow
            title={ALL_CATEGORIES}
            selected={!filters.categoryId}
            onSelect={() => choose('')}
          />
        )}
        {found.map((category) => {
          const { id, sourceId, name, count } = category
          const size = count === null ? '' : `${count} ${noun}${count > 1 ? 's' : ''}`
          return (
            <SheetRow
              key={`${sourceId ?? ''}:${id}`}
              title={name}
              detail={[sourceName(sourceId), size].filter(Boolean).join(', ') || undefined}
              selected={isChosen(category, filters)}
              onSelect={() => choose(id, sourceId)}
            />
          )
        })}
        {found.length === 0 && <Empty>Aucune catégorie à ce nom.</Empty>}
      </div>
    </Sheet>
  )
}
