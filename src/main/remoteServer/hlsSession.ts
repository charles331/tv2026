/**
 * On-demand HLS remux/transcode session manager for playing MKV / AC3 / Live
 * IPTV streams directly inside iPhone Safari (`<video>` native HLS) without
 * installing VLC.
 *
 * Security & resource invariants:
 *  - At most ONE active ffmpeg session at a time (starting a new one stops the
 *    previous one cleanly).
 *  - Every session lives in an isolated `0o700` temp directory under `os.tmpdir()`
 *    and is deleted when stopped, expired (idle timeout), on TV preemption, or
 *    on server shutdown / pairing token rotation.
 *  - Strict filename allowlist (`index.m3u8`, `init.mp4`, `seg_NNNNN.ts|m4s`):
 *    zero path traversal possible.
 *  - Local files are probed with `ffprobe` (~40 ms, 0 provider connection) so
 *    H.264 and HEVC streams are remuxed (`-c:v copy`) at ~2% CPU while audio is
 *    transcoded to Safari-universal AAC stereo.
 *  - Upstream URLs/credentials are NEVER logged (all stderr output is scrubbed).
 */
import { execFile, spawn, type ChildProcess } from 'child_process'
import { randomBytes } from 'crypto'
import { readdirSync, rmSync } from 'fs'
import type { IncomingMessage, ServerResponse } from 'http'
import { chmod, mkdtemp, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { scrubSecrets } from '../log/scrub'
import { constantTimeEqual } from './auth'
import { resolveFfmpegBinary, resolveFfprobeBinary } from './ffmpegBinary'
import { serveLocalMediaFile } from './mediaStream'
import type { PhoneAudioTrack, PhoneVideoMode } from '@shared/index'

const HLS_SEGMENT_SECS = 4
const HLS_LIVE_SEGMENT_SECS = 2
const HLS_STARTUP_TIMEOUT_MS = 18_000
const HLS_IDLE_TIMEOUT_MS = 600_000
const HLS_REAP_INTERVAL_MS = 15_000
const FFPROBE_TIMEOUT_MS = 6_000
const MEDIA_CSP = "default-src 'none'; sandbox"

export type HlsAudioTrack = PhoneAudioTrack

export interface LocalMediaProbe {
  durationSecs: number | null
  videoCodec: string | null
  audioTracks: HlsAudioTrack[]
}

export type HlsVideoMode = PhoneVideoMode
export type HlsClientTarget = 'safari' | 'tizen'

export interface HlsStartInput {
  source: string
  local: boolean
  live: boolean
  title: string
  client?: HlsClientTarget
  preferVideoCopy?: boolean
  startSecs?: number
  audioOrder?: number
  userAgent?: string
  referrer?: string
  onReleaseLock?: () => void
}

export interface HlsSessionInfo {
  sessionId: string
  client: HlsClientTarget
  title: string
  local: boolean
  live: boolean
  startSecs: number
  durationSecs: number | null
  videoMode: HlsVideoMode
  audioTracks: HlsAudioTrack[]
  selectedAudio: number
  playlistPath: string
}

interface ActiveHlsSession {
  info: HlsSessionInfo
  dir: string
  proc: ChildProcess
  lastAccessAt: number
  exited: boolean
  exitCode: number | null
  stopping: boolean
  started: boolean
  lockReleased: boolean
  onReleaseLock?: () => void
}

/** Allow only generated HLS manifest / init / segment filenames. */
export function isSafeHlsAssetName(name: string): boolean {
  return name === 'index.m3u8' || name === 'init.mp4' || /^seg_\d{5}\.(?:ts|m4s)$/.test(name)
}

/** Strip CRLF / NUL characters to prevent HTTP header injection in ffmpeg args. */
export function sanitizeHttpHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim()
}

/** Prefer a French audio track when ffprobe detects multiple languages, else track 0. */
export function pickDefaultAudioTrack(tracks: HlsAudioTrack[]): number {
  if (tracks.length === 0) return 0
  const isFrench = (t: HlsAudioTrack): boolean => {
    const lang = (t.language ?? '').toLowerCase().trim()
    if (lang === 'fr' || lang === 'fre' || lang === 'fra' || lang === 'french') return true
    const title = (t.title ?? '').toLowerCase()
    return /\b(vf|vff|vfq|french|fran[cç]ais)\b/.test(title)
  }
  const hit = tracks.find(isFrench)
  return hit ? hit.audioOrder : tracks[0]!.audioOrder
}

/** True for audio codecs dropped by Samsung 2018+ Tizen TVs (DTS / TrueHD). */
export function isSamsungUnsupportedAudioCodec(codec: string | null | undefined): boolean {
  const c = (codec ?? '').toLowerCase().trim()
  return c === 'dts' || c === 'dca' || c === 'dts_hd' || c === 'truehd' || c === 'mlp'
}

/**
 * True when a local file's preferred (French/default) audio track or all audio
 * tracks are unsupported by Samsung 2018+ TVs (DTS/TrueHD), requiring lightweight
 * audio-only HLS remuxing on the PC.
 */
export function needsTizenAudioTranscode(tracks: HlsAudioTrack[]): boolean {
  if (tracks.length === 0) return false
  const preferredOrder = pickDefaultAudioTrack(tracks)
  const preferred = tracks.find((t) => t.audioOrder === preferredOrder) ?? tracks[0]
  return isSamsungUnsupportedAudioCodec(preferred?.codec)
}

/** Choose the lowest-CPU target-compatible video strategy for the detected codec. */
export function chooseHlsVideoMode(
  videoCodec: string | null,
  local: boolean,
  client: HlsClientTarget = 'safari',
  preferVideoCopy = false
): HlsVideoMode {
  if (!local) {
    // Samsung Tizen 5.5 AVPlay natively decodes H.264/HEVC in MPEG-TS HLS:
    // allowing copy-ts for remote Live lets ffmpeg fix PCR/PTS audio drift at ~2% CPU.
    if (preferVideoCopy && client === 'tizen') return 'copy-ts'
    return 'transcode-h264'
  }
  const c = (videoCodec ?? '').toLowerCase().trim()
  if (c === 'h264' || c === 'avc1') return 'copy-ts'
  if (c === 'hevc' || c === 'h265' || c === 'hvc1') {
    // Tizen 5.5 AVPlay plays HEVC cleanly in MPEG-TS HLS; Apple Safari requires fMP4 + hvc1.
    return client === 'tizen' ? 'copy-ts' : 'copy-fmp4'
  }
  return 'transcode-h264'
}

/** Scrub both known credentials and any raw HTTP(S) URLs from ffmpeg stderr lines. */
export function sanitizeFfmpegStderr(text: string): string {
  return scrubSecrets(text).replace(/\bhttps?:\/\/\S+/gi, '[url]')
}

/** Build the argv list passed directly to `spawn(ffmpeg, args)` (never through a shell). */
export function buildFfmpegHlsArgs(opts: {
  source: string
  outDir: string
  local: boolean
  live: boolean
  startSecs: number
  audioOrder: number
  videoMode: HlsVideoMode
  audioCodec?: 'aac' | 'ac3'
  userAgent?: string
  referrer?: string
}): string[] {
  const args: string[] = ['-hide_banner', '-loglevel', 'warning', '-nostdin']

  if (!opts.local) {
    args.push('-protocol_whitelist', 'http,https,tcp,tls,crypto')
    args.push('-user_agent', sanitizeHttpHeaderValue(opts.userAgent || 'tv2026'))
    if (opts.referrer) {
      const ref = sanitizeHttpHeaderValue(opts.referrer)
      if (ref) args.push('-headers', `Referer: ${ref}\r\n`)
    }
    args.push(
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_on_network_error',
      '1',
      '-reconnect_delay_max',
      '5'
    )
  }

  if (!opts.live) {
    // Pace ALL VOD remux (local and remote) at 1.02x realtime after a 16s initial burst:
    // keeps startup instant, prevents 4K MKVs from flooding tmpfs/SSD, and stays well inside
    // the 24-minute sliding window (HLS_VOD_LIST_SIZE = 360) even on 4-hour movies with a 10-min pause.
    args.push('-readrate', '1.02', '-readrate_initial_burst', '16')
  }

  // Repair missing/corrupt IPTV MPEG-TS/MKV timestamps so audio & video clocks stay locked.
  args.push('-fflags', '+genpts+discardcorrupt')

  if (!opts.live && opts.startSecs > 0) {
    args.push('-ss', String(Math.floor(opts.startSecs)))
  }

  args.push('-i', opts.source)
  args.push('-map', '0:v:0', '-map', `0:a:${Math.max(0, Math.floor(opts.audioOrder))}?`, '-sn', '-dn')
  args.push('-avoid_negative_ts', 'make_zero', '-max_interleave_delta', '0')

  if (opts.videoMode === 'copy-ts') {
    args.push('-c:v', 'copy')
  } else if (opts.videoMode === 'copy-fmp4') {
    args.push('-c:v', 'copy', '-tag:v', 'hvc1')
  } else {
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-profile:v',
      'high',
      '-level',
      '4.1',
      '-g',
      '48',
      '-keyint_min',
      '48',
      '-sc_threshold',
      '0'
    )
  }

  // Smoothly stretch/squeeze audio to stay sample-accurate locked to video PTS across provider
  // PCR discontinuities (prevents progressive A/V lip-sync drift on Live TV and remuxed VOD).
  args.push('-af', 'aresample=async=1:min_hard_comp=0.100:first_pts=0')

  if (opts.audioCodec === 'ac3') {
    args.push('-c:a', 'ac3', '-ac', '6', '-b:a', '384k', '-ar', '48000')
  } else {
    args.push('-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-ar', '48000')
  }
  const segSecs = opts.live ? HLS_LIVE_SEGMENT_SECS : HLS_SEGMENT_SECS
  args.push('-f', 'hls', '-hls_time', String(segSecs))

  if (opts.videoMode === 'copy-fmp4') {
    args.push(
      '-hls_segment_type',
      'fmp4',
      '-hls_fmp4_init_filename',
      'init.mp4',
      '-hls_segment_filename',
      join(opts.outDir, 'seg_%05d.m4s')
    )
  } else {
    args.push('-hls_segment_filename', join(opts.outDir, 'seg_%05d.ts'))
  }

  if (opts.live) {
    args.push('-hls_list_size', '8', '-hls_flags', 'delete_segments+independent_segments+temp_file')
  } else {
    args.push(
      '-hls_list_size',
      String(HLS_VOD_LIST_SIZE),
      '-hls_flags',
      'delete_segments+independent_segments+temp_file'
    )
  }

  args.push(join(opts.outDir, 'index.m3u8'))
  return args
}

const HLS_TMP_PREFIX = 'tv2026-hls-'
const HLS_VOD_LIST_SIZE = 360

/** Best-effort startup sweep removing orphaned `tv2026-hls-*` temp dirs after an unclean exit. */
export function cleanupOrphanHlsDirs(tmpRoot = tmpdir()): void {
  try {
    for (const name of readdirSync(tmpRoot)) {
      if (name.startsWith(HLS_TMP_PREFIX)) {
        try {
          rmSync(join(tmpRoot, name), { recursive: true, force: true })
        } catch {
          // ignore locked/busy entries
        }
      }
    }
  } catch {
    // ignore inaccessible tmpRoot
  }
}

/** Fast local file inspection via `ffprobe` (returns empty defaults if ffprobe is absent). */
export async function probeLocalMedia(
  filePath: string,
  ffprobeBin = resolveFfprobeBinary()
): Promise<LocalMediaProbe> {
  if (!ffprobeBin) return { durationSecs: null, videoCodec: null, audioTracks: [] }
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        ffprobeBin,
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', '--', filePath],
        { timeout: FFPROBE_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
        (err, out) => {
          if (err) reject(err)
          else resolve(out)
        }
      )
    })
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string }
      streams?: {
        codec_type?: string
        codec_name?: string
        channels?: number
        disposition?: { attached_pic?: number }
        tags?: { language?: string; title?: string }
      }[]
    }
    const rawDur = Number(parsed.format?.duration)
    const durationSecs = Number.isFinite(rawDur) && rawDur > 0 ? Math.floor(rawDur) : null
    const streams = Array.isArray(parsed.streams) ? parsed.streams : []
    const videoStream =
      streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic) ??
      streams.find((s) => s.codec_type === 'video')
    const videoCodec = typeof videoStream?.codec_name === 'string' ? videoStream.codec_name : null
    const audioTracks: HlsAudioTrack[] = []
    let audioOrder = 0
    for (const s of streams) {
      if (s.codec_type !== 'audio') continue
      audioTracks.push({
        audioOrder: audioOrder++,
        language: typeof s.tags?.language === 'string' ? s.tags.language : null,
        title: typeof s.tags?.title === 'string' ? s.tags.title : null,
        codec: typeof s.codec_name === 'string' ? s.codec_name : null,
        channels: typeof s.channels === 'number' ? s.channels : null
      })
    }
    return { durationSecs, videoCodec, audioTracks }
  } catch {
    return { durationSecs: null, videoCodec: null, audioTracks: [] }
  }
}

export interface HlsManagerOptions {
  resolveFfmpeg?: () => string | null
  resolveFfprobe?: () => string | null
  idleTimeoutMs?: number
  startupTimeoutMs?: number
  log?: (level: 'info' | 'warn' | 'error', message: string) => void
  onActiveChange?: (active: boolean) => void
}

export class HlsTranscodeManager {
  private active: ActiveHlsSession | null = null
  /** Whom the current conversion is for: known as soon as it is asked, before it has a session. */
  private client: HlsClientTarget | null = null
  private generation = 0
  private reaperTimer: ReturnType<typeof setInterval> | null = null
  private readonly resolveFfmpeg: () => string | null
  private readonly resolveFfprobe: () => string | null
  private readonly idleTimeoutMs: number
  private readonly startupTimeoutMs: number
  private readonly log?: (level: 'info' | 'warn' | 'error', message: string) => void
  private readonly onActiveChange?: (active: boolean) => void

  constructor(opts: HlsManagerOptions = {}) {
    this.resolveFfmpeg = opts.resolveFfmpeg ?? resolveFfmpegBinary
    this.resolveFfprobe = opts.resolveFfprobe ?? resolveFfprobeBinary
    this.idleTimeoutMs = opts.idleTimeoutMs ?? HLS_IDLE_TIMEOUT_MS
    this.startupTimeoutMs = opts.startupTimeoutMs ?? HLS_STARTUP_TIMEOUT_MS
    this.log = opts.log
    this.onActiveChange = opts.onActiveChange
  }

  /** True if ffmpeg is available on this machine. */
  isAvailable(): boolean {
    return this.resolveFfmpeg() !== null
  }

  /** True if an active HLS session is currently holding a remote provider stream. */
  hasActiveRemoteSession(): boolean {
    return this.active !== null && !this.active.info.local
  }

  /** Current active session metadata (if any). */
  getActiveSession(): HlsSessionInfo | null {
    return this.active?.info ?? null
  }

  /** True while a conversion for a TV is running or being prepared. */
  isServingTv(): boolean {
    return this.client === 'tizen'
  }

  /** Start (or restart) an HLS session, cleanly stopping any previous one first. */
  async start(input: HlsStartInput): Promise<HlsSessionInfo> {
    const ffmpegBin = this.resolveFfmpeg()
    if (!ffmpegBin) {
      input.onReleaseLock?.()
      throw new Error(
        'ffmpeg introuvable sur ce PC. Installe ffmpeg ou utilise « Ouvrir dans VLC ».'
      )
    }

    // Stop any previous session and bump generation so superseded starts self-abort.
    this.stopAll()
    const myGen = this.generation
    const client: HlsClientTarget = input.client === 'tizen' ? 'tizen' : 'safari'
    this.client = client

    let lockReleased = false
    const releaseLockOnce = (): void => {
      if (lockReleased) return
      lockReleased = true
      input.onReleaseLock?.()
    }

    const probe: LocalMediaProbe = input.local
      ? await probeLocalMedia(input.source, this.resolveFfprobe())
      : { durationSecs: null, videoCodec: null, audioTracks: [] }

    if (myGen !== this.generation) {
      releaseLockOnce()
      throw new Error('Session interrompue.')
    }

    const videoMode = chooseHlsVideoMode(
      probe.videoCodec,
      input.local,
      client,
      Boolean(input.preferVideoCopy)
    )
    const selectedAudio =
      typeof input.audioOrder === 'number' &&
      Number.isInteger(input.audioOrder) &&
      input.audioOrder >= 0 &&
      (probe.audioTracks.length === 0 || input.audioOrder < probe.audioTracks.length)
        ? input.audioOrder
        : pickDefaultAudioTrack(probe.audioTracks)
    const selectedTrack = probe.audioTracks.find((t) => t.audioOrder === selectedAudio)
    const audioCodec: 'aac' | 'ac3' =
      client === 'tizen' && (selectedTrack?.channels ?? 2) >= 6 ? 'ac3' : 'aac'

    const startSecs =
      !input.live && typeof input.startSecs === 'number' && Number.isFinite(input.startSecs) && input.startSecs > 0
        ? Math.floor(input.startSecs)
        : 0

    const dir = await mkdtemp(join(tmpdir(), 'tv2026-hls-'))
    await chmod(dir, 0o700).catch(() => undefined)

    if (myGen !== this.generation) {
      releaseLockOnce()
      void rm(dir, { recursive: true, force: true }).catch(() => undefined)
      throw new Error('Session interrompue.')
    }

    const sessionId = randomBytes(18).toString('base64url')
    const args = buildFfmpegHlsArgs({
      source: input.source,
      outDir: dir,
      local: input.local,
      live: input.live,
      startSecs,
      audioOrder: selectedAudio,
      videoMode,
      audioCodec,
      userAgent: input.userAgent,
      referrer: input.referrer
    })

    const proc = spawn(ffmpegBin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    const stderrLines: string[] = []
    let stderrBuf = ''
    const pushStderrLine = (raw: string): void => {
      const clean = sanitizeFfmpegStderr(raw).trim()
      if (!clean) return
      stderrLines.push(clean)
      if (stderrLines.length > 8) stderrLines.shift()
    }
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf8')
      const parts = stderrBuf.split(/\r?\n/)
      stderrBuf = parts.pop() ?? ''
      for (const line of parts) pushStderrLine(line)
      // Cap unbounded single-line buffers safely
      if (stderrBuf.length > 4096) {
        pushStderrLine(stderrBuf)
        stderrBuf = ''
      }
    })
    proc.stderr?.on('end', () => {
      if (stderrBuf) {
        pushStderrLine(stderrBuf)
        stderrBuf = ''
      }
    })

    const info: HlsSessionInfo = {
      sessionId,
      client,
      title: input.title,
      local: input.local,
      live: input.live,
      startSecs,
      durationSecs: probe.durationSecs,
      videoMode,
      audioTracks: probe.audioTracks,
      selectedAudio,
      playlistPath: `/hls/${sessionId}/index.m3u8`
    }

    const session: ActiveHlsSession = {
      info,
      dir,
      proc,
      lastAccessAt: Date.now(),
      exited: false,
      exitCode: null,
      stopping: false,
      started: false,
      lockReleased: false,
      onReleaseLock: releaseLockOnce
    }

    proc.once('exit', (code, signal) => {
      session.exited = true
      session.exitCode = code
      if (!session.stopping && code !== 0 && session.started) {
        const detail = stderrLines.slice(-2).join(' ').slice(0, 180)
        this.log?.(
          'warn',
          `Télécommande HLS interrompue (${code != null ? `code ${code}` : String(signal ?? 'erreur')}${detail ? ` : ${detail}` : ''})`
        )
      }
      if (!session.lockReleased) {
        session.lockReleased = true
        session.onReleaseLock?.()
      }
      // If session was already detached from `this.active`, ensure its temp dir is cleaned now.
      if (this.active !== session) {
        void rm(session.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(
          () => undefined
        )
      }
    })
    proc.once('error', () => {
      session.exited = true
      session.exitCode = -1
      if (!session.lockReleased) {
        session.lockReleased = true
        session.onReleaseLock?.()
      }
      if (this.active !== session) {
        void rm(session.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(
          () => undefined
        )
      }
    })

    this.active = session
    this.onActiveChange?.(true)
    this.ensureReaper()

    try {
      await this.waitForFirstSegment(session, myGen, stderrLines)
      session.started = true
    } catch (e) {
      if (this.active === session) {
        this.destroySession(session)
        this.active = null
        this.client = null
        this.onActiveChange?.(false)
      } else {
        this.destroySession(session)
      }
      throw e
    }

    this.log?.(
      'info',
      `Télécommande Safari HLS démarrée (${videoMode}, ${input.local ? 'local' : 'proxy'} — ${input.title})`
    )
    return info
  }

  /** Stop the active session if its ID matches (or unconditionally if omitted). */
  stop(sessionId?: string): boolean {
    if (!this.active) return false
    if (sessionId && !constantTimeEqual(sessionId, this.active.info.sessionId)) return false
    this.stopAll()
    return true
  }

  /** Synchronous shutdown hook for Electron `before-quit`: SIGKILL + rmSync immediately. */
  disposeForShutdown(): void {
    this.generation++
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
    const cur = this.active
    this.active = null
    this.client = null
    if (!cur) return
    cur.stopping = true
    if (!cur.lockReleased) {
      cur.lockReleased = true
      cur.onReleaseLock?.()
    }
    if (!cur.exited) {
      try {
        cur.proc.kill('SIGKILL')
      } catch {
        // ignore
      }
    }
    try {
      rmSync(cur.dir, { recursive: true, force: true })
    } catch {
      // ignore locked temp files on Windows
    }
    this.onActiveChange?.(false)
  }

  /** Immediately kill any running ffmpeg process, release its lock and delete temp files. */
  stopAll(): void {
    this.generation++
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
    const cur = this.active
    this.active = null
    this.client = null
    if (cur) {
      this.destroySession(cur)
      this.onActiveChange?.(false)
    }
  }

  /** Serve `/hls/<sessionId>/<asset>` with strict allowlist, CSP sandbox and idle refresh. */
  async serveAsset(
    sessionId: string,
    assetName: string,
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    const cur = this.active
    if (!cur || !constantTimeEqual(sessionId, cur.info.sessionId)) {
      res.writeHead(404, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      })
      res.end(JSON.stringify({ error: 'Session de lecture expirée ou introuvable.' }))
      return
    }
    if (!isSafeHlsAssetName(assetName)) {
      res.writeHead(400, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      })
      res.end(JSON.stringify({ error: 'Fichier HLS invalide.' }))
      return
    }

    // For VOD, only actual segment fetches (not periodic `index.m3u8` polls while paused)
    // refresh the idle timer so ffmpeg cleanly stops after HLS_IDLE_TIMEOUT_MS of pause.
    if (cur.info.live || assetName !== 'index.m3u8') {
      cur.lastAccessAt = Date.now()
    }
    const filePath = join(cur.dir, assetName)

    if (assetName === 'index.m3u8') {
      try {
        const text = await readFile(filePath, 'utf8')
        if (res.destroyed || res.writableEnded) return
        res.writeHead(200, {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Content-Length': String(Buffer.byteLength(text, 'utf8')),
          'Cache-Control': 'no-store',
          'Content-Security-Policy': MEDIA_CSP,
          'X-Content-Type-Options': 'nosniff'
        })
        if (req.method !== 'HEAD') res.write(text)
        res.end()
      } catch {
        if (!res.headersSent && !res.destroyed) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
          res.end(JSON.stringify({ error: 'Playlist HLS introuvable.' }))
        }
      }
      return
    }

    await serveLocalMediaFile(req, res, filePath)
  }

  private ensureReaper(): void {
    if (this.reaperTimer) return
    this.reaperTimer = setInterval(() => {
      const cur = this.active
      if (!cur) {
        if (this.reaperTimer) {
          clearInterval(this.reaperTimer)
          this.reaperTimer = null
        }
        return
      }
      if (Date.now() - cur.lastAccessAt > this.idleTimeoutMs) {
        this.log?.('info', 'Télécommande Safari HLS : arrêt automatique (inactivité)')
        this.stopAll()
      }
    }, Math.min(HLS_REAP_INTERVAL_MS, Math.max(500, Math.floor(this.idleTimeoutMs / 3))))
    this.reaperTimer.unref?.()
  }

  private destroySession(session: ActiveHlsSession): void {
    session.stopping = true
    if (!session.lockReleased) {
      session.lockReleased = true
      session.onReleaseLock?.()
    }
    if (!session.exited) {
      try {
        session.proc.kill('SIGTERM')
      } catch {
        // ignore
      }
      const killer = setTimeout(() => {
        if (!session.exited) {
          try {
            session.proc.kill('SIGKILL')
          } catch {
            // ignore
          }
        }
      }, 2_000)
      killer.unref?.()
    }
    void rm(session.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(
      () => undefined
    )
  }

  private async waitForFirstSegment(
    session: ActiveHlsSession,
    myGen: number,
    stderrLines: string[]
  ): Promise<void> {
    const manifestPath = join(session.dir, 'index.m3u8')
    const expectedSegRe =
      session.info.videoMode === 'copy-fmp4' ? /seg_\d{5}\.m4s/ : /seg_\d{5}\.ts/
    const deadline = Date.now() + this.startupTimeoutMs

    while (Date.now() < deadline) {
      if (myGen !== this.generation || this.active !== session) {
        throw new Error('Session interrompue.')
      }
      if (session.exited && session.exitCode !== 0) {
        const detail = stderrLines.slice(-2).join(' ').slice(0, 180)
        if (detail) {
          this.log?.('warn', `Télécommande Safari HLS (ffmpeg) : ${detail}`)
        }
        if (!session.info.local) {
          throw new Error('Flux indisponible auprès du fournisseur.')
        }
        throw new Error('Échec de la préparation vidéo (ffmpeg).')
      }
      try {
        const text = await readFile(manifestPath, 'utf8')
        if (myGen !== this.generation || this.active !== session) {
          throw new Error('Session interrompue.')
        }
        if (expectedSegRe.test(text)) {
          return
        }
      } catch (e) {
        if (e instanceof Error && e.message === 'Session interrompue.') throw e
        // Manifest not written yet
      }
      if (session.exited) {
        const detail = stderrLines.slice(-2).join(' ').slice(0, 180)
        if (detail) {
          this.log?.('warn', `Télécommande Safari HLS (ffmpeg) : ${detail}`)
        }
        if (!session.info.local) {
          throw new Error('Flux indisponible auprès du fournisseur.')
        }
        throw new Error('Échec de la préparation vidéo (ffmpeg).')
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 150))
    }
    throw new Error('Délai dépassé lors de la préparation du flux Safari (ffmpeg).')
  }
}
