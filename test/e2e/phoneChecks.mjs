/**
 * Les contrôles de mise en page de la page du téléphone. Chacun rend la liste de
 * ce qui ne va pas : vide, tout va bien.
 */
/* global document, innerWidth, innerHeight, NodeFilter, getComputedStyle */

/**
 * Ce qui déborde en largeur. La page ne défile jamais de côté, ni son contenu, ni
 * une feuille ; seuls le peuvent les éléments marqués `data-scroll-x` (`Rail`, `Chips`).
 */
export function findOverflow(page) {
  // Un téléphone dézoome une page trop large : `innerWidth` grandit avec elle, d'où la largeur demandée.
  return page.evaluate((width) => {
    const found = []
    const { scrollWidth } = document.documentElement
    if (scrollWidth !== width || innerWidth !== width) {
      found.push(`la page fait ${Math.max(scrollWidth, innerWidth)} px pour un écran de ${width}`)
    }
    // Le cadre coupe ce qui dépasse : la page, elle, ne s'élargit pas.
    for (const el of document.querySelectorAll('main, [data-sheet-body]')) {
      if (el.scrollWidth > el.clientWidth) {
        const name = el.matches('main') ? 'le contenu' : 'la feuille'
        found.push(`${name} fait ${el.scrollWidth} px pour ${el.clientWidth}`)
      }
    }
    for (const el of document.body.querySelectorAll('*')) {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const { left, right } = el.getBoundingClientRect()
      if (left >= -1 && right <= width + 1) continue
      let allowed = false
      for (let up = el.parentElement; up && !allowed; up = up.parentElement) {
        allowed = 'scrollX' in up.dataset || getComputedStyle(up).textOverflow === 'ellipsis'
      }
      if (allowed) continue
      const text = el.textContent.trim().slice(0, 30)
      const name = `${el.tagName.toLowerCase()}${text && ` « ${text} »`}`
      found.push(`${name} va de ${Math.round(left)} à ${Math.round(right)} px`)
    }
    return found
  }, page.viewportSize().width)
}

/**
 * Les textes visibles qui se recouvrent : deux boîtes dessinées qui se coupent
 * de plus de 3 px (les hauteurs de ligne serrées se frôlent). On ignore un texte
 * et celui de son propre ancêtre, et la page sous une feuille ouverte. Un message
 * (`data-toast`) se compare à la feuille comme au reste.
 */
export function findOverlaps(page) {
  return page.evaluate(() => {
    const TOLERANCE = 3
    const sheet = document.querySelector('[role="dialog"]')
    const cut = (r, by) => ({
      left: Math.max(r.left, by.left),
      top: Math.max(r.top, by.top),
      right: Math.min(r.right, by.right),
      bottom: Math.min(r.bottom, by.bottom)
    })
    const empty = (r) => r.right - r.left < 1 || r.bottom - r.top < 1

    const boxes = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.data.trim()
      const parent = node.parentElement
      if (!text || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        continue
      // Ce que les ancêtres (défilement, texte coupé) laissent voir.
      let view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
      for (let el = parent; el && el !== document.body; el = el.parentElement) {
        if (getComputedStyle(el).overflow !== 'visible')
          view = cut(view, el.getBoundingClientRect())
      }
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) {
        const box = cut(rect, view)
        const covered = sheet !== null && !parent.closest('[role="dialog"], [data-toast]')
        if (!empty(box)) boxes.push({ ...box, text, parent, covered })
      }
    }

    const found = new Set()
    boxes.forEach((a, i) => {
      for (const b of boxes.slice(i + 1)) {
        if (a.parent.contains(b.parent) || b.parent.contains(a.parent) || a.covered !== b.covered)
          continue
        const shared = cut(a, b)
        if (shared.right - shared.left > TOLERANCE && shared.bottom - shared.top > TOLERANCE) {
          found.add(`« ${a.text.slice(0, 40)} » et « ${b.text.slice(0, 40)} »`)
        }
      }
    })
    return [...found]
  })
}

/**
 * Les boutons et champs visibles dont on peut toucher moins de 44 × 44 px. Ce
 * qu'un ancêtre ou l'écran coupe ne compte pas, sauf s'il suffit de défiler.
 */
export function findSmallTargets(page) {
  return page.evaluate(() => {
    const MIN = 44
    const targets = document.querySelectorAll(
      'button, a[href], input, select, textarea, [role="button"]'
    )
    /** La longueur visible sur un axe, jusqu'au premier ancêtre qui défile. */
    const reachable = (el, start, end, overflow, screen) => {
      const box = el.getBoundingClientRect()
      let from = box[start]
      let to = box[end]
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        const mode = getComputedStyle(up)[overflow]
        if (mode === 'auto' || mode === 'scroll') return to - from
        if (mode === 'visible') continue
        const clip = up.getBoundingClientRect()
        from = Math.max(from, clip[start])
        to = Math.min(to, clip[end])
      }
      return Math.min(to, screen) - Math.max(from, 0)
    }
    return [...targets]
      .filter((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map((el) => ({
        el,
        width: Math.max(0, reachable(el, 'left', 'right', 'overflowX', innerWidth)),
        height: Math.max(0, reachable(el, 'top', 'bottom', 'overflowY', innerHeight))
      }))
      .filter(({ width, height }) => width < MIN - 0.5 || height < MIN - 0.5)
      .map(({ el, width, height }) => {
        const name =
          el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30) || el.tagName
        return `« ${name} » fait ${Math.round(width)} × ${Math.round(height)}`
      })
  })
}

/** Les textes demandés qu'on ne voit pas en entier à l'écran, ou que quelque chose couvre. */
export function findHidden(page, labels) {
  return page.evaluate((wanted) => {
    const seen = (label) =>
      [...document.querySelectorAll('button, a, h1, h2, p')].some((el) => {
        if (el.textContent.trim() !== label || !el.checkVisibility({ visibilityProperty: true }))
          return false
        const r = el.getBoundingClientRect()
        const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
        if (!inside || r.width === 0 || el.scrollWidth > el.clientWidth + 1) return false
        const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)
        return top !== null && el.contains(top)
      })
    return wanted.filter((label) => !seen(label)).map((label) => `« ${label} » n’est pas visible`)
  }, labels)
}
