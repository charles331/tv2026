import { useEffect, useState, type ReactElement } from 'react'
import { displayName } from '@shared/displayName'
import type {
  FavoriteItem,
  SeriesCategory,
  SeriesStream,
  VodCategory,
  WatchProgress
} from '@shared/index'
import { api, unwrap } from '../../lib/ipc'
import { useAsync, useDebounced } from '../../lib/hooks'
import { useFavorites, FAVORITES_CATEGORY_ID } from '../../lib/favorites'
import { useConnections } from '../../lib/connections'
import { SourceScopeBar } from '../../components/SourceScopeBar'
import { FavoritesView } from '../favorites/FavoritesView'
import { useProgress, CONTINUE_CATEGORY_ID } from '../../lib/progress'
import { ContinueView } from '../progress/ContinueView'
import {
  Button,
  TextInput,
  IconSearch,
  IconRefresh,
  IconTv,
  LoadingState,
  EmptyState,
  ErrorState,
  SelectMenu
} from '../../components/ui'
import { FocusZone, useFocusWhenReady } from '../../lib/remote/focus'
import { CategorySidebar } from '../catalog/CategorySidebar'
import { SeriesGrid } from './SeriesGrid'
import { useSeriesFeed } from './useSeriesFeed'

type SortBy = 'name' | 'lastModified' | 'rating' | 'year'

const SORT_OPTIONS: { value: `${SortBy}:${'asc' | 'desc'}`; label: string }[] = [
  { value: 'lastModified:desc', label: 'Récemment mises à jour' },
  { value: 'name:asc', label: 'Titre (A→Z)' },
  { value: 'rating:desc', label: 'Mieux notées' },
  { value: 'year:desc', label: 'Plus récentes' }
]

/** Adapt SeriesCategory[] to the (structurally compatible) sidebar shape. */
function toSidebarCategories(cats: SeriesCategory[]): VodCategory[] {
  return cats.map((c) => ({
    categoryId: c.categoryId,
    categoryName: c.categoryName,
    parentId: c.parentId,
    streamCount: c.seriesCount
  }))
}

/** Build a minimal SeriesStream from a favorite snapshot (to open the detail). */
function favToSeries(f: FavoriteItem): SeriesStream {
  return {
    sourceId: f.sourceId,
    seriesId: f.itemId,
    name: f.name,
    cover: f.image,
    rating: null,
    categoryId: f.categoryId ?? '',
    year: null,
    lastModified: null,
    plot: null,
    genre: null
  }
}

export function SeriesScreen({
  onSelectSeries,
  onResume,
  onGoToSettings,
  initialQuery = ''
}: {
  onSelectSeries: (series: SeriesStream) => void
  /** Resume an episode started earlier ("Reprendre"). */
  onResume: (item: WatchProgress) => void
  onGoToSettings: () => void
  /** Query to start with ("Tout voir" from the global search). */
  initialQuery?: string
}): ReactElement {
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [rawQuery, setRawQuery] = useState(initialQuery)
  const query = useDebounced(rawQuery, 300)
  const [sort, setSort] = useState<`${SortBy}:${'asc' | 'desc'}`>('lastModified:desc')
  const [sortBy, sortDir] = sort.split(':') as [SortBy, 'asc' | 'desc']

  const favorites = useFavorites()
  const { scope } = useConnections()
  const isFavorites = categoryId === FAVORITES_CATEGORY_ID
  // "Reprendre": started but not finished. Like Favoris, it is a list of its
  // own (no catalogue query, no search / sort).
  const inProgressCount = useProgress().inProgress('series').length
  const isContinue = categoryId === CONTINUE_CATEGORY_ID
  const isPinned = isFavorites || isContinue

  useEffect(() => {
    setCategoryId((prev) =>
      prev === FAVORITES_CATEGORY_ID || prev === CONTINUE_CATEGORY_ID ? prev : null
    )
  }, [scope])

  const categoriesState = useAsync<SeriesCategory[]>(
    () => api().series.listCategories(scope).then(unwrap),
    [scope]
  )

  const feed = useSeriesFeed({
    categoryId: isPinned ? null : categoryId,
    query: isPinned ? '' : query,
    sortBy,
    sortDir,
    sourceScope: scope
  })

  // Remote control: once the first page is there, the grid takes the selection.
  useFocusWhenReady('series-grid', !isPinned && feed.items.length > 0, 'screen-series')

  const isSearching = query.trim().length > 0
  const selectedCategoryName =
    categoryId == null
      ? 'Toutes les séries'
      : (categoriesState.data?.find((c) => c.categoryId === categoryId)?.categoryName ??
        'Catégorie')

  return (
    <div className="flex h-full">
      <CategorySidebar
        focusKey="series-categories"
        contentFocusKey="series-grid"
        categories={toSidebarCategories(categoriesState.data ?? [])}
        loading={categoriesState.loading}
        error={categoriesState.error}
        selectedId={categoryId}
        onSelect={(id) => {
          // Picking a category starts a new browse: drop the search text.
          setCategoryId(id)
          setRawQuery('')
        }}
        allLabel="Toutes les séries"
        favoritesCount={favorites.count('series')}
        pinned={
          inProgressCount > 0 || isContinue
            ? [{ id: CONTINUE_CATEGORY_ID, label: '▶ Reprendre', count: inProgressCount }]
            : []
        }
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <FocusZone
          focusKey="series-toolbar"
          className="flex flex-wrap items-center gap-3 border-b border-white/10 px-5 py-3"
        >
          <div className="relative max-w-md flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">
              <IconSearch size={16} />
            </span>
            <TextInput
              className="pl-9"
              clearOnBack
              placeholder="Rechercher une série…"
              value={rawQuery}
              onChange={(e) => setRawQuery(e.target.value)}
              disabled={isPinned}
            />
          </div>
          <SourceScopeBar />
          <SelectMenu
            focusKey="series-sort"
            value={sort}
            options={SORT_OPTIONS}
            onChange={setSort}
            disabled={isPinned}
            title="Trier"
          />
        </FocusZone>

        <div className="flex items-center justify-between px-5 pt-3 text-sm text-gray-400">
          <span>
            {isFavorites ? (
              <>
                <span className="text-gray-200">★ Favoris</span>
                <span className="ml-2 text-gray-600">· {favorites.count('series')} séries</span>
              </>
            ) : isContinue ? (
              <>
                <span className="text-gray-200">▶ Reprendre</span>
                <span className="ml-2 text-gray-600">· {inProgressCount} épisodes</span>
              </>
            ) : isSearching ? (
              <>
                Résultats pour « <span className="text-gray-200">{query.trim()}</span> »
              </>
            ) : (
              <span className="text-gray-200">{displayName(selectedCategoryName)}</span>
            )}
            {!isPinned && !feed.loading && !feed.error && (
              <span className="ml-2 text-gray-600">· {feed.total} séries</span>
            )}
          </span>
        </div>

        <div className="min-h-0 flex-1 px-4 pb-2 pt-2">
          {isFavorites ? (
            <FavoritesView kind="series" onActivate={(f) => onSelectSeries(favToSeries(f))} />
          ) : isContinue ? (
            <ContinueView kind="series" onResume={onResume} />
          ) : feed.loading ? (
            <LoadingState label="Chargement des séries…" />
          ) : feed.error ? (
            <ErrorState message={feed.error} onRetry={feed.reload} retryLabel="Réessayer" />
          ) : feed.items.length === 0 ? (
            isSearching ? (
              <EmptyState
                icon={<IconSearch size={36} />}
                title="Aucun résultat"
                description={`Aucune série ne correspond à « ${query.trim()} ».`}
              />
            ) : (
              <EmptyState
                icon={<IconTv size={36} />}
                title="Aucune série"
                description="Le cache local est vide. Lancez un rafraîchissement des séries depuis les Réglages."
                action={
                  <Button
                    variant="primary"
                    icon={<IconRefresh size={16} />}
                    onClick={onGoToSettings}
                  >
                    Aller aux Réglages
                  </Button>
                }
              />
            )
          ) : (
            <SeriesGrid
              items={feed.items}
              total={feed.total}
              loadingMore={feed.loadingMore}
              hasMore={feed.hasMore}
              onLoadMore={feed.loadMore}
              onSelect={onSelectSeries}
              focusKey="series-grid"
            />
          )}
        </div>
      </div>
    </div>
  )
}
