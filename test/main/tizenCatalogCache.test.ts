import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SOURCE = fs.readFileSync(path.join(process.cwd(), 'tizen-app/js/xtream.js'), 'utf8')
const DAY = 24 * 60 * 60 * 1000

interface Browse {
  categories: { id: string; name: string }[]
  partialCategoryId: string | null
  total: number
  items: { id: number; title: string }[]
}
interface Xtream {
  saveConfig(url: string, user: string, pass: string): Promise<unknown>
  clearConfig(): void
  handleApi(method: string, path: string, body?: unknown): Promise<Browse>
}

/** Just enough IndexedDB for one key/value store. */
function fakeIndexedDb(data: Map<string, unknown>): unknown {
  return {
    open() {
      const db = {
        createObjectStore() {},
        close() {},
        transaction() {
          const tx: { oncomplete?: () => void; objectStore: () => unknown } = {
            objectStore: () => ({
              get: (k: string) => ({ result: structuredClone(data.get(k)) }),
              put: (v: unknown, k: string) => (data.set(k, structuredClone(v)), { result: k }),
              clear: () => (data.clear(), { result: undefined })
            })
          }
          queueMicrotask(() => tx.oncomplete?.())
          return tx
        }
      }
      const req: { result: unknown; onsuccess?: () => void } = { result: db }
      queueMicrotask(() => req.onsuccess?.())
      return req
    }
  }
}

const MOVIES = [
  { stream_id: 1, name: 'Vieux', category_id: '10', added: '100' },
  { stream_id: 2, name: 'Récent', category_id: '10', added: '300' },
  { stream_id: 3, name: 'Autre', category_id: '20', added: '200' }
]

class Provider {
  calls: string[] = []
  movies: unknown = MOVIES
  ignoresCategory = false
  failCategory = false
  /** When set, the complete list waits for this promise. */
  gate: Promise<void> | null = null

  fetch = async (raw: string): Promise<unknown> => {
    const q = new URL(raw).searchParams
    const action = q.get('action') ?? ''
    const cat = q.get('category_id')
    this.calls.push(cat ? `${action}:${cat}` : action)
    let body: unknown = []
    if (action === 'get_vod_categories') {
      body = [
        { category_id: '10', category_name: 'Action' },
        { category_id: '20', category_name: 'Drame' }
      ]
    } else if (action === 'get_vod_streams') {
      if (cat && this.failCategory) return { ok: false, status: 500 }
      if (!cat && this.gate) await this.gate
      body =
        cat && !this.ignoresCategory ? MOVIES.filter((m) => m.category_id === cat) : this.movies
    }
    return { ok: true, json: async () => body }
  }
}

function launch(provider: Provider, data: Map<string, unknown> | null): { api: Xtream; events: string[] } {
  const store = new Map<string, string>()
  const events: string[] = []
  const win: Record<string, unknown> = {
    crypto: webcrypto,
    dispatchEvent: (e: { detail: { kind: string } }) => events.push(e.detail.kind)
  }
  if (data) win.indexedDB = fakeIndexedDb(data)
  vm.runInNewContext(SOURCE, {
    window: win,
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k)
    },
    fetch: provider.fetch,
    CustomEvent: class {
      detail: unknown
      constructor(_t: string, init: { detail: unknown }) {
        this.detail = init.detail
      }
    },
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (t: NodeJS.Timeout) => clearTimeout(t),
    Date,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    btoa,
    atob
  })
  return { api: win.TV2026Xtream as Xtream, events }
}

const BROWSE = '/api/browse?kind=movie&page=1&pageSize=36&sortBy=addedAt&sortDir=desc'
const flush = (): Promise<unknown> => vi.advanceTimersByTimeAsync(1)

describe('Tizen standalone catalogue', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function start(
    provider: Provider,
    data: Map<string, unknown> | null,
    user = 'alice'
  ): Promise<ReturnType<typeof launch>> {
    const tv = launch(provider, data)
    await tv.api.saveConfig('http://iptv.test', user, 's3cr3t')
    return tv
  }

  it('shows one category first, then the complete catalogue sorted by date added', async () => {
    const provider = new Provider()
    let open = (): void => {}
    provider.gate = new Promise((r) => (open = r))
    const { api, events } = await start(provider, new Map())

    const first = await api.handleApi('GET', BROWSE)
    expect(first.partialCategoryId).toBe('10')
    expect(first.items.map((i) => i.id)).toEqual([2, 1])
    expect(events).toEqual([])

    open()
    await flush()
    expect(events).toEqual(['movie'])
    const full = await api.handleApi('GET', BROWSE)
    expect(full.partialCategoryId).toBeNull()
    expect(full.items.map((i) => i.id)).toEqual([2, 3, 1])
    expect(provider.calls).toEqual(['get_vod_categories', 'get_vod_streams:10', 'get_vod_streams'])
  })

  it('serves the next launch from the TV without calling the provider', async () => {
    const data = new Map<string, unknown>()
    await (await start(new Provider(), data)).api.handleApi('GET', BROWSE)
    await flush()
    const saved = JSON.stringify([...data])
    expect(saved).not.toContain('s3cr3t')
    expect(saved).not.toContain('alice')

    const again = new Provider()
    const { api } = await start(again, data)
    expect((await api.handleApi('GET', BROWSE)).total).toBe(3)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(again.calls).toEqual([])
  })

  it('shows an old catalogue at once and renews it behind, keeping it if the answer is empty', async () => {
    const data = new Map<string, unknown>()
    await (await start(new Provider(), data)).api.handleApi('GET', BROWSE)
    await flush()
    vi.setSystemTime(Date.now() + DAY + 1000)

    const empty = new Provider()
    empty.movies = []
    const bad = await start(empty, data)
    expect((await bad.api.handleApi('GET', BROWSE)).total).toBe(3)
    expect(empty.calls).toEqual([])
    await vi.advanceTimersByTimeAsync(5000)
    expect(empty.calls).toContain('get_vod_streams')
    expect((await bad.api.handleApi('GET', BROWSE)).total).toBe(3)

    const good = new Provider()
    good.movies = [...MOVIES, { stream_id: 4, name: 'Nouveau', category_id: '20', added: '400' }]
    const ok = await start(good, data)
    expect((await ok.api.handleApi('GET', BROWSE)).total).toBe(3)
    await vi.advanceTimersByTimeAsync(5000)
    expect((await ok.api.handleApi('GET', BROWSE)).items[0]?.id).toBe(4)
  })

  it('never shows the catalogue of another account, and erases it on sign-out', async () => {
    const data = new Map<string, unknown>()
    await (await start(new Provider(), data)).api.handleApi('GET', BROWSE)
    await flush()
    const other = new Provider()
    const { api } = await start(other, data, 'bob')
    await api.handleApi('GET', BROWSE)
    expect(other.calls[0]).toBe('get_vod_categories')
    await flush()
    api.clearConfig()
    await flush()
    expect(data.size).toBe(0)
  })

  it('discards a download that ends after sign-out', async () => {
    const provider = new Provider()
    let open = (): void => {}
    provider.gate = new Promise((r) => (open = r))
    const data = new Map<string, unknown>()
    const { api, events } = await start(provider, data)
    await api.handleApi('GET', BROWSE)
    api.clearConfig()
    open()
    await flush()
    expect(data.size).toBe(0)
    expect(events).toEqual([])
  })

  it('keeps only the asked category when the provider ignores category_id', async () => {
    const provider = new Provider()
    provider.ignoresCategory = true
    provider.gate = null
    const { api } = await start(provider, new Map())
    const res = await api.handleApi('GET', BROWSE + '&categoryId=20')
    expect(res.items.map((i) => i.id)).toEqual([3])
  })

  it('falls back to the complete list without category support or IndexedDB', async () => {
    const provider = new Provider()
    provider.failCategory = true
    const { api } = await start(provider, null)
    const res = await api.handleApi('GET', BROWSE)
    expect(res.partialCategoryId).toBeNull()
    expect(res.total).toBe(3)
  })

  it('downloads again on demand', async () => {
    const provider = new Provider()
    const { api } = await start(provider, new Map())
    await api.handleApi('GET', BROWSE)
    await flush()
    provider.calls = []
    await api.handleApi('POST', '/api/refresh', { target: 'movie' })
    expect(provider.calls).toEqual(['get_vod_categories', 'get_vod_streams'])
  })

  it('waits for the complete list for the home rows and for a language filter', async () => {
    for (const extra of ['&full=1', '&audio=fr']) {
      const provider = new Provider()
      provider.movies = MOVIES.map((m) => ({ ...m, name: `${m.name} VF` }))
      const { api } = await start(provider, new Map())
      const res = await api.handleApi('GET', BROWSE + extra)
      expect(res.partialCategoryId).toBeNull()
      expect(res.items.map((i) => i.id)).toEqual([2, 3, 1])
      expect(provider.calls).toEqual(['get_vod_categories', 'get_vod_streams'])
    }
  })

  it('still filters by language after a restart from the saved copy', async () => {
    const data = new Map<string, unknown>()
    const provider = new Provider()
    provider.movies = [...MOVIES, { stream_id: 4, name: 'Film VF', category_id: '20', added: '50' }]
    await (await start(provider, data)).api.handleApi('GET', BROWSE + '&full=1')
    await flush()
    const again = new Provider()
    const { api } = await start(again, data)
    expect((await api.handleApi('GET', BROWSE + '&audio=fr')).items.map((i) => i.id)).toEqual([4])
    expect(again.calls).toEqual([])
  })

  it('never downloads two complete catalogues at the same time', async () => {
    const provider = new Provider()
    let open = (): void => {}
    provider.gate = new Promise((r) => (open = r))
    const { api } = await start(provider, new Map())
    await api.handleApi('GET', BROWSE)
    const refresh = api.handleApi('POST', '/api/refresh', { target: 'series' })
    await flush()
    expect(provider.calls).not.toContain('get_series')
    open()
    await refresh
    expect(provider.calls).toContain('get_series')
  })
})
