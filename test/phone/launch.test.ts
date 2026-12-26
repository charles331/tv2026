import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PhoneState, TvStatus } from '@shared/types/phoneApi'
import type { PlayerStatus } from '@shared/types/player'
import type { PlayRequest } from '@phone/lib/launch'
import type { Screen } from '@phone/lib/target'
import { fakeVideo, hlsReply } from './fakeVideo'

const OFFLINE = 'La TV est hors ligne. Ouvre Zapp sur la TV, puis réessaie.'

const film: PlayRequest = { payload: { type: 'movie', id: 7, sourceId: 'b' }, title: 'Marée noire' }
const episode: PlayRequest = {
  payload: { type: 'episode', id: 301, seriesId: 3, sourceId: 'b' },
  title: 'Titre S01E01',
  startSecs: 600,
  next: {
    payload: { type: 'episode', id: 302, seriesId: 3, sourceId: 'b' },
    title: 'Titre S01E02',
    next: { payload: { type: 'episode', id: 303, seriesId: 3, sourceId: 'b' }, title: 'S01E03' }
  }
}

const tvState = (over: Partial<TvStatus['player']> = {}, online = true): TvStatus => ({
  online,
  lastSeenAt: null,
  player: {
    active: false,
    state: 'idle',
    title: '',
    live: false,
    local: false,
    positionSecs: 0,
    durationSecs: 0,
    audioTrack: null,
    subtitleTrack: null,
    payload: null,
    ...over
  }
})
const tvPlays = (over: Partial<TvStatus['player']> = {}) =>
  tvState({
    active: true,
    state: 'playing',
    title: 'Les Hauts Plateaux',
    positionSecs: 1752,
    durationSecs: 3136,
    payload: { type: 'episode', id: 204, seriesId: 3, sourceId: 'a' },
    ...over
  })
const pcState = (over: Partial<PlayerStatus> = {}): PlayerStatus => ({
  state: 'idle',
  positionSecs: 0,
  durationSecs: null,
  volume: 60,
  muted: false,
  fullscreen: false,
  source: null,
  title: null,
  recording: false,
  ...over
})

const post = vi.fn()
const get = vi.fn()
let server: PhoneState
let video: ReturnType<typeof fakeVideo>
let hlsPlayable = true
let place: { href: string }
let L: typeof import('@phone/lib/launch')
let S: typeof import('@phone/lib/store')
let N: typeof import('@phone/lib/nav')
let ApiError: typeof import('@phone/lib/api').ApiError
let openSheet: ReturnType<typeof vi.fn>

const state = () => S.phoneStore.get()
const paths = () => post.mock.calls.map(([path]) => path)
const bodies = (path: string) => post.mock.calls.filter(([p]) => p === path).map(([, b]) => b)
const flush = () => vi.advanceTimersByTimeAsync(0)
const page = () => N.nav.current().route.page

/** Une lecture en cours sur le téléphone, à `secs`. */
async function playHere(req: PlayRequest = { ...film, startSecs: 2285 }, secs = 20) {
  await L.launch(req, 'phone')
  await flush()
  // La première position part aussitôt, la suivante attendrait 15 s.
  video.at(secs - 1)
  video.at(secs)
  await flush()
  post.mockClear()
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1_800_000_000_000)
  hlsPlayable = true
  place = { href: 'http://192.0.2.1:8765/zapp' }
  vi.stubGlobal('location', place)
  vi.stubGlobal('document', {
    createElement: () => ({ canPlayType: () => (hlsPlayable ? 'maybe' : '') })
  })
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux)', maxTouchPoints: 0 })
  vi.resetModules()
  const A = await import('@phone/lib/api')
  ApiError = A.ApiError
  S = await import('@phone/lib/store')
  N = await import('@phone/lib/nav')
  L = await import('@phone/lib/launch')

  server = {
    player: pcState(),
    pcPayload: null,
    tizen: tvState(),
    refresh: {
      running: false,
      target: null,
      step: null,
      summary: null,
      error: null,
      finishedAt: null
    },
    platform: 'win32',
    canPowerOff: true,
    hlsAvailable: true,
    guideAvailable: true,
    connections: [
      { id: 'a', name: 'A', isMaster: true, includeInMix: true, maxConnections: 1 },
      { id: 'b', name: 'B', isMaster: false, includeInMix: true, maxConnections: 1 }
    ],
    defaultSourceScope: 'master',
    counts: { movies: 0, series: 0, live: 0, library: 0 }
  }
  get.mockReset().mockImplementation(async () => structuredClone(server))
  post
    .mockReset()
    .mockImplementation(
      async (path: string, body: { target?: Screen; startSecs?: number; type?: string }) => {
        if (path === '/api/play') return { ok: true, target: body.target, title: 'Titre du PC' }
        if (path === '/api/hls/start')
          return hlsReply({
            title: 'Titre du PC',
            startSecs: body.startSecs ?? 0,
            live: body.type === 'live'
          })
        if (path === '/api/media-link')
          return {
            ok: true,
            streamUrl: 'http://192.0.2.1:8765/media/jeton/film.mkv',
            vlcIosUrl: 'vlc-x-callback://x-callback-url/stream?url=x',
            vlcAndroidUrl: 'intent://x#Intent;end',
            title: 'Titre du PC',
            local: false
          }
        return { ok: true }
      }
    )
  vi.spyOn(A.api, 'post').mockImplementation(post)
  vi.spyOn(A.api, 'get').mockImplementation(get)
  openSheet = vi.spyOn(N.nav, 'openSheet') as never
  video = fakeVideo()
  L.phonePlayer.attach(video)
  await S.loadState()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('lancer', () => {
  it('nomme l’écran sur le bouton', () => {
    expect(L.playLabel('samsung', 0)).toBe('Regarder sur la TV')
    expect(L.playLabel('pc', 2285)).toBe('Reprendre à 38:05 sur le PC')
    expect(L.playLabel('phone', 0)).toBe('Regarder sur ce téléphone')
  })

  it('TV éteinte entre-temps : message, choix d’écran, pas d’attente bloquée', async () => {
    post.mockRejectedValue(new ApiError(OFFLINE, 409))
    await L.launch(film, 'samsung')
    expect(state().pending).toBeNull()
    expect(state().toast).toContain('hors ligne')
    expect(openSheet).toHaveBeenCalledWith('target')
  })

  it('TV éteinte pour un fichier sans fiche : la feuille le garde', async () => {
    post.mockRejectedValueOnce(new ApiError(OFFLINE, 409))
    const file: PlayRequest = {
      payload: { type: 'library', id: 4 },
      title: 'Souvenirs',
      reask: true
    }
    await L.launch(file, 'samsung')
    expect(openSheet).toHaveBeenCalledWith('target', { play: file })
  })

  it('une autre panne ne fait que le dire, et on peut réessayer aussitôt', async () => {
    post.mockRejectedValueOnce(new ApiError('Film introuvable.', 404))
    await L.launch(film, 'samsung')
    expect(state()).toMatchObject({ pending: null, toast: 'Film introuvable.' })
    expect(openSheet).not.toHaveBeenCalled()
    await L.launch(film, 'samsung')
    expect(bodies('/api/play')).toHaveLength(2)
  })

  it('« Lancement… » disparaît après 12 s sans réponse de l’écran', async () => {
    await L.launch(film, 'samsung')
    expect(state().pending).toMatchObject({ screen: 'samsung', title: 'Titre du PC' })
    expect(state().toast).toBe('Lancement sur la TV : Titre du PC')
    await vi.advanceTimersByTimeAsync(11_999)
    expect(state().pending).not.toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(state().pending).toBeNull()
  })

  it('« Lancement… » attend le nouveau titre, pas celui qui jouait déjà', async () => {
    S.applyTv(tvPlays())
    await L.launch(film, 'samsung')
    S.applyTv(tvPlays({ positionSecs: 1753 }))
    expect(state().pending).not.toBeNull()
    S.applyTv(tvPlays({ title: 'Titre du PC', positionSecs: 0 }))
    expect(state().pending).toBeNull()
  })

  it('un écran plus rapide que la réponse ne laisse pas « Lancement… »', async () => {
    let answer!: (r: unknown) => void
    post.mockReturnValueOnce(new Promise((done) => (answer = done)))
    const launched = L.launch(film, 'pc')
    await flush()
    expect(state().pending).toMatchObject({ screen: 'pc', title: 'Marée noire' })
    S.applyPlayer(pcState({ state: 'loading', source: 'stream', title: 'Titre du PC' }))
    answer({ ok: true, title: 'Titre du PC' })
    await launched
    expect(state().pending).toBeNull()
  })

  it('un double appui n’envoie qu’un lancement', async () => {
    const first = L.launch(film, 'pc')
    void L.launch(film, 'pc')
    await first
    await vi.advanceTimersByTimeAsync(200)
    await L.launch(film, 'pc')
    expect(bodies('/api/play')).toHaveLength(1)
    // Plus tard, ou pour un autre titre, c'est voulu.
    await L.launch(episode, 'pc')
    await vi.advanceTimersByTimeAsync(1500)
    await L.launch(episode, 'pc')
    expect(bodies('/api/play')).toHaveLength(3)
  })

  it('envoie source et épisode suivant à la TV', async () => {
    await L.launch(episode, 'samsung')
    expect(post).toHaveBeenCalledWith(
      '/api/play',
      expect.objectContaining({
        target: 'samsung',
        sourceId: 'b',
        nextEp: {
          payload: { type: 'episode', id: 302, seriesId: 3, sourceId: 'b' },
          title: 'Titre S01E02'
        }
      })
    )
  })

  it('le PC choisit seul la suite ; « depuis le début » lui est dit', async () => {
    await L.launch({ ...episode, fromStart: true }, 'pc')
    expect(bodies('/api/play')).toEqual([{ ...episode.payload, target: 'pc', fromStart: true }])
  })

  it('sans écran nommé, prend l’écran choisi', async () => {
    S.phoneStore.set({ target: { screen: 'samsung', explicit: true } })
    await L.launch(film)
    expect(bodies('/api/play')).toMatchObject([{ target: 'samsung' }])
  })
})

describe('lancer sur le téléphone', () => {
  it('ouvre le lecteur', async () => {
    await L.launch(episode, 'phone')
    await flush()
    expect(page()).toBe('player')
    expect(bodies('/api/hls/start')).toEqual([{ ...episode.payload, startSecs: 600 }])
    expect(L.phonePlayer.get()?.phase).toBe('playing')
  })

  it('l’épisode suivant garde la page, et la suite de la suite', async () => {
    await playHere(episode)
    const { pageId } = N.nav.current()
    await L.launch(L.phonePlayer.get()!.request.next!, 'phone')
    expect(N.nav.current().pageId).toBe(pageId)
    expect(paths()).toEqual(['/api/progress', '/api/hls/stop', '/api/hls/start'])
    expect(L.phonePlayer.get()?.request.next?.title).toBe('S01E03')
  })

  it('quitter la page du lecteur enregistre et arrête', async () => {
    await playHere()
    N.nav.back()
    await flush()
    expect(paths()).toEqual(['/api/progress', '/api/hls/stop'])
    expect(L.phonePlayer.get()).toBeNull()
  })

  it('refermé puis relancé aussitôt, le titre repart', async () => {
    await L.launch(film, 'phone')
    N.nav.back()
    await L.launch(film, 'phone')
    expect(bodies('/api/hls/start')).toHaveLength(2)
    expect(L.phonePlayer.get()).not.toBeNull()
  })

  it('un lancement ailleurs enregistre et arrête d’abord la lecture d’ici', async () => {
    await playHere()
    await L.launch(episode, 'pc')
    expect(paths()).toEqual(['/api/progress', '/api/hls/stop', '/api/play'])
    expect(L.phonePlayer.get()).toBeNull()
    expect(page()).toBe('section')
  })

  it('sans HLS, propose VLC au lieu du lecteur', async () => {
    hlsPlayable = false
    await L.launch(episode, 'phone')
    expect(bodies('/api/media-link')).toEqual([{ ...episode.payload, standalone: false }])
    expect(bodies('/api/hls/start')).toEqual([])
    expect(page()).toBe('section')
    expect(N.nav.current().sheet?.name).toBe('vlc')
    expect(state().vlc).toMatchObject({
      title: 'Titre du PC',
      url: 'http://192.0.2.1:8765/media/jeton/film.mkv',
      next: episode.next
    })
  })

  it('l’adresse signée de la vidéo n’entre pas dans l’historique', async () => {
    await L.openInVlc(episode)
    expect(openSheet).toHaveBeenCalledWith('vlc')
    expect(JSON.stringify(N.nav.current())).not.toMatch(/jeton|http/)
  })

  it('sans ffmpeg sur le PC non plus', async () => {
    S.phoneStore.set({ server: { ...server, hlsAvailable: false } })
    await L.launch(film, 'phone')
    expect(paths()).toEqual(['/api/media-link'])
  })

  it('ouvre VLC seul sur un iPhone, avec `standalone` depuis l’écran d’accueil', async () => {
    vi.stubGlobal('navigator', { userAgent: 'iPhone', maxTouchPoints: 5, standalone: true })
    await L.openInVlc(film)
    expect(bodies('/api/media-link')).toEqual([{ ...film.payload, standalone: true }])
    expect(place.href).toBe('vlc-x-callback://x-callback-url/stream?url=x')
  })

  it('« Ouvrir dans VLC » libère la connexion d’abord, et garde la position', async () => {
    await playHere()
    await L.openInVlc(film)
    expect(paths()).toEqual(['/api/progress', '/api/hls/stop', '/api/media-link'])
    expect(L.phonePlayer.get()).toMatchObject({ phase: 'stopped', positionSecs: 2305 })
  })

  it('un refus de VLC se dit, sans feuille', async () => {
    post.mockRejectedValue(new ApiError('La TV utilise déjà cette connexion IPTV.', 409))
    await L.openInVlc(film)
    expect(state().toast).toBe('La TV utilise déjà cette connexion IPTV.')
    expect(openSheet).not.toHaveBeenCalled()
  })
})

describe('continuer sur la TV', () => {
  it('« Continuer sur la TV » enregistre, arrête, puis lance', async () => {
    await playHere({ ...episode, startSecs: 2285, fromStart: undefined })
    await L.continueOnTv()
    expect(paths()).toEqual(['/api/progress', '/api/hls/stop', '/api/play'])
    expect(bodies('/api/progress')).toMatchObject([{ id: 301, positionSecs: 2305 }])
    expect(bodies('/api/play')).toEqual([
      {
        ...episode.payload,
        target: 'samsung',
        startSecs: 2305,
        nextEp: { payload: episode.next!.payload, title: 'Titre S01E02' }
      }
    ])
    expect(page()).toBe('section')
  })

  it('« Continuer sur la TV » garde la lecture locale si la TV est hors ligne', async () => {
    await playHere()
    server.tizen = tvState({}, false)
    await L.continueOnTv()
    expect(get).toHaveBeenLastCalledWith('/api/state')
    expect(post).not.toHaveBeenCalled()
    expect(L.phonePlayer.get()?.phase).toBe('playing')
    expect(state().toast).toBe(OFFLINE)
  })

  it('… et si le PC ne répond pas', async () => {
    await playHere()
    get.mockRejectedValue(new ApiError('PC injoignable.', 0))
    await L.continueOnTv()
    expect(post).not.toHaveBeenCalled()
    expect(L.phonePlayer.get()?.phase).toBe('playing')
    expect(state().toast).toBe('PC injoignable.')
  })

  it('si la TV refuse, la position reste ici', async () => {
    await playHere()
    post.mockImplementation(async (path: string) => {
      if (path === '/api/play') throw new ApiError(OFFLINE, 409)
      return { ok: true }
    })
    await L.continueOnTv()
    expect(page()).toBe('player')
    expect(L.phonePlayer.get()).toMatchObject({ phase: 'stopped', positionSecs: 2305 })
    expect(state().toast).toBe(OFFLINE)
  })

  it('une lecture « depuis le début » ne recommence pas sur la TV', async () => {
    await playHere({ ...film, fromStart: true }, 90)
    await L.continueOnTv()
    expect(bodies('/api/play')).toEqual([{ ...film.payload, target: 'samsung', startSecs: 90 }])
  })

  it('à peine commencée, elle ne saute pas à une vieille position', async () => {
    await playHere({ ...film, fromStart: true }, 3)
    await L.continueOnTv()
    expect(paths()).toEqual(['/api/hls/stop', '/api/play'])
    expect(bodies('/api/play')).toEqual([{ ...film.payload, target: 'samsung', startSecs: 3 }])
  })

  it('un direct part sans position ; un film fini repart du début', async () => {
    await playHere({ payload: { type: 'live', id: 201, sourceId: 'a' }, title: 'Une' }, 50)
    await L.continueOnTv()
    expect(bodies('/api/play')).toEqual([
      { type: 'live', id: 201, sourceId: 'a', target: 'samsung' }
    ])
    await playHere()
    video.emit('ended')
    await L.continueOnTv()
    expect(bodies('/api/play').at(-1)).toEqual({
      ...film.payload,
      target: 'samsung',
      fromStart: true
    })
  })

  it('un lancement ordinaire laisse la TV relire sa position', async () => {
    await L.launch(episode, 'samsung')
    expect(bodies('/api/play')[0]).not.toHaveProperty('startSecs')
  })
})

describe('continuer sur le téléphone', () => {
  /** L'écran obéit à l'arrêt au bout de `ms`. */
  const stopsAfter = (ms: number) => {
    const before = post.getMockImplementation()!
    post.mockImplementation(async (path: string, body: { action?: string }) => {
      if (path === '/api/player' && body.action === 'stop')
        setTimeout(() => S.applyTv(tvState()), ms)
      return before(path, body)
    })
  }

  it('« Continuer ici » arrête l’écran, puis reprend à sa position', async () => {
    S.applyTv(tvPlays())
    stopsAfter(800)
    const done = L.continueOnPhone()
    await vi.advanceTimersByTimeAsync(799)
    expect(post.mock.calls.map(([p, b]) => [p, b])).toEqual([
      ['/api/player', { action: 'stop', target: 'samsung' }]
    ])
    expect(state().pending).toMatchObject({ screen: 'phone', title: 'Les Hauts Plateaux' })
    await vi.advanceTimersByTimeAsync(1)
    await done
    expect(bodies('/api/hls/start')).toEqual([
      { type: 'episode', id: 204, seriesId: 3, sourceId: 'a', startSecs: 1752 }
    ])
    expect(page()).toBe('player')
    expect(state().pending).toBeNull()
  })

  it('un double appui n’arrête et ne lance qu’une fois', async () => {
    S.applyTv(tvPlays())
    stopsAfter(100)
    const done = L.continueOnPhone()
    void L.continueOnPhone()
    await vi.advanceTimersByTimeAsync(100)
    await done
    expect(paths()).toEqual(['/api/player', '/api/hls/start'])
  })

  it('n’attend pas plus de 5 s un écran qui ne dit rien', async () => {
    S.applyTv(tvPlays())
    const done = L.continueOnPhone()
    await vi.advanceTimersByTimeAsync(4_999)
    expect(bodies('/api/hls/start')).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await done
    expect(bodies('/api/hls/start')).toHaveLength(1)
  })

  it('un lancement fait pendant l’attente l’emporte', async () => {
    S.applyTv(tvPlays())
    const done = L.continueOnPhone()
    await flush()
    await L.launch(film, 'pc')
    await vi.advanceTimersByTimeAsync(5_000)
    await done
    expect(bodies('/api/hls/start')).toEqual([])
    expect(state().pending?.screen).not.toBe('phone')
  })

  it('un arrêt impossible ne change rien', async () => {
    S.applyTv(tvPlays())
    post.mockRejectedValue(new ApiError('PC injoignable.', 0))
    await L.continueOnPhone()
    expect(paths()).toEqual(['/api/player'])
    expect(state()).toMatchObject({ pending: null, toast: 'PC injoignable.' })
    expect(page()).toBe('section')
  })

  it('le téléphone échoue : la page le dit, et rend la lecture à la TV', async () => {
    S.applyTv(tvPlays())
    stopsAfter(0)
    const before = post.getMockImplementation()!
    post.mockImplementation(async (path: string, body: object) => {
      if (path === '/api/hls/start') throw new ApiError('Flux indisponible.', 502)
      return before(path, body)
    })
    const done = L.continueOnPhone()
    await flush()
    await done
    expect(L.phonePlayer.get()).toMatchObject({
      phase: 'error',
      message: 'Flux indisponible.',
      positionSecs: 1752,
      durationSecs: 3136,
      origin: { screen: 'samsung', positionSecs: 1752 }
    })
    post.mockClear()
    await L.resumeOnOrigin()
    expect(paths()).toEqual(['/api/play'])
    expect(bodies('/api/play')).toMatchObject([{ id: 204, target: 'samsung', startSecs: 1752 }])
    expect(page()).toBe('section')
  })

  it('si la TV ne reprend pas non plus, la page le dit et le propose encore', async () => {
    S.applyTv(tvPlays())
    stopsAfter(0)
    const before = post.getMockImplementation()!
    post.mockImplementation(async (path: string, body: object) => {
      if (path === '/api/hls/start') throw new ApiError('Flux indisponible.', 502)
      if (path === '/api/play') throw new ApiError('PC injoignable.', 0)
      return before(path, body)
    })
    const done = L.continueOnPhone()
    await flush()
    await done
    await L.resumeOnOrigin()
    expect(state().toast).toBe('PC injoignable.')
    expect(page()).toBe('player')
    expect(L.phonePlayer.get()).toMatchObject({
      positionSecs: 1752,
      origin: { screen: 'samsung', positionSecs: 1752 }
    })
    await L.resumeOnOrigin()
    expect(bodies('/api/play')).toHaveLength(2)
  })

  it('garde l’épisode suivant lancé d’ici, même quand la TV y est passée seule', async () => {
    await L.launch(episode, 'samsung')
    stopsAfter(0)
    const handOver = async (id: number) => {
      S.applyTv(tvPlays({ title: `E${id}`, payload: { ...episode.payload, id } }))
      const done = L.continueOnPhone()
      await flush()
      await done
      const { next } = L.phonePlayer.get()!.request
      N.nav.back()
      return next
    }
    S.applyTv(tvPlays({ title: 'Titre du PC', payload: episode.payload }))
    expect(await handOver(302)).toEqual(episode.next!.next)
    await L.launch(episode, 'samsung')
    expect(await handOver(301)).toEqual(episode.next)
    // Un titre lancé d'ailleurs, ou le même numéro dans une autre source.
    await L.launch(episode, 'samsung')
    expect(await handOver(999)).toBeUndefined()
    await L.launch(episode, 'pc')
    S.applyPlayer(pcState({ state: 'playing', source: 'stream', title: 'Titre du PC' }))
    const done = L.continueOnPhone('pc')
    await vi.advanceTimersByTimeAsync(5_000)
    await done
    expect(L.phonePlayer.get()!.request.next).toEqual(episode.next)
  })

  it('ce navigateur ne lit pas la vidéo : l’écran continue', async () => {
    hlsPlayable = false
    S.applyTv(tvPlays())
    await L.continueOnPhone()
    expect(post).not.toHaveBeenCalled()
    expect(state().toast).toContain('ce navigateur')
  })

  it('un direct reprend sans position', async () => {
    S.applyTv(tvPlays({ live: true, payload: { type: 'live', id: 201, sourceId: 'a' } }))
    stopsAfter(0)
    const done = L.continueOnPhone()
    await flush()
    await done
    expect(bodies('/api/hls/start')).toEqual([{ type: 'live', id: 201, sourceId: 'a' }])
  })

  it('sait encore quoi reprendre quand la TV ne le dit plus', async () => {
    S.applyTv(tvPlays())
    S.applyTv(tvPlays({ payload: null, positionSecs: 1800 }))
    expect(L.continuePayload(state(), 'samsung')).toMatchObject({ id: 204, seriesId: 3 })
    // Un autre titre, sans dire lequel : mieux vaut ne rien lancer qu'un mauvais film.
    S.applyTv(tvPlays({ payload: null, title: 'Autre chose' }))
    expect(L.continuePayload(state(), 'samsung')).toBeNull()
    await L.continueOnPhone()
    expect(post).not.toHaveBeenCalled()
    expect(state().toast).toContain('Lance-le depuis sa fiche')
  })

  it('le PC passé seul à l’épisode suivant ne reprend pas l’ancien', async () => {
    await L.launch(episode, 'pc')
    const playing = { state: 'playing', source: 'stream', positionSecs: 40 } as const
    S.applyPlayer(pcState({ ...playing, title: 'Titre du PC' }))
    expect(L.continuePayload(state(), 'pc')).toEqual(episode.payload)
    server.pcPayload = episode.payload
    server.player = pcState({ ...playing, title: 'Titre S01E02' })
    await S.loadState()
    expect(L.continuePayload(state(), 'pc')).toBeNull()
  })
})

describe('un autre écran prend la connexion', () => {
  const INTERRUPTED = 'Lecture arrêtée : un autre écran utilise la connexion IPTV.'
  const pcStream = pcState({ state: 'loading', source: 'stream', title: 'X' })

  it('le PC : la lecture d’ici s’arrête et le dit', async () => {
    await playHere()
    S.applyPlayer(pcStream)
    await flush()
    expect(L.phonePlayer.get()).toMatchObject({
      phase: 'stopped',
      message: INTERRUPTED,
      positionSecs: 2305
    })
    expect(paths()).toEqual(['/api/progress', '/api/hls/stop'])
  })

  it('la vidéo coupée juste avant : c’est cette raison qui reste', async () => {
    await playHere()
    video.emit('error')
    S.applyPlayer(pcStream)
    expect(L.phonePlayer.get()).toMatchObject({ phase: 'stopped', message: INTERRUPTED })
  })

  it('un fichier du PC ne prend pas la connexion, ni ici ni là-bas', async () => {
    await playHere()
    S.applyPlayer(pcState({ state: 'playing', source: 'local', title: 'X' }))
    S.applyTv(tvPlays({ local: true }))
    expect(L.phonePlayer.get()?.phase).toBe('playing')
  })

  it('la TV, seulement sur la même source à une seule connexion', async () => {
    await playHere()
    S.applyTv(tvPlays())
    expect(L.phonePlayer.get()?.phase).toBe('playing')
    S.applyTv(tvState())
    S.applyTv(tvPlays({ payload: { type: 'movie', id: 8, sourceId: 'b' } }))
    expect(L.phonePlayer.get()).toMatchObject({ phase: 'stopped', message: INTERRUPTED })
  })

  it('la TV passe d’une autre source à celle d’ici sans s’arrêter', async () => {
    await playHere()
    S.applyTv(tvPlays({ payload: { type: 'movie', id: 8, sourceId: 'a' } }))
    expect(L.phonePlayer.get()?.phase).toBe('playing')
    S.applyTv(tvPlays({ title: 'Autre', payload: { type: 'movie', id: 8, sourceId: 'b' } }))
    expect(L.phonePlayer.get()).toMatchObject({ phase: 'stopped', message: INTERRUPTED })
  })

  it('… ou d’un fichier du PC à la connexion d’ici', async () => {
    await playHere()
    const payload = { type: 'movie', id: 8, sourceId: 'b' } as const
    S.applyTv(tvPlays({ payload, local: true }))
    S.applyTv(tvPlays({ payload, positionSecs: 1753 }))
    expect(L.phonePlayer.get()?.phase).toBe('stopped')
  })

  it('la TV qui tait un instant son titre n’interrompt rien', async () => {
    await playHere()
    S.applyTv(tvPlays())
    S.applyTv(tvPlays({ payload: null, positionSecs: 1753 }))
    expect(L.phonePlayer.get()?.phase).toBe('playing')
  })

  it('une source à deux connexions sert les deux écrans', async () => {
    server.connections[1]!.maxConnections = 2
    await S.loadState()
    await playHere()
    S.applyTv(tvPlays({ payload: { type: 'movie', id: 8, sourceId: 'b' } }))
    expect(L.phonePlayer.get()?.phase).toBe('playing')
  })
})
