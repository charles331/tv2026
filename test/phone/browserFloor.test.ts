import postcss, { type AtRule, type Rule } from 'postcss'
import { build, type Rolldown } from 'vite'
import { beforeAll, describe, expect, it } from 'vitest'

/** Les fichiers construits, lus comme le ferait un iPhone sous iOS 15.0 ou un Chrome 100. */
let js = ''
let boot = ''
let css: postcss.Root
let html = ''

beforeAll(async () => {
  const { output } = (await build({
    configFile: 'vite.phone.config.ts',
    logLevel: 'error',
    build: { write: false }
  })) as Rolldown.RolldownOutput
  for (const file of output) {
    const text = String(file.type === 'chunk' ? file.code : file.source)
    if (file.fileName.startsWith('boot-')) boot = text
    else if (file.fileName.endsWith('.js')) js += text
    else if (file.fileName.endsWith('.css')) css = postcss.parse(text)
    else if (file.fileName === 'index.html') html = text
  }
}, 60_000)

/** Absents de Safari 15.0 ou de Chrome 100, et sans repli dans le code livré. */
const TOO_RECENT: [string, RegExp][] = [
  ['Object.hasOwn', /\bObject\.hasOwn\b/],
  ['Object.groupBy', /\b(Object|Map)\.groupBy\b/],
  ['structuredClone', /\bstructuredClone\b/],
  ['.at()', /\.at\(/],
  ['.findLast()', /\.findLast(Index)?\(/],
  ['copies de tableau', /\.(toSorted|toReversed|toSpliced)\(|\]\.with\(/],
  ['Array.fromAsync', /\bArray\.fromAsync\b/],
  ['Promise.withResolvers', /\bPromise\.(withResolvers|try)\b/],
  ['AbortSignal.timeout', /\bAbortSignal\.(timeout|any)\b/],
  ['throwIfAborted', /\.throwIfAborted\(/],
  ['crypto.randomUUID', /\brandomUUID\b/],
  ['requestIdleCallback', /\brequestIdleCallback\b/],
  ['Intl.Segmenter', /\bIntl\.Segmenter\b/],
  ['navigator.locks', /\bnavigator\.locks\b/],
  ['BroadcastChannel', /\bBroadcastChannel\b/],
  ['opérations d’ensembles', /\.(isSubsetOf|isSupersetOf|isDisjointFrom|symmetricDifference)\(/],
  ['.checkVisibility()', /\.checkVisibility\(/],
  ['.isWellFormed()', /\.(isWellFormed|toWellFormed)\(/],
  ['regex qui regarde en arrière', /\(\?<[=!]/],
  ['bloc static', /\bstatic\s*\{/]
]

describe('plancher : iOS 15.0 et Chrome 100', () => {
  it.each(TOO_RECENT)('JavaScript sans %s', (_name, pattern) => {
    expect(js.length).toBeGreaterThan(100_000)
    const at = js.search(pattern)
    expect(at < 0 ? '' : js.slice(Math.max(0, at - 60), at + 60)).toBe('')
  })

  it('CSS : aucune règle réservée à plus récent', () => {
    // Un @layer inconnu emporte tout ce qu'il contient : la page serait sans style.
    const names = new Set<string>()
    css.walkAtRules((rule) => void names.add(rule.name))
    expect(
      [...names].filter((name) => /^(layer|container|scope|starting-style)$/.test(name))
    ).toEqual([])
    const queries: string[] = []
    css.walkAtRules('media', (rule) => void queries.push(rule.params))
    expect(queries.length).toBeGreaterThan(3)
    expect(queries.filter((query) => /[<>]/.test(query))).toEqual([])
  })

  it('CSS : un sélecteur trop récent n’emporte pas ses voisins', () => {
    const lost: string[] = []
    css.walkRules((rule: Rule) => {
      const recent = /::backdrop|:focus-visible|:has\(|:user-(in)?valid|:popover-open|&/
      const known = rule.selectors.filter((selector) => !recent.test(selector))
      if (known.length > 0 && known.length < rule.selectors.length) lost.push(rule.selector)
    })
    expect(lost).toEqual([])
  })

  it('CSS : toute valeur trop récente suit une valeur connue', () => {
    const alone: string[] = []
    css.walkDecls((decl) => {
      if (!/color-mix\(|\b(ok)?l(ab|ch)\(|\bin oklab\b|\d[dsl]v[hw]\b/.test(decl.value)) return
      const rule = decl.parent as Rule
      for (let up: postcss.Container | undefined = rule; up; up = up.parent as postcss.Container) {
        if (up.type === 'atrule' && (up as AtRule).name === 'supports') return
      }
      const before = rule.nodes.slice(0, rule.index(decl))
      const known = before.some(
        (other) =>
          other.type === 'decl' &&
          other.prop === decl.prop &&
          !/color-mix|\b(ok)?l(ab|ch)\(|\d[dsl]v[hw]/.test(other.value)
      )
      if (!known) alone.push(`${rule.selector} { ${decl.prop}: ${decl.value} }`)
    })
    expect(alone).toEqual([])
  })

  it('CSS : les préfixes que Safari 15.0 attend', () => {
    const missing: string[] = []
    css.walkDecls(/^(appearance|user-select|backdrop-filter|mask-image)$/, (decl) => {
      const twin = (decl.parent as Rule).nodes.some(
        (other) => other.type === 'decl' && other.prop === `-webkit-${decl.prop}`
      )
      if (!twin) missing.push(`${(decl.parent as Rule).selector} { ${decl} }`)
    })
    css.walkDecls(/^(translate|rotate|scale)$/, (decl) => void missing.push(String(decl)))
    expect(missing).toEqual([])
  })

  it('le script de secours passe avant la page, et partout', () => {
    expect(html).toMatch(
      /<script src="\/phone-assets\/boot-[\w-]+\.js"><\/script>[^]*<script type="module"/
    )
    expect(html).not.toMatch(/<script(?![^>]*src=)|<style| style=/)
    expect(boot).not.toMatch(/=>|\b(const|let|class|async|await)\s|`|\?\.|\?\?|\.\.\./)
  })
})
