/**
 * Encrypted multi-connection IPTV profile storage (`1 Master + 0..N Children`).
 *
 * Security rules (identical to credentials.ts & m3uConfig.ts):
 *  - Xtream passwords, remote M3U URLs, and XMLTV EPG URLs are encrypted via
 *    Electron `safeStorage` and stored as opaque base64 blobs in
 *    `userData/connections.json` (mode 0o600). They NEVER touch SQLite or logs.
 *  - Only non-secret `IptvConnectionProfile` views ever cross IPC or HTTP.
 *  - Transparent migration: if `connections.json` does not yet exist, existing
 *    `credentials.json` + `m3u.json` + `settings.sourceType` are imported once
 *    as the Master connection (`id: 'default'`).
 */

import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import type {
  IptvConnectionProfile,
  M3uConfigInput,
  M3uInputKind,
  M3uStatus,
  SaveConnectionInput,
  SourceScope,
  SourceType,
  XtreamCredentials
} from '@shared/index'
import { DEFAULT_SOURCE_ID } from '@shared/index'
import { connectionLockPool } from '../lock/ConnectionLock'
import { maskUrlForDisplay } from '../m3u/maskUrl'
import { settingsRepo } from '../store'
import type { M3uConfig } from './m3uConfig'

interface StoredXtream {
  baseUrl: string
  username: string
  /** base64 safeStorage-encrypted password buffer. */
  passwordEnc: string
}

interface StoredM3u {
  inputKind: M3uInputKind
  locationEnc?: string
  locationPlain?: string
  displayLocation: string
  epgUrlEnc?: string | null
  displayEpgUrl?: string | null
}

interface StoredConnection {
  id: string
  name: string
  isMaster: boolean
  sourceType: SourceType
  xtream: StoredXtream | null
  m3u: StoredM3u | null
  /** Auto-detected from Xtream `user_info.max_connections` (clamped >= 1). */
  maxConnections: number
  /** Optional manual override (null = follow auto-detected). */
  maxConnectionsOverride: number | null
  /** Whether this Child participates in Mix mode (Master is always included). */
  includeInMix: boolean
}

interface StoredConnectionsFile {
  version: 1
  connections: StoredConnection[]
}

const EMPTY_M3U_STATUS: M3uStatus = {
  hasConfig: false,
  inputKind: null,
  displayLocation: null,
  displayEpgUrl: null
}

function userDataDirOrNull(): string | null {
  try {
    if (typeof app?.getPath !== 'function') return null
    return app.getPath('userData')
  } catch {
    return null
  }
}

function connectionsPath(): string {
  return join(app.getPath('userData'), 'connections.json')
}

function legacyCredsPath(): string {
  return join(app.getPath('userData'), 'credentials.json')
}

function legacyM3uPath(): string {
  return join(app.getPath('userData'), 'm3u.json')
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

function clampConnections(n: number | null | undefined): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 1) return 1
  return Math.min(16, Math.floor(n))
}

function safeReadJson<T>(filePath: string): T | null {
  if (!existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf-8')) as T
  } catch {
    return null
  }
}

function writeConnectionsFile(connections: StoredConnection[]): void {
  const payload: StoredConnectionsFile = { version: 1, connections }
  writeFileSync(connectionsPath(), JSON.stringify(payload), { encoding: 'utf-8', mode: 0o600 })
  syncAllLockCapacities(connections)
}

function effectiveMax(c: StoredConnection): number {
  return clampConnections(c.maxConnectionsOverride ?? c.maxConnections)
}

function syncAllLockCapacities(connections: readonly StoredConnection[]): void {
  for (const c of connections) {
    connectionLockPool.setCapacity(c.id, effectiveMax(c))
  }
}

/**
 * DEV ONLY fallback: `.env` XTREAM_URL/USER/PASS when no stored connection is configured.
 * Mirrors `credentials.ts` so Playwright / local dev flows continue working unchanged.
 */
let devEnvCache: XtreamCredentials | null | undefined
function devEnvCredentials(): XtreamCredentials | null {
  if (devEnvCache !== undefined) return devEnvCache
  devEnvCache = null
  if (app.isPackaged || typeof app?.getAppPath !== 'function') return null
  const env: Record<string, string | undefined> = { ...process.env }
  const appPath = app.getAppPath()
  const file = [appPath, join(appPath, '..'), join(appPath, '..', '..')]
    .map((d) => join(d, '.env'))
    .find((f) => existsSync(f))
  if (file) {
    for (const line of readFileSync(file, 'utf-8').split(/\r?\n/)) {
      const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
      if (m && env[m[1]!] === undefined) env[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  const baseUrl = env['XTREAM_URL'],
    username = env['XTREAM_USER'],
    password = env['XTREAM_PASS']
  if (baseUrl && username && password) {
    devEnvCache = { baseUrl: normalizeBaseUrl(baseUrl), username: username.trim(), password }
  }
  return devEnvCache
}

/**
 * Load all stored connections, transparently migrating legacy `credentials.json`
 * and `m3u.json` into the initial `'default'` Master connection if needed.
 */
function loadConnections(): StoredConnection[] {
  const dir = userDataDirOrNull()
  if (!dir) {
    return [
      {
        id: DEFAULT_SOURCE_ID,
        name: 'Principal',
        isMaster: true,
        sourceType: 'xtream',
        xtream: null,
        m3u: null,
        maxConnections: 1,
        maxConnectionsOverride: null,
        includeInMix: true
      }
    ]
  }
  const file = safeReadJson<StoredConnectionsFile>(connectionsPath())
  if (file && Array.isArray(file.connections) && file.connections.length > 0) {
    // Ensure exactly one Master exists.
    if (!file.connections.some((c) => c.isMaster)) {
      file.connections[0]!.isMaster = true
    }
    return file.connections
  }

  // First boot after upgrade: synthesize the default Master profile from legacy files.
  const legacyXtream = safeReadJson<StoredXtream>(legacyCredsPath())
  const legacyM3u = safeReadJson<StoredM3u>(legacyM3uPath())
  let sourceType: SourceType = 'xtream'
  try {
    sourceType = settingsRepo.getSettings().sourceType
  } catch {
    // DB may not be initialized yet in early bootstrap / unit tests.
    sourceType = legacyM3u && !legacyXtream ? 'm3u' : 'xtream'
  }

  const initial: StoredConnection = {
    id: DEFAULT_SOURCE_ID,
    name: 'Principal',
    isMaster: true,
    sourceType,
    xtream: legacyXtream,
    m3u: legacyM3u,
    maxConnections: 1,
    maxConnectionsOverride: null,
    includeInMix: true
  }
  if (legacyXtream || legacyM3u) {
    try {
      writeConnectionsFile([initial])
    } catch {
      // Ignore write failure in read-only test dirs.
    }
  }
  return [initial]
}

function toM3uStatus(m: StoredM3u | null): M3uStatus {
  if (!m) return { ...EMPTY_M3U_STATUS }
  return {
    hasConfig: true,
    inputKind: m.inputKind,
    displayLocation: m.displayLocation,
    displayEpgUrl: m.displayEpgUrl ?? null
  }
}

function toPublicProfile(c: StoredConnection): IptvConnectionProfile {
  const dev = c.id === DEFAULT_SOURCE_ID && !c.xtream ? devEnvCredentials() : null
  const hasXtream = c.xtream !== null || dev !== null
  const hasM3u = c.m3u !== null
  return {
    id: c.id,
    name: c.name,
    isMaster: c.isMaster,
    sourceType: c.sourceType,
    configured: c.sourceType === 'm3u' ? hasM3u : hasXtream,
    baseUrl: c.xtream?.baseUrl ?? dev?.baseUrl ?? null,
    username: c.xtream?.username ?? dev?.username ?? null,
    m3u: toM3uStatus(c.m3u),
    maxConnections: clampConnections(c.maxConnections),
    maxConnectionsOverride: c.maxConnectionsOverride,
    includeInMix: c.isMaster ? true : c.includeInMix
  }
}

function encryptM3u(input: M3uConfigInput): StoredM3u {
  const loc = input.location.trim()
  const epg = input.epgUrl?.trim() ? input.epgUrl.trim() : null
  const needsEncryption = input.inputKind === 'url' || epg !== null
  if (needsEncryption && !safeStorage.isEncryptionAvailable()) {
    throw new Error('OS encryption (safeStorage) is not available on this system.')
  }
  const out: StoredM3u = {
    inputKind: input.inputKind,
    displayLocation: input.inputKind === 'url' ? maskUrlForDisplay(loc) : loc,
    displayEpgUrl: epg ? maskUrlForDisplay(epg) : null
  }
  if (input.inputKind === 'url') {
    out.locationEnc = safeStorage.encryptString(loc).toString('base64')
  } else {
    out.locationPlain = loc
  }
  if (epg) {
    out.epgUrlEnc = safeStorage.encryptString(epg).toString('base64')
  }
  return out
}

function decryptXtream(x: StoredXtream | null, fallbackDev: boolean): XtreamCredentials | null {
  if (!x) return fallbackDev ? devEnvCredentials() : null
  try {
    const password = safeStorage.decryptString(Buffer.from(x.passwordEnc, 'base64'))
    return { baseUrl: x.baseUrl, username: x.username, password }
  } catch {
    return null
  }
}

function decryptM3u(m: StoredM3u | null): M3uConfig | null {
  if (!m) return null
  try {
    let location: string
    if (m.inputKind === 'url') {
      if (!m.locationEnc) return null
      location = safeStorage.decryptString(Buffer.from(m.locationEnc, 'base64'))
    } else {
      if (!m.locationPlain) return null
      location = m.locationPlain
    }
    const epgUrl = m.epgUrlEnc
      ? safeStorage.decryptString(Buffer.from(m.epgUrlEnc, 'base64'))
      : null
    return { inputKind: m.inputKind, location, epgUrl }
  } catch {
    return null
  }
}

function findConnection(connections: StoredConnection[], sourceId?: string | null): StoredConnection {
  if (sourceId && sourceId.trim()) {
    const hit = connections.find((c) => c.id === sourceId.trim())
    if (hit) return hit
  }
  return connections.find((c) => c.isMaster) ?? connections[0]!
}

/** Sync all lock pool capacities from stored profiles (called once on app startup). */
export function initConnectionLocks(): void {
  syncAllLockCapacities(loadConnections())
}

/** List all non-secret connection profiles (Master first, then Children). */
export function listConnectionProfiles(): IptvConnectionProfile[] {
  const list = loadConnections()
  const sorted = [...list].sort((a, b) => (a.isMaster === b.isMaster ? 0 : a.isMaster ? -1 : 1))
  return sorted.map(toPublicProfile)
}

/** ID of the current Master connection (always defined; defaults to `'default'`). */
export function getMasterConnectionId(): string {
  const list = loadConnections()
  return (list.find((c) => c.isMaster) ?? list[0])?.id ?? DEFAULT_SOURCE_ID
}

/** Human-readable log suffix (` [Name]`) when multiple connections exist, else empty string. */
export function getConnectionLogTag(sourceId?: string | null): string {
  const list = loadConnections()
  if (list.length <= 1) return ''
  const hit = findConnection(list, sourceId)
  return ` [${hit.name}]`
}

/**
 * Resolve a `SourceScope` (`'master' | 'mix' | specific id`) into concrete SQL `source_id`s.
 * Always returns at least 1 id (falls back to Master).
 */
export function resolveSourceIds(scope?: SourceScope | null): string[] {
  const list = loadConnections()
  const master = list.find((c) => c.isMaster) ?? list[0]
  const masterId = master?.id ?? DEFAULT_SOURCE_ID
  if (!scope || scope === 'master') return [masterId]
  if (scope === 'mix') {
    const ids = list
      .filter((c) => c.isMaster || (c.includeInMix && toPublicProfile(c).configured))
      .map((c) => c.id)
    return ids.length > 0 ? ids : [masterId]
  }
  const exact = list.find((c) => c.id === scope)
  return exact ? [exact.id] : [masterId]
}

/** Effective max simultaneous connections for `sourceId` (override ?? auto-detected, >= 1). */
export function getEffectiveMaxConnections(sourceId?: string | null): number {
  const list = loadConnections()
  const conn = findConnection(list, sourceId)
  return effectiveMax(conn)
}

/** Source protocol ('xtream' | 'm3u') for `sourceId` (defaults to Master). */
export function getSourceTypeFor(sourceId?: string | null): SourceType {
  const list = loadConnections()
  return findConnection(list, sourceId).sourceType
}

/** Decrypted Xtream credentials for `sourceId` (main-process only; NEVER send over IPC). */
export function getXtreamCredentialsFor(sourceId?: string | null): XtreamCredentials | null {
  const list = loadConnections()
  const conn = findConnection(list, sourceId)
  return decryptXtream(conn.xtream, conn.id === DEFAULT_SOURCE_ID)
}

/** Decrypted M3U config for `sourceId` (main-process only; NEVER send over IPC). */
export function getM3uConfigFor(sourceId?: string | null): M3uConfig | null {
  const list = loadConnections()
  const conn = findConnection(list, sourceId)
  return decryptM3u(conn.m3u)
}

/**
 * Create a new Child connection or update an existing Master/Child connection.
 * Returns the updated non-secret profile.
 */
export function saveConnectionProfile(input: SaveConnectionInput): IptvConnectionProfile {
  const list = loadConnections()
  const cleanName = input.name.trim().slice(0, 48) || 'Connexion'
  const existingIdx = input.id ? list.findIndex((c) => c.id === input.id) : -1

  let target: StoredConnection
  if (existingIdx >= 0) {
    target = { ...list[existingIdx]! }
    target.name = cleanName
    target.sourceType = input.sourceType
    if (typeof input.includeInMix === 'boolean' && !target.isMaster) {
      target.includeInMix = input.includeInMix
    }
    if (input.maxConnectionsOverride !== undefined) {
      target.maxConnectionsOverride =
        input.maxConnectionsOverride === null ? null : clampConnections(input.maxConnectionsOverride)
    }
  } else {
    const id = `conn-${randomBytes(4).toString('hex')}`
    target = {
      id,
      name: cleanName,
      isMaster: false,
      sourceType: input.sourceType,
      xtream: null,
      m3u: null,
      maxConnections: 1,
      maxConnectionsOverride:
        input.maxConnectionsOverride != null ? clampConnections(input.maxConnectionsOverride) : null,
      includeInMix: input.includeInMix ?? true
    }
  }

  if (input.xtream) {
    const baseUrl = normalizeBaseUrl(input.xtream.baseUrl)
    const username = input.xtream.username.trim()
    const rawPassword = input.xtream.password
    if (rawPassword && rawPassword.length > 0) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('OS encryption (safeStorage) is not available on this system.')
      }
      target.xtream = {
        baseUrl,
        username,
        passwordEnc: safeStorage.encryptString(rawPassword).toString('base64')
      }
    } else if (target.xtream) {
      target.xtream = { ...target.xtream, baseUrl, username }
    } else {
      throw new Error('Mot de passe requis pour enregistrer une connexion Xtream.')
    }
  }

  if (input.m3u) {
    target.m3u = encryptM3u(input.m3u)
  }

  if (existingIdx >= 0) {
    list[existingIdx] = target
  } else {
    list.push(target)
  }
  writeConnectionsFile(list)
  return toPublicProfile(target)
}

/** Promote `id` to be the single Master connection. */
export function setMasterConnection(id: string): IptvConnectionProfile[] {
  const list = loadConnections()
  const hit = list.find((c) => c.id === id)
  if (!hit) throw new Error('Connexion introuvable.')
  for (const c of list) {
    c.isMaster = c.id === id
    if (c.isMaster) c.includeInMix = true
  }
  writeConnectionsFile(list)
  try {
    settingsRepo.setSettings({ sourceType: hit.sourceType })
  } catch {
    // ignore if settings DB not initialized
  }
  return listConnectionProfiles()
}

/** Delete a connection profile (refuses deleting the last remaining connection). */
export function deleteConnectionProfile(id: string): {
  deletedId: string
  profiles: IptvConnectionProfile[]
} {
  const list = loadConnections()
  if (list.length <= 1) {
    throw new Error('Impossible de supprimer la dernière connexion configurée.')
  }
  const idx = list.findIndex((c) => c.id === id)
  if (idx < 0) throw new Error('Connexion introuvable.')
  const wasMaster = list[idx]!.isMaster
  list.splice(idx, 1)
  if (wasMaster && list.length > 0) {
    list[0]!.isMaster = true
    list[0]!.includeInMix = true
  }
  writeConnectionsFile(list)
  return { deletedId: id, profiles: listConnectionProfiles() }
}

/**
 * Record the provider-reported `max_connections` (e.g. from Xtream auth/test)
 * and immediately resize that connection's lock in `connectionLockPool`.
 */
export function recordDetectedMaxConnections(sourceId: string, maxConns: number | null): void {
  if (typeof maxConns !== 'number' || !Number.isFinite(maxConns) || maxConns < 1) return
  const list = loadConnections()
  const hit = findConnection(list, sourceId)
  const clamped = clampConnections(maxConns)
  if (hit.maxConnections !== clamped) {
    hit.maxConnections = clamped
    writeConnectionsFile(list)
  } else {
    connectionLockPool.setCapacity(hit.id, effectiveMax(hit))
  }
}

/** Keep Master profile synchronized when legacy `credentials.setCredentials()` is called. */
export function syncMasterXtreamFromLegacy(creds: XtreamCredentials | null): void {
  const list = loadConnections()
  const master = findConnection(list, null)
  if (!creds) {
    master.xtream = null
  } else {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS encryption (safeStorage) is not available on this system.')
    }
    master.xtream = {
      baseUrl: normalizeBaseUrl(creds.baseUrl),
      username: creds.username.trim(),
      passwordEnc: safeStorage.encryptString(creds.password).toString('base64')
    }
  }
  writeConnectionsFile(list)
}

/** Keep Master profile synchronized when legacy `m3uConfig.setM3uConfig()` is called. */
export function syncMasterM3uFromLegacy(input: M3uConfigInput | null): void {
  const list = loadConnections()
  const master = findConnection(list, null)
  master.m3u = input ? encryptM3u(input) : null
  writeConnectionsFile(list)
}

/** Keep Master profile's sourceType in sync when legacy `settings.set({ sourceType })` is called. */
export function syncMasterSourceType(sourceType: SourceType): void {
  const list = loadConnections()
  const master = findConnection(list, null)
  if (master.sourceType !== sourceType) {
    master.sourceType = sourceType
    writeConnectionsFile(list)
  }
}

/** Secret tokens across ALL connections (for log scrubbing / forbidden URL token guard). */
export function getAllForbiddenTokens(): string[] {
  const tokens: string[] = []
  for (const c of loadConnections()) {
    const x = decryptXtream(c.xtream, c.id === DEFAULT_SOURCE_ID)
    if (x) {
      if (x.username) tokens.push(x.username)
      if (x.password) tokens.push(x.password)
    }
    const m = decryptM3u(c.m3u)
    if (m && m.inputKind === 'url' && m.location) {
      try {
        const u = new URL(m.location)
        for (const v of u.searchParams.values()) {
          if (v.length >= 4) tokens.push(v)
        }
      } catch {
        // ignore invalid URL
      }
    }
  }
  return tokens
}
