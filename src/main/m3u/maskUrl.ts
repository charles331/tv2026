/**
 * Pure URL masking helper — no Electron imports so it is unit-testable.
 * Strips userinfo, query parameters, hash, and sensitive path segments so a
 * stored M3U/EPG URL can be recognised in Settings without revealing secrets.
 */
export function maskUrlForDisplay(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    const segments = u.pathname.split('/').filter(Boolean)
    let pathSummary = ''
    if (segments.length === 1) {
      const seg = segments[0]!
      pathSummary = seg.length > 24 ? '/…' : `/${seg}`
    } else if (segments.length > 1) {
      const last = segments[segments.length - 1]!
      pathSummary = last.length > 24 ? '/…' : `/…/${last}`
    }
    const queryHint = u.search ? '?…' : ''
    return `${u.protocol}//${u.host}${pathSummary}${queryHint}`
  } catch {
    return '***'
  }
}
