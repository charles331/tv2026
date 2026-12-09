import { describe, it, expect } from 'vitest'
import {
  isLibraryVideo,
  isPathInside,
  isReadOnlyLibraryPath,
  normalizeLanUncPath,
  parseEpisodeName,
  movieTitleKey,
  shouldPrune,
  pathKey,
  pickBackfillRows,
  pruneAnchor
} from '../../src/main/library/libraryLogic'
import { normalizeForSearch } from '../../src/main/store/searchText'

describe('isLibraryVideo', () => {
  it('keeps video files of a real size', () => {
    expect(isLibraryVideo('Dune (2021).mkv', 4e9)).toBe(true)
    expect(isLibraryVideo('Dune.MP4', 2e6)).toBe(true)
  })
  it('drops partial downloads, non-video files, tiny files and disguised executables', () => {
    expect(isLibraryVideo('Dune.mkv.part', 4e9)).toBe(false)
    expect(isLibraryVideo('affiche.jpg', 4e6)).toBe(false)
    expect(isLibraryVideo('sample.mkv', 999_999)).toBe(false)
    expect(isLibraryVideo('film.mkv.exe', 4e9)).toBe(false)
  })
})

describe('parseEpisodeName', () => {
  it('reads the series name, season and episode', () => {
    expect(parseEpisodeName('Breaking Bad S01E02.mkv')).toEqual({ series: 'Breaking Bad', season: 1, episode: 2 })
    expect(parseEpisodeName('the.office.s03e10.mp4')).toEqual({ series: 'the office', season: 3, episode: 10 })
  })
  it('returns null when there is no SxxEyy', () => {
    expect(parseEpisodeName('Dune (2021).mkv')).toBeNull()
  })
})

describe('movieTitleKey', () => {
  it('drops the extension, the FR prefix and the year', () => {
    expect(movieTitleKey('FR - L’Éléphant bleu (2024).mkv')).toEqual({ key: normalizeForSearch('L’Éléphant bleu'), year: 2024 })
    expect(movieTitleKey('Dune.Part.Two.mkv')).toEqual({ key: normalizeForSearch('Dune Part Two'), year: null })
  })
  it('gives a file and its catalogue name the same key, release tags included', () => {
    expect(movieTitleKey('FR - Autre Film (2025) CAM.mp4')).toEqual(movieTitleKey('FR - Autre Film (2025) CAM'))
    expect(movieTitleKey('Autre.Film.2025.1080p.WEB.x264.mkv')).toEqual({ key: normalizeForSearch('Autre Film'), year: 2025 })
  })
})

describe('shouldPrune', () => {
  it('removes a missing file only when its folder is there', () => {
    expect(shouldPrune(false, true)).toBe(true)
    expect(shouldPrune(false, false)).toBe(false)
    expect(shouldPrune(true, true)).toBe(false)
  })
})

describe('pathKey', () => {
  it('ignores case on Windows only', () => {
    expect(pathKey('C:\\DL\\Films\\A.mkv', 'win32')).toBe(pathKey('c:\\dl\\films\\a.mkv', 'win32'))
    expect(pathKey('/dl/A.mkv', 'linux')).not.toBe(pathKey('/dl/a.mkv', 'linux'))
  })
})

describe('pickBackfillRows', () => {
  it('keeps the most recent row per file', () => {
    expect(
      pickBackfillRows([
        { destPath: '/d/a.mkv', completedAt: 1 },
        { destPath: '/d/a.mkv', completedAt: 5 }
      ])
    ).toEqual([{ destPath: '/d/a.mkv', completedAt: 5 }])
  })
})

describe('pruneAnchor', () => {
  it('judges an entry of the download folder by that folder, not by its own subfolder', () => {
    // Films/Dune (2021)/Dune.mkv whose « Dune (2021) » folder was deleted: still prunable.
    expect(pruneAnchor('/dl/Films/Dune (2021)/Dune.mkv', '/dl', 'linux')).toBe('/dl')
  })
  it('judges an entry of an old folder by its drive root', () => {
    expect(pruneAnchor('/old/Films/a.mkv', '/dl', 'linux')).toBe('/')
    expect(pruneAnchor('E:\\old\\a.mkv', 'D:\\dl', 'win32')).toBe('E:\\')
    expect(pruneAnchor('/old/a.mkv', null, 'linux')).toBe('/')
  })
  it('anchors files inside extra UNC server folders to that share root', () => {
    expect(
      pruneAnchor(
        '\\\\192.168.1.6\\téléchargement\\Films\\Dune.mkv',
        'D:\\dl',
        'win32',
        ['\\\\192.168.1.6\\video', '\\\\192.168.1.6\\téléchargement']
      )
    ).toBe('\\\\192.168.1.6\\téléchargement\\')
  })
})

describe('extra library folders & LAN UNC validation', () => {
  it('accepts private LAN IPv4, single-label NetBIOS and .local UNC shares (with accents)', () => {
    expect(normalizeLanUncPath('\\\\192.168.1.6\\video')).toBe('\\\\192.168.1.6\\video')
    expect(normalizeLanUncPath('  \\\\192.168.1.6\\téléchargement\\  ')).toBe(
      '\\\\192.168.1.6\\téléchargement'
    )
    expect(normalizeLanUncPath('\\\\10.0.0.5\\media\\Films')).toBe('\\\\10.0.0.5\\media\\Films')
    expect(normalizeLanUncPath('\\\\172.16.4.2\\videos')).toBe('\\\\172.16.4.2\\videos')
    expect(normalizeLanUncPath('\\\\SYNOLOGY\\video')).toBe('\\\\SYNOLOGY\\video')
    expect(normalizeLanUncPath('\\\\nas.local\\films')).toBe('\\\\nas.local\\films')
  })

  it('rejects public hosts, admin shares, traversal and local drive paths', () => {
    expect(normalizeLanUncPath('\\\\evil.example.com\\share')).toBeNull()
    expect(normalizeLanUncPath('\\\\8.8.8.8\\share')).toBeNull()
    expect(normalizeLanUncPath('\\\\192.168.1.6\\C$')).toBeNull()
    expect(normalizeLanUncPath('\\\\192.168.1.6\\video\\..\\secret')).toBeNull()
    expect(normalizeLanUncPath('\\\\192.168.1.6')).toBeNull()
    expect(normalizeLanUncPath('C:\\Windows\\System32')).toBeNull()
    expect(normalizeLanUncPath('/etc/passwd')).toBeNull()
  })

  it('detects containment and read-only server files (case-insensitive on Windows)', () => {
    expect(
      isPathInside('\\\\192.168.1.6\\VIDEO\\Dune.mkv', '\\\\192.168.1.6\\video', 'win32')
    ).toBe(true)
    expect(
      isReadOnlyLibraryPath(
        '\\\\192.168.1.6\\video\\Dune.mkv',
        'D:\\TV2026',
        ['\\\\192.168.1.6\\video'],
        'win32'
      )
    ).toBe(true)
    expect(
      isReadOnlyLibraryPath(
        'D:\\TV2026\\Films\\Dune.mkv',
        'D:\\TV2026',
        ['\\\\192.168.1.6\\video'],
        'win32'
      )
    ).toBe(false)
  })
})
