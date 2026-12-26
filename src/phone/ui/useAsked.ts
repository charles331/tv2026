import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'

export interface Asked {
  to: number
  at: number
}

/**
 * Une valeur demandée, montrée à la place de celle annoncée tant que `keep` le
 * dit, et `ms` au plus.
 */
export function useAsked(
  announced: number,
  keep: (asked: Asked, announced: number, now: number) => boolean,
  ms: number
): [number, Dispatch<SetStateAction<Asked | null>>] {
  const [asked, setAsked] = useState<Asked | null>(null)
  useEffect(() => {
    if (asked && !keep(asked, announced, Date.now())) setAsked(null)
  }, [asked, announced, keep])
  useEffect(() => {
    if (!asked) return
    const timer = setTimeout(() => setAsked(null), ms)
    return () => clearTimeout(timer)
  }, [asked, ms])
  return [asked ? asked.to : announced, setAsked]
}
