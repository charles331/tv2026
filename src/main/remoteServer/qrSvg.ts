/**
 * Pure ISO/IEC 18004 QR Code encoder (Byte mode, Error Correction Level M,
 * Versions 1..10, up to 213 UTF-8 bytes) rendered as a compact inline SVG.
 * Zero runtime dependencies; works 100% offline.
 */

interface VersionSpec {
  version: number
  totalData: number
  ecPerBlock: number
  g1Blocks: number
  g1Data: number
  g2Blocks: number
  g2Data: number
  align: readonly number[]
}

// ISO/IEC 18004 Table 9 (EC Level M) + Annex E (alignment pattern centers).
const VERSIONS_M: readonly VersionSpec[] = [
  { version: 1, totalData: 16, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, align: [] },
  { version: 2, totalData: 28, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, align: [6, 18] },
  { version: 3, totalData: 44, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, align: [6, 22] },
  { version: 4, totalData: 64, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, align: [6, 26] },
  { version: 5, totalData: 86, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, align: [6, 30] },
  { version: 6, totalData: 108, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, align: [6, 34] },
  { version: 7, totalData: 124, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, align: [6, 22, 38] },
  { version: 8, totalData: 154, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, align: [6, 24, 42] },
  { version: 9, totalData: 182, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, align: [6, 26, 46] },
  { version: 10, totalData: 216, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, align: [6, 28, 50] }
]

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d).
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    const factor = GF_EXP[i]!
    for (let j = 0; j < poly.length; j++) {
      next[j]! ^= poly[j]!
      next[j + 1]! ^= gfMul(poly[j]!, factor)
    }
    poly = next
  }
  return poly
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGenerator(ecCount)
  const rem = new Uint8Array(ecCount)
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!
    rem.copyWithin(0, 1)
    rem[ecCount - 1] = 0
    for (let j = 0; j < ecCount; j++) {
      rem[j]! ^= gfMul(gen[j + 1]!, factor)
    }
  }
  return rem
}

function selectVersion(byteLen: number): VersionSpec {
  for (const spec of VERSIONS_M) {
    const countBits = spec.version <= 9 ? 8 : 16
    const overheadBytes = Math.ceil((4 + countBits) / 8)
    if (byteLen + overheadBytes <= spec.totalData) return spec
  }
  throw new Error(`QR payload too long (${byteLen} bytes, max 213)`)
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = []
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1)
  }

  // Byte mode indicator (0100) + byte length
  pushBits(0b0100, 4)
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16)
  for (const b of bytes) pushBits(b, 8)

  const capacityBits = spec.totalData * 8
  const term = Math.min(4, capacityBits - bits.length)
  pushBits(0, term)
  while (bits.length % 8 !== 0) bits.push(0)

  const out = new Uint8Array(spec.totalData)
  const written = bits.length / 8
  for (let i = 0; i < written; i++) {
    let b = 0
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j]!
    out[i] = b
  }
  const padBytes = [0xec, 0x11]
  for (let i = written; i < spec.totalData; i++) {
    out[i] = padBytes[(i - written) % 2]!
  }
  return out
}

function interleaveBlocks(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0
  for (let i = 0; i < spec.g1Blocks; i++) {
    const blk = data.subarray(offset, offset + spec.g1Data)
    offset += spec.g1Data
    dataBlocks.push(blk)
    ecBlocks.push(rsRemainder(blk, spec.ecPerBlock))
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const blk = data.subarray(offset, offset + spec.g2Data)
    offset += spec.g2Data
    dataBlocks.push(blk)
    ecBlocks.push(rsRemainder(blk, spec.ecPerBlock))
  }

  const totalBlocks = dataBlocks.length
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data)
  const out = new Uint8Array(spec.totalData + totalBlocks * spec.ecPerBlock)
  let pos = 0
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out[pos++] = blk[i]!
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) {
      out[pos++] = blk[i]!
    }
  }
  return out
}

function formatBitsM(mask: number): number {
  // EC Level M = 0b00, 3-bit mask -> 5-bit value, BCH(15,5) with 0x537, XOR 0x5412.
  const data = (0b00 << 3) | (mask & 7)
  let rem = data << 10
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10)
  }
  return ((data << 10) | rem) ^ 0x5412
}

function versionBits(version: number): number {
  // BCH(18,6) with generator 0x1f25.
  let rem = version << 12
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12)
  }
  return (version << 12) | rem
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0
    case 1:
      return r % 2 === 0
    case 2:
      return c % 3 === 0
    case 3:
      return (r + c) % 3 === 0
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default:
      return false
  }
}

function placeFormat(grid: Uint8Array, size: number, mask: number): void {
  const bits = formatBitsM(mask)
  const bit = (i: number): number => (bits >>> i) & 1
  const set = (r: number, c: number, v: number): void => {
    grid[r * size + c] = v
  }
  // Copy 1 (around top-left finder)
  for (let c = 0; c <= 5; c++) set(8, c, bit(14 - c))
  set(8, 7, bit(8))
  set(8, 8, bit(7))
  set(7, 8, bit(6))
  for (let r = 5; r >= 0; r--) set(r, 8, bit(r))

  // Copy 2 (bottom-left + top-right)
  for (let i = 0; i < 7; i++) set(size - 1 - i, 8, bit(14 - i))
  set(size - 8, 8, 1) // mandatory dark module
  for (let i = 0; i < 8; i++) set(8, size - 8 + i, bit(7 - i))
}

function penaltyScore(grid: Uint8Array, size: number): number {
  let score = 0
  const at = (r: number, c: number): number => grid[r * size + c]!

  // Rule 1: 5+ same-colored modules in a row/col
  for (let r = 0; r < size; r++) {
    let runColor = at(r, 0)
    let runLen = 1
    for (let c = 1; c < size; c++) {
      if (at(r, c) === runColor) {
        runLen++
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5)
        runColor = at(r, c)
        runLen = 1
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5)
  }
  for (let c = 0; c < size; c++) {
    let runColor = at(0, c)
    let runLen = 1
    for (let r = 1; r < size; r++) {
      if (at(r, c) === runColor) {
        runLen++
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5)
        runColor = at(r, c)
        runLen = 1
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5)
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = at(r, c)
      if (v === at(r, c + 1) && v === at(r + 1, c) && v === at(r + 1, c + 1)) score += 3
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns (10111010000 or 00001011101)
  const patA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0]
  const patB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      let mA = true
      let mB = true
      for (let k = 0; k < 11; k++) {
        const v = at(r, c + k)
        if (v !== patA[k]) mA = false
        if (v !== patB[k]) mB = false
      }
      if (mA || mB) score += 40
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      let mA = true
      let mB = true
      for (let k = 0; k < 11; k++) {
        const v = at(r + k, c)
        if (v !== patA[k]) mA = false
        if (v !== patB[k]) mB = false
      }
      if (mA || mB) score += 40
    }
  }

  // Rule 4: dark/light balance
  let dark = 0
  for (let i = 0; i < grid.length; i++) dark += grid[i]!
  const pct = (dark * 100) / grid.length
  const k = Math.floor(Math.abs(pct - 50) / 5)
  score += k * 10

  return score
}

export interface QrMatrix {
  version: number
  size: number
  /** Row-major 0 (light) / 1 (dark) modules of length size * size. */
  modules: Uint8Array
}

/** Encode a UTF-8 string into an ISO/IEC 18004 QR Code matrix (EC Level M). */
export function encodeQrMatrix(text: string): QrMatrix {
  const bytes = Buffer.from(text, 'utf8')
  const spec = selectVersion(bytes.length)
  const size = 17 + spec.version * 4
  const data = encodeDataCodewords(bytes, spec)
  const stream = interleaveBlocks(data, spec)

  const base = new Uint8Array(size * size)
  const isFunc = new Uint8Array(size * size)
  const setFunc = (r: number, c: number, dark: boolean): void => {
    if (r < 0 || c < 0 || r >= size || c >= size) return
    base[r * size + c] = dark ? 1 : 0
    isFunc[r * size + c] = 1
  }

  // 3 Finder patterns + separators
  const drawFinder = (top: number, left: number): void => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const inBox = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6
        const dark =
          inBox &&
          (dy === 0 || dy === 6 || dx === 0 || dx === 6 || (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4))
        setFunc(top + dy, left + dx, dark)
      }
    }
  }
  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0)
    setFunc(i, 6, i % 2 === 0)
  }

  // Alignment patterns
  const centers = spec.align
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const skip =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0)
      if (skip) continue
      const cy = centers[i]!
      const cx = centers[j]!
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dist = Math.max(Math.abs(dy), Math.abs(dx))
          setFunc(cy + dy, cx + dx, dist !== 1)
        }
      }
    }
  }

  // Reserve format info cells (written per mask) + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunc[8 * size + i] = 1
      isFunc[i * size + 8] = 1
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8 * size + (size - 8 + i)] = 1
    isFunc[(size - 8 + i) * size + 8] = 1
  }
  setFunc(size - 8, 8, true)

  // Version information (V7+)
  if (spec.version >= 7) {
    const vBits = versionBits(spec.version)
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1
      const a = Math.floor(i / 3)
      const b = size - 11 + (i % 3)
      setFunc(a, b, dark)
      setFunc(b, a, dark)
    }
  }

  // Place interleaved codewords zig-zag
  let bitIdx = 0
  const totalBits = stream.length * 8
  let upward = true
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx
        const idx = r * size + c
        if (isFunc[idx]) continue
        let dark = 0
        if (bitIdx < totalBits) {
          const byte = stream[bitIdx >>> 3]!
          dark = (byte >>> (7 - (bitIdx & 7))) & 1
          bitIdx++
        }
        base[idx] = dark
      }
    }
    upward = !upward
  }

  // Evaluate all 8 masks and keep lowest penalty
  let bestGrid = base
  let bestScore = Number.POSITIVE_INFINITY
  for (let mask = 0; mask < 8; mask++) {
    const cand = new Uint8Array(base)
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c
        if (!isFunc[idx] && maskBit(mask, r, c)) cand[idx]! ^= 1
      }
    }
    placeFormat(cand, size, mask)
    const sc = penaltyScore(cand, size)
    if (sc < bestScore) {
      bestScore = sc
      bestGrid = cand
    }
  }

  return { version: spec.version, size, modules: bestGrid }
}

/** Render a UTF-8 string as a crisp, self-contained QR Code SVG (4-module quiet zone). */
export function renderQrSvg(text: string): string {
  const { size, modules } = encodeQrMatrix(text)
  const quiet = 4
  const full = size + quiet * 2
  const parts: string[] = []
  for (let r = 0; r < size; r++) {
    let c = 0
    while (c < size) {
      if (modules[r * size + c] === 1) {
        const start = c
        while (c < size && modules[r * size + c] === 1) c++
        const len = c - start
        parts.push(`M${start + quiet},${r + quiet}h${len}v1h-${len}z`)
      } else {
        c++
      }
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" role="img" aria-label="QR code d’appairage">` +
    `<rect width="${full}" height="${full}" fill="#ffffff"/>` +
    `<path d="${parts.join('')}" fill="#0b0d12"/>` +
    `</svg>`
  )
}
