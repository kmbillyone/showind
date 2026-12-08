import type { FeatureCollection, LineString } from 'geojson'

/**
 * Contour geometry published beside a run.
 *
 * The pipeline generates one simplified GeoJSON FeatureCollection per lead time and
 * field, plus this small index. The app reads the index, fetches the file for the layer
 * and hour on screen, and hands the geometry straight to MapLibre; there is no sampling,
 * field smoothing or marching squares on the main thread.
 *
 * The index is optional. A run published before the product existed has no `contours`
 * key, and a run whose contour step failed publishes without one. Absence means no
 * contour layer, not a reason to trace one in the browser. The per-field metadata carries
 * the interval and range so the artifact and the scale it was drawn at stay together.
 */
export interface ContourFieldSpec {
  interval: number
  min: number
  max: number
  ridge?: number
  majorInterval?: number
}

/** One contour file, with the integrity metadata the pipeline publishes for it. */
export interface ContourFile {
  url: string
  bytes?: number
  sha256?: string
}

export interface ContourFrame {
  offsetHours: number
  validTime?: string
  fields: Record<string, ContourFile>
}

export interface ContourDocument {
  schemaVersion?: number
  runTime?: string
  source?: string
  updatedAt?: string
  fields?: Record<string, ContourFieldSpec>
  frames?: ContourFrame[]
}

export type ContourCollection = FeatureCollection<
  LineString,
  { level: number; ridge: boolean }
>

export interface ContourStats {
  count: number
  ridgeCount: number
  levels: number[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isFieldSpec = (value: unknown): value is ContourFieldSpec => {
  if (!isRecord(value)) return false
  if (!finiteNumber(value.interval) || value.interval <= 0) return false
  if (!finiteNumber(value.min) || !finiteNumber(value.max)) return false
  if (value.max <= value.min) return false
  if (value.ridge !== undefined && !finiteNumber(value.ridge)) return false
  if (value.majorInterval !== undefined && !finiteNumber(value.majorInterval)) return false
  return true
}

const isContourFile = (value: unknown): value is ContourFile => {
  if (!isRecord(value) || typeof value.url !== 'string' || !value.url) return false
  if (value.bytes !== undefined && !finiteNumber(value.bytes)) return false
  if (value.sha256 !== undefined && typeof value.sha256 !== 'string') return false
  return true
}

/** Parse the optional run document without trusting its shape. */
export const isContourDocument = (value: unknown): value is ContourDocument => {
  if (!isRecord(value)) return false
  if (value.fields !== undefined) {
    if (!isRecord(value.fields)) return false
    if (!Object.values(value.fields).every(isFieldSpec)) return false
  }
  if (value.frames !== undefined) {
    if (!Array.isArray(value.frames)) return false
    for (const frame of value.frames) {
      if (!isRecord(frame) || !finiteNumber(frame.offsetHours)) return false
      if (!isRecord(frame.fields)) return false
      if (!Object.values(frame.fields).every(isContourFile)) return false
    }
  }
  return true
}

/**
 * The URL of one precomputed contour file, relative to the index document.
 *
 * Null means this run has no geometry for the field and hour. That is not an error:
 * old runs, dropped fields and a failed contour step all look like this.
 */
export const contourUrlAt = (
  document: ContourDocument | null,
  field: string,
  offsetHours: number,
): string | null => {
  if (!document?.fields || !Object.prototype.hasOwnProperty.call(document.fields, field)) {
    return null
  }
  const frame = document.frames?.find((candidate) => candidate.offsetHours === offsetHours)
  const file = frame?.fields?.[field]
  return typeof file?.url === 'string' && file.url ? file.url : null
}

/** Whether this field has precomputed contours somewhere in the run. */
export const hasContourField = (
  document: ContourDocument | null,
  field: string,
): boolean => Boolean(document?.fields && Object.prototype.hasOwnProperty.call(document.fields, field))

/**
 * Validate a fetched contour file before it reaches the map.
 *
 * The server is trusted enough to serve the run, but a truncated or half-rewritten file
 * is the kind of failure that would otherwise appear as a blank layer with nothing in
 * the console. Returning false leaves the layer empty.
 */
export const isContourCollection = (value: unknown): value is ContourCollection => {
  if (!isRecord(value) || value.type !== 'FeatureCollection') return false
  if (!Array.isArray(value.features)) return false
  return value.features.every((feature) => {
    if (!isRecord(feature) || feature.type !== 'Feature') return false
    const properties = feature.properties
    if (!isRecord(properties)) return false
    if (!finiteNumber(properties.level)) return false
    if (typeof properties.ridge !== 'boolean') return false
    const geometry = feature.geometry
    if (!isRecord(geometry) || geometry.type !== 'LineString') return false
    if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) return false
    return geometry.coordinates.every(
      (position) =>
        Array.isArray(position) &&
        position.length === 2 &&
        finiteNumber(position[0]) &&
        finiteNumber(position[1]),
    )
  })
}

/** The counts the map exposes for tests and for the debug drawer. */
export const contourStats = (collection: ContourCollection | null): ContourStats => {
  if (!collection) return { count: 0, ridgeCount: 0, levels: [] }
  let ridgeCount = 0
  const levels = new Set<number>()
  for (const feature of collection.features) {
    if (feature.properties?.ridge) ridgeCount += 1
    if (finiteNumber(feature.properties?.level)) levels.add(feature.properties.level)
  }
  return {
    count: collection.features.length,
    ridgeCount,
    levels: [...levels].sort((left, right) => left - right),
  }
}

