#!/usr/bin/env node
/**
 * Packages tizen-app/ into an unsigned Samsung Tizen Web Widget (.wgt).
 *
 * A Tizen .wgt file is a standard ZIP archive (Deflate/Store) with config.xml
 * at its root. Before installing on a real Samsung TV, sign this package with
 * your Samsung Author + Distributor certificate using Tizen Studio or `tizen package`.
 *
 * Zero external npm dependencies — uses Node's built-in zlib.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const APP_DIR = __dirname
const DIST_DIR = path.join(APP_DIR, 'dist')
const OUT_FILE = path.join(DIST_DIR, 'TV2026.wgt')

const REQUIRED_FILES = [
  'config.xml',
  'icon.png',
  'index.html',
  'css/app.css',
  'js/loader.js',
  'js/xtream.js',
  'js/api.js',
  'js/avplay.js',
  'js/app.js'
]

const ROOT_START = '<!-- TV2026_ROOT_START -->'
const ROOT_END = '<!-- TV2026_ROOT_END -->'

// Precomputed IEEE 802.3 CRC-32 lookup table
const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC_TABLE[i] = c >>> 0
}

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function toDosDateTime(date) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()))
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  return { dosDate, dosTime }
}

/**
 * Build a standards-compliant ZIP buffer from { name, data, mtime } entries.
 */
export function buildZipBuffer(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8')
    const raw = entry.data
    const crc = crc32(raw)
    const { dosDate, dosTime } = toDosDateTime(entry.mtime || new Date())

    // Store PNGs uncompressed; deflate text/XML/CSS/JS
    const isAlreadyCompressed = /\.png$/i.test(entry.name)
    const compressed = isAlreadyCompressed ? raw : zlib.deflateRawSync(raw, { level: 9 })
    const method = isAlreadyCompressed ? 0 : 8

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0) // signature
    localHeader.writeUInt16LE(20, 4) // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6) // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8)
    localHeader.writeUInt16LE(dosTime, 10)
    localHeader.writeUInt16LE(dosDate, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(raw.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28) // extra len

    localParts.push(localHeader, nameBuf, compressed)

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0) // signature
    centralHeader.writeUInt16LE(20, 4) // version made by
    centralHeader.writeUInt16LE(20, 6) // version needed
    centralHeader.writeUInt16LE(0x0800, 8) // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt16LE(dosTime, 12)
    centralHeader.writeUInt16LE(dosDate, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(raw.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30) // extra len
    centralHeader.writeUInt16LE(0, 32) // comment len
    centralHeader.writeUInt16LE(0, 34) // disk number
    centralHeader.writeUInt16LE(0, 36) // internal attrs
    centralHeader.writeUInt32LE(0, 38) // external attrs
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + compressed.length
  }

  const centralDir = Buffer.concat(centralParts)

  // End of Central Directory record (22 bytes)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4) // disk
  eocd.writeUInt16LE(0, 6) // start disk
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20) // comment len

  return Buffer.concat([...localParts, centralDir, eocd])
}

/**
 * Strip strings and comments before checking for post-ES2017 operators so string literals
 * like 'foo??' don't trigger false positives.
 */
function stripStringsAndComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
}

export function validateTizenApp(appDir = APP_DIR) {
  const entries = []

  for (const rel of REQUIRED_FILES) {
    const abs = path.join(appDir, rel)
    let fd
    try {
      fd = fs.openSync(abs, 'r')
    } catch {
      throw new Error(`Fichier Tizen manquant : ${rel}`)
    }
    let stat
    let data
    try {
      stat = fs.fstatSync(fd)
      data = fs.readFileSync(fd)
    } finally {
      fs.closeSync(fd)
    }

    if (rel === 'icon.png') {
      const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      if (data.length < 8 || !data.subarray(0, 8).equals(pngSig)) {
        throw new Error('icon.png n’est pas un fichier PNG valide.')
      }
    }

    if (rel === 'config.xml') {
      const xml = data.toString('utf8')
      if (!xml.includes('<tizen:application') || !xml.includes('<content src="index.html"')) {
        throw new Error('config.xml invalide (tizen:application ou content src manquant).')
      }
    }

    if (rel.endsWith('.css')) {
      const css = data.toString('utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      // Chromium 69 (Samsung Tizen 5.5) does NOT support `gap` on Flexbox (added in Chromium 84).
      // Use `grid-gap` on CSS Grid or explicit margins on Flex children instead.
      const flexBlockRegex = /\{[^}]*display\s*:\s*flex\b[^}]*\}/gi
      for (const block of css.match(flexBlockRegex) || []) {
        if (/(?:^|[;\s{])gap\s*:/i.test(block)) {
          throw new Error(
            `${rel} utilise 'gap:' sur display:flex (incompatible Tizen 5.5 / Chromium 69). Utilisez des marges ou display:grid + grid-gap.`
          )
        }
      }
      // Before Chromium 94, `outline` ignores border-radius: square ring around round buttons.
      if (/(?:^|[;\s{])outline(?:-(?:style|width|color))?\s*:(?!\s*(?:none|0)\s*(?:!important\s*)?[;}])/i.test(css)) {
        throw new Error(
          `${rel} utilise 'outline:' (cadre carré avant Chromium 94, donc sur les TV Samsung jusqu’à Tizen 6.5). Utilisez box-shadow.`
        )
      }
    }

    if (rel.endsWith('.js')) {
      const src = data.toString('utf8')
      // Verify valid JS syntax via Node VM parser
      new vm.Script(src, { filename: rel })
      // Verify strict ES2017 compatibility for Samsung Tizen 5.5 (Chromium 69)
      const stripped = stripStringsAndComments(src)
      if (/\?\./.test(stripped)) {
        throw new Error(`${rel} utilise l’opérateur ES2020 '?.' incompatible avec Tizen 5.5 (Chromium 69).`)
      }
      if (/\?\?/.test(stripped)) {
        throw new Error(`${rel} utilise l’opérateur ES2020 '??' incompatible avec Tizen 5.5 (Chromium 69).`)
      }
      if (/\.replaceAll\s*\(/.test(stripped)) {
        throw new Error(`${rel} utilise String.prototype.replaceAll (ES2021) incompatible avec Tizen 5.5.`)
      }
      if (/catch\s*\{/.test(stripped)) {
        throw new Error(`${rel} utilise optional catch binding (ES2019) incompatible avec Tizen 5.5.`)
      }
    }

    entries.push({ name: rel, data, mtime: stat.mtime })
  }

  // Compute deterministic OTA content hash matching src/main/remoteServer/tizenBundle.ts (LF-normalized)
  const normLf = (s) => String(s || '').replace(/\r\n/g, '\n')
  const byName = new Map(entries.map((e) => [e.name, normLf(e.data.toString('utf8'))]))
  const idxHtml = byName.get('index.html') || ''
  const sIdx = idxHtml.indexOf(ROOT_START)
  const eIdx = idxHtml.indexOf(ROOT_END)
  if (sIdx === -1 || eIdx === -1 || eIdx <= sIdx) {
    throw new Error('index.html ne contient pas les marqueurs TV2026_ROOT_START / TV2026_ROOT_END.')
  }
  const bodyHtml = idxHtml.slice(sIdx + ROOT_START.length, eIdx).trim()
  const embeddedHash = crypto
    .createHash('sha256')
    .update(bodyHtml)
    .update('\0')
    .update(byName.get('css/app.css') || '')
    .update('\0')
    .update(byName.get('js/xtream.js') || '')
    .update('\0')
    .update(byName.get('js/api.js') || '')
    .update('\0')
    .update(byName.get('js/avplay.js') || '')
    .update('\0')
    .update(byName.get('js/app.js') || '')
    .digest('hex')
    .slice(0, 16)

  for (const entry of entries) {
    if (entry.name === 'js/loader.js') {
      const rawLoader = entry.data.toString('utf8')
      if (!rawLoader.includes('__TV2026_EMBEDDED_HASH__')) {
        throw new Error('js/loader.js ne contient pas le marqueur __TV2026_EMBEDDED_HASH__.')
      }
      const stamped = rawLoader.replace('__TV2026_EMBEDDED_HASH__', embeddedHash)
      entry.data = Buffer.from(stamped, 'utf8')
    }
  }

  return entries
}

export function stageTizenApp(stageDir, appDir = APP_DIR) {
  const entries = validateTizenApp(appDir)
  fs.mkdirSync(stageDir, { recursive: true })
  for (const entry of entries) {
    const dest = path.join(stageDir, entry.name)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, entry.data)
  }
  return { stageDir, fileCount: entries.length }
}

export function buildWgt(appDir = APP_DIR, outFile = OUT_FILE) {
  const entries = validateTizenApp(appDir)
  const zipBuf = buildZipBuffer(entries)
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, zipBuf)
  return { outFile, sizeBytes: zipBuf.length, fileCount: entries.length }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const stageIdx = process.argv.indexOf('--stage-dir')
  if (stageIdx !== -1) {
    const stageTarget = process.argv[stageIdx + 1]
    if (!stageTarget) {
      throw new Error('Usage : node tizen-app/build-wgt.mjs --stage-dir <repertoire>')
    }
    const staged = stageTizenApp(path.resolve(stageTarget))
    console.log(`[tizen:stage] Dossier prêt (hash OTA injecté) : ${staged.stageDir} (${staged.fileCount} fichiers)`)
  } else {
    const res = buildWgt()
    console.log(
      `[tizen:package] Paquet généré : ${res.outFile} (${res.fileCount} fichiers, ${(res.sizeBytes / 1024).toFixed(1)} Ko)`
    )
    console.log(
      '[tizen:package] Étape suivante : signez et installez ce .wgt sur votre TV Samsung (voir docs/samsung-tizen-install.md).'
    )
  }
}
