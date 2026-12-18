/**
 * HTTP Range (206 Partial Content) & media streaming helpers for serving local
 * Bibliothèque files and proxied provider streams to external phone players
 * such as VLC for iOS / Android.
 */
import { lookup } from 'dns/promises'
import { createReadStream } from 'fs'
import { stat } from 'fs/promises'
import type { IncomingMessage, ServerResponse } from 'http'
import { isIP } from 'net'
import { extname } from 'path'
import { scrubSecrets } from '../log/scrub'

export interface ByteRange {
  start: number
  end: number
}

const MIME_BY_EXT: Record<string, string> = {
  mkv: 'video/x-matroska',
  mp4: 'video/mp4',
  m4s: 'video/iso.segment',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  m3u8: 'application/vnd.apple.mpegurl',
  flv: 'video/x-flv',
  wmv: 'video/x-ms-wmv',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg'
}

/** Map a container extension or file path to a video Content-Type. */
export function videoMimeType(extOrPath: string): string {
  const ext = (extOrPath.includes('.') ? extname(extOrPath) : extOrPath)
    .replace(/^\.+/, '')
    .toLowerCase()
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

/** Build a safe URL filename segment (e.g. `Silo_S01E01.mkv`) so VLC displays a clean title & extension. */
export function safeUrlMediaFilename(title: string, ext: string): string {
  const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mkv'
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._ -]+/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80)
  return `${base || 'video'}.${cleanExt}`
}

/**
 * Parse a single HTTP `Range: bytes=...` header against a known total file size.
 * Returns:
 *  - `null` when no Range header is present
 *  - `'invalid'` when a Range header is malformed or unsatisfiable (→ HTTP 416)
 *  - `{ start, end }` (inclusive) when valid (→ HTTP 206)
 */
export function parseByteRange(
  rangeHeader: string | undefined,
  totalSize: number
): ByteRange | 'invalid' | null {
  if (!rangeHeader) return null
  if (totalSize <= 0) return 'invalid'
  const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
  if (!m) return 'invalid'
  const [, rawStart, rawEnd] = m
  if (!rawStart && !rawEnd) return 'invalid'

  if (!rawStart && rawEnd) {
    // Suffix range: last N bytes (`bytes=-500`)
    const suffix = Number(rawEnd)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid'
    const start = Math.max(0, totalSize - suffix)
    return { start, end: totalSize - 1 }
  }

  const start = Number(rawStart)
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) return 'invalid'

  if (!rawEnd) {
    return { start, end: totalSize - 1 }
  }
  const end = Math.min(Number(rawEnd), totalSize - 1)
  if (!Number.isSafeInteger(end) || end < start) return 'invalid'
  return { start, end }
}

const MEDIA_CSP = "default-src 'none'; sandbox"

/** Allow only safe media MIME types from upstream providers to prevent same-origin XSS on /media/*. */
export function safeMediaContentType(rawHeader: string | null | undefined, fallbackExt: string): string {
  const base = (rawHeader ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  if (
    /^(?:video|audio)\/[a-z0-9.+-]+$/.test(base) ||
    base === 'application/octet-stream' ||
    base === 'application/vnd.apple.mpegurl' ||
    base === 'application/x-mpegurl' ||
    base === 'application/dash+xml'
  ) {
    return base
  }
  return videoMimeType(fallbackExt)
}

/**
 * Stream an already-verified local media file with full HTTP `HEAD`,
 * `Accept-Ranges: bytes`, `200 OK`, `206 Partial Content` and `416` support.
 */
export async function serveLocalMediaFile(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string
): Promise<void> {
  if (req.destroyed || res.destroyed || res.writableEnded) return
  let info
  try {
    info = await stat(filePath)
  } catch {
    if (res.destroyed || res.writableEnded) return
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify({ error: 'Fichier introuvable sur le disque.' }))
    return
  }
  if (req.destroyed || res.destroyed || res.writableEnded) return
  if (!info.isFile()) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify({ error: 'Fichier invalide.' }))
    return
  }

  const totalSize = info.size
  const mime = videoMimeType(filePath)
  const parsedRange = parseByteRange(req.headers.range, totalSize)

  if (parsedRange === 'invalid') {
    res.writeHead(416, {
      'Content-Range': `bytes */${totalSize}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': MEDIA_CSP
    })
    res.end()
    return
  }

  const isHead = req.method === 'HEAD'
  if (parsedRange) {
    const length = parsedRange.end - parsedRange.start + 1
    res.writeHead(206, {
      'Content-Type': mime,
      'Content-Length': String(length),
      'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': MEDIA_CSP,
      'X-Content-Type-Options': 'nosniff'
    })
    if (isHead) {
      res.end()
      return
    }
    await pipeFileRange(filePath, parsedRange.start, parsedRange.end, res)
    return
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': String(totalSize),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': MEDIA_CSP,
    'X-Content-Type-Options': 'nosniff'
  })
  if (isHead) {
    res.end()
    return
  }
  if (totalSize === 0) {
    res.end()
    return
  }
  await pipeFileRange(filePath, 0, totalSize - 1, res)
}

function pipeFileRange(
  filePath: string,
  start: number,
  end: number,
  res: ServerResponse
): Promise<void> {
  if (res.destroyed || res.writableEnded) return Promise.resolve()
  return new Promise((resolve) => {
    const stream = createReadStream(filePath, { start, end })
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      res.off('close', finish)
      res.off('finish', finish)
      res.off('error', finish)
      stream.destroy()
      resolve()
    }
    stream.on('error', () => {
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      }
      if (!res.writableEnded && !res.destroyed) res.end()
      finish()
    })
    res.on('close', finish)
    res.on('finish', finish)
    res.on('error', finish)
    stream.pipe(res)
  })
}

export interface UpstreamProxyOptions {
  url: string
  userAgent?: string
  referrer?: string
  fallbackExt: string
  allowRange: boolean
  abortController: AbortController
  onErrorLog?: (message: string) => void
}

/**
 * Proxy an upstream IPTV HTTP(S) media stream (VOD MKV/MP4 with Range, or Live
 * MPEG-TS) directly to an external LAN player (VLC) without ever revealing the
 * provider URL or credentials to the client.
 */
const UPSTREAM_CONNECT_TIMEOUT_MS = 20_000
const MAX_UPSTREAM_REDIRECTS = 5

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (h === 'localhost' || h === '::1' || h === '::' || h === '0.0.0.0' || h.endsWith('.local')) {
    return true
  }
  if (h.startsWith('::ffff:')) {
    const mapped = h.slice('::ffff:'.length)
    // Reject IPv4-mapped IPv6 addresses (dotted-quad or hex form like ::ffff:7f00:1)
    if (mapped.includes(':')) return true
    return isPrivateOrLoopbackHost(mapped)
  }
  if (
    /^0\./.test(h) ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^192\.168\./.test(h)
  ) {
    return true
  }
  const m100 = /^100\.(\d{1,3})\./.exec(h)
  if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return true
  const m172 = /^172\.(\d{1,3})\./.exec(h)
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true
  // fc00::/7 (ULA) and fe80::/10 (link-local: fe80..febf)
  if (/^f[cd]/i.test(h) || /^fe[89ab][0-9a-f]/i.test(h)) return true
  return false
}

async function resolvesToPrivateHost(hostname: string): Promise<boolean> {
  if (isPrivateOrLoopbackHost(hostname)) return true
  const bare = hostname.replace(/^\[|\]$/g, '')
  if (isIP(bare) !== 0) return false
  try {
    const records = await lookup(bare, { all: true, verbatim: true })
    return records.some((r) => isPrivateOrLoopbackHost(r.address))
  } catch {
    return false
  }
}

export async function fetchUpstreamSafe(
  initialUrl: string,
  method: string,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<{ res: Response; cleanup: () => void }> {
  let currentUrl = initialUrl
  const initialIsPrivate = (() => {
    try {
      return isPrivateOrLoopbackHost(new URL(initialUrl).hostname)
    } catch {
      return false
    }
  })()

  for (let hop = 0; hop <= MAX_UPSTREAM_REDIRECTS; hop++) {
    const hopAbort = new AbortController()
    const onOuterAbort = (): void => hopAbort.abort()
    if (signal.aborted) {
      hopAbort.abort()
    } else {
      signal.addEventListener('abort', onOuterAbort, { once: true })
    }
    const timer = setTimeout(() => hopAbort.abort(), UPSTREAM_CONNECT_TIMEOUT_MS)
    try {
      const res = await fetch(currentUrl, {
        method,
        headers,
        redirect: 'manual',
        signal: hopAbort.signal
      })
      clearTimeout(timer)

      if (res.status >= 300 && res.status < 400) {
        signal.removeEventListener('abort', onOuterAbort)
        const loc = res.headers.get('location')
        await res.body?.cancel().catch(() => undefined)
        if (!loc || hop === MAX_UPSTREAM_REDIRECTS) {
          throw new Error(`Trop de redirections (${res.status})`)
        }
        const resolved = new URL(loc, currentUrl)
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
          throw new Error('Protocole de redirection interdit')
        }
        if (!initialIsPrivate && (await resolvesToPrivateHost(resolved.hostname))) {
          throw new Error('Redirection vers une adresse locale refusée')
        }
        currentUrl = resolved.toString()
        continue
      }
      // Keep `onOuterAbort` wired to `hopAbort` while the body streams so aborting
      // immediately tears down the upstream TCP socket (critical for 1-connection IPTV).
      return {
        res,
        cleanup: () => signal.removeEventListener('abort', onOuterAbort)
      }
    } catch (e) {
      clearTimeout(timer)
      signal.removeEventListener('abort', onOuterAbort)
      throw e
    }
  }
  throw new Error('Redirections épuisées')
}

export async function proxyUpstreamMedia(
  req: IncomingMessage,
  res: ServerResponse,
  opts: UpstreamProxyOptions
): Promise<void> {
  const { abortController } = opts
  if (req.destroyed || res.destroyed || res.writableEnded || abortController.signal.aborted) {
    return
  }
  const onResClose = (): void => {
    if (!res.writableEnded) abortController.abort()
  }
  const onReqAborted = (): void => {
    abortController.abort()
  }
  res.on('close', onResClose)
  req.on('aborted', onReqAborted)

  let cleanupUpstreamAbort: (() => void) | null = null
  try {
    const headers: Record<string, string> = {
      'user-agent': opts.userAgent || 'tv2026',
      accept: '*/*'
    }
    if (opts.referrer) headers.referer = opts.referrer
    if (opts.allowRange && typeof req.headers.range === 'string') {
      const range = req.headers.range.trim()
      if (/^bytes=[0-9, -]+$/i.test(range)) {
        headers.range = range
      }
    }

    let upstream: Response
    try {
      const fetched = await fetchUpstreamSafe(
        opts.url,
        req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers,
        abortController.signal
      )
      upstream = fetched.res
      cleanupUpstreamAbort = fetched.cleanup
    } catch (e) {
      if (abortController.signal.aborted || res.destroyed || res.writableEnded) return
      opts.onErrorLog?.(scrubSecrets((e as Error).message || 'erreur réseau'))
      if (!res.headersSent) {
        res.writeHead(502, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        })
        res.end(JSON.stringify({ error: 'Flux indisponible auprès du fournisseur.' }))
      }
      return
    }

    if (abortController.signal.aborted || res.destroyed || res.writableEnded) {
      await upstream.body?.cancel().catch(() => undefined)
      return
    }

    if (upstream.status === 416) {
      await upstream.body?.cancel().catch(() => undefined)
      const out: Record<string, string> = {
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': MEDIA_CSP
      }
      const cr = upstream.headers.get('content-range')?.trim()
      if (cr && /^bytes (?:\d+-\d+\/(?:\d+|\*)|\*\/\d+)$/i.test(cr)) {
        out['Content-Range'] = cr
      }
      res.writeHead(416, out)
      res.end()
      return
    }

    if (upstream.status !== 200 && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => undefined)
      opts.onErrorLog?.(`HTTP ${upstream.status} du fournisseur`)
      const status = upstream.status === 404 ? 404 : 502
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      })
      res.end(JSON.stringify({ error: 'Flux indisponible auprès du fournisseur.' }))
      return
    }

    const rawAcceptRanges = upstream.headers.get('accept-ranges')?.trim().toLowerCase()
    const safeAcceptRanges = opts.allowRange
      ? rawAcceptRanges === 'none'
        ? 'none'
        : 'bytes'
      : 'none'

    const outHeaders: Record<string, string> = {
      'Content-Type': safeMediaContentType(upstream.headers.get('content-type'), opts.fallbackExt),
      'Accept-Ranges': safeAcceptRanges,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': MEDIA_CSP,
      'X-Content-Type-Options': 'nosniff'
    }
    const contentLength = upstream.headers.get('content-length')?.trim()
    if (contentLength && /^\d+$/.test(contentLength)) {
      outHeaders['Content-Length'] = contentLength
    }
    const contentRange = upstream.headers.get('content-range')?.trim()
    if (contentRange && /^bytes \d+-\d+\/(?:\d+|\*)$/i.test(contentRange)) {
      outHeaders['Content-Range'] = contentRange
    }

    res.writeHead(upstream.status, outHeaders)

    if (req.method === 'HEAD' || !upstream.body) {
      await upstream.body?.cancel().catch(() => undefined)
      res.end()
      return
    }

    const reader = upstream.body.getReader()
    let finishedNormally = false
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) {
          finishedNormally = true
          break
        }
        if (!value || value.length === 0) continue
        if (res.destroyed || res.writableEnded || abortController.signal.aborted) {
          abortController.abort()
          break
        }
        if (!res.write(value)) {
          await new Promise<void>((resolve) => {
            const onDone = (): void => {
              res.off('drain', onDone)
              res.off('close', onDone)
              res.off('error', onDone)
              abortController.signal.removeEventListener('abort', onDone)
              resolve()
            }
            if (abortController.signal.aborted || res.destroyed || res.writableEnded) {
              resolve()
              return
            }
            res.once('drain', onDone)
            res.once('close', onDone)
            res.once('error', onDone)
            abortController.signal.addEventListener('abort', onDone, { once: true })
          })
          if (abortController.signal.aborted || res.destroyed || res.writableEnded) break
        }
      }
    } catch (e) {
      if (!abortController.signal.aborted && !res.destroyed && !res.writableEnded) {
        opts.onErrorLog?.(scrubSecrets((e as Error).message || 'erreur lecture flux'))
      }
    } finally {
      cleanupUpstreamAbort?.()
      if (!finishedNormally) {
        await reader.cancel().catch(() => undefined)
      }
      reader.releaseLock()
      if (abortController.signal.aborted && !res.writableEnded && !res.destroyed) {
        res.destroy()
      } else if (!res.writableEnded && !res.destroyed) {
        res.end()
      }
    }
  } finally {
    cleanupUpstreamAbort?.()
    res.off('close', onResClose)
    req.off('aborted', onReqAborted)
  }
}
