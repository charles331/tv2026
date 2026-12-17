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

import type { M3uConfigInput, M3uInputKind, M3uStatus } from '@shared/index'
import {
  getM3uConfigFor,
  getMasterConnectionId,
  listConnectionProfiles,
  syncMasterM3uFromLegacy
} from './connectionsStore'

export interface M3uConfig {
  inputKind: M3uInputKind
  /** Decrypted HTTP(S) URL (when inputKind === 'url') or local file path (when 'file'). */
  location: string
  /** Decrypted optional XMLTV EPG URL, or null. */
  epgUrl: string | null
}

/** Persist M3U configuration on the current Master connection (legacy bridge). */
export function setM3uConfig(input: M3uConfigInput): void {
  syncMasterM3uFromLegacy(input)
}

/**
 * Decrypt and return full M3U config for MAIN-PROCESS use only.
 * Pass `sourceId` to target a specific connection; defaults to Master.
 */
export function getM3uConfig(sourceId?: string): M3uConfig | null {
  return getM3uConfigFor(sourceId)
}

/** Remove stored M3U configuration on the current Master connection. */
export function clearM3uConfig(): void {
  syncMasterM3uFromLegacy(null)
}

/** Non-secret M3U status for the Master connection (or specified `sourceId`). */
export function getM3uStatus(sourceId?: string): M3uStatus {
  const list = listConnectionProfiles()
  const targetId = sourceId ?? getMasterConnectionId()
  const hit = list.find((c) => c.id === targetId) ?? list[0]
  if (!hit) {
    return {
      hasConfig: false,
      inputKind: null,
      displayLocation: null,
      displayEpgUrl: null
    }
  }
  return hit.m3u
}
