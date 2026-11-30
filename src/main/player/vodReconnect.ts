/**
 * Pure VOD streaming reconnect policy (inspired by IPTVnator's
 * embedded-mpv-reconnect.ts, adapted for TV2026's standalone mpv controller).
 *
 * IPTV servers sometimes drop long HTTP VOD connections mid-movie and mpv
 * reports that closed socket as a normal `eof` (or `error`). Without a check,
 * TV2026 would treat a mid-episode drop as the natural end and skip to the
 * next episode.
 *
 * Rules:
 *  - Only VOD streams (`kind === 'stream'` and `movie` / `series`), never local
 *    files or catch-up archives.
 *  - Only after playback actually reached `playing` (a 404/broken URL fails
 *    immediately instead of looping).
 *  - Never while paused (a drop while paused must not resume behind the user's
 *    back).
 *  - An EOF is premature only when more than max(10 s, 1% of duration) remains.
 *  - If a resumed reconnect hits EOF again within 5 s of its resume point, the
 *    file genuinely ends there (estimated duration overshot) — stop retrying.
 *  - Capped at `VOD_RECONNECT_MAX_ATTEMPTS` consecutive attempts per outage.
 */

export const VOD_RECONNECT_MAX_ATTEMPTS = 5
export const VOD_EARLY_EOF_MIN_REMAINING_SECS = 10
export const VOD_EARLY_EOF_MIN_REMAINING_RATIO = 0.01
export const VOD_EARLY_EOF_PROGRESS_SECS = 5
export const VOD_RESUME_REWIND_SECS = 2

export interface PrematureVodEofInput {
  isVodStream: boolean
  hadPlayed: boolean
  lastPaused: boolean
  positionSecs: number
  durationSecs: number | null
  resumedAtSecs: number | null
  attempts: number
}

/** True when an `end-file: eof` on a VOD stream looks like a mid-movie drop. */
export function isPrematureVodEof(input: PrematureVodEofInput): boolean {
  if (!input.isVodStream) return false
  if (!input.hadPlayed || input.lastPaused) return false
  if (input.attempts >= VOD_RECONNECT_MAX_ATTEMPTS) return false
  if (input.durationSecs === null || !Number.isFinite(input.durationSecs) || input.durationSecs <= 0) {
    return false
  }
  if (!Number.isFinite(input.positionSecs) || input.positionSecs <= 0) {
    return false
  }
  const remaining = input.durationSecs - input.positionSecs
  const endMargin = Math.max(
    VOD_EARLY_EOF_MIN_REMAINING_SECS,
    input.durationSecs * VOD_EARLY_EOF_MIN_REMAINING_RATIO
  )
  if (remaining <= endMargin) return false

  // A reload that ended again right where it resumed proves the file ends here.
  if (
    input.resumedAtSecs !== null &&
    input.positionSecs < input.resumedAtSecs + VOD_EARLY_EOF_PROGRESS_SECS
  ) {
    return false
  }
  return true
}

/** True when an `end-file: error` on a VOD stream can be retried automatically. */
export function canRetryVodError(input: {
  isVodStream: boolean
  hadPlayed: boolean
  lastPaused: boolean
  attempts: number
}): boolean {
  return (
    input.isVodStream &&
    input.hadPlayed &&
    !input.lastPaused &&
    input.attempts < VOD_RECONNECT_MAX_ATTEMPTS
  )
}

/** Resume offset (seconds) for a VOD reconnect, with a small 2 s safety rewind. */
export function vodResumeStartSecs(positionSecs: number): number {
  if (!Number.isFinite(positionSecs) || positionSecs <= VOD_RESUME_REWIND_SECS) return 0
  return Math.floor(positionSecs - VOD_RESUME_REWIND_SECS)
}
