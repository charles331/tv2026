/**
 * "Actualiser": walks the download folder for video files added by hand and
 * brings the Bibliothèque in line with the disk. Bounded: symbolic links are
 * never followed and every real path stays inside the folder. The database is
 * reached through an injected port, so this module loads without it (tests).
 */
import { existsSync } from 'fs'
import { access, lstat, readdir, realpath } from 'fs/promises'
import path from 'path'
import type { LibraryItem, LibraryRefreshResult } from '@shared/index'
import type { NewLibraryItem } from '../store/libraryRepo'
import {
  VIDEO_EXTENSIONS,
  isLibraryVideo,
  isPathInside,
  movieTitleKey,
  parseEpisodeName,
  pathKey,
  pruneAnchor,
  shouldPrune
} from './libraryLogic'

export type TopFolder = 'Films' | 'Séries' | 'Live' | 'root'

export interface ScannedFile {
  path: string
  sizeBytes: number
  top: TopFolder
}

export interface Candidate {
  streamId: number
  name: string
  year: number | null
  image: string | null
}

export interface LibraryRepoPort {
  list(): LibraryItem[]
  upsert(item: NewLibraryItem): unknown
  updateSize(id: number, sizeBytes: number): void
  remove(ids: number[]): void
  runInTransaction?<T>(fn: () => T): T
}

const TOPS: ReadonlySet<string> = new Set(['Films', 'Séries', 'Live'])
/** NAS / OS metadata and recycle-bin directories to skip during recursive scans. */
const IGNORED_DIRS: ReadonlySet<string> = new Set([
  '@eadir',
  '#recycle',
  '$recycle.bin',
  'system volume information',
  '.appledouble',
  '.trash',
  '.trashes',
  '.ds_store',
  'lost+found'
])

async function safeRealpath(target: string): Promise<string> {
  try {
    return await realpath(target)
  } catch {
    return path.resolve(target)
  }
}

/** Bounded parallel async mapper — keeps NAS SMB latency low without flooding the server. */
async function mapBounded<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return
  let nextIdx = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++
      await worker(items[idx]!)
    }
  })
  await Promise.all(runners)
}

async function pathAccessible(target: string): Promise<boolean> {
  try {
    await access(target)
    return true
  } catch {
    return false
  }
}

/**
 * Video files under `root`, recursively; symlinks and NAS system/trash folders skipped.
 * Filters by video extension BEFORE calling lstat() and uses bounded concurrency so
 * network shares (Synology SMB) scan 5-10x faster with minimal round-trips.
 */
export async function listVideoFiles(root: string): Promise<ScannedFile[]> {
  const realRoot = await safeRealpath(root)
  const out: ScannedFile[] = []
  const walk = async (dir: string, top: TopFolder | null): Promise<void> => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return // unreadable folder: skip it, keep the rest of the scan
    }
    const subdirs: Array<{ full: string; top: TopFolder }> = []
    const candidates: Array<{ full: string; name: string; top: TopFolder }> = []

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      const entryTop: TopFolder = top ?? (TOPS.has(entry.name) ? (entry.name as TopFolder) : 'root')
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name.toLowerCase())) continue
        subdirs.push({ full, top: entryTop })
        continue
      }
      if (!entry.isFile()) continue
      // Extension check BEFORE lstat(): skips .nfo, .jpg, .srt, .part with 0 disk/SMB calls.
      if (!VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue
      candidates.push({ full, name: entry.name, top: top ?? 'root' })
    }

    await mapBounded(candidates, 8, async (cand) => {
      try {
        const info = await lstat(cand.full)
        if (info.isSymbolicLink() || !info.isFile()) return
        if (!isLibraryVideo(cand.name, info.size)) return
        // Ensure relative path stayed inside realRoot (guards against any weird mount/path).
        if (!isPathInside(cand.full, root) && !isPathInside(cand.full, realRoot)) return
        out.push({
          path: cand.full,
          sizeBytes: info.size,
          top: cand.top
        })
      } catch {
        // vanished or unreadable meanwhile: skip
      }
    })

    await mapBounded(subdirs, 4, async (sub) => {
      await walk(sub.full, sub.top)
    })
  }
  await walk(root, null)
  return out
}

/**
 * The file to play or delete, checked on disk right now: it must exist, be a
 * regular file, not be a link, and not sit behind a linked folder. Else null.
 */
export async function resolveLibraryFile(filePath: string): Promise<string | null> {
  try {
    const file = path.resolve(filePath)
    const info = await lstat(file)
    if (info.isSymbolicLink() || !info.isFile()) return null
    // Each folder above it, up to the drive root: none may be a link (or a
    // Windows junction). Not realpath: it rewrites a mapped network drive
    // (Z:\ → \\server\share) and would reject every file there.
    let dir = path.dirname(file)
    while (dir !== path.dirname(dir)) {
      if ((await lstat(dir)).isSymbolicLink()) return null
      dir = path.dirname(dir)
    }
    return file
  } catch {
    return null
  }
}

/** Catalogue movies by title key (built once per refresh, over the whole catalogue). */
export function buildMovieIndex(rows: Candidate[]): Map<string, Candidate[]> {
  const index = new Map<string, Candidate[]>()
  for (const row of rows) {
    const { key } = movieTitleKey(row.name)
    if (!key) continue
    const list = index.get(key)
    if (list) list.push(row)
    else index.set(key, [row])
  }
  return index
}

/** The single catalogue movie a file points to, or null (none or ambiguous). */
export function matchMovie(
  key: { key: string; year: number | null },
  index: Map<string, Candidate[]>
): { streamId: number; image: string | null } | null {
  let found = index.get(key.key) ?? []
  if (key.year !== null) {
    found = found.filter((c) => {
      const year = c.year ?? movieTitleKey(c.name).year
      return year === null || year === key.year
    })
  }
  if (found.length !== 1) return null
  const only = found[0]!
  return { streamId: only.streamId, image: only.image }
}

function bareName(filePath: string): string {
  const base = path.basename(filePath)
  return base.slice(0, base.length - path.extname(base).length) || base
}

function classify(
  file: ScannedFile,
  movieIndex: Map<string, Candidate[]>,
  findSeries: (name: string) => { seriesId: number; image: string | null } | null
): NewLibraryItem {
  const ext = path.extname(file.path).replace(/^\./, '').toLowerCase() || null
  const base: NewLibraryItem = {
    kind: 'file',
    source: 'scan',
    streamId: null,
    seriesId: null,
    seriesName: null,
    season: null,
    episode: null,
    title: bareName(file.path),
    image: null,
    filePath: file.path,
    sizeBytes: file.sizeBytes,
    containerExtension: ext
  }
  if (file.top === 'Live') return { ...base, kind: 'recording' }
  const parsedEp = parseEpisodeName(path.basename(file.path))
  if (parsedEp) {
    const series = findSeries(parsedEp.series)
    return {
      ...base,
      kind: 'episode',
      seriesId: series?.seriesId ?? null,
      seriesName: parsedEp.series,
      season: parsedEp.season,
      episode: parsedEp.episode,
      image: series?.image ?? null
    }
  }
  if (file.top === 'Séries') return base
  const movie = matchMovie(movieTitleKey(path.basename(file.path)), movieIndex)
  return movie ? { ...base, kind: 'movie', streamId: movie.streamId, image: movie.image } : base
}

export async function scanLibrary(opts: {
  downloadDir: string | null
  extraDirs?: readonly string[]
  busyKeys: ReadonlySet<string>
  movieIndex: Map<string, Candidate[]>
  findSeries: (name: string) => { seriesId: number; image: string | null } | null
  repo: LibraryRepoPort
}): Promise<LibraryRefreshResult> {
  const { downloadDir, busyKeys, movieIndex, findSeries, repo } = opts
  const extraDirs = (opts.extraDirs ?? []).filter((d) => d.trim().length > 0)

  const folderMissing = !!downloadDir && !(await pathAccessible(downloadDir))
  const missingExtraDirs: string[] = []
  const reachableRoots: string[] = []
  const seenKeys = new Set<string>()

  if (downloadDir && !folderMissing) {
    seenKeys.add(pathKey(downloadDir))
    reachableRoots.push(downloadDir)
  }
  const dedupedExtra: string[] = []
  for (const dir of extraDirs) {
    const k = pathKey(dir)
    if (seenKeys.has(k)) continue
    seenKeys.add(k)
    dedupedExtra.push(dir)
  }
  const extraChecks = await Promise.all(
    dedupedExtra.map(async (dir) => ({ dir, ok: await pathAccessible(dir) }))
  )
  for (const { dir, ok } of extraChecks) {
    if (ok) reachableRoots.push(dir)
    else missingExtraDirs.push(dir)
  }

  // If no configured root is reachable at all, touch nothing.
  if (reachableRoots.length === 0) {
    return {
      added: 0,
      removed: 0,
      folderMissing,
      ...(missingExtraDirs.length > 0 ? { missingExtraDirs } : {})
    }
  }

  const rootResults = await Promise.all(reachableRoots.map((root) => listVideoFiles(root)))
  const allFiles = rootResults.flat()
  const foundKeys = new Set(allFiles.map((f) => pathKey(f.path)))

  const known = new Map(repo.list().map((it) => [pathKey(it.filePath), it]))
  const configuredRoots = [downloadDir, ...extraDirs].filter((d): d is string => Boolean(d))
  const toUpdateSize: Array<{ id: number; sizeBytes: number }> = []
  const toUpsert: NewLibraryItem[] = []
  for (const file of allFiles) {
    const key = pathKey(file.path)
    if (busyKeys.has(key)) continue // still being written
    const entry = known.get(key)
    if (entry) {
      // Known file: only its size may change; never overwrite what a download knew.
      if (entry.sizeBytes !== file.sizeBytes) {
        toUpdateSize.push({ id: entry.id, sizeBytes: file.sizeBytes })
      }
      continue
    }
    toUpsert.push(classify(file, movieIndex, findSeries))
  }

  const anchorCache = new Map<string, boolean>()
  const anchorExists = (anchor: string): boolean => {
    const cached = anchorCache.get(anchor)
    if (cached !== undefined) return cached
    const ok = existsSync(anchor)
    anchorCache.set(anchor, ok)
    return ok
  }

  const gone: number[] = []
  for (const entry of known.values()) {
    const key = pathKey(entry.filePath)
    if (busyKeys.has(key)) continue
    // File was just seen in the walk of reachable roots: skip redundant existsSync()!
    if (foundKeys.has(key)) continue
    // Drop scanned entries whose folder was removed from configured library roots.
    if (
      entry.source === 'scan' &&
      !configuredRoots.some((r) => isPathInside(entry.filePath, r))
    ) {
      gone.push(entry.id)
      continue
    }
    // If file belongs to a root that was just scanned and wasn't found, it's gone!
    if (reachableRoots.some((r) => isPathInside(entry.filePath, r))) {
      gone.push(entry.id)
      continue
    }
    const anchor = pruneAnchor(entry.filePath, downloadDir, process.platform, extraDirs)
    if (shouldPrune(existsSync(entry.filePath), anchorExists(anchor))) {
      gone.push(entry.id)
    }
  }

  const commit = (): void => {
    for (const u of toUpdateSize) repo.updateSize(u.id, u.sizeBytes)
    for (const item of toUpsert) repo.upsert(item)
    if (gone.length > 0) repo.remove(gone)
  }
  if (repo.runInTransaction) repo.runInTransaction(commit)
  else commit()

  return {
    added: toUpsert.length,
    removed: gone.length,
    folderMissing,
    ...(missingExtraDirs.length > 0 ? { missingExtraDirs } : {})
  }
}
