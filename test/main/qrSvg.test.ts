import { describe, expect, it } from 'vitest'
import { encodeQrMatrix, renderQrSvg } from '@main/remoteServer/qrSvg'

describe('qrSvg (ISO/IEC 18004)', () => {
  it('encodes short text in Version 1 (21x21) with valid finder, timing and dark modules', () => {
    const qr = encodeQrMatrix('HELLO')
    expect(qr.version).toBe(1)
    expect(qr.size).toBe(21)
    expect(qr.modules.length).toBe(21 * 21)

    const at = (r: number, c: number): number => qr.modules[r * qr.size + c]!

    // 3 Finder patterns: 7x7 outer ring dark, center 3x3 dark
    for (const [top, left] of [
      [0, 0],
      [0, qr.size - 7],
      [qr.size - 7, 0]
    ] as const) {
      expect(at(top, left)).toBe(1)
      expect(at(top + 3, left + 3)).toBe(1)
      expect(at(top + 1, left + 1)).toBe(0)
      expect(at(top + 6, left + 6)).toBe(1)
    }

    // Timing patterns alternating on row 6 and col 6
    for (let i = 8; i < qr.size - 8; i++) {
      expect(at(6, i)).toBe(i % 2 === 0 ? 1 : 0)
      expect(at(i, 6)).toBe(i % 2 === 0 ? 1 : 0)
    }

    // Mandatory dark module at (4*v + 9, 8) = (size - 8, 8)
    expect(at(qr.size - 8, 8)).toBe(1)
  })

  it('encodes a typical TV2026 pairing URL into a valid multi-block version and crisp SVG', () => {
    const url = 'http://192.168.1.42:8765/pair?t=ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'
    const qr = encodeQrMatrix(url)
    expect(qr.version).toBeGreaterThanOrEqual(4)
    expect(qr.size).toBe(17 + qr.version * 4)

    const svg = renderQrSvg(url)
    const full = qr.size + 8 // 4-module quiet zone on each side
    expect(svg.startsWith('<svg ')).toBe(true)
    expect(svg).toContain(`viewBox="0 0 ${full} ${full}"`)
    expect(svg).toContain('<rect ')
    expect(svg).toContain('<path d="M')
    expect(svg.endsWith('</svg>')).toBe(true)
  })

  it('supports Version 7+ (version information blocks) for long URLs', () => {
    const longText = 'http://192.168.100.200:8765/pair?t=' + 'a'.repeat(110)
    const qr = encodeQrMatrix(longText)
    expect(qr.version).toBeGreaterThanOrEqual(7)
    expect(qr.modules.length).toBe(qr.size * qr.size)
  })

  it('throws cleanly when payload exceeds Version 10-M capacity', () => {
    expect(() => encodeQrMatrix('x'.repeat(220))).toThrow(/too long/i)
  })
})
