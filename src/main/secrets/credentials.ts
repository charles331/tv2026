/**
 * Encrypted Xtream credential storage via Electron safeStorage.
 *
 * Security rules:
 *  - The password is encrypted with the OS keychain (safeStorage) and written
 *    as an opaque blob to a file in userData. It NEVER touches SQLite or logs.
 *  - getCredentials() returns the decrypted creds for main-process use only;
 *    it must never be sent over IPC. The renderer only ever sees CredentialsStatus.
 *  - baseUrl + username are non-secret and stored alongside in plaintext JSON
 *    (only the password blob is encrypted).
 */

import { safeStorage } from 'electron'
import type { CredentialsStatus, XtreamCredentials } from '@shared/index'
import {
  getMasterConnectionId,
  getXtreamCredentialsFor,
  listConnectionProfiles,
  syncMasterXtreamFromLegacy
} from './connectionsStore'

/** True if OS-level encryption is available (always check before setting). */
export function isEncryptionAvailable(): boolean {
  return safeStorage.isEncryptionAvailable()
}

/**
 * Persist Xtream credentials on the current Master connection (legacy IPC bridge).
 * The password is encrypted with safeStorage.
 */
export function setCredentials(creds: XtreamCredentials): void {
  syncMasterXtreamFromLegacy(creds)
}

/**
 * Decrypt and return full Xtream credentials for MAIN-PROCESS use only.
 * Pass `sourceId` to target a specific connection; defaults to Master.
 * NEVER send over IPC.
 */
export function getCredentials(sourceId?: string): XtreamCredentials | null {
  return getXtreamCredentialsFor(sourceId)
}

/** Remove stored Xtream credentials on the current Master connection. */
export function clearCredentials(): void {
  syncMasterXtreamFromLegacy(null)
}

/** Non-secret status safe to expose to the renderer (includes all profiles). */
export function getCredentialsStatus(): CredentialsStatus {
  const connections = listConnectionProfiles()
  const masterId = getMasterConnectionId()
  const master = connections.find((c) => c.id === masterId) ?? connections[0]!
  const hasXtreamCredentials = master.baseUrl !== null && master.username !== null
  return {
    hasCredentials: connections.some((c) => c.configured),
    sourceType: master.sourceType,
    hasXtreamCredentials,
    baseUrl: master.baseUrl,
    username: master.username,
    m3u: master.m3u,
    encryptionAvailable: isEncryptionAvailable(),
    connections,
    masterConnectionId: masterId
  }
}
