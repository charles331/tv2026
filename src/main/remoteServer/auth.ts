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
const COOKIE_MAX_AGE_SECS = 60 * 60 * 24 * 30 // 30 days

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
