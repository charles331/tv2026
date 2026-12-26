import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createVideoModes, type ModesDocument, type ModesVideo } from '@phone/lib/videoModes'

/** Un `<video>` sans aucun de ces modes, comme sur un iPhone pour le volume. */
function bareVideo(over: object = {}) {
  const listeners = new Map<string, Set<(e: Event) => void>>()
  const video = {
    muted: false,
    get volume() {
      return 1
    },
    set volume(_: number) {},
    addEventListener(type: string, fn: (e: Event) => void) {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(fn))
    },
    removeEventListener(type: string, fn: (e: Event) => void) {
      listeners.get(type)?.delete(fn)
    },
    emit(type: string, data: object = {}) {
      listeners.get(type)?.forEach((fn) => fn(Object.assign(new Event(type), data)))
    },
    listening: () => [...listeners.values()].reduce((n, set) => n + set.size, 0)
  }
  Object.defineProperties(video, Object.getOwnPropertyDescriptors(over))
  return video as typeof video & ModesVideo
}

function airplayVideo() {
  return bareVideo({
    webkitCurrentPlaybackTargetIsWireless: false,
    webkitShowPlaybackTargetPicker: vi.fn()
  })
}

function safariVideo() {
  const video: ReturnType<typeof bareVideo> = bareVideo({
    webkitPresentationMode: 'inline',
    webkitSupportsPresentationMode: (mode: string) => mode === 'picture-in-picture',
    webkitSetPresentationMode: vi.fn((mode: string) => {
      video.webkitPresentationMode = mode
      video.emit('webkitpresentationmodechanged')
    })
  })
  return video
}

function standardPip() {
  const doc: ModesDocument = {
    pictureInPictureEnabled: true,
    pictureInPictureElement: null,
    exitPictureInPicture: vi.fn(async () => {
      doc.pictureInPictureElement = null
      video.emit('leavepictureinpicture')
    })
  }
  const video = bareVideo({
    requestPictureInPicture: vi.fn(async () => {
      doc.pictureInPictureElement = video
      video.emit('enterpictureinpicture')
    })
  })
  return { doc, video }
}

const refused = vi.fn()
const modesOf = (video: ModesVideo, doc: ModesDocument = {}) =>
  createVideoModes(video, doc, refused)
beforeEach(() => vi.useFakeTimers())

describe('sans rien de tout cela', () => {
  it('ne propose rien', () => {
    const modes = modesOf(bareVideo())
    vi.runAllTimers()
    expect(modes.get()).toEqual({ airplay: 'none', pip: 'none', volume: null })
  })
})

describe('AirPlay', () => {
  it('proposé seulement quand un appareil est à portée', () => {
    const video = airplayVideo()
    const modes = modesOf(video)
    const heard = vi.fn()
    modes.subscribe(heard)
    expect(modes.get().airplay).toBe('none')
    video.emit('webkitplaybacktargetavailabilitychanged', { availability: 'available' })
    expect(modes.get().airplay).toBe('available')
    expect(heard).toHaveBeenCalledTimes(1)
    modes.airplay()
    expect(video.webkitShowPlaybackTargetPicker).toHaveBeenCalledTimes(1)
    video.emit('webkitplaybacktargetavailabilitychanged', { availability: 'not-available' })
    expect(modes.get().airplay).toBe('none')
  })

  it('reste proposé tant que la vidéo y joue, et le dit', () => {
    const video = airplayVideo()
    const modes = modesOf(video)
    video.emit('webkitplaybacktargetavailabilitychanged', { availability: 'available' })
    video.webkitCurrentPlaybackTargetIsWireless = true
    video.emit('webkitcurrentplaybacktargetiswirelesschanged')
    expect(modes.get().airplay).toBe('active')
    video.emit('webkitplaybacktargetavailabilitychanged', { availability: 'not-available' })
    expect(modes.get().airplay).toBe('active')
    video.webkitCurrentPlaybackTargetIsWireless = false
    video.emit('webkitcurrentplaybacktargetiswirelesschanged')
    expect(modes.get().airplay).toBe('none')
  })
})

describe('image dans l’image', () => {
  it('par la méthode de Safari, aller et retour', () => {
    const video = safariVideo()
    const modes = modesOf(video)
    expect(modes.get().pip).toBe('available')
    modes.pip()
    expect(modes.get().pip).toBe('active')
    modes.pip()
    expect(modes.get().pip).toBe('available')
    // Fermée depuis sa propre fenêtre.
    modes.pip()
    video.webkitSetPresentationMode!('inline')
    expect(modes.get().pip).toBe('available')
  })

  it('le plein écran de l’iPhone n’en est pas une', () => {
    const video = safariVideo()
    const modes = modesOf(video)
    video.webkitSetPresentationMode!('fullscreen')
    expect(modes.get().pip).toBe('available')
  })

  it('Safari ne le sait parfois qu’une fois la vidéo chargée', () => {
    const video = safariVideo()
    const supports = vi.fn(() => false)
    video.webkitSupportsPresentationMode = supports
    const modes = modesOf(video)
    expect(modes.get().pip).toBe('none')
    supports.mockReturnValue(true)
    video.emit('loadedmetadata')
    expect(modes.get().pip).toBe('available')
  })

  it('par la méthode standard, aller et retour', async () => {
    const { doc, video } = standardPip()
    const modes = modesOf(video, doc)
    expect(modes.get().pip).toBe('available')
    modes.pip()
    await Promise.resolve()
    expect(modes.get().pip).toBe('active')
    modes.pip()
    await Promise.resolve()
    expect(modes.get().pip).toBe('available')
  })

  it('interdite par le navigateur : pas proposée', () => {
    const { doc, video } = standardPip()
    doc.pictureInPictureEnabled = false
    expect(modesOf(video, doc).get().pip).toBe('none')
  })

  it('un refus se dit', async () => {
    const { doc, video } = standardPip()
    video.requestPictureInPicture = vi.fn(async () => {
      throw new DOMException('non', 'InvalidStateError')
    })
    const modes = modesOf(video, doc)
    modes.pip()
    await vi.advanceTimersByTimeAsync(0)
    expect(refused).toHaveBeenCalledTimes(1)
    expect(modes.get().pip).toBe('available')
  })
})

describe('volume', () => {
  const loud = () => bareVideo({ volume: 0.8, muted: false })

  it('proposé là où la page peut le régler, sans le changer', () => {
    const video = loud()
    const modes = modesOf(video)
    vi.runAllTimers()
    expect(modes.get().volume).toEqual({ level: 80, muted: false })
    expect(video.volume).toBe(0.8)
  })

  it('un iPad qui l’accepte puis le remet ne compte pas', () => {
    const video = loud()
    const modes = modesOf(video)
    video.volume = 1
    vi.runAllTimers()
    expect(modes.get().volume).toBeNull()
  })

  it('règle, coupe et rend le son', () => {
    const video = loud()
    const modes = modesOf(video)
    vi.runAllTimers()
    modes.setVolume(30)
    expect(video.volume).toBeCloseTo(0.3)
    video.emit('volumechange')
    expect(modes.get().volume).toEqual({ level: 30, muted: false })
    modes.toggleMute()
    video.emit('volumechange')
    expect(modes.get().volume).toEqual({ level: 30, muted: true })
    // Monter le son le rend.
    modes.setVolume(40)
    expect(video.muted).toBe(false)
  })
})

describe('en partant', () => {
  it('quitte l’image dans l’image de Safari et n’écoute plus rien', () => {
    const video = safariVideo()
    const modes = modesOf(video)
    modes.pip()
    modes.close()
    expect(video.webkitPresentationMode).toBe('inline')
    expect(video.listening()).toBe(0)
  })

  it('… et la standard, seulement si c’est la nôtre', async () => {
    const { doc, video } = standardPip()
    const modes = modesOf(video, doc)
    modes.pip()
    await Promise.resolve()
    modes.close()
    expect(doc.exitPictureInPicture).toHaveBeenCalledTimes(1)
    const other = standardPip()
    other.doc.pictureInPictureElement = {}
    modesOf(other.video, other.doc).close()
    expect(other.doc.exitPictureInPicture).not.toHaveBeenCalled()
  })

  it('partie aussitôt, laisse le volume comme il était', () => {
    const video = bareVideo({ volume: 0.8 })
    modesOf(video).close()
    vi.runAllTimers()
    expect(video.volume).toBe(0.8)
  })

  it('une lecture arrêtée quitte l’image dans l’image, sans perdre les réglages', () => {
    const video = safariVideo()
    const modes = modesOf(video)
    modes.pip()
    modes.leavePip()
    expect(modes.get().pip).toBe('available')
    expect(video.listening()).toBeGreaterThan(0)
  })
})
