import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initialState, loadState, phoneStore } from '@phone/lib/store'

const STATE = {
  player: { state: 'idle', title: null },
  pcPayload: null,
  tizen: { online: false, lastSeenAt: null, player: { active: false, state: 'idle' } },
  refresh: { running: false, finishedAt: null },
  connections: [],
  defaultSourceScope: 'mix'
}

let up = false
const read = vi.fn(async () =>
  up
    ? new Response(JSON.stringify(STATE))
    : new Response(JSON.stringify({ error: 'Erreur interne.' }), { status: 500 })
)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', read)
  up = false
  phoneStore.set(initialState())
})

afterEach(async () => {
  // Une lecture réussie arrête les reprises.
  up = true
  await loadState()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const after = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

describe('lecture de l’état à l’ouverture', () => {
  it('reprend seule après un échec, sans aucun événement', async () => {
    expect(await loadState()).toBe(false)
    expect(phoneStore.get()).toMatchObject({ server: null, stateError: 'Erreur interne.' })
    up = true
    await after(1000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(phoneStore.get().stateError).toBeNull()
    expect(phoneStore.get().sourceScope).toBe('mix')
  })

  it('espace les reprises, jusqu’à 15 s au plus', async () => {
    await loadState()
    const at: number[] = []
    for (let elapsed = 1; elapsed <= 60; elapsed++) {
      const before = read.mock.calls.length
      await after(1000)
      if (read.mock.calls.length > before) at.push(elapsed)
    }
    expect(at).toEqual([1, 3, 7, 15, 30, 45, 60])
  })

  it('ne garde qu’une minuterie, même relue à la main', async () => {
    await loadState()
    await loadState()
    await loadState()
    expect(vi.getTimerCount()).toBe(2) // la reprise et le message
  })

  it('s’arrête après une réussite', async () => {
    await loadState()
    up = true
    await loadState()
    await after(120_000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('les reprises ne répètent pas le message', async () => {
    await loadState()
    await after(3000)
    expect(read).toHaveBeenCalledTimes(3)
    expect(phoneStore.get().toast).toBeNull()
  })

  it('une fois l’état connu, un échec ne relance rien', async () => {
    up = true
    await loadState()
    up = false
    await loadState()
    await after(120_000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(phoneStore.get().stateError).toBeNull()
  })
})
