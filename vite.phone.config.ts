import { readFileSync } from 'fs'
import { resolve } from 'path'
import tailwind from '@tailwindcss/postcss'
import type { Plugin as PostcssPlugin } from 'postcss'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Le plancher de la page, dit dans le README. `browserFloor.test.ts` le vérifie sur les fichiers construits. */
const FLOOR = ['ios15.0', 'safari15.0', 'chrome100']

/**
 * Tailwind 4 vise Safari 16.4 : ce que `cssTarget` ne sait pas traduire.
 * - `@layer`, que Safari 15.0 ignore avec tout son contenu. Les couches sortent déjà
 *   dans leur ordre, et une classe l'emporte sur une balise : l'ordre du fichier suffit.
 * - `::backdrop` (15.4), qui fait ignorer toute la liste de sélecteurs. La page n'en a pas.
 * - `in oklab` dans un dégradé, qui le fait disparaître.
 */
const olderBrowsers: PostcssPlugin = {
  postcssPlugin: 'zapp-older-browsers',
  OnceExit(root) {
    root.walkAtRules('layer', (layer) => {
      if (layer.nodes) layer.replaceWith(layer.nodes)
      else layer.remove()
    })
    root.walkRules(/::backdrop/, (rule) => {
      rule.selectors = rule.selectors.filter((selector) => !selector.includes('::backdrop'))
    })
    root.walkDecls('--tw-gradient-position', (decl) => {
      decl.value = decl.value.replace(/ in oklab$/, '')
    })
  }
}

/** `boot.js`, servi tel quel et avant la page : il dit quand elle ne démarre pas. */
function bootScript(): Plugin {
  let base = '/'
  return {
    name: 'zapp-boot',
    apply: 'build',
    configResolved(config) {
      base = config.base
    },
    buildStart() {
      const source = readFileSync(resolve('src/phone/boot.js'), 'utf8')
      this.emitFile({ type: 'asset', name: 'boot.js', source })
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const file = Object.keys(bundle ?? {}).find((name) => /^boot-[\w-]+\.js$/.test(name))
        if (!file) throw new Error('boot.js manque aux fichiers construits')
        return [{ tag: 'script', attrs: { src: base + file }, injectTo: 'head-prepend' }]
      }
    }
  }
}

/** La page « Zapp » du téléphone, servie par RemoteServer depuis `out/phone`. */
export default defineConfig({
  root: 'src/phone',
  base: '/phone-assets/',
  resolve: {
    alias: {
      '@phone': resolve('src/phone'),
      '@shared': resolve('src/shared'),
      '@renderer': resolve('src/renderer/src')
    }
  },
  plugins: [react(), bootScript()],
  css: { postcss: { plugins: [tailwind(), olderBrowsers] } },
  build: {
    target: FLOOR,
    cssTarget: FLOOR,
    outDir: resolve('out/phone'),
    emptyOutDir: true,
    // À plat, et rien en ligne : la CSP n'autorise que 'self'.
    assetsDir: '',
    assetsInlineLimit: 0
  }
})
