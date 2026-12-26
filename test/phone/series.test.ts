import { describe, expect, it } from 'vitest'
import type {
  EpisodeDetail,
  LibraryOther,
  LibrarySeries,
  ResumeItem,
  SeasonDetail,
  SeriesDetail
} from '@shared/types/phoneApi'
import {
  episodeName,
  episodeRequest,
  libraryEpisodeRequest,
  openLibraryOther,
  pickEpisode,
  pickSeason,
  proposeEpisode,
  openSeries,
  settleTap,
  settleVisit,
  isPlayableResume,
  resumeRequest,
  resumeRoute,
  type SeriesVisit
} from '@phone/lib/series'

const ep = (id: number, over: Partial<EpisodeDetail> = {}): EpisodeDetail => ({
  id,
  season: 1,
  episodeNum: id % 100,
  title: `Épisode ${id}`,
  durationSecs: 3000,
  resumeSecs: 0,
  watched: false,
  local: false,
  queued: false,
  ...over
})
const season = (seasonNumber: number, episodes: EpisodeDetail[]): SeasonDetail => ({
  seasonNumber,
  name: null,
  episodes
})
const serie = (seasons: SeasonDetail[]): SeriesDetail => ({
  id: 3,
  sourceId: 'b',
  title: 'Titre',
  image: null,
  rating: null,
  year: null,
  genre: null,
  plot: null,
  favorite: false,
  seasons
})
const seen = { watched: true }

describe('choix de la saison et de l’épisode', () => {
  it('choisit la saison : en cours, puis entamée, puis suivante, puis première', () => {
    const ongoing = serie([
      season(1, [ep(101, seen), ep(102)]),
      season(2, [ep(201, { resumeSecs: 90 })])
    ])
    expect(pickSeason(ongoing)).toBe(2)
    const partly = serie([season(1, [ep(101, seen)]), season(2, [ep(201, seen), ep(202)])])
    expect(pickSeason(partly)).toBe(2)
    const after = serie([season(1, [ep(101, seen)]), season(2, [ep(201)]), season(3, [ep(301)])])
    expect(pickSeason(after)).toBe(2)
    const fresh = serie([season(4, [ep(401)]), season(5, [ep(501)])])
    expect(pickSeason(fresh)).toBe(4)
  })

  it('reste sur la dernière saison quand tout est vu', () => {
    expect(pickSeason(serie([season(1, [ep(101, seen)]), season(2, [ep(201, seen)])]))).toBe(1)
  })

  it('choisit l’épisode : commencé, puis premier non vu, puis premier', () => {
    expect(pickEpisode(season(1, [ep(101), ep(102, { resumeSecs: 30 })]))?.id).toBe(102)
    expect(pickEpisode(season(1, [ep(101, seen), ep(102)]))?.id).toBe(102)
    expect(pickEpisode(season(1, [ep(101, seen), ep(102, seen)]))?.id).toBe(101)
    expect(pickEpisode(season(1, []))).toBeNull()
  })
})

describe('l’épisode demandé par une reprise', () => {
  const pick = (series: SeriesDetail, asked?: number, visit?: SeriesVisit) => {
    const { season, episode } = proposeEpisode(series, asked, visit)
    return [season, episode?.id]
  }
  const range = (s: number, n: number, over: Record<number, Partial<EpisodeDetail>> = {}) =>
    season(
      s,
      Array.from({ length: n }, (_, i) => ep(s * 100 + i + 1, over[i + 1]))
    )

  it('l’épisode 6 suggéré après le 5, seul vu', () => {
    const series = serie([range(1, 8, { 5: seen })])
    expect(pick(series)).toEqual([1, 101])
    expect(pick(series, 106)).toEqual([1, 106])
  })

  it('S2E5 en cours, et non S1E2 abandonné', () => {
    const series = serie([
      range(1, 6, { 2: { resumeSecs: 90 } }),
      range(2, 6, { 5: { resumeSecs: 800 } })
    ])
    expect(pick(series)).toEqual([1, 102])
    expect(pick(series, 205)).toEqual([2, 205])
    expect(proposeEpisode(series, 205).episode?.resumeSecs).toBe(800)
  })

  it('disparu, laisse le choix habituel', () => {
    const series = serie([range(1, 3, { 1: seen }), range(2, 3)])
    expect(pick(series, 999)).toEqual([1, 102])
    expect(pick(serie([]), 999)).toEqual([1, undefined])
  })

  it('fini depuis, passe au suivant non vu, saison suivante comprise', () => {
    expect(pick(serie([range(1, 8, { 5: seen, 6: seen, 7: seen })]), 106)).toEqual([1, 108])
    expect(pick(serie([range(1, 3), range(2, 3, { 3: seen }), range(3, 2)]), 203)).toEqual([3, 301])
    expect(pick(serie([range(1, 2, { 1: seen, 2: seen })]), 102)).toEqual([1, 101])
  })

  it('revu en ce moment, reste', () => {
    const again = { watched: true, resumeSecs: 40 }
    expect(pick(serie([range(1, 3, { 2: again })]), 102)).toEqual([1, 102])
  })

  /** Ce que retient une fiche ouverte sur cette série-là. */
  const visitOf = (series: SeriesDetail) => settleVisit({}, undefined, series)

  it('cède à ce qui a été commencé depuis, pas à ce qui l’était déjà', () => {
    const before = [range(1, 6), range(2, 6)]
    const third = (over = {}) => range(3, 2, { 1: over })
    const visit = visitOf(serie([...before, third()]))
    const now = serie([...before, third({ resumeSecs: 60 })])
    expect(pick(now, 205, visit)).toEqual([3, 301])
    expect(pick(now, 205, visitOf(now))).toEqual([2, 205])
    // Sa propre lecture n'est pas « ailleurs ».
    expect(pick(serie([range(1, 6, { 5: { resumeSecs: 60 } }), third()]), 105, visit)).toEqual([
      1, 105
    ])
  })

  it('… même en cours, et même derrière un épisode abandonné', () => {
    const at = { resumeSecs: 90 }
    const visit = visitOf(serie([range(1, 6, { 2: at }), range(2, 6, { 5: at }), range(3, 2)]))
    const now = serie([range(1, 6, { 2: at }), range(2, 6, { 5: at }), range(3, 2, { 1: at })])
    expect(pick(now, 205, visit)).toEqual([3, 301])
  })

  it('suggéré, cède aussi à la suite d’un épisode fini depuis', () => {
    const visit = visitOf(serie([range(1, 6)]))
    expect(pick(serie([range(1, 6, { 1: seen })]), 104, visit)).toEqual([1, 102])
  })
})

describe('demandes de lecture', () => {
  const saison1 = season(1, [ep(301), ep(302, { resumeSecs: 120 }), ep(303)])
  const serieB = serie([saison1])

  it('porte la source et la suite', () => {
    const r = episodeRequest(serieB, saison1, 0)
    expect(r).toMatchObject({
      title: 'Titre S01E01',
      startSecs: 0,
      payload: { type: 'episode', id: 301, seriesId: 3, sourceId: 'b' },
      next: { startSecs: 120, payload: { id: 302, sourceId: 'b' } }
    })
    expect(r.next?.next?.payload.id).toBe(303)
    expect(r.next?.next?.next).toBeUndefined()
  })

  it('enchaîne les épisodes d’une série de la bibliothèque jusqu’au dernier', () => {
    const series: LibrarySeries = {
      key: 'id:3',
      seriesId: 3,
      title: 'Titre',
      image: null,
      totalSizeBytes: 0,
      episodes: [1, 2].map((n) => ({
        libraryId: n,
        streamId: null,
        season: 1,
        episode: n,
        title: `Titre ${n}`,
        sizeBytes: null,
        resumeSecs: n * 10,
        watched: false
      }))
    }
    expect(libraryEpisodeRequest(series, 0)).toEqual({
      title: 'Titre 1',
      startSecs: 10,
      payload: { type: 'library', id: 1 },
      next: { title: 'Titre 2', startSecs: 20, payload: { type: 'library', id: 2 } }
    })
  })

  it('lance un fichier sans fiche au catalogue', () => {
    const r = openLibraryOther({ libraryId: 12, title: 'Vacances' } as LibraryOther)
    expect(r.payload).toEqual({ type: 'library', id: 12 })
    expect(r.title).toBe('Vacances')
  })
})

describe('reprises', () => {
  const item = (over: Partial<ResumeItem>) =>
    ({ title: 'T', positionSecs: 0, ...over }) as ResumeItem

  it('ouvre le film 7 de la source « b », pas celui de la principale', () => {
    expect(resumeRoute(item({ kind: 'movie', id: 7, sourceId: 'b' }))).toEqual({
      page: 'movie',
      id: 7,
      sourceId: 'b'
    })
  })

  it('ouvre la série sur l’épisode touché, dans sa source', () => {
    expect(resumeRoute(item({ kind: 'series', id: 204, seriesId: 3, sourceId: 'a' }))).toEqual({
      page: 'series',
      id: 3,
      sourceId: 'a',
      episodeId: 204
    })
  })

  it('n’ouvre pas de page pour le direct ni pour un épisode sans série', () => {
    expect(resumeRoute(item({ kind: 'live', id: 7, sourceId: 'a' }))).toBeNull()
    expect(resumeRoute(item({ kind: 'series', id: 9, seriesId: null }))).toBeNull()
  })

  it('lance alors le direct tel quel', () => {
    expect(resumeRequest(item({ kind: 'live', id: 7, sourceId: 'b' }))).toEqual({
      title: 'T',
      payload: { type: 'live', id: 7, sourceId: 'b' }
    })
  })

  // Le PC refuse un épisode sans sa série (« Identifiant de série requis. »).
  it('ne propose pas un épisode dont on ne connaît pas la série', () => {
    expect(isPlayableResume(item({ kind: 'series', id: 9, seriesId: null }))).toBe(false)
    expect(isPlayableResume(item({ kind: 'series', id: 9, seriesId: 3 }))).toBe(true)
    expect(isPlayableResume(item({ kind: 'movie', id: 9, seriesId: null }))).toBe(true)
    expect(isPlayableResume(item({ kind: 'live', id: 9, seriesId: null }))).toBe(true)
  })

  it('propose par son fichier un épisode sans série qui en a un', () => {
    const orphan = item({
      kind: 'series',
      id: 9,
      seriesId: null,
      libraryId: 31,
      sourceId: 'a',
      positionSecs: 605
    })
    expect(isPlayableResume(orphan)).toBe(true)
    expect(resumeRoute(orphan)).toBeNull()
    expect(resumeRequest(orphan)).toEqual({
      title: orphan.title,
      startSecs: 605,
      atSecs: 605,
      payload: { type: 'library', id: 31 }
    })
  })
})

describe('nom d’épisode', () => {
  it('retire le nom de la série et le numéro', () => {
    expect(episodeName('Titre - S01E02 - Le col', 'Titre', 2)).toBe('Le col')
    expect(episodeName('Titre S01E02', 'Titre', 2)).toBe('Épisode 2')
    expect(episodeName('Le col', 'Titre', 1)).toBe('Le col')
    expect(episodeName('Titres croisés', 'Titre', 1)).toBe('Titres croisés')
  })
})

describe('la saison touchée', () => {
  /** Une série dont la reprise est dans la saison `n`. */
  const resumedIn = (n: number): SeriesDetail =>
    serie([1, 2, 3].map((i) => season(i, [ep(i * 100 + 1, i === n ? { resumeSecs: 300 } : {})])))
  const before = { season: 1, auto: 2 }

  it('tient tant que la reprise proposée n’a pas changé', () => {
    expect(settleTap(before, before, resumedIn(2))).toEqual(before)
  })

  it('tombe quand on a regardé ailleurs depuis', () => {
    expect(settleTap(before, before, resumedIn(3))).toBeUndefined()
  })

  it('faite pendant cette visite, reste et se cale sur la lecture neuve', () => {
    expect(settleTap(before, undefined, resumedIn(3))).toEqual({ season: 1, auto: 3 })
  })

  it('sans appui, rien', () => {
    expect(settleTap(undefined, undefined, resumedIn(3))).toBeUndefined()
  })
})

describe('ouvrir la fiche d’une série', () => {
  const at = (secs: number) => ({ resumeSecs: secs })
  const series = (over: Record<number, Partial<EpisodeDetail>> = {}) =>
    serie(
      [1, 2, 3].map((s) =>
        season(
          s,
          [1, 2, 3].map((e) => ep(s * 100 + e, over[s * 100 + e]))
        )
      )
    )
  /** Une arrivée, avec ce que son entrée d'historique avait gardé. */
  const arrive = (data: SeriesDetail, asked?: number, left: SeriesVisit = {}) => {
    const visit = settleVisit(left, left.tap, data)
    const { season, episode } = openSeries(data, asked, visit)
    return { visit, shown: [season?.seasonNumber, episode?.id] }
  }
  const tapping = (visit: SeriesVisit, n: number, data: SeriesDetail): SeriesVisit => ({
    ...visit,
    tap: { season: n, auto: pickSeason(data) }
  })
  const both = series({ 102: at(90), 202: at(800) })

  it('par un épisode commencé : lui, à chaque nouvel appui', () => {
    const first = arrive(both, 202)
    expect(first.shown).toEqual([2, 202])
    expect(openSeries(both, 202, tapping(first.visit, 3, both)).season?.seasonNumber).toBe(3)
    // Une nouvelle entrée ne garde rien de la précédente.
    expect(arrive(both, 202).shown).toEqual([2, 202])
  })

  it('… sauf fini ou disparu', () => {
    expect(arrive(series({ 202: seen }), 202).shown).toEqual([2, 203])
    expect(arrive(both, 999).shown).toEqual([1, 102])
  })

  it('sans épisode : le choix habituel', () => {
    expect(arrive(both).shown).toEqual([1, 102])
    expect(arrive(series({ 201: seen })).shown).toEqual([2, 202])
  })

  it('en y revenant : la saison laissée', () => {
    for (const asked of [undefined, 202]) {
      const left = tapping(arrive(both, asked).visit, 3, both)
      expect(arrive(both, asked, structuredClone(left)).shown).toEqual([3, 301])
    }
  })

  it('… sauf si la reprise a changé depuis', () => {
    const before = series({ 201: at(60) })
    const now = series({ 201: seen, 301: at(60) })
    for (const asked of [undefined, 201]) {
      const left = tapping(arrive(before, asked).visit, 1, before)
      expect(arrive(now, asked, structuredClone(left)).shown).toEqual([3, 301])
    }
  })

  it('ne retient que les épisodes en cours', () => {
    expect(arrive(both, 202).visit).toEqual({ usual: 102, started: [102, 202] })
  })
})
