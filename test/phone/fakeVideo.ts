/** Un élément `<video>` réduit à ce que le lecteur du téléphone emploie. */
import { vi } from 'vitest'
import type { VideoElement } from '@phone/lib/phonePlayer'

export function fakeVideo() {
  const listeners = new Map<string, Set<() => void>>()
  const video = {
    src: '',
    currentTime: 0,
    paused: true,
    /** Le navigateur accepte de lire sans geste. */
    allowed: true,
    play: vi.fn(async () => {
      if (!video.allowed) throw new DOMException('gesture', 'NotAllowedError')
      video.paused = false
      video.emit('playing')
    }),
    pause: vi.fn(() => {
      if (video.paused) return
      video.paused = true
      video.emit('pause')
    }),
    load: vi.fn(() => {
      video.currentTime = 0
      video.paused = true
    }),
    removeAttribute: vi.fn(() => {
      video.src = ''
    }),
    addEventListener(type: string, fn: () => void) {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(fn))
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn)
    },
    emit(type: string) {
      listeners.get(type)?.forEach((fn) => fn())
    },
    /** La lecture avance jusque-là. */
    at(secs: number) {
      video.currentTime = secs
      video.emit('timeupdate')
    }
  }
  return video as typeof video & VideoElement
}

export const hlsReply = (over: object = {}) => ({
  ok: true,
  sessionId: 's1',
  client: 'safari',
  title: 'La Marée haute',
  local: false,
  live: false,
  startSecs: 0,
  durationSecs: 6720,
  videoMode: 'copy-ts',
  audioTracks: [],
  selectedAudio: 0,
  playlistPath: '/hls/s1/index.m3u8',
  playlistUrl: 'http://192.0.2.1:8765/hls/s1/index.m3u8',
  ...over
})
