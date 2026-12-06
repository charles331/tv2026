import { createHash, createHmac } from 'crypto'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

export interface TizenOtaBundle {
  hash: string
  mac?: string
  css: string
  bodyHtml: string
  scripts: {
    xtream: string
    api: string
    avplay: string
    app: string
  }
}

const ROOT_START = '<!-- TV2026_ROOT_START -->'
const ROOT_END = '<!-- TV2026_ROOT_END -->'

/** Locate the tizen-app directory across dev, preview, tests, and packaged Electron builds. */
export function resolveTizenAppDir(explicitDir?: string): string | null {
  const candidates: string[] = []
  if (explicitDir) candidates.push(explicitDir)
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'tizen-app'))
  }
  candidates.push(join(process.cwd(), 'tizen-app'))
  candidates.push(join(__dirname, '../../tizen-app'))

  for (const dir of candidates) {
    if (
      existsSync(join(dir, 'index.html')) &&
      existsSync(join(dir, 'css', 'app.css')) &&
      existsSync(join(dir, 'js', 'xtream.js')) &&
      existsSync(join(dir, 'js', 'api.js')) &&
      existsSync(join(dir, 'js', 'avplay.js')) &&
      existsSync(join(dir, 'js', 'app.js'))
    ) {
      return dir
    }
  }
  return null
}

/** Extract the deterministic inner markup between the TV2026 root markers in index.html. */
export function extractTizenBodyHtml(indexHtml: string): string | null {
  const startIdx = indexHtml.indexOf(ROOT_START)
  const endIdx = indexHtml.indexOf(ROOT_END)
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return null
  return indexHtml.slice(startIdx + ROOT_START.length, endIdx).trim()
}

/** Canonical byte string hashed and HMAC-signed for a Tizen OTA bundle. */
export function canonicalTizenBundlePayload(parts: Omit<TizenOtaBundle, 'hash' | 'mac'>): string {
  return [
    parts.bodyHtml,
    parts.css,
    parts.scripts.xtream,
    parts.scripts.api,
    parts.scripts.avplay,
    parts.scripts.app
  ].join('\0')
}

/** Compute a deterministic 16-hex SHA-256 content hash for a Tizen OTA bundle. */
export function computeTizenBundleHash(parts: Omit<TizenOtaBundle, 'hash' | 'mac'>): string {
  return createHash('sha256')
    .update(canonicalTizenBundlePayload(parts))
    .digest('hex')
    .slice(0, 16)
}

/** Compute HMAC-SHA256 hex authenticating a Tizen OTA bundle against `otaKey`. */
export function signTizenOtaBundle(
  parts: Omit<TizenOtaBundle, 'hash' | 'mac'>,
  otaKey: string
): string {
  return createHmac('sha256', Buffer.from(otaKey, 'utf8'))
    .update(canonicalTizenBundlePayload(parts))
    .digest('hex')
}

function normalizeLf(s: string): string {
  return s.replace(/\r\n/g, '\n')
}

/**
 * Load the strict allowlisted Tizen 5.5 web client assets for OTA delivery over LAN.
 * Read fresh on request (<1 ms for ~60 KB) so local updates take effect immediately.
 */
export function loadTizenOtaBundle(explicitDir?: string): TizenOtaBundle | null {
  const dir = resolveTizenAppDir(explicitDir)
  if (!dir) return null
  try {
    const indexHtml = normalizeLf(readFileSync(join(dir, 'index.html'), 'utf8'))
    const bodyHtml = extractTizenBodyHtml(indexHtml)
    if (!bodyHtml) return null
    const css = normalizeLf(readFileSync(join(dir, 'css', 'app.css'), 'utf8'))
    const scripts = {
      xtream: normalizeLf(readFileSync(join(dir, 'js', 'xtream.js'), 'utf8')),
      api: normalizeLf(readFileSync(join(dir, 'js', 'api.js'), 'utf8')),
      avplay: normalizeLf(readFileSync(join(dir, 'js', 'avplay.js'), 'utf8')),
      app: normalizeLf(readFileSync(join(dir, 'js', 'app.js'), 'utf8'))
    }
    const hash = computeTizenBundleHash({ css, bodyHtml, scripts })
    return { hash, css, bodyHtml, scripts }
  } catch {
    return null
  }
}
