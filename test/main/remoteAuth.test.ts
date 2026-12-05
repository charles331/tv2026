import { mkdtempSync, rmSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildSessionSetCookie,
  constantTimeEqual,
  COOKIE_MAX_AGE_SECS,
  derivePairingPin,
  deriveSessionValue,
  generatePairingToken,
  isAuthorizedBearer,
  isAuthorizedCookie,
  isValidPairingPin,
  PairingTokenStore,
  parseCookies,
  PinRateLimiter,
  SESSION_COOKIE_NAME,
  signMediaToken,
  verifyMediaToken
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

  it('signs and verifies scoped VLC media tokens, rejecting tampering, expiry and rotation', () => {
    const pairing1 = generatePairingToken()
    const now = 1_700_000_000
    const tok = signMediaToken(pairing1, { type: 'episode', id: 101, seriesId: 7 }, 3600, now)

    const decoded = verifyMediaToken(pairing1, tok, now + 100)
    expect(decoded).toEqual({ type: 'episode', id: 101, seriesId: 7, exp: now + 3600 })

    // Expired
    expect(verifyMediaToken(pairing1, tok, now + 3600)).toBeNull()
    expect(verifyMediaToken(pairing1, tok, now + 4000)).toBeNull()

    // Tampered payload or signature
    const [payload, sig] = tok.split('.')
    expect(verifyMediaToken(pairing1, `${payload}.${sig!.slice(0, -1)}X`, now + 10)).toBeNull()
    expect(verifyMediaToken(pairing1, `AAAA.${sig}`, now + 10)).toBeNull()
    expect(verifyMediaToken(pairing1, 'not-a-valid-token', now + 10)).toBeNull()

    // Rotating pairing token immediately revokes all media tokens
    const pairing2 = generatePairingToken()
    expect(verifyMediaToken(pairing2, tok, now + 10)).toBeNull()
  })

  it('uses a 365-day sliding cookie, derives a 6-digit PIN, supports Bearer auth and rate-limits PIN brute force', () => {
    const token = generatePairingToken()
    expect(COOKIE_MAX_AGE_SECS).toBe(60 * 60 * 24 * 365)
    expect(buildSessionSetCookie(token)).toContain(`Max-Age=${COOKIE_MAX_AGE_SECS}`)

    const pin = derivePairingPin(token)
    expect(pin).toMatch(/^\d{6}$/)
    expect(isValidPairingPin(pin, token)).toBe(true)
    expect(isValidPairingPin(`${pin.slice(0, 3)} ${pin.slice(3)}`, token)).toBe(true)
    expect(isValidPairingPin('000000' === pin ? '111111' : '000000', token)).toBe(false)
    expect(isValidPairingPin('12345', token)).toBe(false)

    const sessionVal = deriveSessionValue(token)
    expect(isAuthorizedBearer(`Bearer ${sessionVal}`, token)).toBe(true)
    expect(isAuthorizedBearer('Bearer bogus', token)).toBe(false)
    expect(isAuthorizedBearer(undefined, token)).toBe(false)

    const limiter = new PinRateLimiter(3, 60_000, 5)
    const t0 = 1_000_000
    expect(limiter.check('192.168.1.9', t0)).toEqual({ allowed: true })
    limiter.recordFailure('192.168.1.9', t0)
    limiter.recordFailure('192.168.1.9', t0 + 1000)
    limiter.recordFailure('192.168.1.9', t0 + 2000)
    const blocked = limiter.check('192.168.1.9', t0 + 3000)
    expect(blocked.allowed).toBe(false)
    // Global cap blocks even rotating source IPs
    limiter.recordFailure('fe80::1', t0 + 3100)
    limiter.recordFailure('fe80::2', t0 + 3200)
    expect(limiter.check('fe80::3', t0 + 3300).allowed).toBe(false)
    limiter.reset()
    expect(limiter.check('192.168.1.9', t0 + 3400)).toEqual({ allowed: true })
  })
})
