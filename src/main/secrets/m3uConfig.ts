/**
 * Encrypted M3U source configuration storage via Electron `safeStorage`.
 *
 * Security rules (same bar as Xtream credentials):
 *  - Remote M3U URLs and XMLTV EPG URLs often embed usernames, passwords or
 *    private tokens. They are encrypted via `safeStorage` in `userData/m3u.json`
 *    (mode 0o600) and NEVER returned raw to the renderer.
 *  - Only a masked display string (`origin` + redacted query/path) or local file
 *    path is exposed via `M3uStatus`.
 */

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import type { M3uConfigInput, M3uInputKind, M3uStatus } from '@shared/index'
import { maskUrlForDisplay } from '../m3u/maskUrl'

export interface M3uConfig {
  inputKind: M3uInputKind
  /** Decrypted HTTP(S) URL (when inputKind === 'url') or local file path (when 'file'). */
  location: string
  /** Decrypted optional XMLTV EPG URL, or null. */
  epgUrl: string | null
}

interface StoredM3uFile {
  inputKind: M3uInputKind
  /** Encrypted URL (base64 safeStorage blob) when inputKind === 'url'. */
  locationEnc?: string
  /** Plain absolute path when inputKind === 'file'. */
  locationPlain?: string
  displayLocation: string
  /** Encrypted explicit EPG URL (base64 safeStorage blob), if configured. */
  epgUrlEnc?: string | null
  displayEpgUrl?: string | null
}

function m3uPath(): string {
  return join(app.getPath('userData'), 'm3u.json')
}

function readStored(): StoredM3uFile | null {
  const p = m3uPath()
  if (!existsSync(p)) return null
  try {
    return JSON.parse(readFileSync(p, 'utf-8')) as StoredM3uFile
  } catch {
    return null
  }
}

/**
 * Persist M3U configuration. Any HTTP(S) URL (playlist URL or EPG URL) is
 * encrypted with `safeStorage`; throws if encryption is unavailable for a URL.
 */
export function setM3uConfig(input: M3uConfigInput): void {
  const loc = input.location.trim()
  const epg = input.epgUrl?.trim() ? input.epgUrl.trim() : null
  const needsEncryption = input.inputKind === 'url' || epg !== null
  if (needsEncryption && !safeStorage.isEncryptionAvailable()) {
    throw new Error('OS encryption (safeStorage) is not available on this system.')
  }

  const file: StoredM3uFile = {
    inputKind: input.inputKind,
    displayLocation: input.inputKind === 'url' ? maskUrlForDisplay(loc) : loc,
    displayEpgUrl: epg ? maskUrlForDisplay(epg) : null
  }

  if (input.inputKind === 'url') {
    file.locationEnc = safeStorage.encryptString(loc).toString('base64')
  } else {
    file.locationPlain = loc
  }

  if (epg) {
    file.epgUrlEnc = safeStorage.encryptString(epg).toString('base64')
  }

  writeFileSync(m3uPath(), JSON.stringify(file), { encoding: 'utf-8', mode: 0o600 })
}

/**
 * Decrypt and return full M3U config for MAIN-PROCESS use only.
 * Returns null if none stored or decryption fails. NEVER send over IPC.
 */
export function getM3uConfig(): M3uConfig | null {
  const file = readStored()
  if (!file) return null
  try {
    let location: string
    if (file.inputKind === 'url') {
      if (!file.locationEnc) return null
      location = safeStorage.decryptString(Buffer.from(file.locationEnc, 'base64'))
    } else {
      if (!file.locationPlain) return null
      location = file.locationPlain
    }
    const epgUrl = file.epgUrlEnc
      ? safeStorage.decryptString(Buffer.from(file.epgUrlEnc, 'base64'))
      : null
    return { inputKind: file.inputKind, location, epgUrl }
  } catch {
    return null
  }
}

/** Remove stored M3U configuration. */
export function clearM3uConfig(): void {
  const p = m3uPath()
  if (existsSync(p)) rmSync(p)
}

/** Non-secret M3U status safe to expose to the renderer. */
export function getM3uStatus(): M3uStatus {
  const file = readStored()
  if (!file) {
    return {
      hasConfig: false,
      inputKind: null,
      displayLocation: null,
      displayEpgUrl: null
    }
  }
  return {
    hasConfig: true,
    inputKind: file.inputKind,
    displayLocation: file.displayLocation,
    displayEpgUrl: file.displayEpgUrl ?? null
  }
}
