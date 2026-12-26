import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EpgEntry } from '@shared/index'
import { createLiveNow, type ChannelRef } from '@main/remoteServer/liveNow'

const T0 = 1_000_000_000
const END = T0 + 30 * 60_000

const ref = (id: number, sourceId = 'a'): ChannelRef => ({ id, sourceId })

function programme(title: string, startMs: number, endMs: number): EpgEntry {
  return {
    title,
    description: null,
    startSecs: startMs / 1000,
    endSecs: endMs / 1000,
    nowPlaying: false,
    epgId: null,
    hasArchive: false
  }
}

const onAir = (title = 'Journal'): EpgEntry[] => [programme(title, T0 - 60_000, END)]
const never = (): Promise<EpgEntry[]> => new Promise(() => {})

let clock = T0
const now = (): number => clock

beforeEach(() => {
  clock = T0
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

/** Fournisseur dont les réponses sont libérées à la main. */
function manualProvider(): {
  fetchEpg: (id: number) => Promise<EpgEntry[]>
  started: number[]
  running: () => number
  peak: () => number
  release: () => Promise<void>
} {
  const started: number[] = []
  const waiting: (() => void)[] = []
  let running = 0
  let peak = 0
  return {
    started,
    running: () => running,
    peak: () => peak,
    fetchEpg: (id) => {
      started.push(id)
      peak = Math.max(peak, ++running)
      return new Promise((resolve) => {
        waiting.push(() => {
          running--
          resolve(onAir())
        })
      })
    },
    release: async () => {
      while (waiting.length > 0) {
        waiting.shift()!()
        await vi.advanceTimersByTimeAsync(0)
      }
    }
  }
}

const tenRefs = Array.from({ length: 10 }, (_, i) => ref(i + 1))

describe('createLiveNow', () => {
  it('renvoie le programme en cours, pas le suivant', async () => {
    const fetchEpg = vi.fn(async () => [
      programme('Fini', T0 - 120_000, T0 - 60_000),
      programme('Journal', T0 - 60_000, END),
      programme('Film', END, END + 60_000)
    ])
    const liveNow = createLiveNow(fetchEpg, { now })
    expect(await liveNow([ref(5, 'b')])).toEqual([
      {
        id: 5,
        sourceId: 'b',
        title: 'Journal',
        startSecs: (T0 - 60_000) / 1000,
        endSecs: END / 1000
      }
    ])
    expect(fetchEpg).toHaveBeenCalledWith(5, expect.any(Number), 'b')
  })

  it('ne lance jamais plus de 3 demandes à la fois', async () => {
    const provider = manualProvider()
    const liveNow = createLiveNow(provider.fetchEpg, { now })
    const result = liveNow(tenRefs)
    await vi.advanceTimersByTimeAsync(0)
    expect(provider.running()).toBe(3)
    await provider.release()
    expect((await result).map((i) => i.id)).toEqual(tenRefs.map((r) => r.id))
    expect(provider.peak()).toBe(3)
  })

  it('partage la limite entre des demandes simultanées', async () => {
    const provider = manualProvider()
    const liveNow = createLiveNow(provider.fetchEpg, { now })
    const results = [liveNow(tenRefs.slice(0, 5)), liveNow(tenRefs.slice(5))]
    await vi.advanceTimersByTimeAsync(0)
    await provider.release()
    await Promise.all(results)
    expect(provider.peak()).toBe(3)
  })

  it('partage une demande identique en cours', async () => {
    const provider = manualProvider()
    const liveNow = createLiveNow(provider.fetchEpg, { now })
    const results = [liveNow([ref(1)]), liveNow([ref(1), ref(1)])]
    await vi.advanceTimersByTimeAsync(0)
    await provider.release()
    expect((await Promise.all(results)).map((r) => r.length)).toEqual([1, 2])
    expect(provider.started).toEqual([1])
  })

  it('compte une demande abandonnée dans la limite jusqu’à sa réponse', async () => {
    const provider = manualProvider()
    const liveNow = createLiveNow(provider.fetchEpg, { now, maxParallel: 1 })
    const first = liveNow([ref(1)])
    await vi.advanceTimersByTimeAsync(4000)
    expect(await first).toEqual([])
    const second = liveNow([ref(2)])
    await vi.advanceTimersByTimeAsync(0)
    expect(provider.started).toEqual([1])
    await provider.release()
    expect((await second).map((i) => i.id)).toEqual([2])
    // La réponse tardive de la chaîne 1 est gardée : pas de nouvelle demande.
    expect((await liveNow([ref(1)])).map((i) => i.id)).toEqual([1])
    expect(provider.started).toEqual([1, 2])
  })

  it('ne demande jamais une chaîne que plus personne n’attend', async () => {
    const provider = manualProvider()
    const liveNow = createLiveNow(provider.fetchEpg, { now, maxParallel: 1 })
    const first = liveNow([ref(1), ref(2), ref(3)])
    await vi.advanceTimersByTimeAsync(0)
    clock = T0 + 4000
    await vi.advanceTimersByTimeAsync(4000)
    expect(await first).toEqual([])
    await provider.release()
    expect(provider.started).toEqual([1])
    // Rien n'est gardé pour une chaîne abandonnée : elle est demandée au besoin.
    const later = liveNow([ref(2)])
    await vi.advanceTimersByTimeAsync(0)
    await provider.release()
    expect((await later).map((i) => i.id)).toEqual([2])
    expect(provider.started).toEqual([1, 2])
  })

  it('garde dans la file une chaîne redemandée avant l’échéance', async () => {
    const provider = manualProvider()
    const liveNow = createLiveNow(provider.fetchEpg, { now, maxParallel: 1 })
    const first = liveNow([ref(1), ref(2), ref(3)])
    await vi.advanceTimersByTimeAsync(0)
    clock = T0 + 3000
    await vi.advanceTimersByTimeAsync(3000)
    const second = liveNow([ref(3)])
    clock = T0 + 5000
    await vi.advanceTimersByTimeAsync(2000)
    await provider.release()
    expect(provider.started).toEqual([1, 3])
    expect((await second).map((i) => i.id)).toEqual([3])
    await first
  })

  it('redemande après 60 s quand le fournisseur lève tout de suite', async () => {
    const fetchEpg = vi.fn((): Promise<EpgEntry[]> => {
      throw new Error('aucun accès')
    })
    const liveNow = createLiveNow(fetchEpg, { now })
    expect(await liveNow([ref(1)])).toEqual([])
    clock = T0 + 60_000
    await liveNow([ref(1)])
    expect(fetchEpg).toHaveBeenCalledTimes(2)
  })

  it('garde la réponse jusqu’à la fin du programme', async () => {
    const fetchEpg = vi.fn(async () => onAir())
    const liveNow = createLiveNow(fetchEpg, { now })
    await liveNow([ref(1)])
    clock = END - 1
    expect(await liveNow([ref(1)])).toHaveLength(1)
    expect(fetchEpg).toHaveBeenCalledTimes(1)
    clock = END + 1
    await liveNow([ref(1)])
    expect(fetchEpg).toHaveBeenCalledTimes(2)
  })

  it('un échec ou une chaîne muette ne bloque pas les autres', async () => {
    const fetchEpg = vi.fn((id: number) => {
      if (id === 1) return Promise.reject(new Error('en panne'))
      if (id === 2) return never()
      return Promise.resolve(onAir())
    })
    const liveNow = createLiveNow(fetchEpg, { now })
    const result = liveNow([ref(1), ref(2), ref(3)])
    await vi.advanceTimersByTimeAsync(4000)
    expect((await result).map((i) => i.id)).toEqual([3])
  })

  it('ne fait pas attendre plus de 4 s quand toutes les places sont bloquées', async () => {
    const liveNow = createLiveNow(never, { now })
    let done = false
    const result = liveNow(tenRefs).finally(() => (done = true))
    await vi.advanceTimersByTimeAsync(3999)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await result).toEqual([])
  })

  it('ne redemande pas une chaîne en échec avant 60 s, sans guide avant 5 min', async () => {
    const fetchEpg = vi.fn(async (id: number): Promise<EpgEntry[]> => {
      if (id === 1) throw new Error('en panne')
      return []
    })
    const liveNow = createLiveNow(fetchEpg, { now })
    const calls = (id: number): number => fetchEpg.mock.calls.filter((c) => c[0] === id).length
    const both = [ref(1), ref(2)]
    expect(await liveNow(both)).toEqual([])
    clock = T0 + 59_999
    await liveNow(both)
    expect([calls(1), calls(2)]).toEqual([1, 1])
    clock = T0 + 60_000
    await liveNow(both)
    expect([calls(1), calls(2)]).toEqual([2, 1])
    clock = T0 + 5 * 60_000
    await liveNow(both)
    expect([calls(1), calls(2)]).toEqual([3, 2])
  })

  it('distingue le même id dans deux sources', async () => {
    const liveNow = createLiveNow(async (_id, _limit, sourceId) => onAir(`Source ${sourceId}`), {
      now
    })
    await liveNow([ref(5, 'a')])
    expect((await liveNow([ref(5, 'b')]))[0]?.title).toBe('Source b')
  })

  it('oublie la plus ancienne chaîne au-delà de 500', async () => {
    const fetchEpg = vi.fn(async () => onAir())
    const liveNow = createLiveNow(fetchEpg, { now })
    for (let id = 1; id <= 501; id++) await liveNow([ref(id)])
    await liveNow([ref(501)])
    expect(fetchEpg).toHaveBeenCalledTimes(501)
    await liveNow([ref(1)])
    expect(fetchEpg).toHaveBeenCalledTimes(502)
  })
})
