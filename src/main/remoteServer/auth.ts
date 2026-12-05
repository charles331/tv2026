/**
 * QR pairing token & HttpOnly session cookie management for the phone remote.
 *
 * - Token lives in a 0600 JSON file inside userData (never in SQLite settings,
 *   never logged).
 * - Session cookie value is HMAC-SHA256(token, purpose), so rotating the token
 *   instantly invalidates every previously paired phone without tracking a DB.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

export const SESSION_COOKIE_NAME = 'tv2026_remote'
const SESSION_PURPOSE = 'tv2026-remote-session-v1'
const MEDIA_TOKEN_PURPOSE = 'tv2026-remote-media-v1:'
const COOKIE_MAX_AGE_SECS = 60 * 60 * 24 * 30 // 30 days
/** Default validity of a VLC media link (6 hours: covers long movies + pauses). */
export const MEDIA_TOKEN_TTL_SECS = 6 * 60 * 60

export type RemoteMediaType = 'library' | 'movie' | 'episode' | 'live'

export interface MediaTokenPayload {
  type: RemoteMediaType
  id: number
  seriesId?: number
  exp: number
}

/** Mint a short-lived HMAC-signed token scoped to ONE media item (for external players like VLC). */
export function signMediaToken(
  pairingToken: string,
  input: { type: RemoteMediaType; id: number; seriesId?: number },
  ttlSecs = MEDIA_TOKEN_TTL_SECS,
  nowSecs = Math.floor(Date.now() / 1000)
): string {
  const payloadObj: Record<string, unknown> = {
    t: input.type,
    i: input.id,
    exp: nowSecs + ttlSecs
  }
  if (typeof input.seriesId === 'number' && Number.isInteger(input.seriesId) && input.seriesId > 0) {
    payloadObj.s = input.seriesId
  }
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url')
  const sig = createHmac('sha256', pairingToken)
    .update(MEDIA_TOKEN_PURPOSE + payloadB64)
    .digest('base64url')
  return `${payloadB64}.${sig}`
}

/** Verify and decode an ephemeral VLC media token. Returns null if invalid, tampered or expired. */
export function verifyMediaToken(
  pairingToken: string,
  rawToken: string,
  nowSecs = Math.floor(Date.now() / 1000)
): MediaTokenPayload | null {
  if (!pairingToken || !rawToken) return null
  const dot = rawToken.indexOf('.')
  if (dot <= 0 || dot === rawToken.length - 1 || rawToken.indexOf('.', dot + 1) !== -1) {
    return null
  }
  const payloadB64 = rawToken.slice(0, dot)
  const providedSig = rawToken.slice(dot + 1)
  const expectedSig = createHmac('sha256', pairingToken)
    .update(MEDIA_TOKEN_PURPOSE + payloadB64)
    .digest('base64url')
  if (!constantTimeEqual(providedSig, expectedSig)) return null

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      t?: unknown
      i?: unknown
      s?: unknown
      exp?: unknown
    }
    if (
      parsed.t !== 'library' &&
      parsed.t !== 'movie' &&
      parsed.t !== 'episode' &&
      parsed.t !== 'live'
    ) {
      return null
    }
    if (typeof parsed.i !== 'number' || !Number.isInteger(parsed.i) || parsed.i <= 0) return null
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp <= nowSecs) {
      return null
    }
    const out: MediaTokenPayload = { type: parsed.t, id: parsed.i, exp: parsed.exp }
    if (parsed.s !== undefined) {
      if (typeof parsed.s !== 'number' || !Number.isInteger(parsed.s) || parsed.s <= 0) return null
      out.seriesId = parsed.s
    }
    return out
  } catch {
    return null
  }
}

/** Generate a fresh 192-bit URL-safe pairing token. */
export function generatePairingToken(): string {
  return randomBytes(24).toString('base64url')
}

/** Derive the expected session cookie value from the active pairing token. */
export function deriveSessionValue(token: string): string {
  return createHmac('sha256', token).update(SESSION_PURPOSE).digest('base64url')
}

/** Constant-time string comparison (UTF-8). */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length || bufA.length === 0) return false
  return timingSafeEqual(bufA, bufB)
}

/** Parse an HTTP Cookie header into key -> value pairs. */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (key) out[key] = val
  }
  return out
}

/** True iff the request's Cookie header carries a valid session for `token`. */
export function isAuthorizedCookie(cookieHeader: string | undefined, token: string): boolean {
  if (!token) return false
  const cookies = parseCookies(cookieHeader)
  const actual = cookies[SESSION_COOKIE_NAME]
  if (!actual) return false
  return constantTimeEqual(actual, deriveSessionValue(token))
}

/** Build the Set-Cookie header granting access after a valid QR scan. */
export function buildSessionSetCookie(token: string): string {
  const val = deriveSessionValue(token)
  return `${SESSION_COOKIE_NAME}=${val}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_MAX_AGE_SECS}`
}

/** Persistent token store backed by a 0600 file in `userData` (or in-memory for tests). */
export class PairingTokenStore {
  private token: string | null = null
  private readonly filePath: string | null

  constructor(userDataDir: string | null) {
    this.filePath = userDataDir ? join(userDataDir, 'remote-token.json') : null
  }

  getToken(): string {
    if (this.token) return this.token
    if (this.filePath && existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as { token?: unknown }
        if (typeof parsed.token === 'string' && parsed.token.length >= 16) {
          this.token = parsed.token
          return this.token
        }
      } catch {
        // Corrupted file → regenerate safely below.
      }
    }
    return this.regenerate()
  }

  regenerate(): string {
    const next = generatePairingToken()
    this.token = next
    if (this.filePath) {
      try {
        mkdirSync(dirname(this.filePath), { recursive: true })
        writeFileSync(this.filePath, JSON.stringify({ token: next }), {
          encoding: 'utf8',
          mode: 0o600
        })
      } catch {
        // Keep in-memory token if disk write fails.
      }
    }
    return next
  }
}
