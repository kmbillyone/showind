/**
 * Parse the Hong Kong Observatory radar KML into the document the map reads.
 *
 * This is a port of `pipeline/radar.py`; the two parsers deliberately agree about the
 * quirks in HKO's feed:
 *
 * - `<when>` is written with the HKT clock but a `Z` suffix, so the filename timestamp is
 *   authoritative and `<when>` is only a fallback.
 * - Some KML files write `east` and `west` the wrong way round. The image is a normal
 *   north-up rectangle, so the min/max pair is the one that matches the geography.
 * - The file names carry HKT; the radar document reports UTC.
 */

export interface RadarBounds {
  west: number
  south: number
  east: number
  north: number
}

export interface ParsedRadarFrame {
  validTime: string
  sourceUrl: string
  filename: string
}

export interface ParsedRadarProduct {
  rangeKm: number
  bounds: RadarBounds
  frames: ParsedRadarFrame[]
}

export interface RadarDocumentFrame {
  validTime: string
  url: string
}

export interface RadarDocumentProduct {
  id: string
  rangeKm: number
  cadenceMinutes: number
  bounds: RadarBounds
  frames: RadarDocumentFrame[]
}

export interface RadarDocument {
  schemaVersion: 1
  generatedAt: string
  products: RadarDocumentProduct[]
}

const HKT_OFFSET_MS = 8 * 60 * 60 * 1000
const FILENAME_TIME = /(\d{14})_rad_(\d{3})k?\.png$/i

const elementText = (block: string, tag: string): string | null => {
  const match = new RegExp(`<${tag}>\\s*([^<]+?)\\s*</${tag}>`, 'i').exec(block)
  return match?.[1]?.trim() ?? null
}

const numberOrNull = (value: string | null): number | null => {
  if (value === null) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const parseHktStamp = (stamp: string): Date | null => {
  if (!/^\d{14}$/.test(stamp)) return null
  const year = Number(stamp.slice(0, 4))
  const month = Number(stamp.slice(4, 6))
  const day = Number(stamp.slice(6, 8))
  const hour = Number(stamp.slice(8, 10))
  const minute = Number(stamp.slice(10, 12))
  const second = Number(stamp.slice(12, 14))
  const utc = Date.UTC(year, month - 1, day, hour, minute, second)
  if (!Number.isFinite(utc)) return null
  return new Date(utc - HKT_OFFSET_MS)
}

const parseWhen = (value: string | null): Date | null => {
  if (!value) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed) : null
}

const latLonBox = (block: string): RadarBounds | null => {
  const box = /<LatLonBox>([\s\S]*?)<\/LatLonBox>/i.exec(block)
  if (!box) return null
  const west = numberOrNull(elementText(box[1], 'west'))
  const east = numberOrNull(elementText(box[1], 'east'))
  const south = numberOrNull(elementText(box[1], 'south'))
  const north = numberOrNull(elementText(box[1], 'north'))
  if (west === null || east === null || south === null || north === null) return null
  return {
    west: Math.min(west, east),
    east: Math.max(west, east),
    south: Math.min(south, north),
    north: Math.max(south, north),
  }
}

export const parseHkoKml = (
  text: string,
  options: { kmlUrl: string; rangeKm: number },
): ParsedRadarProduct | null => {
  const frames: ParsedRadarFrame[] = []
  let bounds: RadarBounds | null = null

  for (const match of text.matchAll(/<GroundOverlay>([\s\S]*?)<\/GroundOverlay>/gi)) {
    const block = match[1]
    const icon = /<Icon>([\s\S]*?)<\/Icon>/i.exec(block)
    if (!icon) continue
    const href = elementText(icon[1], 'href')
    if (!href) continue

    const frameBounds = latLonBox(block)
    if (frameBounds && bounds === null) bounds = frameBounds

    const filename = href.split('/').pop() ?? ''
    const stamp = FILENAME_TIME.exec(filename)?.[1]
    const validTime = stamp ? parseHktStamp(stamp) : parseWhen(elementText(block, 'when'))
    if (!validTime) continue

    frames.push({
      validTime: validTime.toISOString(),
      sourceUrl: new URL(href, options.kmlUrl).toString(),
      filename,
    })
  }

  if (frames.length === 0 || bounds === null) return null

  frames.sort((left, right) => Date.parse(left.validTime) - Date.parse(right.validTime))
  const unique = new Map<number, ParsedRadarFrame>()
  for (const frame of frames) unique.set(Date.parse(frame.validTime), frame)

  return {
    rangeKm: options.rangeKm,
    bounds,
    frames: [...unique.entries()].sort(([left], [right]) => left - right).map(([, frame]) => frame),
  }
}

export const frameKey = (rangeKm: number, filename: string): string =>
  `radar/frames/hko-${rangeKm}/${filename}`

export const frameTimestamp = (filename: string): Date | null => {
  const stamp = FILENAME_TIME.exec(filename)?.[1]
  return stamp ? parseHktStamp(stamp) : null
}

export const toDocumentProduct = (product: ParsedRadarProduct): RadarDocumentProduct => ({
  id: `hko-radar-${String(product.rangeKm).padStart(3, '0')}`,
  rangeKm: product.rangeKm,
  cadenceMinutes: 6,
  bounds: product.bounds,
  frames: product.frames.map((frame) => ({
    validTime: frame.validTime,
    url: `frames/hko-${product.rangeKm}/${frame.filename}`,
  })),
})

export const buildRadarDocument = (
  products: RadarDocumentProduct[],
  generatedAt: Date = new Date(),
): RadarDocument => ({
  schemaVersion: 1,
  generatedAt: generatedAt.toISOString(),
  products: [...products].sort((left, right) => right.rangeKm - left.rangeKm),
})
