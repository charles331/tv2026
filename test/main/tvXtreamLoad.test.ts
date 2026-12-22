/**
 * The TV direct client (tizen-app/js/xtream.js) must load the Xtream catalogues
 * one request at a time: low-end Samsung TVs run out of memory or get HTTP 429
 * when the VOD and series catalogues are fetched in parallel.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

type Xtream = {
  testAndSave: (u: string, user: string, pass: string) => Promise<unknown>
  handleApi: (method: string, path: string) => Promise<{ items: Array<{ lang: string | null }> }>
}

function loadXtream(): { xtream: Xtream; actions: string[]; maxInFlight: () => number } {
  const root = path.resolve(__dirname, '../..')
  const src = fs.readFileSync(path.join(root, 'tizen-app/js/xtream.js'), 'utf8')
  const store = new Map<string, string>()
  const localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k)
  }
  const actions: string[] = []
  let inFlight = 0
  let max = 0
  const payload = (action: string): unknown => {
    if (action === 'get_vod_categories')
      return [{ category_id: '1', category_name: 'FR | Films VF' }]
    if (action === 'get_vod_streams') {
      return [
        { stream_id: 1, name: 'Dune 2021', category_id: '1' },
        { stream_id: 2, name: 'Alien 1979', category_id: '1' }
      ]
    }
    if (action === 'get_series_categories') return [{ category_id: '2', category_name: 'Séries' }]
    if (action === 'get_series') return [{ series_id: 9, name: 'Andor', category_id: '2' }]
    return { user_info: { auth: 1, status: 'Active' } }
  }
  const fetch = async (url: string) => {
    const action = new URL(url).searchParams.get('action') ?? ''
    actions.push(action)
    inFlight++
    max = Math.max(max, inFlight)
    await new Promise((r) => setTimeout(r, 5))
    inFlight--
    return { ok: true, status: 200, json: async () => payload(action) }
  }
  const window: Record<string, unknown> = { localStorage, fetch, crypto: crypto.webcrypto }
  vm.runInNewContext(src, {
    window,
    localStorage,
    fetch,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    setTimeout,
    clearTimeout,
    URL,
    console
  })
  return { xtream: window.TV2026Xtream as Xtream, actions, maxInFlight: () => max }
}

describe('TV direct client catalogue loading', () => {
  it('fetches categories before streams and shares one load between parallel callers', async () => {
    const { xtream, actions } = loadXtream()
    await xtream.testAndSave('http://iptv.test:8080', 'alice', 's3cr3t')
    actions.length = 0

    const [recent, rated, series] = await Promise.all([
      xtream.handleApi(
        'GET',
        '/api/browse?kind=movie&page=1&pageSize=20&full=1&sortBy=addedAt&sortDir=desc'
      ),
      xtream.handleApi(
        'GET',
        '/api/browse?kind=movie&page=1&pageSize=20&full=1&sortBy=rating&sortDir=desc'
      ),
      xtream.handleApi(
        'GET',
        '/api/browse?kind=series&page=1&pageSize=20&full=1&sortBy=lastModified&sortDir=desc'
      )
    ])

    expect(recent.items).toHaveLength(2)
    expect(rated.items).toHaveLength(2)
    expect(series.items).toHaveLength(1)
    // Movie items inherit the category's « VF » tag (parsed once per category).
    expect(recent.items.every((x) => x.lang === 'VF')).toBe(true)
    expect(actions.filter((a) => a === 'get_vod_streams')).toHaveLength(1)
    expect(actions.indexOf('get_vod_categories')).toBeLessThan(actions.indexOf('get_vod_streams'))
    expect(actions.indexOf('get_series_categories')).toBeLessThan(actions.indexOf('get_series'))
  })

  it('loads the catalogues one request at a time', async () => {
    const { xtream, maxInFlight } = loadXtream()
    await xtream.testAndSave('http://iptv.test:8080', 'alice', 's3cr3t')
    await xtream.handleApi(
      'GET',
      '/api/browse?kind=movie&page=1&pageSize=20&sortBy=addedAt&sortDir=desc'
    )
    await xtream.handleApi(
      'GET',
      '/api/browse?kind=series&page=1&pageSize=20&sortBy=lastModified&sortDir=desc'
    )
    expect(maxInFlight()).toBe(1)
  })
})
