import { describe, it, expect } from 'vitest'
import {
  fileProgress,
  progressUpdate,
  resumeRows,
  resumeStart,
  progressRatio,
  episodeNeighbors,
  wrapNeighbors
} from '../../src/shared/progress'
import type { SeriesInfo, WatchProgress } from '../../src/shared'

const row = (patch: Partial<WatchProgress>): WatchProgress => ({
  kind: 'movie',
  itemId: 1,
  positionSecs: 0,
  durationSecs: 6000,
  watched: false,
  updatedAt: 0,
  name: 'Film',
  image: null,
  containerExtension: 'mkv',
  seriesId: null,
  ...patch
})

describe('progressUpdate', () => {
  it('ignores the first minute (nothing worth resuming)', () => {
    expect(progressUpdate(0, 6000, false)).toBeNull()
    expect(progressUpdate(59, 6000, false)).toBeNull()
  })
  it('records a position past the first minute', () => {
    expect(progressUpdate(2592.4, 6000, false)).toEqual({ positionSecs: 2592, watched: false })
  })
  it('marks as watched in the last 10 % (credits)', () => {
    expect(progressUpdate(5400, 6000, false)).toEqual({ positionSecs: 0, watched: true })
    expect(progressUpdate(5399, 6000, false)?.watched).toBe(false)
  })
  it('marks as watched when playback reached the end, whatever the position', () => {
    expect(progressUpdate(10, null, true)).toEqual({ positionSecs: 0, watched: true })
  })
  it('keeps recording when the duration is unknown', () => {
    expect(progressUpdate(300, null, false)).toEqual({ positionSecs: 300, watched: false })
  })
})

describe('resumeStart', () => {
  it('resumes a few seconds before the saved position', () => {
    expect(resumeStart(row({ positionSecs: 2592 }))).toBe(2587)
  })
  it('starts from the beginning when watched, unknown or barely started', () => {
    expect(resumeStart(null)).toBeNull()
    expect(resumeStart(row({ positionSecs: 2592, watched: true }))).toBeNull()
    expect(resumeStart(row({ positionSecs: 30 }))).toBeNull()
  })
})

describe('progressRatio', () => {
  it('is the share already played, 1 when watched, 0 when unknown', () => {
    expect(progressRatio(row({ positionSecs: 1500 }))).toBe(0.25)
    expect(progressRatio(row({ watched: true }))).toBe(1)
    expect(progressRatio(row({ positionSecs: 1500, durationSecs: null }))).toBe(0)
    expect(progressRatio(null)).toBe(0)
  })
})

describe('episodeNeighbors', () => {
  const ep = (episodeId: number, season: number, episodeNum: number) => ({
    episodeId,
    title: `Ép ${episodeNum}`,
    season,
    episodeNum,
    containerExtension: 'mkv',
    durationSecs: null,
    plot: null,
    rating: null,
    image: null
  })
  const info = {
    seriesId: 7,
    name: 'Série',
    seasons: [
      { seasonNumber: 2, name: null, episodes: [ep(21, 2, 1)] },
      { seasonNumber: 1, name: null, episodes: [ep(12, 1, 2), ep(11, 1, 1)] }
    ]
  } as unknown as SeriesInfo

  it('follows the episode order inside a season', () => {
    const n = episodeNeighbors(info, 11)
    expect(n.previous).toBeNull()
    expect(n.next?.episodeId).toBe(12)
  })
  it('continues with the first episode of the next season, and back', () => {
    expect(episodeNeighbors(info, 12).next?.episodeId).toBe(21)
    expect(episodeNeighbors(info, 21).previous?.episodeId).toBe(12)
  })
  it('has no next after the last episode, and nothing for an unknown one', () => {
    expect(episodeNeighbors(info, 21).next).toBeNull()
    expect(episodeNeighbors(info, 999)).toEqual({ previous: null, next: null })
  })
})

describe('wrapNeighbors', () => {
  const list = [{ id: 1 }, { id: 2 }, { id: 3 }]
  const idOf = (x: { id: number }): number => x.id
  it('gives the items around, wrapping at both ends', () => {
    expect(wrapNeighbors(list, idOf, 2)).toEqual({ previous: { id: 1 }, next: { id: 3 } })
    expect(wrapNeighbors(list, idOf, 1)).toEqual({ previous: { id: 3 }, next: { id: 2 } })
    expect(wrapNeighbors(list, idOf, 3)).toEqual({ previous: { id: 2 }, next: { id: 1 } })
  })
  it('gives nothing for an unknown or a lone item', () => {
    expect(wrapNeighbors(list, idOf, 9)).toEqual({ previous: null, next: null })
    expect(wrapNeighbors([{ id: 1 }], idOf, 1)).toEqual({ previous: null, next: null })
  })
})

/** Une ligne de l'épisode 901, sous `sourceId`, mise à jour à `updatedAt`. */
const saved = (sourceId: string, updatedAt: number, over: Partial<WatchProgress> = {}) => ({
  sourceId,
  kind: 'series' as const,
  itemId: 901,
  positionSecs: 120,
  durationSecs: 1500,
  watched: false,
  updatedAt,
  name: 'E1',
  image: null,
  containerExtension: 'mkv',
  seriesId: null,
  ...over
})
const reader =
  (...rows: WatchProgress[]) =>
  (sourceId = 'default'): WatchProgress | undefined =>
    rows.find((r) => r.sourceId === sourceId)

/** Ce qu'on sait du fichier : de quoi juger une ligne sans source restée seule. */
const file = { seriesId: null, title: 'E1' }

describe('progression d’un fichier : sa source et l’ancienne ligne sans source', () => {
  it('prend la plus récente, sous la source du fichier', () => {
    const read = reader(saved('b', 1), saved('default', 2, { positionSecs: 600 }))
    expect(fileProgress(read, 'b', file)).toMatchObject({ sourceId: 'b', positionSecs: 600 })
  })

  it('garde celle de la source quand elle est plus récente', () => {
    const read = reader(saved('b', 2), saved('default', 1, { positionSecs: 600 }))
    expect(fileProgress(read, 'b', file)).toMatchObject({ sourceId: 'b', positionSecs: 120 })
  })

  it('ignore la ligne sans source d’un autre titre de même id', () => {
    const read = reader(saved('b', 1), saved('default', 2, { name: 'Autre', positionSecs: 600 }))
    expect(fileProgress(read, 'b', file)).toMatchObject({ positionSecs: 120 })
  })

  it('reconnaît le titre à sa série, sinon à son nom affiché', () => {
    const series = reader(
      saved('b', 1, { seriesId: 3 }),
      saved('default', 2, { seriesId: 3, name: 'autre nom', positionSecs: 600 })
    )
    expect(fileProgress(series, 'b', file)).toMatchObject({ positionSecs: 600 })
    const other = reader(
      saved('b', 1, { seriesId: 3 }),
      saved('default', 2, { seriesId: 4, positionSecs: 600 })
    )
    expect(fileProgress(other, 'b', file)).toMatchObject({ positionSecs: 120 })
    const prefixed = reader(
      saved('b', 1, { name: 'FR - E1' }),
      saved('default', 2, { positionSecs: 600 })
    )
    expect(fileProgress(prefixed, 'b', file)).toMatchObject({ positionSecs: 600 })
  })

  it('un épisode fini sans source reste vu', () => {
    const read = reader(saved('b', 1), saved('default', 2, { positionSecs: 0, watched: true }))
    expect(fileProgress(read, 'b', file)).toMatchObject({ watched: true })
  })

  it('« Reprendre » montre une seule entrée pour ce fichier', () => {
    const rows = [saved('default', 2, { positionSecs: 600 }), saved('b', 1, { fromFile: true })]
    expect(resumeRows(rows)).toMatchObject([{ sourceId: 'b', positionSecs: 600 }])
  })

  it('« Reprendre » garde les deux sans fichier, ou pour deux titres', () => {
    expect(resumeRows([saved('default', 2), saved('b', 1)])).toHaveLength(2)
    expect(
      resumeRows([saved('default', 2, { name: 'Autre' }), saved('b', 1, { fromFile: true })])
    ).toHaveLength(2)
  })
})

describe('ligne sans source restée seule', () => {
  const other = reader(saved('default', 1, { seriesId: 4, name: 'Autre S01E02' }))
  const asked = { seriesId: 3, title: 'Série S01E02' }

  it('épisode voisin : ignorée si c’est un autre titre', () => {
    expect(fileProgress(other, 'b', asked, 'neighbor')).toBeUndefined()
    const named = reader(saved('default', 1, { name: 'Autre S01E02' }))
    expect(
      fileProgress(named, 'b', { seriesId: null, title: 'Série S01E02' }, 'neighbor')
    ).toBeUndefined()
  })

  it('épisode voisin : reprise si c’est le même titre', () => {
    const same = reader(saved('default', 1, { seriesId: 3, name: 'autre nom' }))
    expect(fileProgress(same, 'b', asked, 'neighbor')).toMatchObject({ positionSecs: 120 })
    const named = reader(saved('default', 1, { name: 'Série S01E02' }))
    expect(fileProgress(named, 'b', asked, 'neighbor')).toMatchObject({ positionSecs: 120 })
  })

  it('fichier : reprise malgré un autre nom, à série égale ou inconnue', () => {
    const renamed = { seriesId: 4, title: 'serie.s01e02.mkv' }
    expect(fileProgress(other, 'b', renamed)).toMatchObject({ positionSecs: 120 })
    expect(fileProgress(other, 'b', { ...renamed, seriesId: null })).toMatchObject({
      positionSecs: 120
    })
    const unknown = reader(saved('default', 1, { name: 'Autre' }))
    expect(fileProgress(unknown, 'b', asked)).toMatchObject({ positionSecs: 120 })
  })

  it('fichier : ignorée si la série est une autre', () => {
    expect(fileProgress(other, 'b', asked)).toBeUndefined()
  })

  it('reste la ligne de la source « default » elle-même', () => {
    expect(fileProgress(other, 'default', asked, 'neighbor')).toMatchObject({ positionSecs: 120 })
  })
})
