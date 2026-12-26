import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PhoneConnection, PhoneState, RefreshState } from '@shared/types/phoneApi'
import { api, ApiError } from '@phone/lib/api'
import { editFeedback, feedback, resetFeedbackResult, sendFeedback } from '@phone/lib/feedback'
import { installPlatform } from '@phone/lib/install'
import { confirmTap, powerMessage, sendPower } from '@phone/lib/power'
import { lastUpdate, startRefresh } from '@phone/lib/refresh'
import { sourceChoices, sourceSummary } from '@phone/lib/sources'
import { applyRefresh, initialState, loadState, phoneStore } from '@phone/lib/store'

const connection = (id: string, name: string, isMaster = false): PhoneConnection => ({
  id,
  name,
  isMaster,
  includeInMix: true,
  maxConnections: 1
})
const two = [connection('a', 'Principale', true), connection('b', 'Secondaire')]

const refresh = (over: Partial<RefreshState> = {}): RefreshState => ({
  running: false,
  target: null,
  step: null,
  summary: null,
  error: null,
  finishedAt: null,
  ...over
})

beforeEach(() => {
  phoneStore.set(initialState())
  editFeedback({ category: 'bug', title: '', message: '', logs: true })
  resetFeedbackResult()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('sources', () => {
  it('nomme chacune, la principale d’abord, puis toutes', () => {
    expect(sourceChoices([two[1]!, two[0]!]).map((c) => [c.value, c.name, c.kind])).toEqual([
      ['master', 'Principale', 'main'],
      ['b', 'Secondaire', 'secondary'],
      ['mix', 'Toutes les sources', 'mix']
    ])
  })

  it('dit la source en cours', () => {
    expect(sourceSummary(two, 'master')).toBe('Principale, et 1 secondaire')
    expect(sourceSummary([...two, connection('c', 'Trois')], 'master')).toBe(
      'Principale, et 2 secondaires'
    )
    expect(sourceSummary(two, 'b')).toBe('Secondaire')
    expect(sourceSummary(two, 'mix')).toBe('Toutes les sources')
  })
})

describe('mise à jour du catalogue', () => {
  it('ne dit une heure que si le PC la connaît', () => {
    const now = new Date(2026, 11, 24, 22, 0).getTime()
    expect(lastUpdate(null, now)).toBeNull()
    expect(lastUpdate(new Date(2026, 11, 24, 21, 10).getTime(), now)).toBe('à 21:10')
    expect(lastUpdate(new Date(2026, 11, 23, 9, 5).getTime(), now)).toBe('le 23/12 à 09:05')
  })

  it('n’en lance qu’une à la fois', async () => {
    const running = refresh({ running: true, target: 'movie', step: 'Films' })
    const post = vi.spyOn(api, 'post').mockResolvedValue({ ok: true, refresh: running })
    const first = startRefresh('movie')
    void startRefresh('series')
    await first
    await startRefresh('all')
    expect(post.mock.calls).toEqual([['/api/refresh', { target: 'movie' }]])
    expect(phoneStore.get().refresh).toEqual(running)
    expect(phoneStore.get().refreshSending).toBe(false)
  })

  it('une réponse en retard n’efface pas la fin annoncée par le direct', async () => {
    let answer: (value: unknown) => void = () => {}
    vi.spyOn(api, 'post').mockReturnValue(new Promise((done) => (answer = done)))
    const sent = startRefresh('movie')
    const ended = refresh({ summary: 'Catalogues à jour : 3 films.', finishedAt: 1 })
    applyRefresh(refresh({ running: true }))
    applyRefresh(ended)
    answer({ ok: true, refresh: refresh({ running: true }) })
    await sent
    expect(phoneStore.get().refresh).toEqual(ended)
  })

  it('refusée, elle le dit et relit l’état', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError('Déjà en cours.', 409))
    const get = vi.spyOn(api, 'get').mockRejectedValue(new ApiError('PC injoignable.', 0))
    await startRefresh('all')
    expect(phoneStore.get().toast).not.toBeNull()
    expect(get).toHaveBeenCalledWith('/api/state')
  })
})

describe('retour', () => {
  it('n’envoie pas moins de 5 caractères', async () => {
    const post = vi.spyOn(api, 'post')
    editFeedback({ message: '  abcd ' })
    await sendFeedback()
    expect(post).not.toHaveBeenCalled()
    expect(feedback().result).toEqual({
      kind: 'error',
      message: 'Écris au moins 5 caractères.'
    })
  })

  it('envoie une seule fois, puis vide le texte', async () => {
    let answer: (value: unknown) => void = () => {}
    const post = vi.spyOn(api, 'post').mockReturnValue(new Promise((done) => (answer = done)))
    editFeedback({ message: 'Le son est décalé', logs: false, category: 'sync' })
    const sent = sendFeedback()
    void sendFeedback()
    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0]![1]).toEqual({
      category: 'sync',
      title: '',
      message: 'Le son est décalé',
      includeLogs: false,
      source: 'iphone-remote'
    })
    answer({
      ok: true,
      mode: 'relay',
      issueNumber: 12,
      issueUrl: 'https://github.com/x/y/issues/12',
      fallbackUrl: 'https://github.com/x/y/issues/new'
    })
    await sent
    expect(feedback().message).toBe('')
    expect(feedback().sending).toBe(false)
    expect(feedback().result).toMatchObject({ kind: 'sent', issueNumber: 12 })
  })

  it('garde le texte en échec, sans détail interne', async () => {
    const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiError('SQLITE_BUSY /home/x', 500))
    editFeedback({ message: 'Le son est décalé' })
    await sendFeedback()
    expect(feedback().message).toBe('Le son est décalé')
    expect(JSON.stringify(feedback().result)).not.toContain('SQLITE')
    post.mockResolvedValue({
      ok: true,
      mode: 'fallback',
      fallbackUrl: 'https://github.com/x/y/issues/new',
      relayError: 'ECONNREFUSED 10.0.0.1'
    })
    await sendFeedback()
    expect(feedback().message).toBe('Le son est décalé')
    expect(feedback().result).toEqual({
      kind: 'fallback',
      url: 'https://github.com/x/y/issues/new'
    })
  })
})

describe('retour sans réponse du PC', () => {
  it('dit qu’il est peut-être parti', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError('PC injoignable.', 0))
    editFeedback({ message: 'Le son est décalé' })
    await sendFeedback()
    expect(feedback().result).toEqual({
      kind: 'error',
      message:
        'Le PC n’a pas répondu. Ton retour est peut-être parti : vérifie avant de le renvoyer. Ton texte est gardé.'
    })
    expect(phoneStore.get().toast).toContain('peut-être parti')
  })
})

describe('alimentation', () => {
  it('le premier appui arme, un double appui ne confirme pas, l’attente désarme', () => {
    expect(confirmTap(null, 'shutdown', 1000)).toBe('arm')
    const armed = { action: 'shutdown' as const, at: 1000 }
    expect(confirmTap(armed, 'shutdown', 1300)).toBe('ignore')
    expect(confirmTap(armed, 'shutdown', 1700)).toBe('send')
    expect(confirmTap(armed, 'shutdown', 5000)).toBe('arm')
    expect(confirmTap(armed, 'sleep', 1700)).toBe('arm')
  })

  it('envoie confirmé, et dit ce qui s’est passé sans messages de panne', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ ok: true })
    await expect(sendPower('shutdown')).resolves.toBe(true)
    expect(post.mock.calls).toEqual([['/api/power', { action: 'shutdown', confirm: true }]])
    expect(powerMessage(phoneStore.get().power!)).toBe('Extinction du PC demandée.')
    phoneStore.set({ connected: false })
    expect(powerMessage(phoneStore.get().power!)).toMatch(/^PC éteint\./)
    vi.spyOn(api, 'get').mockRejectedValue(new ApiError('PC injoignable.', 0))
    phoneStore.set({ server: null as PhoneState | null })
    await loadState()
    expect(phoneStore.get().toast).toBeNull()
    phoneStore.set({ connected: true })
    expect(phoneStore.get().power).toBeNull()
  })

  it('oublie la demande si le PC répond toujours après une minute', async () => {
    vi.useFakeTimers()
    vi.spyOn(api, 'post').mockResolvedValue({ ok: true })
    await sendPower('sleep')
    vi.advanceTimersByTime(60_000)
    expect(phoneStore.get().power).toBeNull()
  })

  it('n’envoie pas un second ordre tant que le premier est en route ou accepté', async () => {
    let answer!: (value: unknown) => void
    const post = vi
      .spyOn(api, 'post')
      .mockReturnValue(new Promise((resolve) => (answer = resolve)) as never)
    const first = sendPower('sleep')
    expect(phoneStore.get().powerSending).toBe(true)
    await expect(sendPower('shutdown')).resolves.toBe(false)
    answer({ ok: true })
    await expect(first).resolves.toBe(true)
    expect(phoneStore.get().powerSending).toBe(false)
    await expect(sendPower('shutdown')).resolves.toBe(false)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('refusée, elle le dit et ne retient rien', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockRejectedValue(new ApiError('Seulement sous Windows.', 400))
    await expect(sendPower('sleep')).resolves.toBe(false)
    expect(post).toHaveBeenCalledTimes(1)
    expect(phoneStore.get().power).toBeNull()
    expect(phoneStore.get().toast).toBe('Seulement sous Windows.')
  })
})

describe('astuce d’écran d’accueil', () => {
  const phone = (userAgent: string, over = {}) => ({
    userAgent,
    platform: '',
    maxTouchPoints: 5,
    ...over
  })

  it('distingue iOS et Android, et se tait ailleurs ou une fois installée', () => {
    vi.stubGlobal('navigator', phone('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)'))
    expect(installPlatform()).toBe('ios')
    vi.stubGlobal('navigator', phone('Mozilla/5.0 (Linux; Android 16)'))
    expect(installPlatform()).toBe('android')
    vi.stubGlobal('navigator', phone('Mozilla/5.0 (X11; Linux x86_64)'))
    expect(installPlatform()).toBeNull()
    vi.stubGlobal('navigator', phone('Mozilla/5.0 (iPhone)', { standalone: true }))
    expect(installPlatform()).toBeNull()
    vi.unstubAllGlobals()
  })
})
