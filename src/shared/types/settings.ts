/**
 * Connection & settings domain types.
 * Credentials (username/password) are NEVER stored in the SQLite settings table
 * and NEVER cross IPC inside a settings object except when explicitly setting them.
 */

/** Active IPTV source mode: Xtream Codes panel OR standard M3U/M3U8 playlist. */
export type SourceType = 'xtream' | 'm3u'

/** How the M3U playlist is provided: remote HTTP(S) URL or local .m3u/.m3u8 file. */
export type M3uInputKind = 'url' | 'file'

/** M3U source configuration sent when saving (URL is encrypted via safeStorage). */
export interface M3uConfigInput {
  inputKind: M3uInputKind
  /** Remote http(s) URL when inputKind === 'url', or absolute local path when 'file'. */
  location: string
  /** Optional XMLTV EPG URL (http/https). Falls back to #EXTM3U url-tvg if omitted. */
  epgUrl?: string | null
}

/** Non-secret M3U configuration status safe to expose to the renderer. */
export interface M3uStatus {
  hasConfig: boolean
  inputKind: M3uInputKind | null
  /** Masked URL (never reveals tokens/passwords) or local file path. */
  displayLocation: string | null
  /** Masked explicit XMLTV EPG URL, if set. */
  displayEpgUrl: string | null
}

/** Xtream connection credentials. Handled via encrypted safeStorage only. */
export interface XtreamCredentials {
  /** Base URL, e.g. "http://mon-panel.exemple:8080". No trailing slash. */
  baseUrl: string
  username: string
  password: string
}

/** Whether credentials / active source are currently stored (without revealing secrets). */
export interface CredentialsStatus {
  /** True when the ACTIVE source (Xtream or M3U) is configured and ready. */
  hasCredentials: boolean
  /** Active source mode from settings ('xtream' | 'm3u'). */
  sourceType: SourceType
  /** True when Xtream credentials are stored (independent of active sourceType). */
  hasXtreamCredentials: boolean
  /** Base URL is non-secret and may be surfaced for display/prefill. */
  baseUrl: string | null
  username: string | null
  /** Non-secret status of the M3U playlist configuration. */
  m3u: M3uStatus
  /** True if OS-level encryption (safeStorage) is available. */
  encryptionAvailable: boolean
}

/** Summary returned by CONNECTION_TEST when the active source is an M3U playlist. */
export interface M3uTestSummary {
  total: number
  live: number
  movies: number
  series: number
  hasEpgUrl: boolean
}

/** Result of testing the Xtream connection or M3U playlist. */
export interface ConnectionTestResult {
  status: 'active' | 'expired' | 'banned' | 'disabled' | 'unknown'
  /** Unix epoch seconds, or null if unlimited/unknown. */
  expiresAt: number | null
  /** Max simultaneous connections reported by the server (expected: 1). */
  maxConnections: number | null
  activeConnections: number | null
  /** Trial account flag, if reported. */
  isTrial: boolean | null
  /** Present when testing an M3U playlist source. */
  m3uSummary?: M3uTestSummary
}

/** Non-secret application settings (persisted in SQLite `settings` table). */
export interface AppSettings {
  /** Absolute path of the download directory (Windows path at runtime). */
  downloadDir: string | null
  /**
   * Additional read-only directories (local drives or LAN SMB shares such as
   * `\\192.168.1.6\video`) scanned into the Bibliothèque alongside `downloadDir`.
   */
  extraLibraryDirs: string[]
  /** Filename template, e.g. "{title} ({year})". */
  filenameTemplate: string
  /** Theme preference. */
  theme: 'dark' | 'light' | 'system'
  /** Max concurrent downloads — forced to 1 by the 1-connection constraint. */
  maxConcurrentDownloads: 1
  /** Warn when free disk space drops below this many bytes. */
  diskSpaceWarningBytes: number
  /** Auto-pause downloads while the player is streaming. Always true (constraint). */
  pauseDownloadsWhilePlaying: boolean
  /**
   * Last app version for which the user has seen the changelog. Drives the
   * "what's new" badge after an update. `null` until first set; a fresh install
   * is silently pinned to the current version so no badge shows on day one.
   */
  lastSeenVersion: string | null
  /** Default reminder lead: notify this many seconds BEFORE a programme starts. */
  reminderLeadSecs: number
  /** Scheduled recording: start this many seconds BEFORE the programme start. */
  recordPadBeforeSecs: number
  /** Scheduled recording: stop this many seconds AFTER the programme end. */
  recordPadAfterSecs: number
  /**
   * Download in bounded RANGE BLOCKS (a fresh connection per block) instead of
   * one long connection. Providers pace a long streaming-style connection down
   * to roughly the media bitrate after an initial burst; re-requesting bounded
   * ranges keeps re-triggering that burst, which can be much faster. Falls back
   * to the continuous mode automatically if the server ignores bounded ranges.
   */
  chunkedDownloads: boolean
  /**
   * How many provider connections ONE download may use in parallel (1 = the
   * historical single-connection behaviour).
   *
   * The provider rate-limits each connection (~0.5 MiB/s observed), far below a
   * typical line, so N parallel bounded-range requests can multiply throughput.
   * MUST stay within the account's `max_connections` (visible in
   * Réglages → Connexion → Tester) and leave room for playback — hence a
   * conservative default and an explicit user choice.
   */
  downloadConnections: number
  /**
   * Size of ONE block in block mode, in bytes. THE throughput knob.
   *
   * Measured on the target provider: a connection is rate-limited to a dead flat
   * ~471 KiB/s, but each NEW connection is granted roughly 1 MiB before the
   * limiter engages. Every block opens a new connection, so a SMALL block
   * collects that allowance more often — 2 MiB blocks project to ~1.8x the
   * throughput of one long connection, while 32 MiB blocks are indistinguishable
   * from it. Adjustable because the allowance is provider-specific.
   */
  downloadBlockBytes: number
  /**
   * User-Agent used for media transfers. Some panels shape "browser" traffic
   * differently from player traffic, so this is switchable for testing.
   */
  downloadUserAgent: 'browser' | 'player'
  /**
   * Check a movie file's real size (1-byte request on the provider, ~1 s, uses
   * the single connection when it is free) as soon as its page is opened, to
   * flag low-quality copies before downloading. Off → only on explicit request.
   */
  qualityCheck: boolean
  /**
   * TV mode (mini PC on the TV, remote control): full screen, larger text,
   * video full screen with remote keys. Also forced by launching with --tv.
   */
  tvMode: boolean
  /**
   * Local LAN HTTP server letting a phone on the same Wi-Fi browse the
   * catalogue and control TV2026 (opt-in; off by default).
   */
  remoteServerEnabled: boolean
  /** TCP port of the LAN remote server (1024..65535, default 8765). */
  remoteServerPort: number
  /** Hide the window in the system tray instead of quitting when closed (keeps phone remote alive). */
  minimizeToTray: boolean
  /** Keep the PC from sleeping (display may still sleep) while the phone remote server is enabled. */
  remoteServerKeepAwake: boolean
  /** When launching with Windows, start hidden in the tray (--background) instead of TV fullscreen (--tv). */
  startInBackground: boolean
  /** Active IPTV source mode: Xtream Codes panel (default) or M3U playlist. */
  sourceType: SourceType
}

export const DEFAULT_SETTINGS: AppSettings = {
  downloadDir: null,
  extraLibraryDirs: [],
  filenameTemplate: '{title} ({year})',
  theme: 'dark',
  maxConcurrentDownloads: 1,
  diskSpaceWarningBytes: 2 * 1024 * 1024 * 1024, // 2 GiB
  pauseDownloadsWhilePlaying: true,
  lastSeenVersion: null,
  reminderLeadSecs: 120, // 2 min before start
  recordPadBeforeSecs: 60, // +1 min before
  recordPadAfterSecs: 120, // +2 min after
  chunkedDownloads: true, // block mode by default (auto-falls back when unsupported)
  downloadConnections: 1, // opt-in: raising this uses several provider connections
  downloadBlockBytes: 2 * 1024 * 1024, // small on purpose: more per-connection bursts
  downloadUserAgent: 'browser',
  qualityCheck: true,
  tvMode: false,
  remoteServerEnabled: false,
  remoteServerPort: 8765,
  minimizeToTray: false,
  remoteServerKeepAwake: false,
  startInBackground: false,
  sourceType: 'xtream'
}

/** Whether a TMDB API key is stored (without revealing it). */
export interface TmdbKeyStatus {
  hasKey: boolean
  /** True if OS-level encryption (safeStorage) is available. */
  encryptionAvailable: boolean
}

/** Lightweight, non-secret app metadata exposed to the renderer. */
export interface AppInfo {
  /** Semantic version of the running app (from package.json). */
  version: string
  /** OS of the running app ('win32' offers sleep / shut down / start with Windows). */
  platform: string
}

/** Outcome of a manual "check for updates" request. */
export interface UpdateCheckOutcome {
  status:
    | 'dev-disabled' // not a packaged build → auto-update inactive
    | 'up-to-date' // already on the latest release
    | 'available' // a newer release exists; the USER decides to download/install
    | 'error' // the check failed (offline, no release, etc.)
  /** Version currently running. */
  currentVersion: string
  /** Latest version seen on the update feed, if known. */
  latestVersion?: string
  /** Human-readable detail for the UI. */
  message?: string
}

/**
 * Live app-update lifecycle pushed main -> renderer. Nothing downloads or
 * installs without the user's explicit go-ahead:
 *  - available   : a newer release exists (manual or background check)
 *  - downloading : the user accepted; progress ticks stream in
 *  - downloaded  : ready — the user can launch the visible (non-silent) installer
 *  - error       : the download failed
 */
export interface UpdateStatusEvent {
  phase: 'available' | 'downloading' | 'downloaded' | 'error'
  latestVersion?: string
  /** 0..100 while downloading. */
  percent?: number
  /** Instantaneous download speed (bytes/sec) while downloading. */
  bytesPerSecond?: number
  message?: string
}
