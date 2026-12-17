/**
 * Player (mpv) domain types.
 * mpv-player-integrator drives the real mpv binary against these contracts.
 * Streaming from the provider consumes the single connection => it must
 * acquire the shared ConnectionLock (which pauses downloads).
 */

export type PlaySourceKind = 'local' | 'stream'

/**
 * What is played. 'archive' is a catch-up: a past programme of a live channel,
 * served as a finite file (so it seeks and ends like a movie, never reconnects).
 */
export type PlayMediaKind = 'movie' | 'series' | 'live' | 'archive'

export interface PlayRequest {
  kind: PlaySourceKind
  /** Connection profile id for kind === 'stream' (and progress key). Defaults to Master. */
  sourceId?: string
  /** Movie / episode / live channel / catch-up — selects the provider URL for kind === 'stream'. */
  mediaKind?: PlayMediaKind
  /** For kind === 'local': absolute file path. */
  filePath?: string
  /**
   * For kind === 'local' from the Bibliothèque: the entry to play. The main
   * process reads its path from the database (the renderer sends no path).
   */
  libraryId?: number
  /**
   * The movie stream id, episode id or channel id. Required for kind ===
   * 'stream' (it builds the URL); also set for a local file, so its watch
   * progress is saved under the same id.
   */
  streamId?: number
  containerExtension?: string
  /** Display title for window/overlay. */
  title?: string
  /** Optional start position in seconds (resume). */
  startSecs?: number
  /**
   * Poster / cover / channel logo, stored with the watch progress so "Reprendre"
   * and the recent channels can show it.
   */
  image?: string | null
  /** For an episode: its series (to chain episodes). */
  seriesId?: number
  /** For mediaKind === 'archive': which programme of the channel `streamId`. */
  archive?: {
    /** Programme start as the provider wrote it ("YYYY-MM-DD HH:MM:SS"). */
    start: string
    durationMin: number
  }
}

export type PlayerState = 'idle' | 'loading' | 'reconnecting' | 'playing' | 'paused' | 'ended' | 'error'

export interface PlayerStatus {
  state: PlayerState
  /** The current video was launched in TV mode (full screen, remote keys). */
  tvSession?: boolean
  /** Current playback position in seconds. */
  positionSecs: number
  /** Total duration in seconds, or null if unknown. */
  durationSecs: number | null
  /** 0..100. */
  volume: number
  muted: boolean
  fullscreen: boolean
  /** What is currently loaded. */
  source: PlaySourceKind | null
  title: string | null
  /** True while mpv is dumping the live stream to disk (recording). */
  recording: boolean
  /** Absolute path of the file being recorded, when recording. */
  recordingPath?: string | null
  /** Consecutive live-reconnect attempt number (set only while reconnecting). */
  reconnectAttempt?: number
  /** Set when state === 'error'. */
  error?: string
  /** How far mpv has loaded (end of its demuxer cache), in media seconds. */
  bufferedSecs?: number | null
  /** Current audio track, e.g. "Français 5.1 (fre)", if known. */
  audioTrack?: string | null
}

/** Request to start recording the current stream to disk. */
export interface StartRecordingRequest {
  /** Suggested base name (e.g. the channel name); sanitized + timestamped in main. */
  name?: string
}

export interface SeekRequest {
  /** Absolute position in seconds. */
  positionSecs: number
}

export interface VolumeRequest {
  /** 0..100. */
  volume: number
  muted?: boolean
}

export interface FullscreenRequest {
  fullscreen: boolean
}

export interface SubtitleVisibleRequest {
  visible: boolean
}

/** Position tick pushed main -> renderer on the player position channel. */
export interface PlayerPositionEvent {
  positionSecs: number
  durationSecs: number | null
  state: PlayerState
  /** End of mpv's loaded cache (media seconds), for the progress bar. */
  bufferedSecs?: number | null
  /** Current audio track label, if known. */
  audioTrack?: string | null
}

/** State-change event pushed main -> renderer. */
export interface PlayerStateEvent {
  state: PlayerState
  /** The current video was launched in TV mode (the remote drives it). */
  tvSession?: boolean
  error?: string
  /** Current recording flag, so the UI stays in sync when playback ends/stops. */
  recording?: boolean
  /** Consecutive live-reconnect attempt number (set only while reconnecting). */
  reconnectAttempt?: number
}
