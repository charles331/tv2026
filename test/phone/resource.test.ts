import { beforeEach, describe, expect, it, vi } from 'vitest'

let R: typeof import('@phone/lib/resource')
beforeEach(async () => {
  vi.resetModules()
  R = await import('@phone/lib/resource')
})

const later = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
const tick = () => new Promise((done) => setTimeout(done, 0))
const signal = () => new AbortController().signal
type Page = { favorite: boolean }

describe('données des pages', () => {
  it('une réponse lente ne remplit que sa propre page', async () => {
    const slow = later<string>()
    const first = R.refresh('movie:a:7', () => slow.promise, signal())
    await R.refresh('movie:b:7', () => Promise.resolve('Marée noire'), signal())
    slow.resolve('La Marée haute')
    await first
    expect(R.peek('movie:b:7').data).toBe('Marée noire')
    expect(R.peek('movie:a:7').data).toBe('La Marée haute')
  })

  it('une page quittée ignore sa réponse', async () => {
    const slow = later<string>()
    const controller = new AbortController()
    const run = R.refresh('k', () => slow.promise, controller.signal)
    controller.abort()
    slow.resolve('tard')
    await run
    expect(R.peek('k').data).toBeUndefined()
  })

  it('garde les données quand la relecture échoue, et le dit quand il n’y en a pas', async () => {
    const down = () => Promise.reject(new Error('PC injoignable.'))
    await R.refresh('k', down, signal())
    expect(R.peek('k')).toEqual({ error: 'PC injoignable.' })
    await R.refresh('k', () => Promise.resolve(1), signal())
    await R.refresh('k', down, signal())
    expect(R.peek('k').data).toBe(1)
  })

  it('n’écrase pas un changement par une lecture partie avant lui', async () => {
    await R.refresh('k', () => Promise.resolve({ favorite: false }), signal())
    const replies = [later<Page>(), later<Page>()]
    let asked = 0
    const reading = R.refresh('k', () => replies[asked++].promise, signal())
    await tick()

    const sent = later<void>()
    const writing = R.write(
      ['k'],
      () => sent.promise,
      () => {
        R.patch<Page>('k', () => ({ favorite: true }))
        return () => R.patch<Page>('k', () => ({ favorite: false }))
      }
    )
    expect(R.peek('k').data).toEqual({ favorite: true })
    replies[0].resolve({ favorite: false })
    await tick()
    expect(R.peek('k').data).toEqual({ favorite: true })
    expect(asked).toBe(1)

    sent.resolve()
    await writing
    await tick()
    replies[1].resolve({ favorite: true })
    await reading
    expect(asked).toBe(2)
    expect(R.peek('k').data).toEqual({ favorite: true })
  })

  it('n’attend pas l’envoi qui concerne une autre page', async () => {
    const sent = later<void>()
    const writing = R.write(['series:a:3'], () => sent.promise)
    await R.refresh('movie:a:7', () => Promise.resolve('La Marée haute'), signal())
    expect(R.peek('movie:a:7').data).toBe('La Marée haute')
    sent.resolve()
    await writing
  })

  it('date chaque lecture réussie, pas les retouches ni les échecs', async () => {
    await R.refresh('k', () => Promise.resolve({ favorite: false }), signal())
    const first = R.peek('k').read!
    R.patch<Page>('k', () => ({ favorite: true }))
    await R.refresh('k', () => Promise.reject(new Error('non')), signal())
    expect(R.peek('k').read).toBe(first)
    await R.refresh('k', () => Promise.resolve({ favorite: true }), signal())
    expect(R.peek('k').read).toBeGreaterThan(first)
  })

  it('revient en arrière quand le PC refuse', async () => {
    await R.refresh('k', () => Promise.resolve({ favorite: false }), signal())
    const run = R.write(
      ['k'],
      () => Promise.reject(new Error('Refusé.')),
      () => {
        R.patch<Page>('k', () => ({ favorite: true }))
        return () => R.patch<Page>('k', () => ({ favorite: false }))
      }
    )
    await expect(run).rejects.toThrow('Refusé.')
    expect(R.peek('k').data).toEqual({ favorite: false })
  })

  it('retient ce qui est en cours d’envoi, d’une page à l’autre', async () => {
    const sent = later<void>()
    const run = R.busyWhile('dl:episode:a:204', () => sent.promise)
    expect(R.isBusy('dl:episode:a:204')).toBe(true)
    // Un second appui n'envoie rien.
    const again = vi.fn()
    await R.busyWhile('dl:episode:a:204', again)
    expect(again).not.toHaveBeenCalled()
    sent.resolve()
    await run
    expect(R.isBusy('dl:episode:a:204')).toBe(false)
  })
})
