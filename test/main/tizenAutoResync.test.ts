/**
 * Samsung AVPlay can lose its audio clock mid-movie: the sound stops and the
 * picture races ahead, with no error event. A seek to the current position
 * recovers it (what the "Resync" button does), so avplay.js does it by itself.
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Listener = {
  oncurrentplaytime: (ms: number) => void
  onerror: (type: string) => void
  onbufferingstart: () => void
  onbufferingcomplete: () => void
}
type Player = {
  play: (payload: { type: string; id: number }) => Promise<void>
  togglePause: () => void
  stop: () => void
  resync: () => void
  setAutoResync: (on: boolean) => void
  isAutoResyncEnabled: () => boolean
  configure: (cb: { onToast: (m: string) => void }) => void
  seekDelta: (secs: number) => void
}

function fakeEl(): Record<string, unknown> {
  const classes = new Set<string>()
  return {
    style: {},
    classList: {
      add: (c: string) => void classes.add(c),
      remove: (c: string) => void classes.delete(c),
      toggle: () => undefined,
      contains: (c: string) => classes.has(c)
    },
    focus: () => undefined,
    pause: () => undefined,
    load: () => undefined,
    setAttribute: () => undefined,
    removeAttribute: () => undefined
  }
}

async function start(type = 'movie', store: Record<string, string> = {}) {
  const els = new Map<string, Record<string, unknown>>()
  let avState = 'IDLE'
  const seekTo = vi.fn((_ms: number, ok?: () => void) => ok?.())
  const fixes: string[] = []
  const toasts: string[] = []
  const prepareAsync = vi.fn((ok: () => void, _fail: () => void) => ok())
  const open = vi.fn()
  const setBufferingParam = vi.fn()
  let listener!: Listener
  const avplay = {
    open,
    setDisplayRect: () => undefined,
    setDisplayMethod: () => undefined,
    setBufferingParam,
    setListener: (l: Listener) => void (listener = l),
    prepareAsync,
    getDuration: () => 7_200_000,
    getTotalTrackInfo: () => [],
    play: () => void (avState = 'PLAYING'),
    pause: () => void (avState = 'PAUSED'),
    stop: () => undefined,
    close: () => undefined,
    getState: () => avState,
    seekTo
  }
  const window: Record<string, unknown> = {
    addEventListener: () => undefined,
    webapis: { avplay },
    TV2026Api: {
      post: async () => ({ streamUrl: 'http://tv.test/movie/1.mkv', title: 'Film', directXtream: true })
    }
  }
  vm.runInNewContext(fs.readFileSync(path.resolve('tizen-app/js/avplay.js'), 'utf8'), {
    window,
    document: {
      hidden: false,
      body: fakeEl(),
      addEventListener: () => undefined,
      getElementById: (id: string) => {
        if (!els.has(id)) els.set(id, fakeEl())
        return els.get(id)
      }
    },
    URL,
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => void (store[k] = v),
      removeItem: (k: string) => void delete store[k]
    },
    Date,
    setTimeout,
    clearTimeout
  })
  const player = window.TV2026Player as Player
  player.configure({
    onToast: (m) => {
      toasts.push(m)
      if (m.includes('resynchronisation automatique')) fixes.push(m)
    }
  })
  await player.play({ type, id: 1 })
  let ms = 0
  /** Advance the wall clock by `secs`, the media clock running at `rate`. */
  const run = (secs: number, rate: number): void => {
    for (let i = 0; i < secs * 2; i++) {
      vi.advanceTimersByTime(500)
      ms += 500 * rate
      listener.oncurrentplaytime(ms)
    }
  }
  return { player, seekTo, open, setBufferingParam, prepareAsync, fixes, toasts, run, listener, jump: (d: number) => void (ms += d), at: () => ms }
}

describe('Samsung TV automatic A/V resync', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('seeks back to where the picture started racing, once', async () => {
    const t = await start()
    t.run(600, 1)
    expect(t.seekTo).not.toHaveBeenCalled()
    t.run(7, 2)
    expect(t.seekTo).toHaveBeenCalledTimes(1)
    const target = t.seekTo.mock.calls[0]![0]
    expect(target).toBeGreaterThanOrEqual(596_000)
    expect(target).toBeLessThanOrEqual(604_000)
  })

  it('leaves normal playback, clock jitter and a single timestamp jump alone', async () => {
    const t = await start()
    t.run(60, 1.04)
    t.jump(4000)
    t.run(60, 1)
    t.jump(45_000)
    t.run(60, 1)
    // UI thread frozen 3 s, then the late ticks arrive in one burst
    t.run(3, 0)
    t.jump(3000)
    t.run(60, 1)
    expect(t.seekTo).not.toHaveBeenCalled()
  })

  it('does not mistake a user seek, a pause or a rebuffer for a race', async () => {
    const t = await start()
    t.run(30, 1)
    for (let i = 0; i < 5; i++) {
      t.player.seekDelta(5)
      t.jump(5000)
      t.run(1, 1)
    }
    const userSeeks = t.seekTo.mock.calls.length
    t.player.togglePause()
    vi.advanceTimersByTime(60_000)
    t.player.togglePause()
    t.run(20, 1)
    t.listener.onbufferingstart()
    vi.advanceTimersByTime(1000)
    t.listener.onbufferingcomplete()
    t.run(20, 1)
    expect(t.seekTo).toHaveBeenCalledTimes(userSeeks)
  })

  it('stops after 3 attempts in 10 minutes instead of looping', async () => {
    const t = await start()
    t.run(60, 1)
    t.run(200, 2)
    expect(t.fixes).toHaveLength(3)
    // The second attempt reopens the stream, further on than the first one, not at the same spot
    expect(t.open.mock.calls.length).toBeGreaterThan(1)
    expect(t.seekTo.mock.calls[1]![0]).toBeGreaterThan(t.seekTo.mock.calls[0]![0])
  })

  it('recovers the slow clock measured on a real TV when the sound drops', async () => {
    const t = await start()
    t.run(5, 0.97)
    t.run(390, 1)
    expect(t.seekTo).not.toHaveBeenCalled()
    // 5 s windows read on the TV: 1.00 … 1.00, 0.79, 0.84, 0.85, no buffering event
    t.run(5, 0.79)
    t.run(5, 0.84)
    expect(t.seekTo).toHaveBeenCalledTimes(1)
    expect(t.seekTo.mock.calls[0]![0]).toBeGreaterThanOrEqual(390_000)
    expect(t.seekTo.mock.calls[0]![0]).toBeLessThanOrEqual(398_000)
  })

  it('is not reset by a short return to normal speed in the middle of the bug', async () => {
    const t = await start()
    t.run(209, 1)
    // Alternating speed, as read on the TV (0.70, 0.87, 1.02, 0.86, 0.74): never slow twice in a row
    for (let i = 0; i < 2; i++) {
      t.run(3, 0.7)
      t.run(3, 1.02)
    }
    expect(t.seekTo).toHaveBeenCalledTimes(1)
  })

  it('ignores isolated hiccups far apart', async () => {
    const t = await start()
    for (let i = 0; i < 10; i++) {
      t.run(30, 1)
      t.run(2, 0.5)
    }
    expect(t.seekTo).not.toHaveBeenCalled()
  })

  it('recovers a silent freeze, with or without clock ticks', async () => {
    const t = await start()
    t.run(600, 1)
    t.run(11, 0.05) // picture barely moving
    expect(t.seekTo).toHaveBeenCalledTimes(1)
    expect(t.seekTo.mock.calls[0]![0]).toBeGreaterThanOrEqual(599_000)
    expect(t.seekTo.mock.calls[0]![0]).toBeLessThanOrEqual(601_000)
    t.run(60, 1)
    vi.advanceTimersByTime(11_000) // no tick at all
    expect(t.fixes).toHaveLength(2)
    expect(t.open).toHaveBeenCalledTimes(1) // playback was fine since the first seek: seek again
    vi.advanceTimersByTime(300_000)
    expect(t.fixes).toHaveLength(3)
    expect(t.open).toHaveBeenCalledTimes(2) // that seek did not help: reopen
  })

  it('does not treat a pause, a rebuffer, a stop or the end credits as a freeze', async () => {
    const t = await start()
    t.run(30, 1)
    t.player.togglePause()
    vi.advanceTimersByTime(60_000)
    t.player.togglePause()
    t.run(5, 1)
    t.listener.onbufferingstart()
    vi.advanceTimersByTime(2000)
    t.run(20, 0)
    expect(t.seekTo).not.toHaveBeenCalled()
    const end = await start()
    end.jump(7_198_000)
    end.run(1, 1)
    vi.advanceTimersByTime(60_000)
    expect(end.seekTo).not.toHaveBeenCalled()
    const stopped = await start()
    stopped.run(30, 1)
    stopped.player.stop()
    vi.advanceTimersByTime(60_000)
    expect(stopped.seekTo).not.toHaveBeenCalled()
  })

  it('does not seek a second time because the first seek had to buffer', async () => {
    const t = await start()
    t.run(60, 1)
    t.run(10, 0.8)
    expect(t.seekTo).toHaveBeenCalledTimes(1)
    t.listener.onbufferingstart()
    vi.advanceTimersByTime(4000) // measured on the TV
    t.listener.onbufferingcomplete()
    t.run(60, 1)
    expect(t.seekTo).toHaveBeenCalledTimes(1)
    // A long rebuffer that no seek caused is still re-aligned
    t.listener.onbufferingstart()
    vi.advanceTimersByTime(4000)
    t.listener.onbufferingcomplete()
    expect(t.seekTo).toHaveBeenCalledTimes(2)
  })

  it('ignores repeated Resync presses, and reopens the stream when a seek did not help', async () => {
    const t = await start()
    t.run(60, 1)
    t.player.resync()
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(2000)
      t.player.resync()
    }
    expect(t.seekTo).toHaveBeenCalledTimes(1)
    expect(t.open).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5000)
    t.player.resync()
    await vi.advanceTimersByTimeAsync(2000)
    expect(t.open).toHaveBeenCalledTimes(2)
    // reopened at the same position
    expect(t.seekTo).toHaveBeenLastCalledWith(60_000, expect.anything(), expect.anything())
  })

  it('does not resync when the clock stays on the final position before the end event', async () => {
    const t = await start()
    t.run(60, 1)
    t.jump(7_200_000 - t.at())
    t.run(30, 0)
    expect(t.fixes).toHaveLength(0)
    expect(t.seekTo).not.toHaveBeenCalled()
  })

  it('reopens the stream at once, without blaming the network', async () => {
    const t = await start()
    t.run(60, 1)
    t.player.resync()
    vi.advanceTimersByTime(11_000)
    t.player.resync()
    await vi.advanceTimersByTimeAsync(100)
    expect(t.open).toHaveBeenCalledTimes(2)
    expect(t.toasts.filter((m) => m.includes('Micro-coupure'))).toEqual([])
  })

  it('keeps every retry available when reopening after earlier network errors', async () => {
    const t = await start()
    t.player.setAutoResync(false) // only the manual button here
    t.run(60, 1)
    for (let i = 0; i < 5; i++) {
      t.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED')
      await vi.advanceTimersByTimeAsync(9000)
    }
    expect(t.open).toHaveBeenCalledTimes(6)
    vi.advanceTimersByTime(11_000)
    t.prepareAsync.mockImplementationOnce((_ok, fail) => fail())
    t.player.resync()
    await vi.advanceTimersByTimeAsync(5000)
    expect(t.open).toHaveBeenCalledTimes(8) // the reopening failed once, then was retried
  })

  it('loads 10 s before starting or resuming a movie, and keeps live channels quick', async () => {
    const secs = (t: Awaited<ReturnType<typeof start>>) => t.setBufferingParam.mock.calls.map((c) => c[2])
    expect(secs(await start())).toEqual([10, 10])
    expect(secs(await start('live'))).toEqual([4, 5])
  })

  it('can be turned off, and the choice survives a restart', async () => {
    const store: Record<string, string> = {}
    const first = await start('movie', store)
    expect(first.player.isAutoResyncEnabled()).toBe(true)
    first.player.setAutoResync(false)

    const t = await start('movie', store)
    expect(t.player.isAutoResyncEnabled()).toBe(false)
    t.run(60, 1)
    t.run(30, 0.8)
    vi.advanceTimersByTime(60_000)
    expect(t.fixes).toHaveLength(0)
    expect(t.seekTo).not.toHaveBeenCalled()
    t.player.resync() // the manual button still works
    expect(t.seekTo).toHaveBeenCalledTimes(1)
  })

  it('never seeks in a live channel', async () => {
    const t = await start('live')
    t.run(60, 2)
    expect(t.seekTo).not.toHaveBeenCalled()
  })
})
