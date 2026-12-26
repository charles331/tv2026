/**
 * Ce que le navigateur sait faire de la vidéo hors de la page : AirPlay, image
 * dans l'image, et le son. Rien n'est proposé avant qu'il ait montré qu'il le
 * peut, et l'état vient toujours de ses événements : on quitte aussi ces modes
 * depuis une autre fenêtre.
 */

type Listener = (event: Event) => void

/** Ce qu'on emploie de `<video>` ; les noms en `webkit` sont ceux de Safari. */
export interface ModesVideo {
  volume: number
  muted: boolean
  requestPictureInPicture?: () => Promise<unknown>
  webkitSupportsPresentationMode?: (mode: string) => boolean
  webkitSetPresentationMode?: (mode: string) => void
  webkitPresentationMode?: string
  webkitShowPlaybackTargetPicker?: () => void
  webkitCurrentPlaybackTargetIsWireless?: boolean
  addEventListener(type: string, listener: Listener): void
  removeEventListener(type: string, listener: Listener): void
}

export interface ModesDocument {
  pictureInPictureEnabled?: boolean
  pictureInPictureElement?: unknown
  exitPictureInPicture?: () => Promise<unknown>
}

type Mode = 'none' | 'available' | 'active'

export interface VideoModesState {
  airplay: Mode
  pip: Mode
  /** `null` : la page ne le règle pas, comme sur un iPhone. `level` : 0 à 100. */
  volume: { level: number; muted: boolean } | null
}

const PIP = 'picture-in-picture'

export interface VideoModes {
  get(): VideoModesState
  subscribe(listener: () => void): () => void
  /** Ouvre le choix d'un appareil AirPlay ; aussi pour en revenir. */
  airplay(): void
  /** Ouvre l'image dans l'image, ou la ferme. */
  pip(): void
  leavePip(): void
  setVolume(level: number): void
  toggleMute(): void
  /** La vidéo s'en va : quitte l'image dans l'image et n'écoute plus rien. */
  close(): void
}

/** `refused` : le navigateur n'a pas voulu ouvrir l'image dans l'image. */
export function createVideoModes(
  video: ModesVideo,
  doc: ModesDocument,
  refused: () => void
): VideoModes {
  const listeners = new Set<() => void>()
  const bound: [string, Listener][] = []
  let nearby = false
  let adjustable = false

  function read(): VideoModesState {
    const wireless = video.webkitCurrentPlaybackTargetIsWireless === true
    const inPip = video.webkitPresentationMode === PIP || doc.pictureInPictureElement === video
    const canPip = video.webkitSetPresentationMode
      ? video.webkitSupportsPresentationMode?.(PIP) === true
      : Boolean(video.requestPictureInPicture && doc.pictureInPictureEnabled)
    return {
      airplay: wireless ? 'active' : nearby ? 'available' : 'none',
      pip: inPip ? 'active' : canPip ? 'available' : 'none',
      volume: adjustable ? { level: Math.round(video.volume * 100), muted: video.muted } : null
    }
  }
  let state = read()
  const update = (): void => {
    const next = read()
    if (JSON.stringify(next) === JSON.stringify(state)) return
    state = next
    listeners.forEach((listener) => listener())
  }
  const on = (type: string, listener: Listener): void => {
    video.addEventListener(type, listener)
    bound.push([type, listener])
  }

  for (const type of [
    'loadedmetadata',
    'volumechange',
    'webkitpresentationmodechanged',
    'enterpictureinpicture',
    'leavepictureinpicture'
  ]) {
    on(type, update)
  }
  if (video.webkitShowPlaybackTargetPicker) {
    on('webkitplaybacktargetavailabilitychanged', (event) => {
      nearby = (event as Event & { availability?: string }).availability === 'available'
      update()
    })
    on('webkitcurrentplaybacktargetiswirelesschanged', update)
  }

  // iOS ignore le réglage, ou l'accepte puis le défait aussitôt : relu un peu après.
  const { volume } = video
  const probe = volume > 0.5 ? volume - 0.1 : volume + 0.1
  video.volume = probe
  let probing = true
  const timer = setTimeout(() => {
    probing = false
    adjustable = Math.abs(video.volume - probe) < 0.01
    if (adjustable) video.volume = volume
    update()
  })

  function leavePip(): void {
    if (state.pip !== 'active') return
    if (video.webkitSetPresentationMode) video.webkitSetPresentationMode('inline')
    else void doc.exitPictureInPicture?.().catch(() => {})
  }

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    airplay: () => video.webkitShowPlaybackTargetPicker?.(),
    pip() {
      if (state.pip === 'active') return leavePip()
      try {
        if (video.webkitSetPresentationMode) video.webkitSetPresentationMode(PIP)
        else void video.requestPictureInPicture?.().catch(refused)
      } catch {
        refused()
      }
    },
    leavePip,
    setVolume(level) {
      video.volume = level / 100
      if (level > 0) video.muted = false
    },
    toggleMute() {
      video.muted = !video.muted
    },
    close() {
      clearTimeout(timer)
      if (probing) video.volume = volume
      leavePip()
      bound.forEach(([type, listener]) => video.removeEventListener(type, listener))
      listeners.clear()
    }
  }
}
