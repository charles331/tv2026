import { describe, expect, it } from 'vitest'
import {
  activeScreens,
  onScreen,
  readTarget,
  remoteScreen,
  screenLabel,
  targetAfterTvOnline,
  writeTarget
} from '@phone/lib/target'
import { fmtDur, fmtSize, fmtTime, titleKey } from '@phone/lib/format'

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v)
  }
}

const storageQuiJette = {
  getItem: (): string | null => {
    throw new Error('SecurityError')
  },
  setItem: (): void => {
    throw new Error('QuotaExceededError')
  }
}

const now = 1_800_000_000_000

const tv = (online: boolean, active: boolean) => ({
  online,
  lastSeenAt: null,
  player: {
    active,
    state: active ? ('playing' as const) : ('idle' as const),
    title: '',
    live: false,
    local: false,
    positionSecs: 0,
    durationSecs: 0,
    audioTrack: null,
    subtitleTrack: null
  }
})
const player = (state: 'idle' | 'loading' | 'reconnecting' | 'playing' | 'paused' | 'ended') => ({
  state,
  positionSecs: 0,
  durationSecs: null,
  volume: 100,
  muted: false,
  fullscreen: false,
  source: null,
  title: null,
  recording: false
})

describe('écran de lecture', () => {
  it('garde les préférences de l’ancienne page', () => {
    const storage = memoryStorage()
    storage.setItem('tv2026_target', 'phone')
    storage.setItem('tv2026_target_ts', String(now - 3600_000))
    expect(readTarget(storage, now)).toEqual({ screen: 'phone', explicit: true })
    expect(readTarget(storage, now + 4 * 3600_000)).toEqual({ screen: 'phone', explicit: false })
  })

  it('écrit les mêmes clés que l’ancienne page', () => {
    const storage = memoryStorage()
    writeTarget(storage, 'samsung', now)
    expect(storage.getItem('tv2026_target')).toBe('samsung')
    expect(storage.getItem('tv2026_target_ts')).toBe(String(now))
  })

  it('supporte un stockage bloqué ou abîmé', () => {
    expect(readTarget(storageQuiJette, now)).toEqual({ screen: 'pc', explicit: false })
    expect(() => writeTarget(storageQuiJette, 'pc', now)).not.toThrow()
    const storage = memoryStorage()
    storage.setItem('tv2026_target', 'frigo')
    storage.setItem('tv2026_target_ts', String(now))
    expect(readTarget(storage, now)).toEqual({ screen: 'pc', explicit: false })
    storage.setItem('tv2026_target', 'phone')
    storage.setItem('tv2026_target_ts', 'hier')
    expect(readTarget(storage, now)).toEqual({ screen: 'phone', explicit: false })
  })

  it('passe sur la TV quand elle s’allume, sauf choix récent', () => {
    expect(targetAfterTvOnline({ screen: 'pc', explicit: false }, false, true).screen).toBe(
      'samsung'
    )
    expect(targetAfterTvOnline({ screen: 'pc', explicit: true }, false, true).screen).toBe('pc')
    expect(targetAfterTvOnline({ screen: 'pc', explicit: false }, true, true).screen).toBe('pc')
    expect(targetAfterTvOnline({ screen: 'pc', explicit: false }, false, false).screen).toBe('pc')
  })

  it('nomme les écrans', () => {
    expect(['samsung', 'pc', 'phone'].map((s) => screenLabel(s as 'pc'))).toEqual([
      'TV',
      'PC',
      'Téléphone'
    ])
    expect(['samsung', 'pc', 'phone'].map((s) => onScreen(s as 'pc'))).toEqual([
      'sur la TV',
      'sur le PC',
      'sur ce téléphone'
    ])
  })

  it('liste les écrans qui lisent, la TV d’abord', () => {
    expect(activeScreens({ tv: tv(true, true), player: player('paused') })).toEqual([
      'samsung',
      'pc'
    ])
    expect(activeScreens({ tv: tv(false, true), player: player('loading') })).toEqual(['pc'])
    expect(activeScreens({ tv: tv(true, false), player: player('ended') })).toEqual([])
    expect(activeScreens({ tv: null, player: null })).toEqual([])
  })

  it('pilote la TV si elle est choisie, ou allumée quand on regarde ici', () => {
    const t = (screen: 'samsung' | 'pc' | 'phone') => ({ screen, explicit: true })
    expect(remoteScreen({ target: t('samsung'), tv: null })).toBe('samsung')
    expect(remoteScreen({ target: t('pc'), tv: tv(true, true) })).toBe('pc')
    expect(remoteScreen({ target: t('phone'), tv: tv(true, false) })).toBe('samsung')
    expect(remoteScreen({ target: t('phone'), tv: tv(false, false) })).toBe('pc')
  })
})

describe('mise en forme', () => {
  it('désigne un titre par source + id', () => {
    expect(titleKey({ kind: 'movie', sourceId: 'a', id: 7 })).not.toBe(
      titleKey({ kind: 'movie', sourceId: 'b', id: 7 })
    )
    expect(titleKey({ kind: 'movie', sourceId: 'a', id: 7 })).not.toBe(
      titleKey({ kind: 'series', sourceId: 'a', id: 7 })
    )
    expect(titleKey({ kind: 'movie', id: 7 })).toBe('movie::7')
  })

  it('écrit les durées et tailles comme l’ancienne page', () => {
    expect(fmtTime(2285)).toBe('38:05')
    expect(fmtTime(3723)).toBe('01:02:03')
    expect(fmtTime(-4)).toBe('00:00')
    expect([fmtDur(0), fmtDur(2700), fmtDur(5400)]).toEqual(['', '45 min', '1h30'])
    expect([fmtSize(null), fmtSize(700 * 1024 ** 2), fmtSize(1.5 * 1024 ** 3)]).toEqual([
      '',
      '700 Mo',
      '1,5 Go'
    ])
  })
})
