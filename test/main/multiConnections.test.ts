import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const tmpDir = mkdtempSync(join(tmpdir(), 'tv2026-multiconn-'))

vi.mock('electron', () => ({
  app: { getPath: () => tmpDir, getAppPath: () => tmpDir, isPackaged: true },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`ENC:${s}`, 'utf-8'),
    decryptString: (b: Buffer) => {
      const s = b.toString('utf-8')
      return s.startsWith('ENC:') ? s.slice(4) : s
    }
  }
}))

const { ConnectionLock, ConnectionLockPool, connectionLockPool } = await import(
  '../../src/main/lock/ConnectionLock'
)
const store = await import('../../src/main/secrets/connectionsStore')
const { signMediaToken, verifyMediaToken } = await import('../../src/main/remoteServer/auth')

afterAll(() => {
  connectionLockPool.resetAll()
  rmSync(tmpDir, { recursive: true, force: true })
})

describe('Multi-slot ConnectionLock & ConnectionLockPool', () => {
  it('allows N concurrent holders up to capacity without preempting, then preempts lowest-priority holder on N+1', async () => {
    const lock = new ConnectionLock(2)
    const preempted: string[] = []
    lock.onPreemptRequested((holder) => preempted.push(holder))

    expect(lock.getCapacity()).toBe(2)
    expect(lock.isBusy()).toBe(false)

    // Slot 1: playback, Slot 2: download — both run concurrently without preempt!
    const tPlay = await lock.acquire('playback')
    expect(lock.activeCount).toBe(1)
    expect(lock.isBusy()).toBe(false)

    const tDl = await lock.acquire('download')
    expect(lock.activeCount).toBe(2)
    expect(lock.isBusy()).toBe(true)
    expect(preempted).toEqual([])

    // 3rd request (high-priority playback) arrives -> must preempt 'download', not 'playback'
    const pPlay2 = lock.acquire('playback')
    expect(preempted).toEqual(['download'])

    // Release download -> 2nd playback acquires immediately
    lock.release(tDl)
    const tPlay2 = await pPlay2
    expect(tPlay2.holder).toBe('playback')
    expect(lock.activeCount).toBe(2)

    lock.release(tPlay)
    lock.release(tPlay2)
    expect(lock.isBusy()).toBe(false)
  })

  it('dynamically resizes capacity via setCapacity and wakes queued waiters', async () => {
    const lock = new ConnectionLock(1)
    const t1 = await lock.acquire('playback')
    let secondAcquired = false
    const p2 = lock.acquire('download').then((t) => {
      secondAcquired = true
      return t
    })
    await Promise.resolve()
    expect(secondAcquired).toBe(false)
    expect(lock.waiting).toBe(1)

    // Provider reports max_connections = 2 -> waiter wakes immediately
    lock.setCapacity(2)
    const t2 = await p2
    expect(secondAcquired).toBe(true)
    expect(lock.activeCount).toBe(2)

    lock.release(t1)
    lock.release(t2)
    expect(lock.activeCount).toBe(0)
  })

  it('isolates locks per sourceId inside ConnectionLockPool', async () => {
    const pool = new ConnectionLockPool()
    const events: Array<{ sourceId: string; busy: boolean }> = []
    pool.onBusyChange((ev) => events.push({ sourceId: ev.sourceId, busy: ev.busy }))

    const masterLock = pool.forSource('master')
    const childLock = pool.forSource('child-1')
    pool.setCapacity('child-1', 2)

    const tMaster = await masterLock.acquire('playback')
    // Master is busy (capacity=1), but child-1 has 2 completely free slots!
    expect(masterLock.isBusy()).toBe(true)
    expect(childLock.isBusy()).toBe(false)

    const tChild1 = await childLock.acquire('download')
    const tChild2 = await childLock.acquire('playback')
    expect(childLock.activeCount).toBe(2)
    expect(childLock.isBusy()).toBe(true)
    expect(pool.aggregateState().busy).toBe(true)

    expect(events.some((e) => e.sourceId === 'master' && e.busy)).toBe(true)
    expect(events.some((e) => e.sourceId === 'child-1' && e.busy)).toBe(true)

    masterLock.release(tMaster)
    childLock.release(tChild1)
    childLock.release(tChild2)
    expect(pool.aggregateState().busy).toBe(false)
  })
})

describe('connectionsStore (1 Master + 0..N Children, encrypted storage)', () => {
  beforeEach(() => {
    rmSync(join(tmpDir, 'connections.json'), { force: true })
    connectionLockPool.resetAll()
  })

  it('manages Master + multiple Children, encrypts secrets on disk, and resolves scopes without pollution', () => {
    // 1. Configure default Master
    const master = store.saveConnectionProfile({
      id: 'default',
      name: 'Fournisseur Principal',
      sourceType: 'xtream',
      xtream: {
        baseUrl: 'https://master.example.com/',
        username: 'masterUser',
        password: 'superSecretMasterPassword'
      }
    })
    expect(master.isMaster).toBe(true)
    expect(master.configured).toBe(true)
    expect(master.maxConnections).toBe(1)

    // Auto-detected max_connections = 2 updates profile & lock pool capacity
    store.recordDetectedMaxConnections(master.id, 2)
    expect(store.getEffectiveMaxConnections(master.id)).toBe(2)
    expect(connectionLockPool.forSource(master.id).getCapacity()).toBe(2)

    // 2. Add 2 Children (one included in Mix, one excluded from Mix)
    const childA = store.saveConnectionProfile({
      name: 'Backup Sport',
      sourceType: 'xtream',
      includeInMix: true,
      maxConnectionsOverride: 3,
      xtream: {
        baseUrl: 'https://child-a.example.com',
        username: 'childAUser',
        password: 'childASecretPassword'
      }
    })
    const childB = store.saveConnectionProfile({
      name: 'M3U Enfant',
      sourceType: 'm3u',
      includeInMix: false,
      m3u: {
        inputKind: 'url',
        location: 'https://m3u.example.com/list.m3u?token=SECRET_M3U_TOKEN',
        epgUrl: null
      }
    })

    const profiles = store.listConnectionProfiles()
    expect(profiles).toHaveLength(3)
    expect(profiles[0]?.isMaster).toBe(true)
    expect(store.getEffectiveMaxConnections(childA.id)).toBe(3)

    // Secrets MUST never appear in plaintext on disk or in public profiles
    const rawDisk = readFileSync(join(tmpDir, 'connections.json'), 'utf-8')
    expect(rawDisk).not.toContain('superSecretMasterPassword')
    expect(rawDisk).not.toContain('childASecretPassword')
    expect(rawDisk).not.toContain('SECRET_M3U_TOKEN')
    const publicJson = JSON.stringify(profiles)
    expect(publicJson).not.toContain('superSecretMasterPassword')
    expect(publicJson).not.toContain('childASecretPassword')
    expect(publicJson).not.toContain('SECRET_M3U_TOKEN')

    // Forbidden tokens cover ALL connections for log/URL scrubbing
    const forbidden = store.getAllForbiddenTokens()
    expect(forbidden).toContain('superSecretMasterPassword')
    expect(forbidden).toContain('childASecretPassword')
    expect(forbidden).toContain('SECRET_M3U_TOKEN')

    // Scope resolution: Master-only by default (zero pollution!), Mix respects includeInMix, Child exact match
    expect(store.resolveSourceIds('master')).toEqual(['default'])
    expect(store.resolveSourceIds('mix')).toEqual(['default', childA.id])
    expect(store.resolveSourceIds(childB.id)).toEqual([childB.id])

    // Promote Child A to Master
    const afterPromote = store.setMasterConnection(childA.id)
    expect(afterPromote[0]?.id).toBe(childA.id)
    expect(afterPromote[0]?.isMaster).toBe(true)
    expect(store.getMasterConnectionId()).toBe(childA.id)
    expect(store.resolveSourceIds('master')).toEqual([childA.id])

    // Delete Child B & Master-promotion safety
    const del = store.deleteConnectionProfile(childB.id)
    expect(del.deletedId).toBe(childB.id)
    expect(del.profiles).toHaveLength(2)
  })

  it('refuses deleting the last remaining connection', () => {
    const profiles = store.listConnectionProfiles()
    expect(profiles).toHaveLength(1)
    expect(() => store.deleteConnectionProfile(profiles[0]!.id)).toThrow()
  })
})

describe('Remote media token sourceId round-trip', () => {
  it('encodes and verifies optional sourceId claim cleanly', () => {
    const tokenWithSrc = signMediaToken(
      'secret-key',
      { type: 'movie', id: 42, client: 'tizen', sourceId: 'child-1' },
      60
    )
    const parsed = verifyMediaToken('secret-key', tokenWithSrc)
    expect(parsed).toMatchObject({
      type: 'movie',
      id: 42,
      client: 'tizen',
      sourceId: 'child-1'
    })

    const tokenNoSrc = signMediaToken('secret-key', { type: 'live', id: 7 }, 60)
    const parsedNoSrc = verifyMediaToken('secret-key', tokenNoSrc)
    expect(parsedNoSrc?.sourceId).toBeUndefined()
    expect(parsedNoSrc?.id).toBe(7)
  })
})
