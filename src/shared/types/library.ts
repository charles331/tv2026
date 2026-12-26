/** Bibliothèque: the video files on disk the app knows about. */

import type { AudioLang, MediaTracks } from '../languages'

export type LibraryKind = 'movie' | 'episode' | 'recording' | 'file'
export type LibrarySource = 'download' | 'recording' | 'scan' | 'torrent'

export interface LibraryItem {
  id: number
  kind: LibraryKind
  source: LibrarySource
  /** Movie stream id or episode id (null when unknown). */
  streamId: number | null
  seriesId: number | null
  seriesName: string | null
  season: number | null
  episode: number | null
  /** Raw name; shown through displayName. */
  title: string
  image: string | null
  filePath: string
  /** Source the file was downloaded from (absent when no download recorded it). */
  sourceId?: string
  sizeBytes: number | null
  /** Epoch ms. */
  addedAt: number
  containerExtension: string | null
  /** True when the file comes from a read-only extra library folder (cannot be deleted from TV2026). */
  readOnly?: boolean
  /** Audio / subtitle tracks read from the file in the background (null = not read yet). */
  tracks?: MediaTracks | null
  /** Effective audio language: tracks first, else the tags of the title / file name. */
  langAudio?: AudioLang | null
  subFr?: boolean
}

export interface LibraryListing {
  items: LibraryItem[]
  /** Free space of the download folder's disk, null when unknown. */
  freeBytes: number | null
  /** Sum of the items' sizes. */
  usedBytes: number
  /** The configured download folder cannot be found (unplugged drive…). */
  folderMissing: boolean
  /** Extra library folders that were unreachable during listing (e.g. offline NAS). */
  missingExtraDirs?: string[]
}

export interface LibraryRefreshResult {
  added: number
  removed: number
  folderMissing: boolean
  /** Extra library folders that were unreachable during refresh (e.g. offline NAS). */
  missingExtraDirs?: string[]
}
