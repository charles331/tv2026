/**
 * Sanitize external metadata before sending it to phones on the LAN.
 * Guarantees no provider credentials or non-HTTP schemes leak to the mobile UI.
 */

export function sanitizeRemoteImage(
  url: string | null | undefined,
  forbidden: readonly string[] = []
): string | null {
  if (!url || typeof url !== 'string') return null
  const trimmed = url.trim()
  if (!/^https?:\/\//i.test(trimmed)) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.username || parsed.password) return null
  } catch {
    return null
  }
  for (const secret of forbidden) {
    if (!secret || secret.length < 3) continue
    if (trimmed.includes(secret)) return null
    const encoded = encodeURIComponent(secret)
    if (encoded !== secret && trimmed.includes(encoded)) return null
  }
  return trimmed
}

/** Normalize a rating: 0 or invalid values become null so UI hides empty stars. */
export function cleanRating(rating: number | null | undefined): number | null {
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) return null
  return Math.round(rating * 10) / 10
}
