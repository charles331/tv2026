/**
 * Download queue / engine domain types.
 * download-engineer implements the real engine against these contracts.
 * The 1-connection constraint => the queue is processed sequentially.
 */

import type { VodStream } from './catalog'
import type { SeriesStream } from './series'

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  /**
   * A transfer failed on something transient (expired token, provider hiccup,
   * connection reset) and an automatic restart is scheduled. The `.part` file is
   * kept, so the retry resumes rather than starting over. Distinct from 'queued'
   * so the UI can say why, and from 'failed' because no user action is needed.
   */
  | 'retrying'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'canceled'

/** What kind of stream a download targets (different provider URL per kind). */
export type DownloadKind = 'movie' | 'series'

/**
 * The catalogue entry a download comes from, to open its page from the
 * Téléchargements screen: the movie itself, or the series an episode belongs to.
 * `null` when it is no longer in the local catalogue (removed by the provider,
 * or an episode whose series page was never opened on this machine).
 */
export type DownloadSource =
  | { kind: 'movie'; stream: VodStream }
  | { kind: 'series'; series: SeriesStream }
  | null

export interface DownloadItem {
  /** Internal queue id (DB primary key). */
  id: number
  /** Connection profile id this download uses (omitted = default/master). */
  sourceId?: string
  /**
   * Provider stream id: a movie stream_id for `kind: 'movie'`, or an episode id
   * for `kind: 'series'` (used in the /series/.. URL).
   */
  streamId: number
  /** Movie vs series episode — selects the provider URL builder. */
  kind: DownloadKind
  /** Display name for the item. */
  name: string
  /** Final filename (resolved from template), e.g. "Dune (2021).mkv". */
  fileName: string
  /** Absolute destination path of the final file. */
  destPath: string
  containerExtension: string
  status: DownloadStatus
  /** Total bytes if known (from Content-Length / Content-Range). */
  totalBytes: number | null
  /** Bytes already written to the .part file. */
  receivedBytes: number
  /** 0..1 progress, or null when total unknown. */
  progress: number | null
  /** Position in the queue (lower runs first); for reordering. */
  queuePosition: number
  /** Poster / cover given when queued (Bibliothèque). */
  image: string | null
  /** For an episode: its series and numbers, when given (Bibliothèque). */
  seriesId: number | null
  seriesName: string | null
  season: number | null
  episodeNum: number | null
  /** Last error message if status === 'failed'. */
  error: string | null
  /** Unix epoch ms. */
  createdAt: number
  updatedAt: number
}

/** Request to enqueue a download. */
export interface AddDownloadRequest {
  sourceId?: string
  streamId: number
  name: string
  containerExtension: string
  /** Movie (default) or series episode. */
  kind?: DownloadKind
  /** Optional override of the destination filename. */
  fileName?: string
  /** Poster / cover, kept for the Bibliothèque. */
  image?: string | null
  /** For an episode: its series, its name and its numbers (Bibliothèque). */
  seriesId?: number
  seriesName?: string
  season?: number
  episodeNum?: number
}

/** Reorder request: full ordered list of queue item ids. */
export interface ReorderQueueRequest {
  /** Item ids in the desired processing order. */
  orderedIds: number[]
}

/**
 * Result of resolving the local file path of an already-downloaded movie.
 * `path` is non-null only when a completed download exists AND the file is still
 * present on disk; otherwise `path` is null (caller falls back to streaming).
 */
export interface LocalPathResult {
  path: string | null
}

/**
 * Progress event pushed from main -> renderer on the
 * {@link DownloadEventChannels.PROGRESS} channel.
 */
export interface DownloadProgressEvent {
  id: number
  streamId: number
  status: DownloadStatus
  receivedBytes: number
  totalBytes: number | null
  progress: number | null
  /** Instantaneous speed in bytes/sec. */
  speedBps: number
  /** Estimated seconds remaining, or null. */
  etaSecs: number | null
}

/** Lifecycle event (state transitions, completion, failure). */
export interface DownloadStateEvent {
  id: number
  streamId: number
  status: DownloadStatus
  /** Set when status === 'failed'. */
  error?: string
  /** Set when status === 'completed' — final absolute path. */
  destPath?: string
}
