import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlayerStatus } from '@shared/types/player'
import type { PhoneState, TvStatus } from '@shared/types/phoneApi'
import { chooseScreen, nowPlaying, screenStatus } from '@phone/lib/screens'
import { initialState, phoneStore, type PhoneStoreState } from '@phone/lib/store'

const tv = (player: Partial<TvStatus['player']> = {}, online = true): TvStatus => ({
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
    ...player
  }
})
const pc = (state: PlayerStatus['state'], title: string | null = null): PlayerStatus => ({
  state,
  title,
  positionSecs: 0,
  durationSecs: null,
  volume: 50,
  muted: false,
  fullscreen: false,
  source: null,
  recording: false
})
const state = (patch: Partial<PhoneStoreState>): PhoneStoreState => ({
  ...initialState(),
  ...patch
})
const onTv = tv({ active: true, state: 'playing', title: 'Quai 9' })

describe('nowPlaying', () => {
  it('montre la TV d’abord, sinon le PC', () => {
    const both = state({ tv: onTv, player: pc('playing', 'Trois Sommets') })
    expect(nowPlaying(both)).toMatchObject({
      screen: 'samsung',
      title: 'Quai 9',
      label: 'En lecture sur la TV',
      playing: true
    })
    expect(nowPlaying({ ...both, tv: tv() })).toMatchObject({
      screen: 'pc',
      title: 'Trois Sommets',
      label: 'En lecture sur le PC'
    })
  })

  it('dit la pause et le chargement', () => {
    expect(
      nowPlaying(state({ tv: tv({ active: true, state: 'paused', title: 'Quai 9' }) }))
    ).toMatchObject({ label: 'En pause sur la TV', playing: false })
    expect(nowPlaying(state({ player: pc('loading', 'Quai 9') }))?.label).toBe(
      'Chargement sur le PC'
    )
    expect(nowPlaying(state({ player: pc('reconnecting', 'Quai 9') }))?.label).toBe(
      'Reconnexion sur le PC'
    )
  })

  it('dit où en est la lecture, sauf en direct', () => {
    const at = { active: true, state: 'playing', positionSecs: 1752.6, durationSecs: 3136 } as const
    expect(nowPlaying(state({ tv: tv(at) }))?.elapsed).toBe('29:12')
    expect(nowPlaying(state({ tv: tv({ ...at, live: true }) }))?.elapsed).toBeNull()
    expect(nowPlaying(state({ player: pc('playing') }))?.elapsed).toBeNull()
    const film = { ...pc('paused'), positionSecs: 3725, durationSecs: 6000 }
    expect(nowPlaying(state({ player: film }))?.elapsed).toBe('01:02:05')
  })

  it('rien sans lecture, ni pour une TV éteinte', () => {
    expect(nowPlaying(state({ tv: { ...onTv, online: false }, player: pc('idle') }))).toBeNull()
  })

  it('nomme une lecture sans titre', () => {
    expect(nowPlaying(state({ player: pc('playing') }))?.title).toBe('Lecture en cours')
  })
})

describe('screenStatus', () => {
  it('explique quoi faire quand la TV est éteinte', () => {
    expect(screenStatus('samsung', state({ tv: tv({}, false) }))).toBe(
      'Hors ligne. Ouvre Zapp sur la TV.'
    )
  })

  it('dit ce que lit chaque écran', () => {
    const s = state({ tv: onTv, player: pc('paused', 'Trois Sommets') })
    expect(screenStatus('samsung', s)).toBe('Allumée, lit Quai 9')
    expect(screenStatus('pc', s)).toBe('En pause : Trois Sommets')
    expect(screenStatus('samsung', state({ tv: tv() }))).toBe('Allumée')
    expect(screenStatus('pc', state({ player: pc('idle') }))).toBe('Prêt')
  })

  it('n’invente rien avant la première réponse, ni sans le PC', () => {
    expect(screenStatus('samsung', state({}))).toBe('Vérification…')
    expect(screenStatus('pc', state({}))).toBe('Vérification…')
    const lost = state({ connected: false, tv: onTv, player: pc('idle') })
    expect(screenStatus('samsung', lost)).toBe('État inconnu')
    expect(screenStatus('pc', lost)).toBe('Injoignable')
  })

  it('ne promet la lecture dans Zapp que si le PC sait la préparer', () => {
    const server = (hlsAvailable: boolean): PhoneState => ({ hlsAvailable }) as PhoneState
    expect(screenStatus('phone', state({ server: server(true) }))).toBe('Dans Zapp ou dans VLC')
    expect(screenStatus('phone', state({ server: server(false) }))).toBe('Dans VLC')
  })
})

describe('chooseScreen', () => {
  const saved = new Map<string, string>()
  beforeEach(() => {
    saved.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => void saved.set(k, v)
    })
    phoneStore.set(initialState())
  })

  it('retient le choix et le marque comme voulu', () => {
    chooseScreen('phone')
    expect(phoneStore.get().target).toEqual({ screen: 'phone', explicit: true })
    expect(saved.get('tv2026_target')).toBe('phone')
    expect(Number(saved.get('tv2026_target_ts'))).toBeGreaterThan(0)
  })
})
