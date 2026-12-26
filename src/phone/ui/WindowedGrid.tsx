/**
 * Une longue liste dont seules les rangées proches de l'écran sont rendues : des
 * milliers de titres gardent une page légère. Les éléments doivent tous avoir la
 * même hauteur ; la place des autres est réservée au pixel près, et le
 * défilement ne saute pas. Les colonnes et l'écart sont ceux de `className`.
 *
 * Quand le téléphone tourne, ou que la liste est relue avec des titres en plus
 * ou en moins, le premier titre visible reste à l'écran.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Key,
  type ReactElement,
  type ReactNode
} from 'react'
import { windowRange } from '../lib/browse'

/** Ce qu'on rend avant d'avoir mesuré. */
const FIRST = 30
/** Ce qu'on prépare au-dessus et au-dessous de l'écran. */
const MARGIN_PX = 800
/** À cette distance de la fin, on demande la suite. */
const NEAR_PX = 900

interface Measure {
  from: number
  to: number
  /** Une rangée et son écart. */
  row: number
  columns: number
}

export function WindowedGrid<T>({
  items,
  itemKey,
  children,
  className,
  onNearEnd
}: {
  items: readonly T[]
  itemKey: (item: T) => Key
  children: (item: T) => ReactNode
  className: string
  onNearEnd: () => void
}): ReactElement {
  const grid = useRef<HTMLDivElement>(null)
  const [measure, setMeasure] = useState<Measure | null>(null)
  const nearEnd = useRef(onNearEnd)
  const keyOf = useRef(itemKey)
  useLayoutEffect(() => {
    nearEnd.current = onNearEnd
    keyOf.current = itemKey
  })
  /** Les colonnes et la hauteur de rangée du dernier passage. */
  const layout = useRef<{ columns: number; row: number } | null>(null)
  /** Le premier titre visible, et la part de sa rangée déjà passée. */
  const anchor = useRef<{ index: number; key: Key; part: number } | null>(null)
  /** La position à rendre une fois la nouvelle place réservée. */
  const pending = useRef<{ above: number; measure: Measure } | null>(null)

  const update = useCallback(() => {
    const el = grid.current!
    const scroller = el.closest('main')!
    const cell = el.firstElementChild
    if (!cell) return
    const style = getComputedStyle(el)
    const columns = style.display === 'grid' ? style.gridTemplateColumns.split(' ').length : 1
    const row = cell.getBoundingClientRect().height + (parseFloat(style.rowGap) || 0)
    const count = items.length
    const rows = Math.ceil(count / columns)
    const offset = (): number =>
      scroller.getBoundingClientRect().top - el.getBoundingClientRect().top
    let above = offset()
    const height = scroller.clientHeight

    const last = layout.current
    layout.current = { columns, row }
    const relayout = last !== null && (last.columns !== columns || Math.abs(last.row - row) > 0.5)
    const kept = anchor.current
    const item = kept && items[kept.index]
    const moved = kept !== null && (item === undefined || keyOf.current(item!) !== kept.key)
    let target: number | null = null
    if (kept && (relayout || moved)) {
      const index = moved ? items.findIndex((i) => keyOf.current(i) === kept.key) : kept.index
      if (index >= 0) {
        kept.index = index
        target = above = (Math.floor(index / columns) + kept.part) * row
      }
    }
    if (target === null) {
      const first = Math.floor(above / row)
      const same = kept && !moved && Math.floor(kept.index / columns) === first
      const index = same ? kept.index : first * columns
      const shown = above >= 0 ? items[index] : undefined
      anchor.current =
        shown === undefined ? null : { index, key: keyOf.current(shown), part: above / row - first }
    }

    const next = { ...windowRange({ above, height, row, rows, margin: MARGIN_PX }), row, columns }
    if (target !== null) {
      // Toujours un nouvel objet : la position se rend après ce rendu-là.
      pending.current = { above: target, measure: next }
      setMeasure(next)
      return
    }
    setMeasure((old) =>
      old &&
      old.from === next.from &&
      old.to === next.to &&
      old.row === next.row &&
      old.columns === next.columns
        ? old
        : next
    )
    if (rows * row - above - height < NEAR_PX) nearEnd.current()
  }, [items])

  useLayoutEffect(update, [update])

  useLayoutEffect(() => {
    const wanted = pending.current
    if (!wanted || wanted.measure !== measure) return
    pending.current = null
    const el = grid.current!
    const scroller = el.closest('main')!
    scroller.scrollTop +=
      wanted.above - (scroller.getBoundingClientRect().top - el.getBoundingClientRect().top)
  }, [measure])

  // Le navigateur ne doit pas compenser de son côté les places réservées.
  useEffect(() => {
    const scroller = grid.current!.closest('main')!
    scroller.style.overflowAnchor = 'none'
    return () => void (scroller.style.overflowAnchor = '')
  }, [])

  useEffect(() => {
    const el = grid.current!
    const scroller = el.closest('main')!
    scroller.addEventListener('scroll', update, { passive: true })
    // Une rotation change la largeur, donc la hauteur des rangées.
    const observer = new ResizeObserver(update)
    observer.observe(el)
    observer.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [update])

  const rows = measure ? Math.ceil(items.length / measure.columns) : 0
  const from = measure ? Math.min(measure.from, Math.max(rows - 1, 0)) : 0
  const to = measure ? Math.min(measure.to, rows) : 0
  const shown = measure
    ? items.slice(from * measure.columns, to * measure.columns)
    : items.slice(0, FIRST)

  return (
    <div
      ref={grid}
      className={className}
      style={
        measure
          ? { paddingTop: from * measure.row, paddingBottom: (rows - to) * measure.row }
          : undefined
      }
    >
      {shown.map((item) => (
        <div key={itemKey(item)} className="min-w-0">
          {children(item)}
        </div>
      ))}
    </div>
  )
}
