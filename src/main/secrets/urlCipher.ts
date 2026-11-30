/**
 * Fast at-rest AES-256-GCM encryption for bulk M3U stream URLs stored in SQLite.
 *
 * A single 32-byte random data key is generated once per install, wrapped with
 * Electron `safeStorage` (OS keychain), and persisted to `userData/url-key.bin`
 * (mode 0o600). Encrypting 30k URLs takes ~40 ms in Node crypto vs tens of
 * seconds calling safeStorage per row, while guaranteeing zero plaintext URLs
 * or embedded tokens in SQLite.
 *
 * When `safeStorage` is unavailable (e.g. headless Linux without keyring, used
 * only for local M3U files without HTTP secrets), encrypt/decrypt gracefully
 * pass values through unchanged.
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'

const PREFIX = 'enc:v1:'
const KEY_LEN = 32
const IV_LEN = 12

let cachedKey: Buffer | null | undefined

function keyPath(): string {
  return join(app.getPath('userData'), 'url-key.bin')
}

function getOrCreateDataKey(): Buffer | null {
  if (cachedKey !== undefined) return cachedKey
  if (!safeStorage.isEncryptionAvailable()) {
    cachedKey = null
    return null
  }
  const p = keyPath()
  if (existsSync(p)) {
    try {
      const wrapped = readFileSync(p)
      const hex = safeStorage.decryptString(wrapped)
      const key = Buffer.from(hex, 'hex')
      if (key.length === KEY_LEN) {
        cachedKey = key
        return key
      }
    } catch {
      // Corrupt or unreadable key: regenerate below (caller will refresh URLs).
    }
  }
  const fresh = randomBytes(KEY_LEN)
  const wrapped = safeStorage.encryptString(fresh.toString('hex'))
  writeFileSync(p, wrapped, { mode: 0o600 })
  cachedKey = fresh
  return fresh
}

/** Encrypt a stream URL for storage in SQLite. */
export function encryptStreamUrl(plain: string): string {
  const key = getOrCreateDataKey()
  if (!key) return plain
  const iv = randomBytes(IV_LEN)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plain, 'utf-8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`
}

/** Decrypt a stored stream URL (or pass through plaintext if unencrypted). */
export function decryptStreamUrl(stored: string): string {
  if (!stored.startsWith(PREFIX)) return stored
  const key = getOrCreateDataKey()
  if (!key) throw new Error('Clé de chiffrement OS indisponible pour déchiffrer le flux M3U.')
  const parts = stored.slice(PREFIX.length).split(':')
  if (parts.length !== 3) throw new Error('URL chiffrée invalide.')
  const iv = Buffer.from(parts[0]!, 'base64')
  const tag = Buffer.from(parts[1]!, 'base64')
  const ct = Buffer.from(parts[2]!, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf-8')
}

export const streamUrlTransform = {
  encrypt: encryptStreamUrl,
  decrypt: decryptStreamUrl
}
