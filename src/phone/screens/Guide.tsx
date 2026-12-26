/** « Guide TV » : chercher un programme en cours ou à venir, et ouvrir sa chaîne. */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import type {
  FavoriteEntry,
  FavoritesResponse,
  GuideHit,
  GuideSearchResponse
} from '@shared/types/phoneApi'
import { IconSearch, IconX } from '@renderer/components/ui/icons'
import { ProgressBar } from '@renderer/components/ui/ProgressBar'
import { programmeProgress, useClock } from '../lib/clock'
import { fmtSlot } from '../lib/format'
import { isLiked } from '../lib/home'
import { usePageData } from '../lib/pageData'
import { startRefresh } from '../lib/refresh'
import { usePhone } from '../lib/store'
import { Button, IconButton } from '../ui/Button'
import { Chips } from '../ui/Chips'
import { LiveRow } from '../ui/LiveRow'
import { PageState } from '../ui/PageState'
import { Block } from '../ui/Rail'
import { Empty } from '../ui/States'

const SHORTCUTS = ['Ce soir', 'TF1', 'M6', 'Arte', 'Football', 'Film', 'Journal'].map((value) => ({
  value,
  label: value
}))
const MIN_QUERY = 2
/** Le PC met parfois son guide à jour avant de répondre. */
const TIMEOUT_MS = 65_000

/** La recherche en cours, retrouvée en revenant. */
let kept = ''

export function setGuideQuery(q: string): void {
  kept = q
}

export function Guide(): ReactElement {
  const [text, setText] = useState(kept)
  const [query, setQuery] = useState(kept.trim())
  const change = (next: string, now = false): void => {
    kept = next
    setText(next)
    if (now) setQuery(next.trim())
  }
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [text])

  return (
    <>
      <form
        className="mx-4 mb-2.5 flex min-h-[52px] items-center gap-2.5 rounded-full bg-surface-overlay pr-1.5 pl-[18px] focus-within:ring-2 focus-within:ring-accent"
        onSubmit={(e) => {
          e.preventDefault()
          change(text, true)
          ;(document.activeElement as HTMLElement).blur()
        }}
      >
        <IconSearch size={22} strokeWidth={2} className="flex-none text-gray-300" />
        <input
          type="search"
          enterKeyHint="search"
          aria-label="Chercher un programme"
          placeholder="Programme ou chaîne…"
          value={text}
          onChange={(e) => change(e.target.value)}
          className="h-11 min-w-0 flex-1 bg-transparent text-base focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <IconButton label="Effacer" onClick={() => change('', true)}>
            <IconX size={20} />
          </IconButton>
        )}
      </form>
      <Chips
        label="Recherches proposées"
        options={SHORTCUTS}
        value={text}
        onChange={(value) => change(value, true)}
      />
      {query.length < MIN_QUERY ? (
        <Empty>Cherche un programme, un match ou une chaîne, ou touche « Ce soir ».</Empty>
      ) : (
        <Results query={query} />
      )}
    </>
  )
}

function Results({ query }: { query: string }): ReactElement {
  const source = usePhone((s) => (s.server ? s.sourceScope : null))
  const { data, error, retry } = usePageData<GuideSearchResponse>(
    `guide:${source}:${query.toLowerCase()}`,
    '/api/guide/search',
    source === null ? null : { q: query, source },
    TIMEOUT_MS
  )
  const favorites = usePageData<FavoritesResponse>('favorites', '/api/favorites')
  // Redessine à mesure que les programmes finissent et commencent.
  useClock()

  // Un guide mis à jour change les réponses.
  const updatedAt = usePhone((s) => s.refresh?.finishedAt ?? null)
  const seen = useRef(updatedAt)
  useEffect(() => {
    if (updatedAt === null || updatedAt === seen.current) return
    seen.current = updatedAt
    retry()
  }, [updatedAt, retry])

  if (!data) return <PageState error={error} onRetry={retry} />
  if (data.guideProgrammes === 0) return <NoGuide />
  const now = Date.now() / 1000
  const hits = data.hits.filter((hit) => hit.endSecs > now)
  const size = (
    <p className="px-4 py-3 text-center text-[13px] text-gray-400">
      {data.guideProgrammes.toLocaleString('fr-FR')} programmes dans le guide.
    </p>
  )
  if (hits.length === 0) {
    return (
      <>
        <Empty>Aucun programme pour « {query} ».</Empty>
        {size}
      </>
    )
  }
  const liked = favorites.data?.live ?? null
  const groups = [
    { title: 'En cours', hits: hits.filter((hit) => hit.startSecs <= now) },
    { title: 'À venir', hits: hits.filter((hit) => hit.startSecs > now) }
  ]
  return (
    <div>
      {groups.map(
        (group) =>
          group.hits.length > 0 && (
            <Block key={group.title} title={group.title}>
              {group.hits.map((hit) => (
                <Programme
                  key={`${hit.startSecs}:${hit.title}:${hit.channels[0]?.sourceId}:${hit.channels[0]?.id}`}
                  hit={hit}
                  onAir={group.title === 'En cours'}
                  favorites={liked}
                />
              ))}
            </Block>
          )
      )}
      {data.truncated && (
        <p className="px-4 py-3 text-center text-[13px] text-gray-400">
          D’autres programmes existent : précise ta recherche.
        </p>
      )}
      {size}
    </div>
  )
}

function Programme({
  hit,
  onAir,
  favorites
}: {
  hit: GuideHit
  onAir: boolean
  favorites: FavoriteEntry[] | null
}): ReactElement {
  const now = useClock()
  const progress = onAir ? programmeProgress(hit, now) : null
  return (
    <article className="border-t border-gray-800 pt-3 pb-1 first-of-type:border-t-0">
      <div className="px-4">
        <h3 className="text-[15px] leading-[1.35] font-bold wrap-anywhere">{hit.title}</h3>
        <p className="text-[13px] text-amber-300">{fmtSlot(hit.startSecs, hit.endSecs, now)}</p>
        {hit.description && (
          <p className="mt-0.5 line-clamp-2 text-[13px] wrap-anywhere text-gray-400">
            {hit.description}
          </p>
        )}
        {progress !== null && <ProgressBar value={progress} className="mt-2 h-1! bg-gray-800!" />}
      </div>
      {hit.channels.map(({ id, sourceId, sourceName, title, image }) => {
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
          <LiveRow key={`${sourceId}:${id}`} entry={entry} favorite={isLiked(entry, favorites)} />
        )
      })}
    </article>
  )
}

/** Le PC n'a aucun programme : il peut aller les chercher. */
function NoGuide(): ReactElement {
  const running = usePhone((s) => Boolean(s.refresh?.running))
  const sending = usePhone((s) => s.refreshSending)
  return (
    <div className="flex flex-col items-center">
      <Empty>Aucun programme dans le guide.</Empty>
      <Button
        tone="secondary"
        disabled={running || sending}
        onClick={() => void startRefresh('guide')}
      >
        {running ? 'Mise à jour en cours…' : 'Mettre à jour le guide'}
      </Button>
    </div>
  )
}
