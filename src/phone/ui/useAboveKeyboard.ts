import { useEffect, useState, type CSSProperties } from 'react'

/**
 * La partie de l'écran que le clavier laisse : iOS ne réduit pas la page. Le
 * champ où l'on écrit y reste visible quand elle change de hauteur.
 */
export function useAboveKeyboard(): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>()
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = (): void => {
      // Zoomé, l'écran visible n'est pas la place laissée par le clavier.
      if (viewport.scale > 1.01) return setStyle(undefined)
      setStyle({ height: viewport.height, transform: `translateY(${viewport.offsetTop}px)` })
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])

  const height = style?.height
  useEffect(() => {
    const field = document.activeElement
    if (field?.matches('input, textarea')) field.scrollIntoView({ block: 'nearest' })
  }, [height])
  return style
}
