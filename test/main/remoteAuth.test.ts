import { mkdtempSync, rmSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildSessionSetCookie,
  constantTimeEqual,
  generatePairingToken,
  isAuthorizedCookie,
  PairingTokenStore,
  parseCookies,
  SESSION_COOKIE_NAME
} from '@main/remoteServer/auth'

const dirs: string[] = []
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'tv2026-remote-auth-'))
  dirs.push(d)
  return d
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('remoteServer auth', () => {
  it('generates distinct URL-safe pairing tokens', () => {
    const a = generatePairingToken()
    const b = generatePairingToken()
    expect(a.length).toBeGreaterThanOrEqual(32)
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('compares tokens in constant time', () => {
    expect(constantTimeEqual('secret-token', 'secret-token')).toBe(true)
    expect(constantTimeEqual('secret-token', 'secret-tokeN')).toBe(false)
    expect(constantTimeEqual('short', 'longer')).toBe(false)
    expect(constantTimeEqual('', '')).toBe(false)
  })

  it('issues HttpOnly SameSite=Strict session cookies and invalidates them on rotation', () => {
    const token1 = generatePairingToken()
    const setCookie = buildSessionSetCookie(token1)
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Strict')
    expect(setCookie).toContain('Path=/')

    const cookiePair = setCookie.split(';')[0]!
    expect(isAuthorizedCookie(cookiePair, token1)).toBe(true)
    expect(isAuthorizedCookie(`other=1; ${cookiePair}`, token1)).toBe(true)
    expect(isAuthorizedCookie(undefined, token1)).toBe(false)
    expect(isAuthorizedCookie(`${SESSION_COOKIE_NAME}=bogus`, token1)).toBe(false)

    // Rotating token immediately revokes previous cookie
    const token2 = generatePairingToken()
    expect(isAuthorizedCookie(cookiePair, token2)).toBe(false)
  })

  it('parses cookie headers safely', () => {
    expect(parseCookies('a=1; b=two=three; badpart')).toEqual({ a: '1', b: 'two=three' })
    expect(parseCookies(undefined)).toEqual({})
  })

  it('persists token on disk with 0600 permissions and rotates cleanly', () => {
    const dir = tempDir()
    const storeA = new PairingTokenStore(dir)
    const t1 = storeA.getToken()
    expect(t1.length).toBeGreaterThanOrEqual(32)

    const mode = statSync(join(dir, 'remote-token.json')).mode & 0o777
    expect(mode).toBe(0o600)

    const storeB = new PairingTokenStore(dir)
    expect(storeB.getToken()).toBe(t1)

    const t2 = storeB.regenerate()
    expect(t2).not.toBe(t1)
    expect(new PairingTokenStore(dir).getToken()).toBe(t2)
  })
})
