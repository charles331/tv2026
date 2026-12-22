/**
 * D-pad navigation of the TV app (tizen-app/js/app.js, shared by Samsung Tizen
 * and LG webOS): up/down never cross between the side menu and the page, and
 * entering the menu lands on the current section.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

type Dir = 'up' | 'down' | 'left' | 'right'
type Node = {
  id: string
  disabled: boolean
  focus: () => void
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number }
}
type Box = [id: string, left: number, top: number, width: number, height: number]

const src = fs.readFileSync(path.resolve(__dirname, '../../tizen-app/js/app.js'), 'utf8')
const start = src.indexOf('/* --- Spatial D-Pad navigation --- */')
const end = src.indexOf('/* --- Pairing & Standalone Xtream screen --- */')

/** Runs the real moveFocus() over a fake page made of positioned boxes. */
function press(from: string, dir: Dir, page: Box[], activeSection: string | null): string {
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const document: { activeElement: Node | null } = { activeElement: null }
  const make = ([id, left, top, width, height]: Box): Node => {
    const node: Node = {
      id,
      disabled: false,
      focus: () => {
        document.activeElement = node
      },
      getBoundingClientRect: () => ({ left, top, width, height })
    }
    return node
  }
  // Real 1920×1080 positions of the rail buttons (76 px + 8 px margin).
  const menu = ['home', 'movies', 'series', 'live', 'guide', 'library'].map((s, i) =>
    make([`menu-${s}`, 46, 152 + i * 84, 76, 76])
  )
  const content = page.map(make)
  const all = [...menu, ...content]
  const els: Record<string, unknown> = {
    sidebar: {
      contains: (n: Node) => menu.includes(n),
      querySelector: () => menu.find((n) => n.id === `menu-${activeSection}`) ?? null
    },
    pairScreen: { classList: { contains: () => true } },
    appShell: { querySelectorAll: () => all }
  }
  const moveFocus = new Function(
    'el',
    'S',
    'window',
    'document',
    `${src.slice(start, end)}\nreturn moveFocus`
  )(
    (id: string) => els[id],
    { catOpen: false, detailOpen: false },
    { TV2026Player: { isActive: () => false } },
    document
  ) as (dir: Dir) => void
  all.find((n) => n.id === from)!.focus()
  moveFocus(dir)
  return document.activeElement!.id
}

const posters = [0, 1].flatMap((row) =>
  [0, 1, 2, 3, 4, 5].map((col): Box => [`p${row}${col}`, 216 + col * 264, 168 + row * 490, 236, 438])
)
const movies: Box[] = [
  ['category', 957, 87, 205, 60],
  ['lang', 1176, 87, 225, 60],
  ['sort', 1636, 87, 188, 60],
  ...posters
]

describe('TV D-pad navigation', () => {
  it('goes up from any poster of the first row to the filters', () => {
    for (let col = 0; col < 6; col++) {
      expect(['category', 'lang', 'sort']).toContain(press(`p0${col}`, 'up', movies, 'movies'))
    }
    expect(press('p00', 'up', movies, 'movies')).toBe('category')
  })

  it('stays put when nothing is above or below in the page', () => {
    expect(press('p00', 'up', posters, 'library')).toBe('p00')
    expect(press('p10', 'down', posters, 'library')).toBe('p10')
  })

  it('never leaves the menu with up or down', () => {
    expect(press('menu-home', 'up', movies, 'movies')).toBe('menu-home')
    expect(press('menu-library', 'down', movies, 'movies')).toBe('menu-library')
    expect(press('menu-home', 'down', movies, 'movies')).toBe('menu-movies')
  })

  it('opens the menu with left, on the current section', () => {
    expect(press('p00', 'left', movies, 'movies')).toBe('menu-movies')
    expect(press('p10', 'left', movies, 'movies')).toBe('menu-movies')
    expect(press('p01', 'left', movies, 'movies')).toBe('p00')
  })

  it('opens the menu with left even when no section is marked current', () => {
    expect(press('p00', 'left', movies, null)).toMatch(/^menu-/)
  })

  it('leaves the menu with right', () => {
    expect(press('menu-movies', 'right', movies, 'movies')).not.toMatch(/^menu-/)
  })
})
