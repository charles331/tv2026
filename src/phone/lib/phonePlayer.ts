/**
 * La lecture dans la page : une session HLS préparée par le PC, jouée par
 * l'élément `<video>` que l'écran apporte. Aller ailleurs dans la vidéo ou
 * changer de piste demande une nouvelle session, qui repart de zéro : la
 * position est celle du départ de la session plus celle de l'élément.
 */
import type { HlsStartResponse, PhoneAudioTrack } from '@shared/types/phoneApi'
import { ApiError, type RequestOptions } from './api'
import type { PlayRequest } from './launch'

/** Ce qu'on emploie de `<video>`. */
export interface VideoElement {
  src: string
  readonly currentTime: number
  readonly paused: boolean
  play(): Promise<void>
  pause(): void
  load(): void
  removeAttribute(name: string): void
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

export type PhonePhase =
  /** Le PC prépare la vidéo : rien à lire encore. */
  | 'preparing'
  /** La vidéo se charge. */
  | 'loading'
  /** Le navigateur veut un geste pour partir. */
  | 'blocked'
  | 'playing'
  | 'paused'
  | 'ended'
  /** Arrêtée ici, la connexion rendue ; peut reprendre à la même position. */
  | 'stopped'
  | 'error'

/** L'écran d'où vient la lecture, pour la lui rendre si rien ne part ici. */
export interface PlaybackOrigin {
  screen: 'samsung' | 'pc'
  positionSecs: number
  durationSecs: number | null
}

export interface PhonePlayback {
  request: PlayRequest
  title: string
  phase: PhonePhase
  /** Pourquoi la lecture est arrêtée ou a échoué. */
  message: string | null
  positionSecs: number
  durationSecs: number | null
  live: boolean
  /** Lu d'un fichier du PC, sans la connexion IPTV. */
  local: boolean
  audioTracks: PhoneAudioTrack[]
  selectedAudio: number | null
  /** Jusqu'à ce que la vidéo parte. */
  origin: PlaybackOrigin | null
}

interface PhonePlayerDeps {
  post<T>(path: string, body: unknown, opts?: RequestOptions): Promise<T>
  now(): number
}

const SAVE_EVERY_MS = 15_000
/** En dessous, la position ne vaut pas d'être retenue. */
const MIN_SAVED_SECS = 5
/** Enregistrer et arrêter ne retiennent pas longtemps le lancement qui suit. */
const LEAVE: RequestOptions = { keepalive: true, timeoutMs: 4_000 }

/** Safari lit le HLS sans aide ; les autres navigateurs, rarement. */
export function canPlayHls(): boolean {
  const video = document.createElement('video')
  return ['application/vnd.apple.mpegurl', 'application/x-mpegURL'].some(
    (type) => video.canPlayType(type) !== ''
  )
}

export function createPhonePlayer({ post, now }: PhonePlayerDeps) {
  let state: PhonePlayback | null = null
  const listeners = new Set<() => void>()
  let video: VideoElement | null = null

  /** Avance à chaque demande : une réponse d'avant ne compte plus. */
  let turn = 0
  let opening = false
  let sessionId: string | null = null
  /** L'adresse de la session, `null` tant qu'il n'y a rien à lire. */
  let playlist: string | null = null
  /** Où commence la session dans la vidéo. */
  let base = 0
  /** Position de l'élément retenue quand l'écran le retire. */
  let time = 0
  /** Une session de ce titre a déjà existé : position et durée sont fiables. */
  let ready = false
  let savedAt = 0
  let savedSecs: number | null = null
  let saving: Promise<void> = Promise.resolve()
  /**
   * L'arrêt en cours. Un arrêt sans nom coupe ce que le PC convertit pour un
   * téléphone, le suivant compris : rien ne démarre avant sa fin. Les délais de
   * `LEAVE` bornent l'attente.
   */
  let closing: Promise<void> | null = null

  const emit = (): void => listeners.forEach((listener) => listener())
  const update = (patch: Partial<PhonePlayback>): void => {
    if (!state) return
    state = { ...state, ...patch }
    emit()
  }

  function position(): number {
    const at = base + Math.floor((playlist && video ? video.currentTime : time) || 0)
    return Math.min(at, state?.durationSecs ?? at)
  }

  /** Enregistre la position ; `saving` se termine quand le PC l'a. */
  function save(force: boolean): void {
    if (!state || !ready || state.live) return
    const positionSecs = position()
    if (positionSecs < MIN_SAVED_SECS || positionSecs === savedSecs) return
    if (!force && now() - savedAt < SAVE_EVERY_MS) return
    savedAt = now()
    savedSecs = positionSecs
    saving = post(
      '/api/progress',
      {
        ...state.request.payload,
        title: state.title,
        positionSecs,
        durationSecs: state.durationSecs
      },
      LEAVE
    ).then(
      () => {},
      () => {
        savedSecs = null
      }
    )
  }

  const endSession = (id: string | null): Promise<void> =>
    post('/api/hls/stop', id ? { sessionId: id } : {}, LEAVE).then(
      () => {},
      () => {}
    )

  /** Retire la vidéo sans perdre la position. */
  function unload(): void {
    base = position()
    time = 0
    if (!playlist) return
    playlist = null
    if (!video) return
    video.pause()
    video.removeAttribute('src')
    video.load()
  }

  /** Enregistre, retire la vidéo et rend la connexion. */
  function close(wait = true): void {
    save(true)
    const saved = saving
    unload()
    // Une préparation en cours n'a pas encore de nom : le PC arrête ce qu'il fait.
    const end = opening
      ? () => endSession(null)
      : sessionId
        ? endSession.bind(null, sessionId)
        : null
    opening = false
    sessionId = null
    const closed = Promise.all([closing, end && !wait ? end() : saved.then(() => end?.())]).then(
      () => {
        if (closing === closed) closing = null
      }
    )
    closing = closed
  }

  function fail(message: string): void {
    close()
    update({ phase: 'error', message, positionSecs: position() })
  }

  async function play(): Promise<void> {
    if (!playlist || !video) return
    const mine = turn
    try {
      await video.play()
    } catch (e) {
      // Une pause ou un autre chargement interrompt aussi `play()` : ce n'est pas un refus.
      if ((e as Error).name !== 'NotAllowedError') return
      if (mine === turn && playlist) update({ phase: 'blocked' })
    }
  }

  function load(): void {
    if (!playlist || !video) return
    video.src = playlist
    void play()
  }

  /** Demande une session à la position `base`. */
  async function open(audioOrder: number | null): Promise<void> {
    if (!state) return
    const mine = turn
    opening = true
    let reply: HlsStartResponse
    try {
      reply = await post<HlsStartResponse>('/api/hls/start', {
        ...state.request.payload,
        ...(base > 0 ? { startSecs: base } : {}),
        ...(audioOrder === null ? {} : { audioOrder })
      })
    } catch (e) {
      if (mine !== turn) return
      // Sans réponse, le PC convertit peut-être : l'arrêter. S'il a refusé, il n'a
      // rien commencé.
      opening = e instanceof ApiError && e.status === 0
      fail((e as Error).message)
      return
    }
    if (mine !== turn) {
      void endSession(reply.sessionId)
      return
    }
    opening = false
    sessionId = reply.sessionId
    // Le chemin, pas l'adresse complète : la page ne lit que son propre serveur.
    if (!/^\/hls\/[^/]/.test(reply.playlistPath)) {
      fail('Flux vidéo invalide.')
      return
    }
    playlist = reply.playlistPath
    base = reply.startSecs || 0
    time = 0
    ready = true
    savedAt = 0
    update({
      phase: 'loading',
      title: reply.title || state.title,
      live: reply.live,
      local: reply.local,
      durationSecs: reply.durationSecs ?? state.durationSecs,
      audioTracks: reply.audioTracks,
      selectedAudio: reply.selectedAudio
    })
    load()
  }

  /** La même vidéo, ailleurs ou avec une autre piste. Le PC remplace lui-même la session. */
  async function restart(secs: number, audioOrder: number | null): Promise<void> {
    if (!state) return
    const mine = ++turn
    unload()
    base = secs
    update({ phase: 'preparing', message: null, positionSecs: secs })
    if (closing) await closing
    if (mine === turn) await open(audioOrder)
  }

  const on: Record<string, () => void> = {
    playing: () => update({ phase: 'playing', message: null, origin: null }),
    waiting: () => {
      if (state?.phase === 'playing') update({ phase: 'loading' })
    },
    pause: () => {
      if (state?.phase !== 'playing' && state?.phase !== 'loading') return
      update({ phase: 'paused', positionSecs: position() })
      save(true)
    },
    timeupdate: () => {
      const positionSecs = position()
      if (positionSecs !== state?.positionSecs) update({ positionSecs })
      save(false)
    },
    ended: () => {
      save(true)
      update({ phase: 'ended', positionSecs: position() })
    },
    error: () => fail('La lecture a été interrompue. Réessaie, ou ouvre la vidéo dans VLC.')
  }

  const player = {
    get: (): PhonePlayback | null => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },

    /** L'écran apporte sa vidéo ; la fonction rendue la retire. */
    attach(element: VideoElement): () => void {
      video = element
      const bound = Object.entries(on).map(([type, run]) => {
        // Vidée, la vidéo parle encore : seule celle qu'on lit compte.
        const listener = (): void => {
          if (video === element && playlist) run()
        }
        element.addEventListener(type, listener)
        return () => element.removeEventListener(type, listener)
      })
      load()
      return () => {
        bound.forEach((unbind) => unbind())
        if (video !== element) return
        if (playlist) time = element.currentTime
        video = null
      }
    },

    /** Remplace la lecture en cours, enregistrée et arrêtée d'abord. N'échoue pas : voir `phase`. */
    async start(request: PlayRequest, origin: PlaybackOrigin | null = null): Promise<void> {
      const mine = ++turn
      if (state) close()
      const secs = request.fromStart ? 0 : Math.max(0, Math.floor(request.startSecs ?? 0))
      const live = request.payload.type === 'live'
      base = live ? 0 : secs
      ready = false
      savedSecs = null
      state = {
        request,
        title: request.title,
        phase: 'preparing',
        message: null,
        positionSecs: base,
        durationSecs: origin?.durationSecs ?? null,
        live,
        local: false,
        audioTracks: [],
        selectedAudio: null,
        origin
      }
      emit()
      if (closing) await closing
      if (mine === turn) await open(null)
    },

    async seek(secs: number): Promise<void> {
      if (!state || state.live) return
      const last = state.durationSecs ? Math.floor(state.durationSecs) - 2 : Infinity
      await restart(Math.max(0, Math.min(last, Math.floor(secs))), state.selectedAudio)
    },

    async setAudio(order: number): Promise<void> {
      await restart(state?.live ? 0 : position(), order)
    },

    /** Reprend où la lecture s'est arrêtée. */
    async retry(): Promise<void> {
      await restart(state?.live ? 0 : position(), state?.selectedAudio ?? null)
    },

    /** Le bouton central. À appeler dans le geste : iOS refuse `play()` plus tard. */
    toggle(): void {
      if (state?.phase === 'ended') void restart(0, state.selectedAudio)
      else if (state?.phase === 'stopped' || state?.phase === 'error') void player.retry()
      else if (!playlist || !video) return
      else if (video.paused || state?.phase === 'blocked') {
        update({ phase: 'loading' })
        void play()
      } else video.pause()
    },

    /** Enregistre et arrête, mais garde de quoi reprendre. */
    async halt(message: string | null = null): Promise<void> {
      if (state) {
        turn++
        close()
        update({ phase: 'stopped', message, positionSecs: position() })
      }
      await closing
    },

    /** Attend que la position arrêtée soit enregistrée, avant de relire les données. */
    async settled(): Promise<void> {
      await closing
    },

    /** Enregistre, arrête et oublie. */
    async stop(): Promise<void> {
      if (state) {
        turn++
        close()
        state = null
        emit()
      }
      await closing
    },

    /** La page se ferme : tout part maintenant, sans rien attendre. */
    leave(): void {
      if (!state) return
      turn++
      close(false)
      update({ phase: 'stopped', message: null, positionSecs: position() })
    }
  }
  return player
}
