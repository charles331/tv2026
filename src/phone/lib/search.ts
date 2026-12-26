/**
 * La recherche : une demande après une courte pause dans la saisie, et seule la
 * réponse de la dernière question compte. Ses résultats vivent hors de React, on
 * les retrouve en revenant d'une fiche.
 */
import type {
  FavoriteEntry,
  FavoritesResponse,
  ResumeItem,
  SearchResponse
} from '@shared/types/phoneApi'
import { api } from './api'
import type { BrowseFilters } from './browse'
import { matches, titleKey } from './format'
import type { Section } from './nav'
import type { ReadStorage, WriteStorage } from './target'

export type Scope = 'movie' | 'series' | 'live' | 'library' | 'all'

const SCOPES: Record<Section, Scope> = {
  home: 'all',
  movies: 'movie',
  series: 'series',
  live: 'live',
  mine: 'library'
}

/** On cherche d'abord dans la rubrique ouverte. */
export const scopeFor = (section: Section): Scope => SCOPES[section]

/** La langue et les sous-titres, pour les films et les séries. */
export type LanguageFilters = Pick<BrowseFilters, 'audio' | 'subFr'>

const ANY_LANGUAGE: LanguageFilters = { audio: '', subFr: false }

/** Les portées où la langue se choisit : le PC l'ignore ailleurs. */
export const hasLanguage = (scope: Scope): boolean =>
  scope === 'all' || scope === 'movie' || scope === 'series'

export type SearchParams = Record<'q' | 'scope' | 'page' | 'pageSize' | 'source', string> &
  Partial<Record<'audio' | 'subFr', string>>

export interface SearchView extends LanguageFilters {
  q: string
  scope: Scope
  source: string
  /** La réponse à cette question, pages suivantes comprises. */
  data: SearchResponse | null
  loading: boolean
  error: string | null
  /** La dernière page n'a plus rien apporté. */
  done: boolean
}

export interface Search {
  get(): SearchView
  subscribe(listener: () => void): () => void
  /** Un texte vide ne demande rien. La même question, déjà répondue, non plus. */
  set(q: string, scope: Scope, source?: string, language?: LanguageFilters): void
  /** La page suivante, dans une portée d'un seul type. */
  more(): void
  retry(): void
  clear(): void
}

export type SearchFetch = (params: SearchParams, signal: AbortSignal) => Promise<SearchResponse>

const TYPES = { movie: 'movies', series: 'series', live: 'live', library: 'library' } as const

/** Les deux pages d'un type à la suite, sans titre en double (source + id). */
function append<T extends { sourceId?: string; id?: number; libraryId?: number }>(
  before: T[],
  next: T[]
): T[] {
  const key = (i: T): string =>
    titleKey({ kind: '', sourceId: i.sourceId, id: i.libraryId ?? i.id! })
  const seen = new Set(before.map(key))
  return [...before, ...next.filter((i) => !seen.has(key(i)) && Boolean(seen.add(key(i))))]
}

export function createSearch({ fetch, delayMs }: { fetch: SearchFetch; delayMs: number }): Search {
  const listeners = new Set<() => void>()
  let view: SearchView = {
    q: '',
    scope: 'all',
    source: 'master',
    ...ANY_LANGUAGE,
    data: null,
    loading: false,
    error: null,
    done: false
  }
  /** La page dont la lecture a échoué. */
  let failed = 1
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | null = null

  const set = (patch: Partial<SearchView>): void => {
    view = { ...view, ...patch }
    listeners.forEach((listener) => listener())
  }
  const cancel = (): void => {
    clearTimeout(timer)
    request?.abort()
    request = null
  }

  async function read(page: number): Promise<void> {
    const controller = new AbortController()
    request = controller
    const { q, scope, source, audio, subFr } = view
    set({ loading: true, error: null })
    const pageSize = scope === 'all' ? 20 : 30
    let next: SearchResponse
    try {
      next = await fetch(
        {
          q,
          scope,
          source,
          page: String(page),
          pageSize: String(pageSize),
          ...(audio ? { audio } : {}),
          ...(subFr ? { subFr: '1' } : {})
        },
        controller.signal
      )
    } catch (e) {
      if (controller.signal.aborted) return
      failed = page
      // Une première page manquée ne laisse pas les résultats du texte d'avant.
      set({ loading: false, error: (e as Error).message, ...(page === 1 ? { data: null } : {}) })
      return
    }
    // Une autre question a été posée depuis.
    if (controller.signal.aborted) return
    const before = page > 1 ? view.data : null
    let done = false
    if (before && scope !== 'all') {
      const type = TYPES[scope]
      const items = append<object>(before[type], next[type])
      done = items.length === before[type].length
      next = { ...next, [type]: items } as SearchResponse
    }
    set({ data: next, loading: false, done })
  }

  /** La même question, tant qu'on la tape encore. */
  const ask = (patch: Partial<SearchView>): void => {
    cancel()
    set({ ...patch, loading: true, error: null, done: false })
    timer = setTimeout(() => void read(1), delayMs)
  }

  const clear = (): void => {
    cancel()
    set({ q: '', data: null, loading: false, error: null, done: false })
  }

  return {
    get: () => view,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    set(text, scope, source = view.source, language = ANY_LANGUAGE) {
      const q = text.trim()
      const { audio, subFr } = hasLanguage(scope) ? language : ANY_LANGUAGE
      // Ce qui, avec le texte, fait la question.
      const sameList =
        scope === view.scope &&
        source === view.source &&
        audio === view.audio &&
        subFr === view.subFr
      const next = { scope, source, audio, subFr }
      if (!q) {
        if (view.q) clear()
        if (!sameList) set(next)
        return
      }
      if (q === view.q && sameList && !view.error) return
      // Les résultats d'une autre portée, source ou langue n'ont plus de sens ;
      // ceux du texte d'avant restent affichés le temps de la réponse.
      ask({ q, ...next, data: sameList ? view.data : null })
    },
    more() {
      const { data, scope, loading, error, done } = view
      if (!data || loading || error || done || scope === 'all') return
      const type = TYPES[scope]
      if (data[type].length >= data.totals[type]) return
      void read(data.page + 1)
    },
    retry() {
      if (!view.error) return
      // L'échec d'une page suivante : on redemande celle-là.
      if (failed > 1) void read(failed)
      else ask({ data: null })
    },
    clear
  }
}

const createPageSearch = (): Search =>
  createSearch({
    delayMs: 300,
    fetch: (params, signal) => api.get<SearchResponse>('/api/search', params, { signal })
  })

/** Ce qu'on retrouve en revenant sur une page de recherche. */
export interface Visit extends LanguageFilters {
  search: Search
  text: string
  scope: Scope
  allSources: boolean
}

/** Une recherche par entrée d'historique ; les plus anciennes s'oublient. */
export function createVisits(make: () => Search, max = 5) {
  const visits = new Map<string, Visit>()
  return (pageId: string, scope: Scope): Visit => {
    let visit = visits.get(pageId)
    if (!visit) {
      visit = { search: make(), text: '', scope, allSources: false, ...ANY_LANGUAGE }
      visits.set(pageId, visit)
      if (visits.size > max) visits.delete(visits.keys().next().value!)
    }
    return visit
  }
}

export const searchVisit = createVisits(createPageSearch)

/** Les totaux de la portée demandée, et ceux des autres types. */
export function splitTotals(
  totals: SearchResponse['totals'],
  scope: Scope
): { here: number; elsewhere: number } {
  const all = totals.movies + totals.series + totals.live + totals.library
  const here = scope === 'all' ? all : totals[TYPES[scope]]
  return { here, elsewhere: all - here }
}

/**
 * Les reprises et les favoris qui portent ces mots, sans doublon (source + id) :
 * un titre commencé n'est pas répété dans les favoris.
 */
export function localMatches(
  q: string,
  favorites: FavoritesResponse | null,
  resume: ResumeItem[] | null
): { started: ResumeItem[]; favorites: FavoriteEntry[] } {
  const started = (resume ?? []).filter((item) => matches(item.title, q))
  // Une série se reprend par son épisode : on la compare par son propre id.
  const shown = new Set(
    started.map((i) =>
      titleKey({
        kind: i.kind,
        sourceId: i.sourceId,
        id: i.kind === 'series' ? (i.seriesId ?? i.id) : i.id
      })
    )
  )
  const all = favorites ? [...favorites.movies, ...favorites.series, ...favorites.live] : []
  return {
    started,
    favorites: all.filter((f) => !shown.has(titleKey(f)) && matches(f.title, q))
  }
}

const RECENT_KEY = 'tv2026_recent_q'
const RECENT_MAX = 6

/** Les recherches de ce téléphone, au même endroit que l'ancienne page. */
export function recentSearches(
  storage: ReadStorage & WriteStorage & { removeItem(key: string): void }
) {
  const list = (): string[] => {
    try {
      const raw: unknown = JSON.parse(storage.getItem(RECENT_KEY) ?? '[]')
      return Array.isArray(raw)
        ? raw.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX)
        : []
    } catch {
      return []
    }
  }
  return {
    list,
    add(text: string): void {
      const q = text.trim()
      if (!q) return
      const others = list().filter((x) => x.toLowerCase() !== q.toLowerCase())
      try {
        storage.setItem(RECENT_KEY, JSON.stringify([q, ...others].slice(0, RECENT_MAX)))
      } catch {
        // Stockage refusé : la recherche marche sans mémoire.
      }
    },
    clear(): void {
      try {
        storage.removeItem(RECENT_KEY)
      } catch {
        // Rien à oublier.
      }
    }
  }
}
