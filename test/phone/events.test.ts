import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reconnectNow, startEvents } from '@phone/lib/events'
import {
  applyPlayer,
  applyRefresh,
  applyTv,
  createSelection,
  initialState,
  loadState,
  phoneStore
} from '@phone/lib/store'

class FakeSource {
  readyState = 0
  closed = false
  listeners = new Map<string, ((e: { data: string }) => void)[]>()
  addEventListener(type: string, fn: (e: { data: string }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn])
  }
  close(): void {
    this.closed = true
    this.readyState = 2
  }
  emit(type: string, data: unknown = {}): void {
    if (type === 'open') this.readyState = 1
    const raw = typeof data === 'string' ? data : JSON.stringify(data)
    for (const fn of this.listeners.get(type) ?? []) fn({ data: raw })
  }
}

let clock = 0
let sources: FakeSource[] = []
let hidden = false
const createSource = vi.fn((_url: string) => {
  const source = new FakeSource()
  sources.push(source)
  return source
})
const onReconnect = vi.fn()
const last = (): FakeSource => sources[sources.length - 1]!
const start = () =>
  startEvents({ createSource, now: () => clock, onReconnect, isHidden: () => hidden })

const elapse = async (ms: number): Promise<void> => {
  clock += ms
  await vi.advanceTimersByTimeAsync(ms)
}

const tv = (online: boolean, active = false) => ({
  online,
  lastSeenAt: null,
  player: { active, state: active ? 'playing' : 'idle', title: '' }
})
const playing = { state: 'playing', title: 'Film' }
const refresh = (running: boolean, summary: string | null, error: string | null = null) => ({
  running,
  target: 'all',
  step: null,
  summary,
  error,
  finishedAt: null
})

beforeEach(() => {
  vi.useFakeTimers()
  clock = 1_000_000
  sources = []
  hidden = false
  createSource.mockClear()
  onReconnect.mockClear()
  phoneStore.set(initialState())
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('événements en direct', () => {
  it('se reconnecte au réveil si rien n’est arrivé depuis 25 s', () => {
    const events = start()
    expect(createSource).toHaveBeenCalledWith('/events')
    last().emit('open')
    clock += 26_000
    events.wake()
    expect(createSource).toHaveBeenCalledTimes(2)
    expect(onReconnect).toHaveBeenCalledTimes(1)
    expect(sources[0]!.closed).toBe(true)
    events.stop()
  })

  it('« Réessayer » remplace le flux tout de suite, même récent', () => {
    const events = start()
    last().emit('open')
    reconnectNow()
    expect(createSource).toHaveBeenCalledTimes(2)
    expect(onReconnect).toHaveBeenCalledTimes(1)
    expect(sources[0]!.closed).toBe(true)
    events.stop()
    reconnectNow()
    expect(createSource).toHaveBeenCalledTimes(2)
  })

  it('ne se reconnecte pas pour un aller-retour de 5 s', () => {
    const events = start()
    last().emit('open')
    clock += 5_000
    events.wake()
    expect(createSource).toHaveBeenCalledTimes(1)
    expect(onReconnect).not.toHaveBeenCalled()
    events.stop()
  })

  it('se reconnecte au réveil si le flux n’est plus ouvert, pas si la page est cachée', () => {
    const events = start()
    last().emit('open')
    last().readyState = 0
    clock += 2_000
    hidden = true
    events.wake()
    expect(createSource).toHaveBeenCalledTimes(1)
    hidden = false
    events.wake()
    expect(createSource).toHaveBeenCalledTimes(2)
    events.stop()
  })

  it('ne remplace le flux qu’une fois quand les réveils arrivent ensemble', () => {
    const events = start()
    clock += 26_000
    events.wake()
    events.wake()
    events.wake()
    expect(createSource).toHaveBeenCalledTimes(2)
    expect(onReconnect).toHaveBeenCalledTimes(1)
    events.stop()
  })

  it('remplace même un flux tout neuf s’il est fermé', () => {
    const events = start()
    last().readyState = 2
    events.wake()
    expect(createSource).toHaveBeenCalledTimes(2)
    events.stop()
  })

  it('PC en veille, seul : ne dit rien. À la demande : le dit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
    )
    const said: string[] = []
    const stopListening = phoneStore.subscribe(() => {
      const { toast } = phoneStore.get()
      if (toast) said.push(toast)
    })
    const events = startEvents({
      createSource,
      now: () => clock,
      onReconnect: (quiet) => void loadState(quiet)
    })
    for (let i = 0; i < 12; i++) await elapse(10_000)
    expect(createSource.mock.calls.length).toBeGreaterThan(2)
    expect(said).toEqual([])
    reconnectNow()
    await elapse(0)
    expect(said).toEqual([expect.stringMatching(/^PC injoignable/)])
    events.stop()
    stopListening()
  })

  it('se reconnecte seul après 40 s de silence', async () => {
    const events = start()
    last().emit('open')
    await elapse(30_000)
    last().emit('ping')
    await elapse(40_000)
    expect(createSource).toHaveBeenCalledTimes(1)
    await elapse(10_000)
    expect(createSource).toHaveBeenCalledTimes(2)
    expect(onReconnect).toHaveBeenCalledTimes(1)
    events.stop()
  })

  it('remplace un flux fermé au contrôle suivant, sauf page cachée', async () => {
    const events = start()
    last().readyState = 2
    hidden = true
    await elapse(10_000)
    expect(createSource).toHaveBeenCalledTimes(1)
    hidden = false
    await elapse(10_000)
    expect(createSource).toHaveBeenCalledTimes(2)
    events.stop()
  })

  it('ne fait plus rien après stop', async () => {
    const events = start()
    events.stop()
    expect(last().closed).toBe(true)
    await elapse(60_000)
    events.wake()
    expect(createSource).toHaveBeenCalledTimes(1)
  })

  it('suit la connexion', () => {
    const events = start()
    last().emit('error')
    expect(phoneStore.get().connected).toBe(false)
    last().emit('ping')
    expect(phoneStore.get().connected).toBe(true)
    events.stop()
  })

  it('ignore l’erreur d’un flux remplacé', () => {
    const events = start()
    clock += 30_000
    events.wake()
    sources[0]!.emit('error')
    expect(phoneStore.get().connected).toBe(true)
    events.stop()
  })

  it('range lecteur, TV et mise à jour, et passe sur la TV allumée', () => {
    const events = start()
    last().emit('tizen', tv(true))
    last().emit('player', playing)
    last().emit('refresh', refresh(true, null))
    expect(phoneStore.get()).toMatchObject({
      tv: { online: true },
      player: playing,
      refresh: { running: true },
      target: { screen: 'samsung', explicit: false },
      toast: null
    })
    last().emit('player', 'pas du JSON')
    expect(phoneStore.get().player).toMatchObject(playing)
    last().emit('refresh', refresh(false, 'Catalogues à jour : films.'))
    expect(phoneStore.get().toast).toBe('Catalogues à jour : films.')
    events.stop()
  })

  it('annonce l’échec d’une mise à jour', () => {
    const events = start()
    last().emit('refresh', refresh(true, null))
    last().emit('refresh', refresh(false, null, 'Échec pour : films.'))
    expect(phoneStore.get().toast).toBe('Échec pour : films.')
    events.stop()
  })

  it('retire « Lancement… » quand l’écran visé lit', () => {
    const events = start()
    phoneStore.set({ pending: { screen: 'pc', title: 'Film', until: Date.now() + 12_000 } })
    last().emit('tizen', tv(true, true))
    expect(phoneStore.get().pending).not.toBeNull()
    last().emit('player', playing)
    expect(phoneStore.get().pending).toBeNull()
    events.stop()
  })
})

describe('état', () => {
  const server = (over: object = {}) => ({
    player: playing,
    pcPayload: { type: 'movie', id: 7, sourceId: 'b' },
    tizen: tv(false),
    refresh: refresh(false, null),
    connections: [{ id: 'b' }],
    defaultSourceScope: 'mix',
    ...over
  })
  const answer = (body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))

  it('a l’écran PC par défaut, même sans stockage', () => {
    expect(initialState().target).toEqual({ screen: 'pc', explicit: false })
  })

  it('efface le message et « Lancement… » à leur échéance', async () => {
    phoneStore.set({ toast: 'a' })
    await elapse(2_000)
    phoneStore.set({ toast: 'b' })
    await elapse(2_000)
    expect(phoneStore.get().toast).toBe('b')
    await elapse(800)
    expect(phoneStore.get().toast).toBeNull()

    phoneStore.set({ pending: { screen: 'pc', title: 'Film', until: Date.now() + 12_000 } })
    await elapse(11_999)
    expect(phoneStore.get().pending).not.toBeNull()
    await elapse(1)
    expect(phoneStore.get().pending).toBeNull()
  })

  it('coûte au plus deux lectures pour des demandes simultanées', async () => {
    const fetchMock = answer(server())
    vi.stubGlobal('fetch', fetchMock)
    await Promise.all([loadState(), loadState(), loadState()])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(phoneStore.get()).toMatchObject({ player: playing, sourceScope: 'mix' })
    expect(phoneStore.get().server?.connections).toHaveLength(1)
  })

  it('garde la source choisie, puis revient à la principale si elle disparaît', async () => {
    vi.stubGlobal('fetch', answer(server()))
    await loadState()
    phoneStore.set({ sourceScope: 'b' })
    vi.stubGlobal('fetch', answer(server({ pcPayload: null })))
    await loadState()
    expect(phoneStore.get().sourceScope).toBe('b')
    expect(phoneStore.get().server?.pcPayload).toMatchObject({ id: 7 })
    vi.stubGlobal('fetch', answer(server({ connections: [] })))
    await loadState()
    expect(phoneStore.get().sourceScope).toBe('master')
  })

  it('affiche l’échec de la lecture de l’état', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('fetch failed')))
    )
    await loadState()
    expect(phoneStore.get().toast).toContain('PC injoignable')
  })

  it('rend la même valeur tant que la sélection ne change pas', () => {
    const select = createSelection<{ a: number; b: number }>()
    const derived = (s: { a: number }) => ({ list: [{ a: s.a }] })
    const first = select({ a: 1, b: 1 }, derived)
    expect(select({ a: 1, b: 2 }, derived)).toBe(first)
    expect(select({ a: 1, b: 2 }, (s) => ({ list: [{ a: s.a }] }))).toBe(first)
    expect(select({ a: 2, b: 2 }, derived)).toEqual({ list: [{ a: 2 }] })
  })

  it('ne prévient pas les abonnés quand rien ne change', () => {
    const listener = vi.fn()
    const unsubscribe = phoneStore.subscribe(listener)
    phoneStore.set({ connected: true })
    expect(listener).not.toHaveBeenCalled()
    phoneStore.set({ connected: false })
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  /** Un `fetch` dont le test choisit quand et quoi il répond. */
  const deferred = () => {
    const calls: { ok(body: unknown): void; fail(): void }[] = []
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve, reject) => {
          calls.push({
            ok: (body) => resolve(new Response(JSON.stringify(body), { status: 200 })),
            fail: () => reject(new TypeError('fetch failed'))
          })
        })
    )
    vi.stubGlobal('fetch', fetchMock)
    return { calls, fetchMock }
  }
  const settle = () => vi.advanceTimersByTimeAsync(0)

  it('un événement arrivé pendant la lecture l’emporte sur elle', async () => {
    const { calls } = deferred()
    const done = loadState()
    applyPlayer({ ...playing, state: 'paused' } as never)
    applyTv(tv(true) as never)
    applyRefresh(refresh(false, 'Fini.') as never)
    calls[0]!.ok(server({ refresh: refresh(true, null) }))
    await done
    const { player, tv: seen, refresh: update, target, server: snapshot } = phoneStore.get()
    expect(player).toMatchObject({ state: 'paused' })
    expect(seen).toMatchObject({ online: true })
    expect(update).toMatchObject({ running: false })
    expect(target.screen).toBe('samsung')
    expect(snapshot).toMatchObject({
      player: { state: 'paused' },
      tizen: { online: true },
      refresh: { running: false },
      connections: [{ id: 'b' }]
    })
  })

  it('n’écarte que le champ qui a bougé', async () => {
    const { calls } = deferred()
    const done = loadState()
    applyTv(tv(true) as never)
    calls[0]!.ok(server())
    await done
    expect(phoneStore.get()).toMatchObject({ player: playing, tv: { online: true } })
  })

  it('tient `server` à jour avec le direct', async () => {
    vi.stubGlobal('fetch', answer(server()))
    await loadState()
    applyPlayer({ ...playing, state: 'paused' } as never)
    applyTv(tv(true) as never)
    applyRefresh(refresh(true, null) as never)
    expect(phoneStore.get().server).toMatchObject({
      player: { state: 'paused' },
      tizen: { online: true },
      refresh: { running: true }
    })
  })

  it('relit une fois de plus quand on redemande pendant une lecture', async () => {
    const { calls, fetchMock } = deferred()
    const first = loadState()
    const resolved = vi.fn()
    void loadState().then(resolved)
    void loadState()
    calls[0]!.ok(server())
    await settle()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(resolved).not.toHaveBeenCalled()
    calls[1]!.ok(server({ defaultSourceScope: 'master', connections: [{ id: 'c' }] }))
    await first
    await settle()
    expect(resolved).toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(phoneStore.get().server?.connections).toEqual([{ id: 'c' }])
  })

  it('relit aussi après un échec', async () => {
    const { calls, fetchMock } = deferred()
    const first = loadState()
    void loadState()
    calls[0]!.fail()
    await settle()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    calls[1]!.ok(server())
    await first
    expect(phoneStore.get().player).toMatchObject(playing)
  })

  it('une lecture réussie rétablit la connexion', async () => {
    phoneStore.set({ connected: false })
    vi.stubGlobal('fetch', answer(server()))
    await loadState()
    expect(phoneStore.get().connected).toBe(true)
  })

  it('ne déguise pas en message une erreur venue de la page', async () => {
    const unsubscribe = phoneStore.subscribe(() => {
      throw new Error('boom in subscriber')
    })
    vi.stubGlobal('fetch', answer(server()))
    await expect(loadState()).rejects.toThrow('boom in subscriber')
    unsubscribe()
    expect(phoneStore.get().toast).toBeNull()
  })
})
