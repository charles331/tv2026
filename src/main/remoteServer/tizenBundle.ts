import { createHash } from 'crypto'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

export interface TizenOtaBundle {
  hash: string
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

/** Compute a deterministic 16-hex SHA-256 content hash for a Tizen OTA bundle. */
export function computeTizenBundleHash(parts: Omit<TizenOtaBundle, 'hash'>): string {
  return createHash('sha256')
    .update(parts.bodyHtml)
    .update('\0')
    .update(parts.css)
    .update('\0')
    .update(parts.scripts.xtream)
    .update('\0')
    .update(parts.scripts.api)
    .update('\0')
    .update(parts.scripts.avplay)
    .update('\0')
    .update(parts.scripts.app)
    .digest('hex')
    .slice(0, 16)
}

/**
 * Load the strict allowlisted Tizen 5.5 web client assets for OTA delivery over LAN.
 * Read fresh on request (<1 ms for ~60 KB) so local updates take effect immediately.
 */
export function loadTizenOtaBundle(explicitDir?: string): TizenOtaBundle | null {
  const dir = resolveTizenAppDir(explicitDir)
  if (!dir) return null
  try {
    const indexHtml = readFileSync(join(dir, 'index.html'), 'utf8')
    const bodyHtml = extractTizenBodyHtml(indexHtml)
    if (!bodyHtml) return null
    const css = readFileSync(join(dir, 'css', 'app.css'), 'utf8')
    const scripts = {
      xtream: readFileSync(join(dir, 'js', 'xtream.js'), 'utf8'),
      api: readFileSync(join(dir, 'js', 'api.js'), 'utf8'),
      avplay: readFileSync(join(dir, 'js', 'avplay.js'), 'utf8'),
      app: readFileSync(join(dir, 'js', 'app.js'), 'utf8')
    }
    const hash = computeTizenBundleHash({ css, bodyHtml, scripts })
    return { hash, css, bodyHtml, scripts }
  } catch {
    return null
  }
}
