/** Quoi reprendre dans une série, et ce qu'on envoie pour le lire. */
import type {
  LibraryOther,
  LibrarySeries,
  ResumeItem,
  SeasonDetail,
  SeriesDetail,
  EpisodeDetail
} from '@shared/types/phoneApi'
import type { PlayRequest } from './launch'
import type { Route } from './nav'

/** La saison à ouvrir : en cours, sinon entamée, sinon celle après la dernière vue, sinon la première. */
export function pickSeason({ seasons }: SeriesDetail): number {
  const ongoing = seasons.find((s) => s.episodes.some((e) => e.resumeSecs > 0))
  const partly = seasons.find(
    (s) => s.episodes.some((e) => e.watched) && s.episodes.some((e) => !e.watched)
  )
  const lastSeen = seasons.reduce(
    (last, s, i) => (s.episodes.some((e) => e.watched) ? i : last),
    -1
  )
  const next = lastSeen >= 0 ? seasons[lastSeen + 1] : undefined

  return (ongoing ?? partly ?? next ?? seasons[0])?.seasonNumber ?? 1
}

/** Une saison touchée, avec celle qui était proposée à ce moment-là. */
export interface SeasonTap {
  season: number
  auto: number
}

/**
 * Ce que devient un appui à la première lecture neuve. Trouvé en revenant sur la
 * page (`carried`), il tombe si la reprise proposée a changé depuis ; fait depuis
 * qu'on y est, il reste.
 */
export function settleTap(
  tap: SeasonTap | undefined,
  carried: SeasonTap | undefined,
  series: SeriesDetail
): SeasonTap | undefined {
  if (!tap) return undefined
  const auto = pickSeason(series)
  if (tap === carried && tap.auto !== auto) return undefined
  return { season: tap.season, auto }
}

/** L'épisode commencé, sinon le premier non vu, sinon le premier. */
export function pickEpisode<E extends { resumeSecs: number; watched: boolean }>(season: {
  episodes: E[]
}): E | null {
  const { episodes } = season
  return (
    episodes.find((e) => e.resumeSecs > 0) ??
    episodes.find((e) => !e.watched) ??
    episodes[0] ??
    null
  )
}

export interface EpisodeProposal {
  season: number
  episode: EpisodeDetail | null
}

/** Ce que retient une visite de la fiche, avec son entrée d'historique. */
export interface SeriesVisit {
  tap?: SeasonTap
  /** L'épisode du choix habituel, et ceux en cours, à la première lecture. */
  usual?: number
  started?: number[]
}

/**
 * L'épisode que propose la fiche, et sa saison. `asked` : celui d'une reprise,
 * préféré au choix habituel tant qu'il existe. Fini, il laisse la place au
 * prochain non vu. Il cède à ce qui a été regardé depuis le début de la visite.
 */
export function proposeEpisode(
  series: SeriesDetail,
  asked?: number,
  { usual: usualThen, started }: SeriesVisit = {}
): EpisodeProposal {
  const season = pickSeason(series)
  const own = series.seasons.find((s) => s.seasonNumber === season)
  const usual: EpisodeProposal = { season, episode: own ? pickEpisode(own) : null }
  const all = series.seasons.flatMap(({ seasonNumber, episodes }) =>
    episodes.map((episode) => ({ season: seasonNumber, episode }))
  )
  const at = all.findIndex(({ episode }) => episode.id === asked)
  const found = all[at]
  if (!found) return usual

  const since = all.find(
    ({ episode: { id, resumeSecs } }) =>
      resumeSecs > 0 && id !== asked && started && !started.includes(id)
  )
  if (since) return since
  if (found.episode.resumeSecs > 0) return found
  if (found.episode.watched) {
    return all.slice(at + 1).find(({ episode }) => !episode.watched) ?? usual
  }
  return usualThen !== undefined && usual.episode?.id !== usualThen ? usual : found
}

/** La visite, à sa première lecture neuve. `carried` : l'appui trouvé en arrivant, voir `settleTap`. */
export function settleVisit(
  visit: SeriesVisit,
  carried: SeasonTap | undefined,
  series: SeriesDetail
): SeriesVisit {
  const tap = settleTap(visit.tap, carried, series)
  const usual = visit.usual ?? proposeEpisode(series).episode?.id
  return {
    ...(tap ? { tap } : {}),
    ...(usual === undefined ? {} : { usual }),
    started:
      visit.started ??
      series.seasons.flatMap((s) => s.episodes.filter((e) => e.resumeSecs > 0).map((e) => e.id))
  }
}

/**
 * La saison montrée, et l'épisode du grand bouton. Une saison touchée passe
 * devant ; `held` : celle déjà montrée, qu'une relecture ne change pas.
 */
export function openSeries(
  series: SeriesDetail,
  asked: number | undefined,
  visit: SeriesVisit,
  held?: number
): { season: SeasonDetail | undefined; episode: EpisodeDetail | null } {
  const proposal = proposeEpisode(series, asked, visit)
  const wanted = visit.tap?.season ?? held ?? proposal.season
  const season = series.seasons.find((s) => s.seasonNumber === wanted) ?? series.seasons[0]
  if (!season) return { season, episode: null }
  const episode = proposal.season === season.seasonNumber ? proposal.episode : pickEpisode(season)
  return { season, episode }
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** `S02E04` */
export const episodeCode = (season: number, episode: number): string =>
  `S${pad(season)}E${pad(episode)}`

/** La demande d'un élément d'une liste, avec la suite jusqu'à son dernier. */
function chain<T>(items: T[], index: number, request: (item: T) => PlayRequest): PlayRequest {
  return items
    .slice(index)
    .reduceRight<PlayRequest | undefined>(
      (next, item) => ({ ...request(item), ...(next ? { next } : {}) }),
      undefined
    )!
}

export function episodeRequest(
  series: SeriesDetail,
  season: SeasonDetail,
  index: number
): PlayRequest {
  const { id: seriesId, sourceId, title } = series
  return chain(season.episodes, index, (e: EpisodeDetail) => ({
    title: `${title} ${episodeCode(e.season, e.episodeNum)}`,
    startSecs: e.resumeSecs,
    payload: { type: 'episode', id: e.id, seriesId, ...(sourceId ? { sourceId } : {}) }
  }))
}

export function libraryEpisodeRequest(series: LibrarySeries, index: number): PlayRequest {
  return chain(series.episodes, index, (e) => ({
    title: e.title,
    startSecs: e.resumeSecs,
    payload: { type: 'library', id: e.libraryId }
  }))
}

export function openLibraryOther({ libraryId, title }: LibraryOther): PlayRequest {
  return { title, payload: { type: 'library', id: libraryId } }
}

/** Le PC ne résout un épisode que par sa série, sinon par son fichier. */
export const isPlayableResume = (item: ResumeItem): boolean =>
  item.kind !== 'series' || item.seriesId != null || item.libraryId != null

/** La page d'une reprise ; `null` pour ce qui se lance directement, voir `resumeRequest`. */
export function resumeRoute({ kind, id, seriesId, sourceId }: ResumeItem): Route | null {
  if (kind === 'movie') return { page: 'movie', id, sourceId }
  if (kind === 'series' && seriesId != null) {
    return { page: 'series', id: seriesId, sourceId, episodeId: id }
  }
  return null
}

/** Lancer une reprise sans page : une chaîne, ou un épisode connu par son seul fichier. */
export function resumeRequest(item: ResumeItem): PlayRequest {
  const { kind, id, seriesId, sourceId, title, positionSecs, libraryId } = item
  const byFile = kind === 'series' && seriesId == null && libraryId != null
  return {
    title,
    ...(kind !== 'live' && positionSecs > 0 ? { startSecs: positionSecs } : {}),
    // Rangée sous la source de la reprise, la position n'est pas retrouvée par le fichier.
    ...(byFile && positionSecs > 0 ? { atSecs: positionSecs } : {}),
    payload: byFile
      ? { type: 'library', id: libraryId }
      : {
          type: kind === 'series' ? 'episode' : kind,
          id,
          ...(seriesId == null ? {} : { seriesId }),
          ...(sourceId ? { sourceId } : {})
        }
  }
}

/** « Titre - S01E02 - Le col » devient « Le col » : la série est déjà nommée. */
export function episodeName(title: string, series: string, episode: number): string {
  let name = title.trim()
  if (series && name.toLowerCase().startsWith(series.toLowerCase())) {
    const rest = name.slice(series.length)
    // « Titres croisés » ne commence pas par la série « Titre ».
    if (!/^[\p{L}\p{N}]/u.test(rest)) name = rest
  }
  name = name.replace(/^[\s\-–—:·]*(S\d+\s*E\d+)?[\s\-–—:·]*/i, '')
  return name || `Épisode ${episode}`
}
