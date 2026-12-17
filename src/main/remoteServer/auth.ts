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
const PWA_LAUNCH_PURPOSE = 'tv2026-remote-pwa-v1'
const TIZEN_OTA_KEY_PURPOSE = 'tv2026-tizen-ota-v1'
const MEDIA_TOKEN_PURPOSE = 'tv2026-remote-media-v1:'
const PIN_PURPOSE = 'tv2026-remote-pin-v1'
/** 365-day sliding session cookie (refreshed on visits; instantly revoked on token rotation). */
export const COOKIE_MAX_AGE_SECS = 60 * 60 * 24 * 365
/** Default validity of a VLC media link (6 hours: covers long movies + pauses). */
export const MEDIA_TOKEN_TTL_SECS = 6 * 60 * 60

export type RemoteMediaType = 'library' | 'movie' | 'episode' | 'live'
export type RemoteMediaClient = 'phone' | 'tizen'

export interface MediaTokenPayload {
  type: RemoteMediaType
  id: number
  seriesId?: number
  sourceId?: string
  client?: RemoteMediaClient
  exp: number
}

/** Mint a short-lived HMAC-signed token scoped to ONE media item (for external players like VLC). */
export function signMediaToken(
  pairingToken: string,
  input: {
    type: RemoteMediaType
    id: number
    seriesId?: number
    sourceId?: string
    client?: RemoteMediaClient
  },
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
  if (typeof input.sourceId === 'string' && input.sourceId.length > 0 && input.sourceId.length <= 64) {
    payloadObj.src = input.sourceId
  }
  if (input.client === 'tizen' || input.client === 'phone') {
    payloadObj.c = input.client === 'tizen' ? 't' : 'p'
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
      src?: unknown
      c?: unknown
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
    if (parsed.src !== undefined) {
      if (typeof parsed.src !== 'string' || parsed.src.length === 0 || parsed.src.length > 64) {
        return null
      }
      out.sourceId = parsed.src
    }
    if (parsed.c !== undefined) {
      if (parsed.c === 't') out.client = 'tizen'
      else if (parsed.c === 'p') out.client = 'phone'
      else return null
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

/**
 * Derive a dedicated non-reversible launch token for iOS Home Screen PWA `start_url`.
 * Never exposes the master `pairingToken` (cannot derive PINs or sign media links).
 */
export function derivePwaLaunchToken(token: string): string {
  return createHmac('sha256', token).update(PWA_LAUNCH_PURPOSE).digest('base64url')
}

/**
 * Derive a dedicated 256-bit HMAC key for authenticating Samsung Tizen OTA bundles.
 * Returned only once during `POST /pair-pin` (`bearer: true`).
 */
export function deriveTizenOtaKey(token: string): string {
  return createHmac('sha256', token).update(TIZEN_OTA_KEY_PURPOSE).digest('hex')
}

/** True iff `provided` matches either the QR pairing token or the derived PWA launch token. */
export function isValidLaunchToken(provided: string, token: string): boolean {
  if (!token || !provided) return false
  return constantTimeEqual(provided, token) || constantTimeEqual(provided, derivePwaLaunchToken(token))
}

/**
 * Derive a 6-digit numeric pairing PIN from the active pairing token.
 * Rotates automatically whenever the QR code is regenerated.
 */
export function derivePairingPin(token: string): string {
  const num = createHmac('sha256', token).update(PIN_PURPOSE).digest().readUInt32BE(0) % 1_000_000
  return String(num).padStart(6, '0')
}

/** True iff `provided` matches the 6-digit pairing PIN (ignoring spaces/hyphens). */
export function isValidPairingPin(provided: string, token: string): boolean {
  if (!token || !provided) return false
  const clean = provided.replace(/[\s-]+/g, '')
  if (!/^\d{6}$/.test(clean)) return false
  return constantTimeEqual(clean, derivePairingPin(token))
}

/** True iff an `Authorization: Bearer <sessionValue>` header matches `token`. */
export function isAuthorizedBearer(authHeader: string | undefined, token: string): boolean {
  if (!token || !authHeader) return false
  const m = /^Bearer\s+(\S+)$/i.exec(authHeader.trim())
  if (!m?.[1]) return false
  return constantTimeEqual(m[1], deriveSessionValue(token))
}

/** Simple in-memory rate limiter for 6-digit PIN pairing attempts (per-IP + global brute-force guard). */
export class PinRateLimiter {
  private readonly failures = new Map<string, number[]>()
  private globalFailures: number[] = []
  private readonly maxAttempts: number
  private readonly maxGlobalAttempts: number
  private readonly windowMs: number

  constructor(maxAttempts = 5, windowMs = 5 * 60 * 1000, maxGlobalAttempts = 20) {
    this.maxAttempts = maxAttempts
    this.windowMs = windowMs
    this.maxGlobalAttempts = maxGlobalAttempts
  }

  check(key: string, now = Date.now()): { allowed: true } | { allowed: false; retryAfterSecs: number } {
    this.pruneGlobal(now)
    if (this.globalFailures.length >= this.maxGlobalAttempts) {
      const oldest = this.globalFailures[0]!
      const retryAfterSecs = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000))
      return { allowed: false, retryAfterSecs }
    }
    const recent = this.prune(key, now)
    if (recent.length >= this.maxAttempts) {
      const oldest = recent[0]!
      const retryAfterSecs = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000))
      return { allowed: false, retryAfterSecs }
    }
    return { allowed: true }
  }

  recordFailure(key: string, now = Date.now()): void {
    this.pruneGlobal(now)
    this.globalFailures.push(now)
    const recent = this.prune(key, now)
    recent.push(now)
    this.failures.set(key, recent)
    if (this.failures.size > 128) {
      const firstKey = this.failures.keys().next().value
      if (firstKey !== undefined) this.failures.delete(firstKey)
    }
  }

  reset(key?: string): void {
    if (key) {
      this.failures.delete(key)
    } else {
      this.failures.clear()
      this.globalFailures = []
    }
  }

  private pruneGlobal(now: number): void {
    const cutoff = now - this.windowMs
    if (this.globalFailures.length > 0 && this.globalFailures[0]! <= cutoff) {
      this.globalFailures = this.globalFailures.filter((ts) => ts > cutoff)
    }
  }

  private prune(key: string, now: number): number[] {
    const list = this.failures.get(key)
    if (!list) return []
    const cutoff = now - this.windowMs
    const recent = list.filter((ts) => ts > cutoff)
    if (recent.length === 0) this.failures.delete(key)
    else this.failures.set(key, recent)
    return recent
  }
}

/** Constant-time string comparison (UTF-8). */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length || bufA.length === 0) return false
  return timingSafeEqual(bufA, bufB)
}

/** Parse an HTTP Cookie header into key -> value pairs (prototype-pollution safe). */
export function parseCookies(header: string | undefined): Record<string, string> {
  const entries = new Map<string, string>()
  if (!header) return Object.create(null) as Record<string, string>
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (key && key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
      entries.set(key, val)
    }
  }
  return Object.assign(Object.create(null) as Record<string, string>, Object.fromEntries(entries))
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
