/** Mise en forme partagée par les écrans. */

/** Clé d'un titre : un id seul n'en est pas une. */
export function titleKey(title: { kind: string; sourceId?: string; id: number | string }): string {
  return `${title.kind}:${title.sourceId ?? ''}:${title.id}`
}

/**
 * « Suivant : S01E02 · Les Hauts Plateaux » : le numéro d'abord, car un long nom
 * de série est coupé.
 */
export function nextLabel(title: string): string {
  const [, series, episode, name] = /^(.*?)\s*\b(S\d+E\d+)\b[\s\-–—:·]*(.*)$/i.exec(title) ?? []
  const text = episode ? [episode, series, name].filter(Boolean).join(' · ') : title
  return `Suivant : ${text}`
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** `38:05`, ou `01:02:03` à partir d'une heure. */
export function fmtTime(secs: number): string {
  const total = Math.max(0, Math.floor(secs || 0))
  const h = Math.floor(total / 3600)
  const rest = `${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`
  return h > 0 ? `${pad(h)}:${rest}` : rest
}

/** `45 min`, `1h30`, ou rien si la durée est inconnue. */
export function fmtDur(secs: number | null | undefined): string {
  if (!secs || secs <= 0) return ''
  const minutes = Math.round(secs / 60)
  const h = Math.floor(minutes / 60)
  return h > 0 ? `${h}h${pad(minutes % 60)}` : `${minutes} min`
}

/** `700 Mo`, `1,5 Go`, ou rien si la taille est inconnue. */
export function fmtSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} Go`
  return `${Math.round(bytes / 1024 ** 2)} Mo`
}

/** L'heure du téléphone, `21:10`. */
export function fmtClock(epochSecs: number): string {
  const date = new Date(epochSecs * 1000)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** « Aujourd’hui, 21:10 – 22:50 », à l'heure du téléphone. */
export function fmtSlot(startSecs: number, endSecs: number, nowSecs: number): string {
  const start = new Date(startSecs * 1000)
  const now = new Date(nowSecs * 1000)
  const isDay = (offset: number): boolean =>
    start.toDateString() ===
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).toDateString()
  const day = isDay(0)
    ? 'Aujourd’hui'
    : isDay(1)
      ? 'Demain'
      : isDay(-1)
        ? 'Hier'
        : start.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
  return `${day}, ${fmtClock(startSecs)} – ${fmtClock(endSecs)}`
}

/** Sans accents, casse ni ponctuation, comme la recherche du PC. */
const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Tous les mots de `query` sont dans `text`, sans égard aux accents ni à la casse. */
export function matches(text: string, query: string): boolean {
  const hay = plain(text)
  return plain(query)
    .split(/\s+/)
    .every((word) => hay.includes(word))
}
