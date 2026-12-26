/* global URL, process, console */
/**
 * Regénère les icônes Zapp du téléphone à partir de `docs/brand/zapp-logo.svg` :
 *
 *   node scripts/build-phone-icons.mjs
 *
 * Écrit `src/main/remoteServer/iconPng.ts` (l'icône de la barre des tâches du PC,
 * `DESKTOP_TRAY_ICON_PNG`, est reprise telle quelle) et reporte la nouvelle adresse
 * versionnée dans `src/phone/index.html`. Utilise le navigateur de Playwright,
 * déjà là pour les essais : rien de plus à l'exécution de l'app.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const LOGO = join(ROOT, 'docs/brand/zapp-logo.svg')
const OUT = join(ROOT, 'src/main/remoteServer/iconPng.ts')
const PHONE_HTML = join(ROOT, 'src/phone/index.html')

// iOS et Android découpent eux-mêmes les coins : le fond va jusqu'aux bords.
const fullBleed = readFileSync(LOGO, 'utf8').replace(' rx="116"', '')
// Icône « maskable » : le dessin tient dans le disque de rayon 40 % qu'Android garde.
const maskable = fullBleed
  .replace(
    /(<rect [^>]*\/>)/,
    '$1<g transform="translate(256 256) scale(0.74) translate(-256 -256)">'
  )
  .replace('</svg>', '</g></svg>')

/** La version attendue par Playwright, sinon la dernière déjà en cache. */
function browserPath() {
  if (existsSync(chromium.executablePath())) return undefined
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache/ms-playwright')
  return (existsSync(cache) ? readdirSync(cache) : [])
    .filter((dir) => dir.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((dir) => join(cache, dir, 'chrome-headless-shell-linux64/chrome-headless-shell'))
    .find(existsSync)
}

const tray = /DESKTOP_TRAY_ICON_PNG = Buffer\.from\(\s*'([^']+)'/.exec(
  readFileSync(OUT, 'utf8')
)?.[1]
if (!tray) throw new Error('DESKTOP_TRAY_ICON_PNG introuvable dans iconPng.ts')

const browser = await chromium.launch({ headless: true, executablePath: browserPath() })
async function render(svg, size) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  const sized = svg.replace('width="512" height="512"', `width="${size}" height="${size}"`)
  await page.setContent(`<body style="margin:0">${sized}</body>`)
  // Sans `omitBackground`, Chromium écrit un PNG RVB : aucune transparence.
  const png = await page.screenshot()
  await page.close()
  return png
}
let touch, any, mask
try {
  touch = await render(fullBleed, 180)
  any = await render(fullBleed, 512)
  mask = await render(maskable, 512)
} finally {
  await browser.close()
}

const version = createHash('sha256')
  .update(touch)
  .update(any)
  .update(mask)
  .digest('hex')
  .slice(0, 8)
const png = (name, base64) => `export const ${name} = Buffer.from(\n  '${base64}',\n  'base64'\n)\n`
const url = (name, path) => `export const ${name} = '${path}?v=${version}'\n`

writeFileSync(
  OUT,
  `/**
 * Icônes PNG opaques, à fond perdu. Fichier écrit par \`scripts/build-phone-icons.mjs\`.
 * Les adresses portent une version : un téléphone ne garde pas l'ancienne image en cache.
 */
${url('APPLE_TOUCH_ICON_URL', '/apple-touch-icon.png')}${url('PWA_ICON_512_URL', '/icon-512.png')}${url('PWA_ICON_MASKABLE_URL', '/icon-maskable-512.png')}
/** Zapp, écran d'accueil iOS (180 px). */
${png('APPLE_TOUCH_ICON_180_PNG', touch.toString('base64'))}
/** Zapp, manifeste (512 px). */
${png('PWA_ICON_512_PNG', any.toString('base64'))}
/** Zapp, manifeste Android « maskable » (512 px, dessin dans la zone sûre). */
${png('PWA_ICON_MASKABLE_512_PNG', mask.toString('base64'))}
/** L'app PC garde son icône TV2026 (barre des tâches). */
${png('DESKTOP_TRAY_ICON_PNG', tray)}`
)
writeFileSync(
  PHONE_HTML,
  readFileSync(PHONE_HTML, 'utf8').replace(
    /href="\/apple-touch-icon\.png[^"]*"/,
    `href="/apple-touch-icon.png?v=${version}"`
  )
)
console.log(`Icônes écrites, version ${version}.`)
