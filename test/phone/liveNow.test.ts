import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveNowItem } from '@shared/types/phoneApi'
import { phoneStore } from '@phone/lib/store'
import { createProgrammes, wakeOnReconnect } from '@phone/lib/useLiveNow'

const START = 1_800_000_000
const nowSecs = (): number => Math.floor(Date.now() / 1000)

const programme = (endsIn: number, title = 'Journal'): LiveNowItem => ({
  id: 1,
  sourceId: 'a',
  title,
  startSecs: nowSecs() - 60,
  endSecs: nowSecs() + endsIn
})

function setup(answer: (keys: string[]) => [string, LiveNowItem][] = () => [], never = false) {
  const asked: { keys: string[]; signal: AbortSignal }[] = []
  let hidden = false
  const programmes = createProgrammes({
    load: async (keys, signal) => {
      asked.push({ keys, signal })
      // Une demande sans fin, pour la voir abandonnée.
      if (never) await new Promise(() => {})
      return new Map(answer(keys))
    },
    isHidden: () => hidden
  })
  return {
    asked,
    programmes,
    hide(value: boolean) {
      hidden = value
    }
  }
}

const wait = (secs: number): Promise<unknown> => vi.advanceTimersByTimeAsync(secs * 1000)
const keys = (n: number): string[] => Array.from({ length: n }, (_, i) => `a:${i + 1}`)

beforeEach(() => void vi.useFakeTimers({ now: START * 1000 }))
afterEach(() => void vi.useRealTimers())

describe('programme en cours', () => {
  it('demande les chaînes à l’écran, par 20 au plus', async () => {
    const { asked, programmes } = setup((asked) => asked.map((k) => [k, programme(3600)]))
    const watch = programmes.watch()
    watch.want(keys(45))
    await wait(1)
    expect(asked.map((a) => a.keys.length)).toEqual([20, 20, 5])
    watch.stop()
  })

  it('ne redemande que les manquantes, de plus en plus espacé', async () => {
    const { asked, programmes } = setup((asked) =>
      asked.filter((k) => k === 'a:1').map((k) => [k, programme(36_000)])
    )
    const watch = programmes.watch()
    watch.want(['a:1', 'a:2'])
    await wait(1)
    expect(asked.map((a) => a.keys)).toEqual([['a:1', 'a:2']])
    expect([...programmes.get().keys()]).toEqual(['a:1'])
    await wait(600)
    expect(asked.slice(1).every((a) => a.keys.join() === 'a:2')).toBe(true)
    // Ni en boucle, ni abandonnée.
    expect(asked.length).toBeGreaterThan(3)
    expect(asked.length).toBeLessThan(10)
    watch.stop()
  })

  it('ne garde pas un programme terminé, et demande le suivant', async () => {
    let title = 'Journal'
    const { asked, programmes } = setup((asked) => asked.map((k) => [k, programme(120, title)]))
    const changes = vi.fn()
    programmes.subscribe(changes)
    const watch = programmes.watch()
    watch.want(['a:1'])
    await wait(1)
    expect(programmes.get().get('a:1')?.title).toBe('Journal')
    title = 'Film'
    await wait(121)
    expect(asked).toHaveLength(2)
    expect(programmes.get().get('a:1')?.title).toBe('Film')
    expect(changes).toHaveBeenCalled()
    watch.stop()
  })

  it('n’affiche plus, au retour, un programme fini entre-temps', async () => {
    const { programmes } = setup((asked) => asked.map((k) => [k, programme(60)]))
    const first = programmes.watch()
    first.want(['a:1'])
    await wait(1)
    first.stop()
    await wait(120)
    programmes.watch()
    expect(programmes.get().size).toBe(0)
  })

  it('écarte aussi un programme fini rendu par le PC', async () => {
    const { asked, programmes } = setup((asked) => asked.map((k) => [k, programme(-5)]))
    const watch = programmes.watch()
    watch.want(['a:1'])
    await wait(1)
    expect(programmes.get().size).toBe(0)
    expect(asked).toHaveLength(1)
    watch.stop()
  })

  it('ne demande rien page cachée ou quittée', async () => {
    const { asked, programmes, hide } = setup(undefined, true)
    const watch = programmes.watch()
    hide(true)
    watch.want(['a:1'])
    await wait(100)
    expect(asked).toHaveLength(0)
    hide(false)
    watch.wake()
    await wait(1)
    expect(asked).toHaveLength(1)
    hide(true)
    watch.wake()
    expect(asked[0]!.signal.aborted).toBe(true)
    await wait(600)
    expect(asked).toHaveLength(1)
    hide(false)
    watch.stop()
    watch.wake()
    await wait(600)
    expect(asked).toHaveLength(1)
  })

  it('attend la fin d’un défilement, sans demander une liste vide', async () => {
    const { asked, programmes } = setup()
    const watch = programmes.watch()
    watch.want([])
    watch.want(['a:1'])
    await vi.advanceTimersByTimeAsync(100)
    watch.want(['a:9'])
    await wait(1)
    expect(asked.map((a) => a.keys)).toEqual([['a:9']])
    watch.stop()
  })

  it('après un échec, réessaie plus tard sans boucler', async () => {
    let calls = 0
    const programmes = createProgrammes({
      load: async () => {
        calls++
        throw new Error('PC injoignable')
      },
      isHidden: () => false
    })
    const watch = programmes.watch()
    watch.want(['a:1'])
    await wait(1)
    expect(calls).toBe(1)
    await wait(30)
    expect(calls).toBeGreaterThan(1)
    expect(calls).toBeLessThan(6)
    watch.stop()
  })

  it('ne compte pas une panne comme « sans programme », et redemande au réveil', async () => {
    let down = true
    const asked: number[] = []
    const programmes = createProgrammes({
      load: async (keys) => {
        asked.push(nowSecs() - START)
        if (down) throw new Error('PC injoignable')
        return new Map(keys.map((k) => [k, programme(3600)]))
      },
      isHidden: () => false
    })
    const watch = programmes.watch()
    watch.want(['a:1'])
    await wait(200)
    const failed = asked.length
    down = false
    watch.wake()
    await wait(1)
    expect(asked).toHaveLength(failed + 1)
    expect(programmes.get().size).toBe(1)
    watch.stop()
  })

  it('après des pannes, une chaîne sans programme repart du délai le plus court', async () => {
    let down = true
    let calls = 0
    const programmes = createProgrammes({
      load: async () => {
        calls++
        if (down) throw new Error('PC injoignable')
        return new Map()
      },
      isHidden: () => false
    })
    const watch = programmes.watch()
    watch.want(['a:1'])
    await wait(200)
    down = false
    watch.wake()
    await wait(1)
    const answered = calls
    await wait(4)
    expect(calls).toBe(answered + 1)
    watch.stop()
  })

  it('redemande à la reconnexion, une seule fois', () => {
    const wake = vi.fn()
    phoneStore.set({ connected: true })
    const stop = wakeOnReconnect(wake)
    phoneStore.set({ toast: 'x' })
    phoneStore.set({ connected: false })
    expect(wake).not.toHaveBeenCalled()
    phoneStore.set({ connected: true })
    phoneStore.set({ connected: true })
    expect(wake).toHaveBeenCalledTimes(1)
    stop()
    phoneStore.set({ connected: false })
    phoneStore.set({ connected: true })
    expect(wake).toHaveBeenCalledTimes(1)
    phoneStore.set({ toast: null })
  })

  it.each([
    ['en avance', 90],
    ['en retard', -90]
  ])('avec un téléphone %s sur le PC, ne boucle pas', async (_, offset) => {
    let calls = 0
    const programmes = createProgrammes({
      load: async (keys) => {
        calls++
        // Les heures du PC, pour un programme d'une minute à chaque fois.
        const pc = nowSecs() - offset
        const start = pc - (pc % 60)
        const item = { id: 1, sourceId: 'a', title: 'Flash', startSecs: start, endSecs: start + 60 }
        return new Map(keys.map((k) => [k, item]))
      },
      isHidden: () => false
    })
    const watch = programmes.watch()
    watch.want(['a:1'])
    await wait(600)
    expect(calls).toBeGreaterThan(0)
    expect(calls).toBeLessThan(25)
    watch.stop()
  })
})
