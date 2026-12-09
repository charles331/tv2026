/**
 * Phone remote-control server domain types (LAN HTTP + SSE + QR pairing).
 * The pairing secret lives in a dedicated 0600 file in userData; only the
 * pairing URL (for the on-screen QR code in Réglages) crosses IPC.
 */

export const REMOTE_SERVER_DEFAULT_PORT = 8765
export const REMOTE_SERVER_MIN_PORT = 1024
export const REMOTE_SERVER_MAX_PORT = 65535

/** Navigation keys sent from the phone's D-pad tab. */
export type RemoteNavAction = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'home'

export interface RemoteNavEvent {
  action: RemoteNavAction
}

export interface RemoteSearchEvent {
  query: string
}

export type RemoteDeviceKind = 'samsung' | 'phone'
export type RemotePlayerKind = 'tizen' | 'safari' | 'vlc'

/** One active remote playback session (Samsung TV, iPhone Safari HLS or VLC). */
export interface RemotePlaybackActivity {
  id: string
  device: RemoteDeviceKind
  player: RemotePlayerKind
  title: string
  state: 'playing' | 'paused'
  live: boolean
  local: boolean
  positionSecs?: number
  durationSecs?: number
}

/** Live status of the LAN remote-control HTTP server. */
export interface RemoteServerStatus {
  enabled: boolean
  running: boolean
  port: number
  /** Primary LAN base URL without token, e.g. "http://192.168.1.42:8765". */
  baseUrl: string | null
  /** Full QR pairing URL including the current secret token. */
  pairUrl: string | null
  /** 6-digit numeric pairing PIN (fallback for iPhone PWA standalone / TV clients). */
  pairingPin: string | null
  /** Alternative local URLs (other LAN interfaces + localhost for WSL2 dev). */
  altUrls: string[]
  /** Offline-generated inline SVG of the QR code encoding `pairUrl`. */
  qrSvg: string | null
  /** Number of active SSE clients currently connected. */
  connectedClients: number
  /** True when the Samsung Tizen TV has polled recently. */
  tizenOnline: boolean
  /** Active remote playback sessions across connected devices (Samsung TV, phone). */
  activities: RemotePlaybackActivity[]
  /** Startup / bind error message, if any (e.g. port already in use). */
  error: string | null
}
