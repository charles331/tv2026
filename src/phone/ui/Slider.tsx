import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement
} from 'react'

/**
 * Un curseur que l'état ne déplace pas tant qu'un doigt le tient. `onCommit` au
 * lâcher seulement ; `onDrag` à chaque mouvement.
 */
export function Slider({
  label,
  value,
  max,
  valueText,
  onDrag,
  onCommit,
  disabled,
  children
}: {
  label: string
  value: number
  max: number
  valueText: (value: number) => string
  onDrag?: (value: number) => void
  onCommit: (value: number) => void
  disabled?: boolean
  /** Sous le curseur, avec la valeur montrée. */
  children?: (shown: number) => ReactElement
}): ReactElement {
  const [held, setHeld] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const commit = useRef(onCommit)
  useEffect(() => {
    commit.current = onCommit
  })
  // `onChange` de React suit chaque mouvement ; l'événement natif ne vient qu'une fois lâché.
  // Retiré avant le curseur lui-même : Chromium envoie un `change` à un curseur
  // tenu qui disparaît, et rien ne doit partir pour le titre d'avant.
  useLayoutEffect(() => {
    const el = input.current!
    const done = (): void => {
      setHeld(null)
      commit.current(Number(el.value))
    }
    const drop = (): void => setHeld(null)
    el.addEventListener('change', done)
    document.addEventListener('visibilitychange', drop)
    return () => {
      el.removeEventListener('change', done)
      document.removeEventListener('visibilitychange', drop)
    }
  }, [])

  const shown = Math.min(held ?? value, max)
  /** Lâché à la valeur de départ, aucun `change` ne vient. */
  const release = (): void => void setTimeout(() => setHeld(null))
  return (
    <div className="min-w-0 flex-1">
      <input
        ref={input}
        type="range"
        className="seek disabled:opacity-60"
        min={0}
        max={max}
        value={shown}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={valueText(shown)}
        style={{ '--at': `${max ? (shown / max) * 100 : 0}%` } as CSSProperties}
        onChange={(e) => {
          const next = Number(e.target.value)
          setHeld(next)
          onDrag?.(next)
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onBlur={release}
      />
      {children?.(shown)}
    </div>
  )
}
