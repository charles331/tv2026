import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'tv2026-m3urepo-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

const { initDatabase, closeDatabase } = await import('../../src/main/store/db')
const m3uRepo = await import('../../src/main/store/m3uRepo')
const epgRepo = await import('../../src/main/store/epgRepo')

describe('m3uRepo & epgRepo.listForChannel', () => {
  beforeAll(() => {
    initDatabase()
  })

  afterAll(() => {
    closeDatabase()
    rmSync(dir, { recursive: true, force: true })
  })

  it('stores and resolves stream URLs through encrypt/decrypt transforms', () => {
    const transform = {
      encrypt: (s: string) => `ENC(${s})`,
      decrypt: (s: string) => (s.startsWith('ENC(') && s.endsWith(')') ? s.slice(4, -1) : s)
    }

    const count = m3uRepo.replaceStreamUrls(
      [
        {
          kind: 'live',
          itemId: 101,
          url: 'https://a.example/live/1.m3u8',
          userAgent: 'CustomUA/1.0',
          referrer: 'https://a.example/watch'
        },
        { kind: 'movie', itemId: 202, url: 'https://a.example/vod/movie.mkv' },
        { kind: 'series', itemId: 303, url: 'https://a.example/series/ep1.mp4' }
      ],
      { playlistEpgUrl: 'https://a.example/epg.xml.gz', refreshedAt: 1_700_000_000_000 },
      transform
    )
    expect(count).toBe(3)

    // Raw DB value is encrypted
    expect(m3uRepo.getStreamUrl('live', 101)).toBe('ENC(https://a.example/live/1.m3u8)')
    // Decrypted target includes URL and optional M3U HTTP headers
    expect(m3uRepo.getStreamTarget('live', 101, transform)).toEqual({
      url: 'https://a.example/live/1.m3u8',
      userAgent: 'CustomUA/1.0',
      referrer: 'https://a.example/watch'
    })
    expect(m3uRepo.getStreamUrl('live', 101, transform)).toBe('https://a.example/live/1.m3u8')
    expect(m3uRepo.getStreamUrl('movie', 202, transform)).toBe('https://a.example/vod/movie.mkv')
    expect(m3uRepo.getStreamUrl('series', 303, transform)).toBe('https://a.example/series/ep1.mp4')
    expect(m3uRepo.getStreamUrl('live', 999, transform)).toBeNull()
    expect(m3uRepo.getPlaylistEpgUrl(transform)).toBe('https://a.example/epg.xml.gz')

    m3uRepo.clearAll()
    expect(m3uRepo.getStreamUrl('live', 101, transform)).toBeNull()
    expect(m3uRepo.getPlaylistEpgUrl(transform)).toBeNull()
  })

  it('serves short and full EPG from epg_programmes for M3U channels', () => {
    const now = 1_750_000_000
    epgRepo.replaceGuide(
      [
        { channel: 'tf1.fr', startSecs: now - 3600, endSecs: now - 10, title: 'Passé', description: null },
        { channel: 'tf1.fr', startSecs: now - 600, endSecs: now + 1200, title: 'En cours', description: 'Desc 1' },
        { channel: 'tf1.fr', startSecs: now + 1200, endSecs: now + 3600, title: 'Suivant', description: null },
        { channel: 'tf1.fr', startSecs: now + 3600, endSecs: now + 7200, title: 'Plus tard', description: null }
      ],
      Date.now()
    )

    const short = epgRepo.listForChannel('tf1.fr', now, 2)
    expect(short).toHaveLength(2)
    expect(short[0]?.title).toBe('En cours')
    expect(short[0]?.nowPlaying).toBe(true)
    expect(short[1]?.title).toBe('Suivant')
    expect(short[1]?.nowPlaying).toBe(false)

    const full = epgRepo.listForChannel('tf1.fr', now)
    expect(full.map((e) => e.title)).toEqual(['En cours', 'Suivant', 'Plus tard'])

    epgRepo.clearGuide()
    expect(epgRepo.listForChannel('tf1.fr', now)).toEqual([])
  })
})
