/**
 * D-pad navigation of the TV app (tizen-app/js/app.js, shared by Samsung Tizen
 * and LG webOS): up/down go to the next row, left/right stay on the row, and only
 * left/right cross between the side menu and the page.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

type Dir = 'up' | 'down' | 'left' | 'right'
type Zone = 'header-filters' | 'content-scroll' | 'cat-scroll' | 'season-col' | 'ep-col'
type Box = [id: string, left: number, top: number, width: number, height: number, zone?: Zone]
type Node = { id: string; tagName: string; focus: () => void; [k: string]: unknown }

const src = fs.readFileSync(path.resolve(__dirname, '../../tizen-app/js/app.js'), 'utf8')
const start = src.indexOf('/* --- Spatial D-Pad navigation --- */')
const end = src.indexOf('/* --- Pairing & Standalone Xtream screen --- */')

/** Runs the real moveFocus() over a fake screen made of positioned boxes. */
function screen(boxes: Box[], opts: { active?: string; overlay?: boolean } = {}) {
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const document: { activeElement: Node | null } = { activeElement: null }
  const zones = new Map<string, { classList: { contains: (c: string) => boolean } }>()
  const zoneOf = (z?: Zone) => {
    if (!z) return null
    if (!zones.has(z)) zones.set(z, { classList: { contains: (c) => c === z } })
    return zones.get(z)!
  }
  const make = ([id, left, top, width, height, zone]: Box): Node => {
    const node: Node = {
      id,
      tagName: id.startsWith('input') ? 'INPUT' : 'BUTTON',
      disabled: false,
      focus: () => {
        document.activeElement = node
      },
      closest: () => zoneOf(zone),
      zone,
      getBoundingClientRect: () => ({ left, top, width, height })
    }
    return node
  }
  // Real 1920×1080 positions of the side menu buttons (76 px + 8 px margin).
  const menu = opts.overlay
    ? []
    : ['home', 'movies', 'series', 'live', 'guide', 'library'].map((s, i) =>
        make([`menu-${s}`, 46, 152 + i * 84, 76, 76])
      )
  let all = [...menu, ...boxes.map(make)]
  const scope = { querySelectorAll: () => all }
  const els: Record<string, unknown> = {
    sidebar: {
      contains: (n: Node) => menu.includes(n),
      querySelector: () => menu.find((n) => n.id === `menu-${opts.active}`) ?? null
    },
    contentScroll: { contains: (n: Node) => n.zone === 'content-scroll' },
    pairScreen: { classList: { contains: () => true } },
    appShell: scope,
    detailOverlay: scope
  }
  const moveFocus = new Function(
    'el',
    'S',
    'window',
    'document',
    `${src.slice(start, end)}\nreturn moveFocus`
  )(
    // One scope object per screen: an overlay must not be taken for the shell.
    (id: string) => (id === 'appShell' && opts.overlay ? {} : els[id]),
    { catOpen: false, detailOpen: Boolean(opts.overlay), lastPageFocus: null },
    { TV2026Player: { isActive: () => false } },
    document
  ) as (dir: Dir) => void
  return {
    /** Selects `from` (null: nothing selected), presses the keys, returns the selected id. */
    press: (from: string | null, ...dirs: Dir[]): string => {
      document.activeElement = null
      if (from) all.find((n) => n.id === from)!.focus()
      dirs.forEach(moveFocus)
      return document.activeElement!.id
    },
    remove: (id: string) => {
      all = all.filter((n) => n.id !== id)
    }
  }
}

/** Poster rows; `scrolled` moves them up under the header, as in a scrolled list. */
const posters = (rows: number, scrolled = 0): Box[] =>
  Array.from({ length: rows * 6 }, (_, i): Box => {
    const row = Math.floor(i / 6)
    return [`p${row}${i % 6}`, 216 + (i % 6) * 264, 168 + row * 490 - scrolled, 236, 438, 'content-scroll']
  })
const filters: Box[] = [
  ['category', 957, 87, 205, 60, 'header-filters'],
  ['lang', 1176, 87, 225, 60, 'header-filters'],
  ['sort', 1636, 87, 188, 60, 'header-filters']
]
const movies = [...filters, ...posters(4)]

describe('TV D-pad: side menu and page', () => {
  it('goes up from any poster of the first row to the filters', () => {
    const s = screen(movies, { active: 'movies' })
    for (let col = 0; col < 6; col++) {
      expect(['category', 'lang', 'sort']).toContain(s.press(`p0${col}`, 'up'))
    }
    expect(s.press('p00', 'up')).toBe('category')
  })

  it('stays put when nothing is above or below in the page', () => {
    const s = screen(posters(2), { active: 'library' })
    expect(s.press('p00', 'up')).toBe('p00')
    expect(s.press('p10', 'down')).toBe('p10')
  })

  it('never leaves the menu with up, down or left', () => {
    const s = screen(movies, { active: 'movies' })
    expect(s.press('menu-home', 'up')).toBe('menu-home')
    expect(s.press('menu-library', 'down')).toBe('menu-library')
    expect(s.press('menu-home', 'down')).toBe('menu-movies')
    expect(s.press('menu-home', 'left')).toBe('menu-home')
  })

  it('opens the menu with left, on the current section', () => {
    const s = screen(movies, { active: 'movies' })
    expect(s.press('p00', 'left')).toBe('menu-movies')
    expect(s.press('p10', 'left')).toBe('menu-movies')
    expect(s.press('category', 'left')).toBe('menu-movies')
    expect(s.press('p01', 'left')).toBe('p00')
    expect(screen(movies).press('p00', 'left')).toBe('menu-home')
  })

  it('comes back from the menu to the element that was left', () => {
    const s = screen(movies, { active: 'movies' })
    expect(s.press('p20', 'left', 'down', 'right')).toBe('p20')
    // The list was redrawn meanwhile: its first element.
    s.press('p20', 'left')
    s.remove('p20')
    expect(s.press('menu-movies', 'right')).toBe('p00')
  })

  it('enters a page on its first button, not on a text field', () => {
    const s = screen([
      ['input', 216, 180, 1200, 76, 'content-scroll'],
      ['go', 1456, 180, 200, 76, 'content-scroll']
    ])
    expect(s.press('menu-guide', 'right')).toBe('go')
  })

  it('goes back into the page when the selected element is gone', () => {
    expect(screen(movies, { active: 'movies' }).press(null, 'down')).toBe('p00')
    expect(screen([], { active: 'movies' }).press(null, 'down')).toBe('menu-movies')
  })
})

describe('TV D-pad: rows', () => {
  it('goes up one row at a time in a scrolled list, never to the filters', () => {
    // Row 2 is at the top of the list, rows 0 and 1 are hidden above it.
    const s = screen([...filters, ...posters(4, 980)], { active: 'movies' })
    for (let col = 0; col < 6; col++) expect(s.press(`p2${col}`, 'up')).toBe(`p1${col}`)
  })

  it('stays on the last element of a row with right', () => {
    const s = screen(movies, { active: 'movies' })
    expect(s.press('p05', 'right')).toBe('p05')
    expect(s.press('p35', 'right')).toBe('p35')
    // A poster scrolled under the header is not on the row of the filters.
    const scrolled = screen([...filters, ...posters(4, 300)], { active: 'movies' })
    expect(scrolled.press('p03', 'right')).toBe('p04')
    expect(scrolled.press('p05', 'right')).toBe('p05')
  })

  it('does not skip a row that is only partly filled', () => {
    const s = screen([
      ...posters(1),
      ['q0', 216, 658, 236, 438, 'content-scroll'],
      ['q1', 480, 658, 236, 438, 'content-scroll'],
      ['live0', 216, 1220, 520, 108, 'content-scroll'],
      ['live1', 760, 1220, 520, 108, 'content-scroll'],
      ['live2', 1304, 1220, 520, 108, 'content-scroll']
    ])
    expect(s.press('p05', 'down')).toBe('q1')
    expect(s.press('live2', 'up')).toBe('q1')
    expect(s.press('q1', 'down')).toBe('live0')
  })

  it('goes through every line of the connection form', () => {
    const s = screen(
      [
        ['tabPc', 96, 440, 160, 64],
        ['tabTv', 272, 440, 120, 64],
        ['inputHost', 96, 574, 760, 76],
        ['inputPort', 876, 574, 220, 76],
        ['inputPin', 96, 722, 1000, 76],
        ['submit', 96, 834, 300, 76]
      ],
      { overlay: true }
    )
    expect(s.press('tabPc', 'down')).toBe('inputHost')
    expect(s.press('tabPc', 'down', 'down')).toBe('inputPin')
    expect(s.press('tabPc', 'down', 'down', 'down')).toBe('submit')
    expect(s.press('submit', 'up')).toBe('inputPin')
    expect(s.press('submit', 'up', 'up')).toBe('inputHost')
    expect(s.press('inputHost', 'right')).toBe('inputPort')
  })

  it('moves between the seasons and the episodes of a series', () => {
    const seasons = Array.from(
      { length: 8 },
      (_, i): Box => [`s${i}`, 96, 500 + i * 88, 320, 76, 'season-col']
    )
    const episodes = Array.from({ length: 3 }, (_, i): Box[] => [
      [`e${i}`, 460, 560 + i * 110, 1100, 96, 'ep-col'],
      [`dl${i}`, 1580, 576 + i * 110, 200, 64, 'ep-col']
    ]).flat()
    const s = screen([['fav', 96, 400, 240, 76], ...seasons, ...episodes], { overlay: true })
    expect(s.press('s0', 'down')).toBe('s1')
    expect(s.press('s7', 'down')).toBe('s7')
    expect(s.press('e0', 'down')).toBe('e1')
    expect(s.press('e0', 'right')).toBe('dl0')
    expect(s.press('e0', 'up')).toBe('fav')
    expect(s.press('e2', 'left')).toMatch(/^s\d$/)
    // No episode beside the last season: the closest one.
    expect(s.press('s7', 'right')).toBe('e2')
  })
})
