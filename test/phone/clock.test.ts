import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clockSecs, programmeProgress, subscribeClock } from '@phone/lib/clock'

describe('programmeProgress', () => {
  it('va de 0 à 1, jamais au-delà', () => {
    const programme = { startSecs: 1000, endSecs: 2000 }
    expect([900, 1000, 1250, 2000, 9000].map((at) => programmeProgress(programme, at))).toEqual([
      0, 0, 0.25, 1, 1
    ])
  })

  it('n’en dit rien quand la durée est nulle ou absurde', () => {
    expect(programmeProgress({ startSecs: 1000, endSecs: 1000 }, 1000)).toBeNull()
    expect(programmeProgress({ startSecs: 1000, endSecs: 900 }, 950)).toBeNull()
  })
})

describe('horloge partagée', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 60_000 }))
  afterEach(() => void vi.useRealTimers())

  it('une seule minuterie pour tous, arrêtée après le dernier', () => {
    const [a, b] = [vi.fn(), vi.fn()]
    const stopA = subscribeClock(a)
    const stopB = subscribeClock(b)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(30_000)
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1])
    stopA()
    expect(vi.getTimerCount()).toBe(1)
    stopB()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('l’heure ne change que par paliers', () => {
    expect(clockSecs()).toBe(60)
    vi.setSystemTime(89_999)
    expect(clockSecs()).toBe(60)
    vi.setSystemTime(90_000)
    expect(clockSecs()).toBe(90)
  })
})
