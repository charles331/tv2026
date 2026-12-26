import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlayerStatus } from '@shared/types/player'
import type { TvStatus } from '@shared/types/phoneApi'
import {
  choosePilot,
  createLatest,
  createRepeat,
  createVolume,
  drivenScreen,
  holdScreen,
  nextPilot,
  playbackKind,
  playingOnScreen,
  remoteActions,
  sendNav,
  sendPlayer,
  skipSteps,
  stillHeld,
  type NavAction
} from '@phone/lib/remote'
import { api } from '@phone/lib/api'
import { nav } from '@phone/lib/nav'
import { initialState, phoneStore, type PhoneStoreState } from '@phone/lib/store'
import type { Screen } from '@phone/lib/target'

const film = { state: 'playing', live: false, durationSecs: 6000 }
const tvLive = { state: 'playing', live: true, durationSecs: 0 }
/** Le PC ne dit pas qu'il est en direct : il n'a pas de durée. */
const pcLive = { state: 'playing', durationSecs: null }

const tvStatus = (active: boolean, online = true): TvStatus => ({
  online,
  lastSeenAt: null,
  player: {
    active,
    state: active ? 'playing' : 'idle',
    title: active ? 'Quai 9' : '',
    live: false,
    local: false,
    positionSecs: 0,
    durationSecs: 100,
    audioTrack: null,
    subtitleTrack: null
  }
})
const pcStatus = (state: PlayerStatus['state']): PlayerStatus => ({
  state,
  positionSecs: 0,
  durationSecs: 100,
  volume: 60,
  muted: false,
  fullscreen: false,
  source: 'stream',
  title: 'Trois Sommets',
  recording: false
})
const state = (tv: boolean, pc: boolean, target: Screen = 'samsung'): PhoneStoreState => ({
  ...initialState(),
  tv: tvStatus(tv),
  player: pcStatus(pc ? 'playing' : 'idle'),
  target: { screen: target, explicit: false }
})

describe('pavé : la répétition', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const make = (send: (a: NavAction) => unknown) =>
    createRepeat({ send, setTimer: setTimeout, clearTimer: clearTimeout })
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('répète une flèche tenue après 360 ms, toutes les 130 ms, et s’arrête', async () => {
    const send = vi.fn()
    const repeat = make(send)
    repeat.down('right')
    expect(send).toHaveBeenCalledTimes(1)
    await pass(359)
    expect(send).toHaveBeenCalledTimes(1)
    await pass(1)
    expect(send).toHaveBeenCalledTimes(2)
    await pass(129)
    expect(send).toHaveBeenCalledTimes(2)
    await pass(1 + 130)
    expect(send).toHaveBeenCalledTimes(4)
    repeat.up()
    await pass(2000)
    expect(send).toHaveBeenCalledTimes(4)
    expect(send.mock.calls.every(([a]) => a === 'right')).toBe(true)
  })

  it('un appui bref envoie exactement une fois', async () => {
    const send = vi.fn(async () => {})
    const repeat = make(send)
    repeat.down('up')
    await pass(100)
    repeat.up()
    await pass(2000)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('ne répète ni OK ni Retour', async () => {
    for (const action of ['ok', 'back', 'home'] as const) {
      const send = vi.fn()
      const repeat = make(send)
      repeat.down(action)
      await pass(2000)
      repeat.up()
      expect(send.mock.calls).toEqual([[action]])
    }
  })

  /** Un PC lent : chaque demande attend qu'on la libère. */
  const slow = () => {
    const sent: NavAction[] = []
    const open: { done: () => void; fail: () => void }[] = []
    const send = (a: NavAction) => {
      sent.push(a)
      return new Promise<void>((done, fail) => open.push({ done, fail }))
    }
    const settle = async (how: 'done' | 'fail' = 'done') => {
      open.shift()![how]()
      await pass(0)
    }
    return { sent, open, send, settle }
  }

  it('réseau lent : une seule demande à la fois, les répétitions sont abandonnées', async () => {
    const pc = slow()
    const repeat = make(pc.send)
    repeat.down('down')
    await pass(3000)
    expect(pc.sent).toEqual(['down'])
    await pc.settle()
    expect(pc.sent).toEqual(['down'])
    // La répétition reprend au rythme, une demande à la fois.
    await pass(130)
    expect(pc.sent).toEqual(['down', 'down'])
    repeat.up()
    await pc.settle()
    await pass(2000)
    expect(pc.sent).toEqual(['down', 'down'])
  })

  it('un second appui bref pendant une demande part après elle, pas en même temps', async () => {
    const pc = slow()
    const repeat = make(pc.send)
    repeat.down('down')
    repeat.up()
    repeat.down('ok')
    repeat.up()
    expect(pc.sent).toEqual(['down'])
    await pc.settle()
    expect(pc.sent).toEqual(['down', 'ok'])
    await pc.settle()
    await pass(2000)
    expect(pc.sent).toEqual(['down', 'ok'])
  })

  it('ne garde pas plus de trois appuis en attente', async () => {
    const pc = slow()
    const repeat = make(pc.send)
    for (let i = 0; i < 10; i++) {
      repeat.down('up')
      repeat.up()
    }
    while (pc.open.length) await pc.settle()
    expect(pc.sent).toHaveLength(4)
  })

  it('un appui qui a trop attendu est jeté : un OK tardif validerait autre chose', async () => {
    const pc = slow()
    const repeat = make(pc.send)
    repeat.down('down')
    repeat.up()
    repeat.down('ok')
    repeat.up()
    await pass(1000)
    repeat.down('back')
    repeat.up()
    await pass(600)
    await pc.settle()
    // « ok » attend depuis 1,6 s, « back » depuis 0,6 s.
    expect(pc.sent).toEqual(['down', 'back'])
  })

  it('après un échec, ni répétition ni appui en attente', async () => {
    const pc = slow()
    const repeat = make(pc.send)
    repeat.down('right')
    repeat.down('ok')
    repeat.down('left')
    await pc.settle('fail')
    await pass(2000)
    expect(pc.sent).toEqual(['right'])
    // Le suivant repart normalement.
    repeat.down('ok')
    expect(pc.sent).toEqual(['right', 'ok'])
  })

  it('annuler jette aussi les appuis en attente', async () => {
    const pc = slow()
    const repeat = make(pc.send)
    repeat.down('right')
    repeat.down('ok')
    repeat.cancel()
    await pc.settle()
    await pass(2000)
    expect(pc.sent).toEqual(['right'])
  })
})

describe('les commandes proposées', () => {
  it('ne propose jamais le volume pour la TV', () => {
    for (const player of [film, tvLive, null]) {
      expect(remoteActions('samsung', player)).not.toContain('volume')
    }
    expect(remoteActions('pc', film)).toContain('volume')
    // Comme sur l'ancienne page, le volume du PC se règle aussi sans lecture.
    expect(remoteActions('pc', null)).toContain('volume')
  })

  it('propose Sync son sur la TV, Anti-décalage en direct sur la TV seulement', () => {
    const has = (screen: 'samsung' | 'pc', player: typeof film | typeof pcLive) => {
      const actions = remoteActions(screen, player)
      return [actions.includes('resync'), actions.includes('liveSync')]
    }
    expect(has('samsung', film)).toEqual([true, false])
    expect(has('samsung', tvLive)).toEqual([true, true])
    expect(has('pc', film)).toEqual([false, false])
    expect(has('pc', pcLive)).toEqual([false, false])
  })

  it('sans lecture, aucune commande de lecture', () => {
    expect(remoteActions('samsung', null)).toEqual([])
    expect(remoteActions('pc', null)).toEqual(['volume'])
  })

  it('le direct n’a pas de barre ; la TV y garde −30 s et +30 s, le PC change de chaîne', () => {
    expect(remoteActions('samsung', tvLive)).not.toContain('seekBar')
    expect(remoteActions('samsung', tvLive)).toContain('skip')
    expect(skipSteps(tvLive)).toEqual([-30, 30])
    expect(remoteActions('pc', pcLive)).toContain('zap')
    expect(remoteActions('pc', pcLive)).not.toContain('skip')
    expect(remoteActions('pc', pcLive)).not.toContain('seekBar')
  })

  it('une vidéo a sa barre, −10 s et +30 s ; sur le PC, précédent, suivant et plein écran', () => {
    expect(skipSteps(film)).toEqual([-10, 30])
    expect(remoteActions('samsung', film)).toEqual(
      expect.arrayContaining(['seekBar', 'skip', 'toggle', 'stop', 'audio', 'subtitle'])
    )
    expect(remoteActions('samsung', film)).not.toContain('fullscreen')
    expect(remoteActions('samsung', film)).not.toContain('episode')
    expect(remoteActions('pc', film)).toEqual(
      expect.arrayContaining(['seekBar', 'skip', 'episode', 'fullscreen'])
    )
    // Durée pas encore connue sur la TV : pas de barre, les sauts restent.
    const early = { ...film, durationSecs: 0 }
    expect(remoteActions('samsung', early)).not.toContain('seekBar')
    expect(remoteActions('samsung', early)).toContain('skip')
  })

  it('un PC qui charge sans durée n’est pas pris pour du direct', () => {
    const loading = { state: 'loading', durationSecs: null }
    expect(playbackKind('pc', loading)).toBe('unknown')
    for (const action of ['zap', 'skip', 'seekBar', 'episode'] as const) {
      expect(remoteActions('pc', loading)).not.toContain(action)
    }
    expect(playbackKind('pc', { state: 'reconnecting', durationSecs: null })).toBe('live')
  })
})

describe('l’écran piloté', () => {
  it('est celui qui lit ; sinon celui qu’on a choisi pour lire', () => {
    expect(drivenScreen(state(true, false, 'pc'), null)).toBe('samsung')
    expect(drivenScreen(state(false, true, 'samsung'), null)).toBe('pc')
    expect(drivenScreen(state(true, true, 'pc'), null)).toBe('pc')
    expect(drivenScreen(state(false, false, 'pc'), null)).toBe('pc')
    expect(drivenScreen(state(true, false, 'samsung'), 'pc')).toBe('pc')
  })

  it('le choix tombe quand son écran cesse de lire', () => {
    const both = state(true, true)
    expect(nextPilot('pc', both, state(true, false))).toBeNull()
    expect(nextPilot('pc', both, state(false, true))).toBe('pc')
    // Choisi alors qu'il ne lisait pas : rien ne « cesse ».
    expect(nextPilot('pc', state(true, false), state(true, false))).toBe('pc')
  })

  it('suit l’écran qu’on choisit dans la feuille de la télécommande', () => {
    const before = state(true, false, 'samsung')
    const after = { ...before, target: { screen: 'pc' as const, explicit: true } }
    expect(nextPilot(null, before, after, true)).toBe('pc')
    const phone = { ...before, target: { screen: 'phone' as const, explicit: true } }
    expect(nextPilot('pc', before, phone, true)).toBeNull()
    // La TV qui s'allume change l'écran sans que personne ne l'ait choisi.
    const auto = { ...before, target: { screen: 'samsung' as const, explicit: false } }
    expect(nextPilot('pc', before, auto, true)).toBe('pc')
  })

  it('choisi ailleurs, un écran de lecture oublie le choix : ce qui lit se montre', () => {
    const before = state(true, false, 'samsung')
    const after = { ...before, target: { screen: 'pc' as const, explicit: true } }
    expect(nextPilot('pc', before, after, false)).toBeNull()
    expect(drivenScreen(after, null)).toBe('samsung')
  })

  it('le choix est tenu hors de la page et vidé par le direct', () => {
    phoneStore.set(state(true, true))
    choosePilot('pc')
    expect(drivenScreen(phoneStore.get())).toBe('pc')
    phoneStore.set({ player: pcStatus('idle') })
    phoneStore.set({ player: pcStatus('playing') })
    expect(drivenScreen(phoneStore.get())).toBe('samsung')
  })
})

describe('le choix et l’écran tenu', () => {
  beforeEach(() => {
    vi.spyOn(api, 'post').mockResolvedValue({})
    nav.push({ page: 'remote' })
    phoneStore.set(state(false, false))
    choosePilot(null)
  })
  afterEach(() => vi.restoreAllMocks())
  const shown = () => drivenScreen(phoneStore.get())
  const pcStarts = () =>
    phoneStore.set({ player: pcStatus('playing'), target: { screen: 'pc', explicit: false } })

  it('un choix sur un écran sans lecture tombe quand l’autre se met à lire', () => {
    const idle = state(false, false)
    expect(nextPilot('samsung', idle, state(false, true))).toBeNull()
    expect(nextPilot('pc', idle, state(true, false))).toBeNull()
    // L'autre lisait déjà au moment du choix : le choix tient.
    expect(nextPilot('pc', state(true, false), state(true, false))).toBe('pc')
    // Le sien se met à lire : il tient.
    expect(nextPilot('pc', idle, state(false, true))).toBe('pc')
  })

  it('sans commande, l’écran montré suit la lecture', () => {
    pcStarts()
    expect(shown()).toBe('pc')
  })

  it.each([
    ['une touche du pavé', () => sendNav('samsung', 'ok')],
    ['un ordre de lecture', () => sendPlayer('samsung', 'toggle')]
  ])('après %s, l’écran montré ne change plus sous le doigt', async (_, command) => {
    await command()
    pcStarts()
    expect(shown()).toBe('samsung')
  })

  it('l’écran tenu est lâché quand il cesse de lire', () => {
    phoneStore.set(state(true, false))
    holdScreen('samsung')
    pcStarts()
    expect(shown()).toBe('samsung')
    phoneStore.set({ tv: tvStatus(false) })
    expect(shown()).toBe('pc')
  })

  it('l’écran tenu est lâché quand on en choisit un autre', () => {
    holdScreen('samsung')
    choosePilot('pc')
    expect(shown()).toBe('pc')
    holdScreen('pc')
    phoneStore.set({ target: { screen: 'samsung', explicit: true } })
    expect(shown()).toBe('samsung')
  })

  it('l’écran tenu est lâché quand on quitte la télécommande', () => {
    holdScreen('samsung')
    pcStarts()
    nav.push({ page: 'search' })
    expect(shown()).toBe('pc')
  })

  it('un volume qui attendait son tour ne ramène pas au PC', async () => {
    let answer: () => void = () => {}
    const post = vi
      .spyOn(api, 'post')
      .mockImplementation(() => new Promise((done) => (answer = () => done({}))))
    const volume = createVolume()
    volume(10)
    volume(20)
    expect(shown()).toBe('pc')
    choosePilot('samsung')
    answer()
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    expect(shown()).toBe('samsung')
    answer()
  })

  it('ce qu’un écran lit, ou rien', () => {
    const both = state(true, false)
    expect(playingOnScreen(both, 'samsung')).toBe(both.tv!.player)
    expect(playingOnScreen(both, 'pc')).toBeNull()
    expect(playingOnScreen(state(false, true), 'pc')?.title).toBe('Trois Sommets')
  })
})

describe('une position demandée', () => {
  const hold = { to: 900, at: 1000 }

  it('reste affichée tant que l’écran annonce l’ancienne', () => {
    expect(stillHeld(hold, 100, 1500)).toBe(true)
    expect(stillHeld(hold, 2000, 1500)).toBe(true)
  })

  it('cède dès que l’écran y est, lecture comprise', () => {
    expect(stillHeld(hold, 900, 1500)).toBe(false)
    expect(stillHeld(hold, 898, 1500)).toBe(false)
    expect(stillHeld(hold, 907, 5000)).toBe(false)
  })

  it('cède après 8 s, obéie ou non', () => {
    expect(stillHeld(hold, 100, 8999)).toBe(true)
    expect(stillHeld(hold, 100, 9000)).toBe(false)
  })
})

describe('les envois d’un curseur', () => {
  it('un à la fois, et seule la dernière valeur en attente part', async () => {
    const sent: number[] = []
    const open: (() => void)[] = []
    const push = createLatest((v: number) => {
      sent.push(v)
      return new Promise<void>((done) => open.push(done))
    })
    push(10)
    push(20)
    push(30)
    expect(sent).toEqual([10])
    open.shift()!()
    await new Promise((done) => setTimeout(done))
    expect(sent).toEqual([10, 30])
  })
})
