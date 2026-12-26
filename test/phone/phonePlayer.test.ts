import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlayRequest } from '@phone/lib/launch'
import { ApiError } from '@phone/lib/api'
import { createPhonePlayer } from '@phone/lib/phonePlayer'
import { fakeVideo, hlsReply } from './fakeVideo'

const film: PlayRequest = {
  payload: { type: 'movie', id: 7, sourceId: 'b' },
  title: 'La Marée haute',
  startSecs: 2285
}
const live: PlayRequest = { payload: { type: 'live', id: 201, sourceId: 'a' }, title: 'Chaîne Une' }

const post = vi.fn()
/** Les réponses à `/api/hls/start`, dans l'ordre ; ensuite, une session `sN`. */
let starts: (() => Promise<unknown>)[] = []
let sessions = 0
let video: ReturnType<typeof fakeVideo>
let player: ReturnType<typeof createPhonePlayer>

const sent = (path: string) => post.mock.calls.filter(([p]) => p === path).map(([, body]) => body)
const paths = () => post.mock.calls.map(([path]) => path)
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_800_000_000_000)
  starts = []
  sessions = 0
  post.mockImplementation(async (path: string, body: { startSecs?: number }) => {
    if (path !== '/api/hls/start') return { ok: true }
    const next = starts.shift()
    if (next) return next()
    const id = `s${++sessions}`
    return hlsReply({
      sessionId: id,
      playlistPath: `/hls/${id}/index.m3u8`,
      startSecs: body.startSecs ?? 0
    })
  })
  video = fakeVideo()
  player = createPhonePlayer({ post, now: Date.now })
  player.attach(video)
})
afterEach(() => vi.useRealTimers())

describe('lecteur du téléphone', () => {
  it('démarre à la position demandée et lit la vidéo du même serveur', async () => {
    await player.start(film)
    expect(sent('/api/hls/start')).toEqual([
      { type: 'movie', id: 7, sourceId: 'b', startSecs: 2285 }
    ])
    // Pas l'adresse complète : la CSP n'admet que la même origine.
    expect(video.src).toBe('/hls/s1/index.m3u8')
    await flush()
    expect(player.get()).toMatchObject({
      phase: 'playing',
      positionSecs: 2285,
      durationSecs: 6720,
      title: 'La Marée haute'
    })
  })

  it('« depuis le début » ignore la position', async () => {
    await player.start({ ...film, fromStart: true })
    expect(sent('/api/hls/start')).toEqual([{ type: 'movie', id: 7, sourceId: 'b' }])
  })

  it('attend que l’écran apporte la vidéo', async () => {
    const early = createPhonePlayer({ post, now: Date.now })
    await early.start(film)
    expect(early.get()?.phase).toBe('loading')
    early.attach(video)
    await flush()
    expect(video.src).toBe('/hls/s1/index.m3u8')
    expect(early.get()?.phase).toBe('playing')
  })

  it('ferme la session arrivée après un abandon', async () => {
    let answer!: (r: unknown) => void
    starts.push(() => new Promise((done) => (answer = done)))
    const started = player.start(film)
    await flush()
    await player.stop()
    expect(player.get()).toBeNull()
    post.mockClear()
    answer(hlsReply({ sessionId: 'tardive' }))
    await started
    await flush()
    expect(post.mock.calls.map(([p, b]) => [p, b])).toEqual([
      ['/api/hls/stop', { sessionId: 'tardive' }]
    ])
    expect(video.src).toBe('')
    expect(player.get()).toBeNull()
  })

  it('abandonne une préparation en cours sans attendre sa session', async () => {
    starts.push(() => new Promise(() => {}))
    void player.start(film)
    await flush()
    await player.stop()
    // Sans session connue : le PC arrête ce qu'il prépare.
    expect(sent('/api/hls/stop')).toEqual([{}])
    // Rien n'a joué : la position enregistrée ailleurs reste la bonne.
    expect(sent('/api/progress')).toEqual([])
  })

  it('un échec arrivé après un abandon reste muet', async () => {
    let refuse!: (e: Error) => void
    starts.push(() => new Promise((_, fail) => (refuse = fail)))
    const started = player.start(film)
    await flush()
    await player.stop()
    refuse(new Error('Session interrompue.'))
    await started
    expect(player.get()).toBeNull()
  })

  it('sans réponse du PC, arrête la conversion qu’il a peut-être commencée', async () => {
    starts.push(async () => {
      throw new ApiError('Délai dépassé.', 0)
    })
    await player.start(film)
    await flush()
    expect(player.get()).toMatchObject({ phase: 'error', message: 'Délai dépassé.' })
    expect(sent('/api/hls/stop')).toEqual([{}])
  })

  it('refusée par le PC, n’arrête rien : il n’a rien commencé', async () => {
    for (const status of [409, 502]) {
      starts.push(async () => {
        throw new ApiError('Déjà utilisée par la TV.', status)
      })
      await player.start(film)
      await flush()
    }
    expect(sent('/api/hls/stop')).toEqual([])
  })

  it('un arrêt sans nom part toujours avant la lecture suivante', async () => {
    let saved!: () => void
    const answer = post.getMockImplementation()!
    post.mockImplementation((path: string, body: object) =>
      path === '/api/progress' ? new Promise<void>((done) => (saved = done)) : answer(path, body)
    )
    await player.start(film)
    await flush()
    video.at(20)
    starts.push(() => new Promise(() => {}))
    void player.seek(3000)
    const stopped = player.stop()
    const started = player.start({ ...film, payload: { type: 'movie', id: 8, sourceId: 'b' } })
    await flush()
    expect(sent('/api/hls/start').map((b) => b.id)).toEqual([7, 7])
    saved()
    await Promise.all([stopped, started])
    expect(post.mock.calls.slice(-3).map(([p, b]) => [p, b.id])).toEqual([
      ['/api/progress', 7],
      ['/api/hls/stop', undefined],
      ['/api/hls/start', 8]
    ])
  })

  it('« Réessayer » attend aussi la fin de l’arrêt', async () => {
    await player.start(film)
    await flush()
    video.at(20)
    let ended!: () => void
    const answer = post.getMockImplementation()!
    post.mockImplementation((path: string, body: object) =>
      path === '/api/hls/stop' ? new Promise<void>((done) => (ended = done)) : answer(path, body)
    )
    void player.halt()
    await flush()
    post.mockClear()
    const retried = player.retry()
    // Un lancement ailleurs attend de même, déjà arrêtée ou non.
    let halted = false
    await flush()
    expect(paths()).toEqual([])
    ended()
    await retried
    expect(paths()).toEqual(['/api/hls/start'])
    void player.halt()
    await flush()
    void player.stop().then(() => (halted = true))
    await flush()
    expect(halted).toBe(false)
    ended()
    await flush()
    expect(halted).toBe(true)
  })

  it('dit quand la dernière position est enregistrée, sans rien arrêter', async () => {
    await player.start(film)
    await flush()
    let end!: () => void
    post.mockImplementationOnce(() => new Promise<object>((done) => (end = () => done({}))))
    video.at(20)
    void player.stop()
    let settled = false
    void player.settled().then(() => (settled = true))
    await flush()
    expect(settled).toBe(false)
    end()
    await flush()
    expect(settled).toBe(true)
  })

  it('enregistre la position toutes les 15 s et à la fermeture, jamais avant 5 s ni en direct', async () => {
    await player.start({ ...film, startSecs: 0 })
    await flush()
    const play = async (from: number, to: number) => {
      for (let s = from; s <= to; s++) {
        await vi.advanceTimersByTimeAsync(1000)
        video.at(s)
      }
    }
    await play(1, 4)
    expect(sent('/api/progress')).toEqual([])
    await play(5, 19)
    expect(sent('/api/progress').map((b) => b.positionSecs)).toEqual([5])
    await play(20, 36)
    expect(sent('/api/progress').map((b) => b.positionSecs)).toEqual([5, 20, 35])
    expect(sent('/api/progress')[0]).toEqual({
      type: 'movie',
      id: 7,
      sourceId: 'b',
      title: 'La Marée haute',
      positionSecs: 5,
      durationSecs: 6720
    })
    await player.stop()
    expect(sent('/api/progress').map((b) => b.positionSecs)).toEqual([5, 20, 35, 36])
    expect(sent('/api/hls/stop')).toEqual([{ sessionId: 's1' }])

    post.mockClear()
    starts.push(async () => hlsReply({ sessionId: 'd', live: true, durationSecs: null }))
    await player.start(live)
    await flush()
    await play(1, 40)
    await player.stop()
    expect(paths()).toEqual(['/api/hls/start', '/api/hls/stop'])
  })

  it('fermée avant 5 s, la lecture n’enregistre rien', async () => {
    await player.start({ ...film, startSecs: 0 })
    await flush()
    video.at(4)
    await player.stop()
    expect(sent('/api/progress')).toEqual([])
  })

  it('enregistre à la pause, une seule fois par position', async () => {
    await player.start(film)
    await flush()
    video.at(12)
    post.mockClear()
    video.at(14)
    player.toggle()
    expect(player.get()?.phase).toBe('paused')
    await player.stop()
    expect(sent('/api/progress').map((b) => b.positionSecs)).toEqual([2299])
    expect(paths()).toEqual(['/api/progress', '/api/hls/stop'])
  })

  it('avance par une nouvelle session, et cumule les appuis rapides', async () => {
    await player.start(film)
    await flush()
    video.at(15)
    starts.push(() => new Promise(() => {}))
    void player.seek(player.get()!.positionSecs + 30)
    void player.seek(player.get()!.positionSecs + 30)
    await flush()
    expect(sent('/api/hls/start').map((b) => b.startSecs)).toEqual([2285, 2330, 2360])
    expect(player.get()).toMatchObject({ positionSecs: 2360, durationSecs: 6720 })
  })

  it('reste entre le début et la fin', async () => {
    await player.start(film)
    await player.seek(99_999)
    await player.seek(-15)
    expect(sent('/api/hls/start').map((b) => b.startSecs)).toEqual([2285, 6718, undefined])
  })

  it('change de piste à la même position', async () => {
    const tracks = [0, 1].map((audioOrder) => ({
      audioOrder,
      language: null,
      title: null,
      codec: null,
      channels: null
    }))
    starts.push(async () => hlsReply({ startSecs: 2285, audioTracks: tracks }))
    await player.start(film)
    await flush()
    video.at(10)
    await player.setAudio(1)
    expect(sent('/api/hls/start')[1]).toMatchObject({ startSecs: 2295, audioOrder: 1 })
  })

  it('demande un geste quand le navigateur bloque le départ', async () => {
    video.allowed = false
    await player.start(film)
    await flush()
    expect(player.get()?.phase).toBe('blocked')
    video.allowed = true
    player.toggle()
    // Dans le geste même, sans attendre : sinon iOS refuse encore.
    expect(video.play).toHaveBeenCalledTimes(2)
    await flush()
    expect(player.get()?.phase).toBe('playing')
  })

  it('une pause pendant le chargement n’est pas un refus', async () => {
    let refuse!: (e: Error) => void
    video.play.mockImplementationOnce(() => {
      video.paused = false
      return new Promise((_, fail) => (refuse = fail))
    })
    await player.start(film)
    player.toggle()
    refuse(new DOMException('interrupted by pause()', 'AbortError'))
    await flush()
    expect(player.get()?.phase).toBe('paused')
  })

  it('un échec garde la position, et « Réessayer » y retourne', async () => {
    starts.push(async () => {
      throw new Error('Flux indisponible auprès du fournisseur.')
    })
    await player.start(film)
    expect(player.get()).toMatchObject({
      phase: 'error',
      message: 'Flux indisponible auprès du fournisseur.',
      positionSecs: 2285
    })
    await player.retry()
    await flush()
    expect(player.get()).toMatchObject({ phase: 'playing', message: null })
    video.at(100)
    video.emit('error')
    expect(player.get()).toMatchObject({ phase: 'error', positionSecs: 2385 })
    expect(sent('/api/hls/start').map((b) => b.startSecs)).toEqual([2285, 2285])
    await flush()
    expect(sent('/api/hls/stop')).toEqual([{ sessionId: 's1' }])
    await player.retry()
    expect(sent('/api/hls/start')[2]).toMatchObject({ startSecs: 2385 })
  })

  it('refuse une adresse de vidéo qui n’est pas la sienne', async () => {
    starts.push(async () => hlsReply({ playlistPath: '//ailleurs.example/x.m3u8' }))
    await player.start(film)
    expect(player.get()).toMatchObject({ phase: 'error', message: 'Flux vidéo invalide.' })
    expect(video.src).toBe('')
    await flush()
    expect(sent('/api/hls/stop')).toEqual([{ sessionId: 's1' }])
  })

  it('un autre titre enregistre et arrête d’abord celui en cours', async () => {
    await player.start(film)
    await flush()
    video.at(19)
    video.at(20)
    post.mockClear()
    await player.start({ payload: { type: 'episode', id: 302, seriesId: 3 }, title: 'S01E02' })
    expect(paths()).toEqual(['/api/progress', '/api/hls/stop', '/api/hls/start'])
    expect(sent('/api/progress')[0]).toMatchObject({ id: 7, positionSecs: 2305 })
  })

  it('à la fin, garde l’épisode suivant à portée', async () => {
    const next = { payload: { type: 'episode' as const, id: 303, seriesId: 3 }, title: 'S01E03' }
    await player.start({ ...film, next })
    await flush()
    video.at(4430)
    video.emit('pause')
    video.emit('ended')
    expect(player.get()).toMatchObject({ phase: 'ended', request: { next } })
    player.toggle()
    await flush()
    expect(sent('/api/hls/start')[1]).not.toHaveProperty('startSecs')
  })

  it('quand la page se ferme, tout part sans attendre', async () => {
    await player.start(film)
    await flush()
    video.at(19)
    video.at(20)
    post.mockClear()
    player.leave()
    expect(post.mock.calls).toEqual([
      [
        '/api/progress',
        expect.objectContaining({ positionSecs: 2305 }),
        expect.objectContaining({ keepalive: true })
      ],
      ['/api/hls/stop', { sessionId: 's1' }, expect.objectContaining({ keepalive: true })]
    ])
    // Rendue par le navigateur, la page propose de reprendre.
    expect(player.get()).toMatchObject({ phase: 'stopped', positionSecs: 2305 })
  })

  it('une panne du PC n’empêche pas d’arrêter', async () => {
    await player.start(film)
    await flush()
    post.mockRejectedValue(new Error('PC injoignable.'))
    await expect(player.stop()).resolves.toBeUndefined()
    expect(player.get()).toBeNull()
  })
})
