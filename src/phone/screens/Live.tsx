/** « Direct » : les chaînes favorites, toutes les chaînes, et le guide des programmes. */
import { useEffect, useState, type ReactElement } from 'react'
import type { ChannelItem, FavoriteEntry, FavoritesResponse } from '@shared/types/phoneApi'
import { Spinner } from '@renderer/components/ui/Spinner'
import { catalogues, isChosen, SORTS } from '../lib/browse'
import { titleKey } from '../lib/format'
import { isLiked } from '../lib/home'
import { useNav } from '../lib/nav'
import { usePageData } from '../lib/pageData'
import { loadState, usePhone } from '../lib/store'
import { channelKey, useLiveNow, useVisibleChannels } from '../lib/useLiveNow'
import { BackToTop } from '../ui/BackToTop'
import { CategoryButton, SortSelect } from '../ui/CategoryButton'
import { Chips } from '../ui/Chips'
import { LiveRow } from '../ui/LiveRow'
import { PageState } from '../ui/PageState'
import { Empty, ErrorState } from '../ui/States'
import { WindowedGrid } from '../ui/WindowedGrid'
import { ALL_CATEGORIES, useBrowseList } from './Catalogue'
import { Guide } from './Guide'

export type LiveTab = 'favorites' | 'all' | 'guide'

const TABS: readonly { value: LiveTab; label: string }[] = [
  { value: 'favorites', label: 'Favorites' },
  { value: 'all', label: 'Toutes' },
  { value: 'guide', label: 'Guide TV' }
]

/** L'onglet choisi, retrouvé en revenant ; `null` : pas encore décidé. */
let chosen: LiveTab | null = null
export const chooseLiveTab = (tab: LiveTab): void => void (chosen = tab)

export function Live(): ReactElement {
  const favorites = usePageData<FavoritesResponse>('favorites', '/api/favorites')
  const guide = usePhone((s) => s.server?.guideAvailable !== false)
  const [tab, setTab] = useState(chosen)
  const choose = (next: LiveTab): void => {
    chooseLiveTab(next)
    setTab(next)
  }
  // Sans favorite, on s'ouvre sur toutes les chaînes ; ensuite on ne bouge plus.
  const first: LiveTab | null = favorites.data
    ? favorites.data.live.length > 0
      ? 'favorites'
      : 'all'
    : null
  useEffect(() => {
    if (tab === null && first) choose(first)
  }, [tab, first])
  const shown = tab ?? first ?? 'favorites'

  return (
    <>
      <Chips
        label="Direct"
        options={guide ? TABS : TABS.slice(0, 2)}
        value={shown}
        onChange={choose}
      />
      {shown === 'guide' ? (
        <Guide />
      ) : shown === 'all' ? (
        <AllChannels favorites={favorites.data?.live ?? null} />
      ) : favorites.data ? (
        <FavoriteChannels entries={favorites.data.live} />
      ) : (
        <PageState error={favorites.error} onRetry={favorites.retry} />
      )}
    </>
  )
}

function FavoriteChannels({ entries }: { entries: FavoriteEntry[] }): ReactElement {
  const [list, visible] = useVisibleChannels()
  const programmes = useLiveNow(visible)
  if (entries.length === 0) {
    return <Empty>Aucune chaîne favorite. Dans « Toutes », touche l’étoile d’une chaîne.</Empty>
  }
  return (
    <div ref={list}>
      {entries.map((entry) => (
        <LiveRow
          key={titleKey(entry)}
          entry={entry}
          favorite
          now={programmes.get(channelKey(entry))}
          even
        />
      ))}
    </div>
  )
}

/** `favorites` à `null` : pas encore connues, aucune étoile. */
function AllChannels({ favorites }: { favorites: FavoriteEntry[] | null }): ReactElement {
  const list = catalogues.live
  const { filters, data, categories, loading, error } = useBrowseList(list)
  const { openSheet } = useNav()
  const stateError = usePhone((s) => (s.server ? null : s.stateError))
  const [rows, visible] = useVisibleChannels()
  const programmes = useLiveNow(visible)
  const items = (data?.items ?? []) as ChannelItem[]

  return (
    <>
      <div className="flex gap-2 px-4 pb-1.5 max-[359px]:flex-wrap">
        <CategoryButton
          label={categories.find((c) => isChosen(c, filters))?.name ?? ALL_CATEGORIES}
          onClick={() => openSheet('category', { kind: 'live' })}
        />
        <SortSelect
          options={SORTS.live}
          value={filters.sort}
          onChange={(sort) => list.filter({ sort })}
        />
      </div>
      <div ref={rows}>
        {!data ? (
          stateError ? (
            <ErrorState message={stateError} onRetry={() => void loadState()} />
          ) : (
            <PageState error={error ?? undefined} onRetry={list.retry} />
          )
        ) : items.length === 0 ? (
          <Empty>
            {filters.categoryId
              ? 'Aucune chaîne dans cette catégorie.'
              : 'Aucune chaîne. Mets le catalogue à jour depuis le menu.'}
          </Empty>
        ) : (
          <>
            <WindowedGrid
              items={items}
              itemKey={(item) => titleKey({ kind: 'live', ...item })}
              className="flex flex-col"
              onNearEnd={list.more}
            >
              {({ id, sourceId, sourceName, title, image, number }) => {
                const entry: FavoriteEntry = {
                  kind: 'live',
                  id,
                  sourceId,
                  sourceName,
                  title,
                  image,
                  available: true
                }
                return (
                  <LiveRow
                    entry={entry}
                    number={number}
                    favorite={isLiked(entry, favorites)}
                    now={programmes.get(channelKey(entry))}
                    even
                  />
                )
              }}
            </WindowedGrid>
            {error && <ErrorState message={error} onRetry={list.retry} />}
            {loading && (
              <div
                role="status"
                aria-label="Chargement de la suite"
                className="flex justify-center py-6 text-gray-400"
              >
                <Spinner size={24} />
              </div>
            )}
            <BackToTop />
          </>
        )}
      </div>
    </>
  )
}
