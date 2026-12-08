import { inflateSync } from 'node:zlib'

/**
 * PNG subset decoding for screenshot assertions, plus the two comparisons built on it.
 *
 * Playwright screenshots are encoded, and adding an image dependency for test-only pixel
 * counting is worse than this file: Chromium always writes 8-bit RGB or RGBA,
 * non-interlaced, so only those paths are implemented and anything else throws loudly
 * rather than miscounting quietly.
 */
export interface DecodedPng {
  width: number
  height: number
  /** Row-major luminance, one entry per pixel. */
  luminance: Float64Array
}

export const decodePngLuminance = (png: Buffer): DecodedPng => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const signature = png.subarray(0, 8)
  const expected = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  if (!signature.equals(expected)) throw new Error('not a PNG')
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  const chunks: Buffer[] = []
  while (offset < png.length) {
    const length = view.getUint32(offset)
    const type = png.subarray(offset + 4, offset + 8).toString('ascii')
    const data = png.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8)
      height = view.getUint32(offset + 12)
      bitDepth = data[8]
      colorType = data[9]
      interlace = data[12]
    } else if (type === 'IDAT') {
      chunks.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset += 12 + length
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2) || interlace !== 0 || width === 0 || height === 0) {
    throw new Error(`unsupported PNG: depth=${bitDepth} color=${colorType} interlace=${interlace}`)
  }
  const channels = colorType === 6 ? 4 : 3
  const inflated = inflateSync(Buffer.concat(chunks))
  const stride = width * channels
  const luminance = new Float64Array(width * height)
  let position = 0
  const previous = Buffer.alloc(stride)
  for (let row = 0; row < height; row += 1) {
    const filter = inflated[position]
    position += 1
    const line = inflated.subarray(position, position + stride)
    position += stride
    const recon = Buffer.alloc(stride)
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? recon[i - channels] : 0
      const b = previous[i] ?? 0
      const c = i >= channels ? (previous[i - channels] ?? 0) : 0
      let value = line[i]
      if (filter === 1) value = (value + a) & 0xff
      else if (filter === 2) value = (value + b) & 0xff
      else if (filter === 3) value = (value + ((a + b) >> 1)) & 0xff
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        const predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
        value = (value + predictor) & 0xff
      }
      recon[i] = value
    }
    for (let x = 0; x < width; x += 1) {
      luminance[row * width + x] =
        (recon[x * channels] + recon[x * channels + 1] + recon[x * channels + 2]) / 3
    }
    recon.copy(previous)
  }
  return { width, height, luminance }
}

export const countBrightPixels = (png: Buffer, luminanceAtLeast: number): number => {
  return sumLuminance(png, luminanceAtLeast).count
}

export const sumLuminance = (png: Buffer, luminanceAtLeast: number): { sum: number; count: number } => {
  const { luminance } = decodePngLuminance(png)
  let sum = 0
  let count = 0
  for (let i = 0; i < luminance.length; i += 1) {
    if (luminance[i] >= luminanceAtLeast) {
      sum += luminance[i]
      count += 1
    }
  }
  return { sum, count }
}

/**
 * Changed light between two screenshots of the same scene.
 *
 * Static background cancels exactly -- same tiles, same chrome, same viewport -- leaving
 * whatever moved between the frames, which on a running map is the advected trails (and
 * essentially nothing else). Wider trails repaint more pixels per unit of motion, so this
 * scales with width where a single frame's brightness saturates. Both shots must be the
 * same size; anything else is a test bug, and it throws rather than comparing across
 * different clip rectangles.
 */
export const changedLuminance = (before: Buffer, after: Buffer): number => {
  const first = decodePngLuminance(before)
  const second = decodePngLuminance(after)
  if (first.width !== second.width || first.height !== second.height) {
    throw new Error('screenshot sizes differ')
  }
  let total = 0
  for (let i = 0; i < first.luminance.length; i += 1) {
    total += Math.abs(second.luminance[i] - first.luminance[i])
  }
  return total
}
