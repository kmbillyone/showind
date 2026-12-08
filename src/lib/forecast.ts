import type {
  AuthorityObservation,
  ForecastData,
  ForecastFrame,
  ForecastLoadResult,
  SatelliteObservation,
  StormPoint,
  TropicalStorm,
  WindVector,
} from '../types/weather'
import { isAdvisory, type Advisory } from './advisory'
import { isEnvironmentDocument, type EnvironmentDocument } from './environment'
import {
  historicalManifestUrl,
  normalizeHistoricalSlot,
  replayFromSlot,
  replaySlotId,
} from './historical'
import {
  contourUrlAt,
  isContourCollection,
  isContourDocument,
  type ContourCollection,
  type ContourDocument,
} from './contours'
import { isEnsembleDocument, type EnsembleDocument } from './ensemble'
import {
  decodeFlowFields,
  type FlowDocument,
  type FlowGrid,
} from './flowField'
import {
  isModelTrackDocument,
  loadGuidance,
  type ModelTrackSource,
} from './guidance'
import { normalizeSatelliteObservations } from './satelliteObservations'
import { toCelsius } from './temperatureUnits'
import { decodeSteeringFields, type SteeringFields } from './steeringFlow'
import { registerFieldDisplay, resetManifestPalettes } from './windHeatmap'
import { openingOffset, validTimeAt } from './timeline'
import {
  alignmentIsPlausible,
  alignedSampleCoordinates,
  DEFAULT_ALIGNMENT_INNER_KM,
  DEFAULT_ALIGNMENT_OUTER_KM,
  type WindAlignment,
} from './windAlignment'

const DEG_TO_RAD = Math.PI / 180
const MAX_DEMO_SPEED = 45
/**
 * Where the forecast lives when nothing has been configured.
 *
 * Absolute, and pointed at the forecast's own host rather than left relative. While the data
 * shared a hostname with the app a relative path was correct by construction and an unset
 * variable could not be wrong. It can now: the same unset variable asks the application's host
 * for `/aifs/latest.json`, and Pages has an SPA fallback, so that host answers with
 * `index.html` -- status 200, Content-Type text/html -- rather than a 404. The result is a
 * manifest parse error rather than anything that names the actual problem.
 *
 * Naming the host here means an ordinary deployment needs no variable set at all, and the one
 * that does need one -- a fork on a different hostname -- is the case where someone is
 * reading .env.example anyway.
 */
const DEFAULT_MANIFEST_URL = 'https://winddata.littleai.space/aifs/latest.json'
const DEFAULT_SCALE = 0.01
/**
 * The two manifest fields the wind is assembled from.
 *
 * Exported because the map has to ask whether a wind position is resident, and it
 * cannot do that by name without knowing what the wind is called.
 */
export const WIND_U_FIELD = '10u'
export const WIND_V_FIELD = '10v'
const DEFAULT_MISSING_VALUE = -32768
/**
 * Version appended to binary frame and steering URLs.
 *
 * Those objects are immutable and may already be cached at the edge without the gzip
 * encoding the publisher now sets. A new query string makes the first request after this
 * change a new cache entry; the data host ignores it when resolving the object. Bump this
 * if the encoding or the frame layout changes again.
 */
const BINARY_URL_VERSION = 'encoding=gzip'
const versionedBinaryUrl = (url: string): string =>
  `${url}${url.includes('?') ? '&' : '?'}${BINARY_URL_VERSION}`

const clampNumber = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value))

const wrapLongitude = (longitude: number) => {
  let result = longitude
  while (result > 180) result -= 360
  while (result < -180) result += 360
  return result
}

const vortex = (
  longitude: number,
  latitude: number,
  centerLongitude: number,
  centerLatitude: number,
  strength: number,
): WindVector => {
  let deltaLongitude = longitude - centerLongitude
  if (deltaLongitude > 180) deltaLongitude -= 360
  if (deltaLongitude < -180) deltaLongitude += 360

  const x = deltaLongitude * Math.cos(((latitude + centerLatitude) / 2) * DEG_TO_RAD)
  const y = latitude - centerLatitude
  const radiusSquared = x * x + y * y + 4
  return {
    u: (-y * strength) / radiusSquared,
    v: (x * strength) / radiusSquared,
  }
}

export const sampleDemoWind = (
  longitude: number,
  latitude: number,
  offsetHours: number,
): WindVector => {
  const time = offsetHours * 0.18
  const zonal = Math.sin(longitude * 0.055 + time) * 5.8
  const meridional = Math.cos(latitude * 0.09 - time * 0.7) * 3.1
  const wave = Math.sin((longitude + latitude) * 0.12 + time * 1.3) * 1.7
  const westernPacific = vortex(longitude, latitude, 128, 16, 180)
  const southChinaSea = vortex(longitude, latitude, 116, 19, 130)
  const atlantic = vortex(longitude, latitude, -58, 22, 150)
  const u = zonal + meridional * 0.22 + wave + westernPacific.u + southChinaSea.u + atlantic.u
  const v = meridional + wave * 0.45 + westernPacific.v + southChinaSea.v + atlantic.v
  const speed = Math.sqrt(u * u + v * v)
  const scale = speed > MAX_DEMO_SPEED ? MAX_DEMO_SPEED / speed : 1

  return { u: u * scale, v: v * scale }
}

const createFrames = (): ForecastFrame[] => {
  const now = new Date()
  return Array.from({ length: 13 }, (_, index) => {
    const offsetHours = index * 6
    const validTime = new Date(now.getTime() + offsetHours * 60 * 60 * 1000)
    return {
      offsetHours,
      validTime: validTime.toISOString(),
      label: index === 0 ? 'Now' : `+${offsetHours}h`,
    }
  })
}

export const createDemoForecast = (): ForecastData => {
  const now = new Date().toISOString()
  const frames = createFrames()
  return {
    model: 'Prototype forecast field',
    sourceLabel: 'Synthetic demo · AIFS adapter boundary',
    updatedAt: now,
    runTime: now,
    frames,
    sample: sampleDemoWind,
    steering: null,
    flow: null,
    ensemble: null,
    advisories: [],
    loadSteeringAt: async () => false,
    steeringFieldsAt: () => null,
    loadFlowAt: async () => false,
    flowFieldsAt: () => null,
    availableFields: [],
    loadFieldAt: async () => false,
    loadField: async () => false,
    cancelField: () => {},
    hasFieldAt: () => false,
    fieldFailedAt: () => false,
    fieldIsEmptyAt: () => false,
    retryFieldAt: async () => false,
    // Every position the run declares, which is what the prefetcher walks. Kept
    // alongside the offset list because a caller asking for "the rest of this field"
    // should not have to re-derive which positions exist.
    //
    // The live path derives it from the frames; the demo declared thirteen frames and an
    // empty list, which is a run that publishes positions and then claims to publish none.
    // The six-hour buttons walk this list to find the next step, so an empty one left them
    // with nowhere to go.
    fieldOffsets: frames.map((frame) => frame.offsetHours),
    sampleField: () => Number.NaN,
    ridges: null,
    loadRidges: async () => null,
    troughs: null,
    loadTroughs: async () => null,
    contours: null,
    loadContoursAt: async () => null,
    contoursAt: () => null,
    advisory: null,
    detectedCentre: null,
    satelliteObservations: [],
    loadSatelliteObservations: async () => [],
    environment: null,
    modelTracks: [],
    isDemo: true,
  }
}

interface ManifestFile {
  url: string
  bytes: number
  sha256?: string
}

interface ManifestVariable {
  units: string
  dtype: string
  byteOrder: string
  scale: number
  offset: number
  missingValue: number
  display?: {
    min?: number
    max?: number
    ticks?: number[]
    maskBelow?: number
    maskBand?: number
    ramp?: string
    /**
     * How alpha rises from the threshold to the top of the band. Absent means the
     * ribbon smoothstep, which is what a run published before this existed used.
     */
    alphaCurve?: 'smooth' | 'power'
  }
}

interface ManifestFrame {
  offsetHours: number
  validTime: string
  width: number
  height: number
  files: Record<string, ManifestFile>
}

interface ManifestGrid {
  width: number
  height: number
  resolutionDegrees: number
  bounds: {
    west: number
    south: number
    east: number
    north: number
  }
  order: {
    array: string
    longitude: string
    latitude: string
  }
}

interface AifsManifest {
  schemaVersion: number
  model: string
  modelId: string
  runTime: string
  source: string
  updatedAt: string
  grid: ManifestGrid
  frames: ManifestFrame[]
  variables: Record<string, ManifestVariable>
  /**
   * Optional fields this run's model did not send, so they were not written.
   *
   * Optional, and read defensively, because a run published before the fields existed
   * has no such key. Its absence means the run lost nothing; a field missing from
   * `variables` with no record here is a manifest that disagrees with itself.
   */
  dropped?: string[]
  tracks: string
  ridges?: string
  /**
   * Precomputed trough axes, beside the ridge document.
   *
   * Optional: the trough product only covers the three levels where a westerly trough
   * steers a cyclone, and a run whose trough step failed still has a complete height
   * field. Absence means no trough overlay, not a broken run.
   */
  troughs?: string
  /**
   * The precomputed contour geometry index, beside `ridges`.
   *
   * Optional: a run published before the product existed has no such document, and a
   * run whose contour step failed publishes without one. Its absence means no contour
   * layer, not that anything is broken.
   */
  contours?: string
  /**
   * The steering field for this run, beside `ridges`.
   *
   * Optional, and read defensively: a run is only given one when the model sent the level
   * winds a band is made of, so its absence means the steering layers are unavailable and
   * nothing else. A manifest that named a document it did not write would be a different
   * problem, and the pipeline does not produce one.
   */
  steering?: string
  /**
   * The outflow/inflow flow index, beside `steering.json`.
   *
   * Optional like the steering document: only a run whose model sent the level
   * winds it is made of has one. Its absence means the four divergence layers
   * have nothing to draw, not that the run is broken.
   */
  flow?: string
  /**
   * The run's per-member ensemble tracks, beside `tracks.json`.
   *
   * Optional, and read defensively for the same reason as `steering`: only a run that
   * fetched and decoded the ensemble has one, and a manifest that named a document it
   * did not write would be a different problem than the one absence states.
   */
  ensembleTracks?: string
  attribution?: string
}

interface LatestPointer {
  manifest: string
  /**
   * The run's tracks document, when the publisher puts it on the pointer.
   *
   * Optional because a pointer written before the field existed can still be served,
   * and because the manifest names the same document for every run. When it is here,
   * the tracks can be fetched beside the manifest instead of after it.
   */
  tracks?: string
}

export interface ForecastLoadOptions {
  /**
   * A second manifest used only for the map's scalar and wind fields.
   *
   * The primary run still supplies the storms, advisory, satellite observations and
   * guidance. This is how a model with a different field set can be previewed without
   * pretending its tracks or advisory are the primary run's.
   */
  fieldManifestUrl?: string
  /**
   * Called as soon as the run's identity, storms and advisory are readable.
   *
   * The opening wind frame and the optional documents are deliberately not part of
   * this call. A reader can be shown the panel and the storm track while the field is
   * still arriving, and the camera can begin moving instead of waiting for documents
   * that the opening view does not use.
   */
  onBootstrap?: (result: ForecastLoadResult) => void
  /**
   * Called once the opening wind position has settled, whether it loaded or failed.
   *
   * The map uses this to repaint the field without waiting for the optional documents
   * (ridges, ensemble, guidance and the rest) that are loaded afterwards.
   */
  onFieldReady?: () => void
}

export interface RidgeSegment {
  offsetHours: number
  level?: number
  /** Mean ridge crest height along the segment, in gpm. */
  peak?: number
  coordinates: number[][]
}

/**
 * The steering field: one mean wind per band per lead time.
 *
 * `u` and `v` are int16 hundredths of a metre per second with `null` where the model
 * reported nothing, row-major over the coarse grid. The band means are the mean of the
 * components over the band's levels -- not the mean of their magnitudes, which is a speed
 * with no direction.
 *
 * The cyclone's own circulation is still in these fields. Removing it needs a centre, and
 * the centre is whichever storm the reader is looking at, so `subtractVortex` does it here
 * rather than in the pipeline having to choose between the storms on the map.
 */
export interface SteeringBand {
  u: (number | null)[]
  v: (number | null)[]
}

export interface SteeringVortexLevel {
  level: number
  latitude: number
  longitude: number
  peakWindMs: number
  radiusPeakKm: number
  cyclonic: boolean
}

export interface SteeringVortex {
  stormId: string
  offsetHours: number
  levels: SteeringVortexLevel[]
}

export interface SteeringLeadTime {
  offsetHours: number
  validTime?: string
  /**
   * Where this hour's bands live, for a run that puts them in their own file.
   *
   * Either this or `bands`, never both: the fields are the large part of the steering layer
   * and the reader needs one hour of them at a time, so they stopped riding along with the
   * document. The inline form is still read, because the run currently published carries it.
   */
  field?: string
  bands?: Record<string, SteeringBand>
}

export interface SteeringDocument {
  runTime?: string
  grid?: {
    width: number
    height: number
    resolutionDegrees: number
    bounds?: { west: number; south: number; east: number; north: number }
  }
  /** Int16 hundredths per metre per second. */
  scale?: number
  bands?: { key: string; levels: number[] }[]
  offsets?: number[]
  leadTimes?: SteeringLeadTime[]
  /**
   * How the per-lead-time files are laid out.
   *
   * Stated by the pipeline rather than assumed here, because a reader that guessed the order
   * differently would draw one band in another's place and nothing would say so. Present only
   * on a run whose fields ride in their own files; a run that carries them inline has no use
   * for it, which is also how the two forms tell themselves apart.
   */
  fieldEncoding?: {
    type: string
    bytesPerValue: number
    order: [string, string][]
    gapValue: number
  }
  /**
   * True when the bands -- inline or in their files -- have already had every fitted
   * circulation taken out of them. The reader then draws them as they are. Absent or false
   * on anything published before the subtraction moved into the pipeline, for which the
   * reader still subtracts the selected storm itself.
   */
  vorticesRemoved?: boolean
  /**
   * The circulations the pipeline fitted, per storm and step.
   *
   * Optional, and the reader subtracts these rather than fitting its own: on the coarse grid
   * the document carries, a cyclone's circulation cannot be told from a uniform background
   * flow. The levels of a band are averaged after subtraction, which is the same expression
   * as averaging first and subtracting the mean, so the levels themselves never have to
   * travel.
   */
  vortices?: SteeringVortex[]
}

export interface RidgeDocument {
  levels?: number[]
  features?: {
    properties?: { offsetHours?: number; level?: number; peak?: number }
    geometry?: { type?: string; coordinates?: number[][] }
  }[]
}

export interface TroughDocument {
  levels?: number[]
  features?: {
    properties?: {
      kind?: string
      offsetHours?: number
      level?: number
      depth?: number
    }
    geometry?: { type?: string; coordinates?: number[][] }
  }[]
}

export interface TroughSegment {
  offsetHours: number
  level?: number
  /** Most negative height anomaly on the axis, in gpm. */
  depth?: number
  coordinates: number[][]
}

export const ridgeSegmentsAtOffset = (
  document: RidgeDocument | null,
  offsetHours: number,
  level?: number,
): RidgeSegment[] => {
  if (!document || !Array.isArray(document.features)) return []
  return document.features.flatMap((feature) => {
    const featureOffset = feature?.properties?.offsetHours
    const featureLevel = feature?.properties?.level
    const coordinates = feature?.geometry?.coordinates
    if (
      (level !== undefined && featureLevel !== undefined && featureLevel !== level) ||
      typeof featureOffset !== 'number' ||
      feature.geometry?.type !== 'LineString' ||
      !Array.isArray(coordinates) ||
      coordinates.length < 2
    ) {
      return []
    }
    return [{ offsetHours: featureOffset, coordinates }]
  }).filter((segment) => segment.offsetHours === offsetHours)
}

export const troughSegmentsAtOffset = (
  document: TroughDocument | null,
  offsetHours: number,
  level?: number,
): TroughSegment[] => {
  if (!document || !Array.isArray(document.features)) return []
  return document.features.flatMap((feature) => {
    const properties = feature?.properties
    const featureOffset = properties?.offsetHours
    const featureLevel = properties?.level
    const coordinates = feature?.geometry?.coordinates
    if (
      properties?.kind !== 'trough' ||
      (level !== undefined && featureLevel !== undefined && featureLevel !== level) ||
      typeof featureOffset !== 'number' ||
      feature.geometry?.type !== 'LineString' ||
      !Array.isArray(coordinates) ||
      coordinates.length < 2
    ) {
      return []
    }
    return [{
      offsetHours: featureOffset,
      level: featureLevel,
      depth: properties.depth,
      coordinates,
    }]
  }).filter((segment) => segment.offsetHours === offsetHours)
}

/** One band of the steering field at one lead time, or null if the run has neither. */
export const steeringBandAt = (
  document: SteeringDocument | null,
  offsetHours: number,
  band: string,
): SteeringBand | null => {
  const leadTimes = document?.leadTimes
  if (!Array.isArray(leadTimes)) return null
  const lead = leadTimes.find((step) => step?.offsetHours === offsetHours)
  const found = lead?.bands?.[band]
  if (!found || !Array.isArray(found.u) || !Array.isArray(found.v)) return null
  return found
}

interface LoadedFrame extends ForecastFrame, ManifestFrame {
  fields: Record<string, Float32Array>
}

interface TrackPointWire {
  offsetHours: number
  time?: string
  validTime?: string
  longitude: number
  latitude: number
  pressureHpa?: number
  windMps?: number
  kind?: string
}

interface ObservedWire {
  time: string
  latitude: number
  longitude: number
  windKmh?: number
  pressureHpa?: number
  category?: string
  source?: string
}

interface ObservedCurrentWire extends ObservedWire {
  fieldSources?: {
    category?: string
    wind?: string
    pressure?: string
  }
}

interface TrackWire {
  id: string
  name?: string
  nameZh?: string
  internationalNumber?: string
  jtwcNumber?: string
  canonicalId?: string
  hkoTrackId?: string
  jmaTrackId?: string
  jtwcTrackId?: string
  basin?: string
  status?: string
  /**
   * Whether the cyclone's centre at the base step came from a tracking agency or from the
   * model's own detection.
   *
   * Optional because a run published before this existed does not say, and absent is read as
   * the model's: a detected low and an observed one are different claims and the panel tells
   * a reader which one is on screen.
   */
  centreSource?: string
  points: TrackPointWire[]
  /**
   * The agency's observed track, when it supplied one.
   *
   * Optional and read defensively: a run published before this existed has no such key, and
   * an absent one means the agency gave us nothing, not that the storm has not moved.
   */
  observed?: ObservedWire[]
  observedCurrent?: ObservedCurrentWire
}

interface TrackDocument {
  tracks?: TrackWire[]
}

interface PacketDocument {
  steps?: { centre?: { longitude: number; latitude: number } }[]
  detectedCentre?: { longitude: number; latitude: number }
  advisory?: unknown
  advisories?: unknown
  authorityFirstSeen?: unknown
}

const isManifest = (value: unknown): value is AifsManifest => {
  if (!value || typeof value !== 'object') return false
  const manifest = value as Partial<AifsManifest>
  return (
    manifest.schemaVersion === 1 &&
    typeof manifest.model === 'string' &&
    typeof manifest.modelId === 'string' &&
    typeof manifest.runTime === 'string' &&
    typeof manifest.source === 'string' &&
    typeof manifest.updatedAt === 'string' &&
    typeof manifest.tracks === 'string' &&
    Array.isArray(manifest.frames) &&
    manifest.frames.length > 0 &&
    manifest.frames.every(
      (frame) =>
        typeof frame.offsetHours === 'number' &&
        typeof frame.validTime === 'string' &&
        typeof frame.width === 'number' &&
        typeof frame.height === 'number' &&
        frame.width > 0 &&
        frame.height > 0 &&
        frame.files !== undefined,
    ) &&
    manifest.grid !== undefined &&
    manifest.variables !== undefined &&
    // Validated when present, and never required: a run that dropped nothing publishes
    // an empty list, and a run from before the optional fields existed has no key.
    (manifest.dropped === undefined ||
      (Array.isArray(manifest.dropped) &&
        manifest.dropped.every((name) => typeof name === 'string'))) &&
    (manifest.ensembleTracks === undefined || typeof manifest.ensembleTracks === 'string')
  )
}

const isPointer = (value: unknown): value is LatestPointer =>
  Boolean(
    value &&
      typeof value === 'object' &&
      typeof (value as Partial<LatestPointer>).manifest === 'string' &&
      ((value as Partial<LatestPointer>).tracks === undefined ||
        typeof (value as Partial<LatestPointer>).tracks === 'string'),
  )

const resolveUrl = (baseUrl: string, relativeUrl: string) => {
  const absoluteBase = new URL(baseUrl, window.location.href).toString()
  return new URL(relativeUrl, absoluteBase).toString()
}

const decodeFrame = (
  buffer: ArrayBuffer,
  variable: ManifestVariable,
  expectedValues: number,
): Float32Array => {
  if (buffer.byteLength !== expectedValues * 2) {
    throw new Error(`Wind frame has ${buffer.byteLength} bytes; expected ${expectedValues * 2}`)
  }
  const view = new DataView(buffer)
  const values = new Float32Array(expectedValues)
  const littleEndian = variable.byteOrder !== 'big'
  const missingValue = variable.missingValue ?? DEFAULT_MISSING_VALUE
  const scale = variable.scale || DEFAULT_SCALE
  const offset = variable.offset || 0
  for (let index = 0; index < expectedValues; index += 1) {
    const raw = view.getInt16(index * 2, littleEndian)
    values[index] = raw === missingValue ? Number.NaN : raw * scale + offset
  }
  return values
}

const fetchJson = async (url: string): Promise<unknown> => {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status} (${response.statusText || 'no status text'})`)
  }
  // Older test doubles and any non-standard Response implementation may expose only
  // json(); a real browser Response always has text().
  if (typeof response.text !== 'function') return response.json()
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    const contentType = response.headers.get('content-type') || 'unknown content type'
    // A plain fetch().json() leaves the browser's "Unexpected token '<'" message, which
    // names neither the URL nor the fact that a server answered a JSON request with an
    // HTML fallback. That is the common failure when the data route is missing.
    throw new Error(`${url} did not return JSON (${contentType})`)
  }
}

/**
 * One optional document, or null.
 *
 * A run is allowed to publish without any of these: an old run has no packet, a run
 * whose satellite worker has not produced a frame has no observations, and a failed
 * optional request is a missing layer rather than a broken forecast. Swallowing the
 * failure here is what keeps the bootstrap independent of the supplement.
 */
const fetchOptionalJson = async (url: string | null): Promise<unknown> => {
  if (!url) return null
  try {
    return await fetchJson(url)
  } catch {
    return null
  }
}

const sampleScalarFrame = (
  frame: LoadedFrame,
  field: string,
  longitude: number,
  latitude: number,
  grid: ManifestGrid,
): number => {
  const longitudeSpan = grid.bounds.east - grid.bounds.west
  const latitudeSpan = grid.bounds.north - grid.bounds.south
  let relativeLongitude = longitude - grid.bounds.west
  if (longitudeSpan >= 359) {
    relativeLongitude = ((relativeLongitude % 360) + 360) % 360
  }
  const periodic = longitudeSpan >= 359
  const x = clampNumber(
    (relativeLongitude / longitudeSpan) * (periodic ? frame.width : frame.width - 1),
    0,
    periodic ? frame.width - 0.000001 : frame.width - 1,
  )
  const y = clampNumber(((grid.bounds.north - latitude) / latitudeSpan) * (frame.height - 1), 0, frame.height - 1)
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = periodic ? (x0 + 1) % frame.width : Math.min(frame.width - 1, x0 + 1)
  const y1 = Math.min(frame.height - 1, y0 + 1)
  const tx = x - x0
  const ty = y - y0
  const index = (column: number, row: number) => row * frame.width + column
  const values = frame.fields[field]
  if (!values) return Number.NaN
  const interpolate = () => {
    const corners = [
      { value: values[index(x0, y0)], weight: (1 - tx) * (1 - ty) },
      { value: values[index(x1, y0)], weight: tx * (1 - ty) },
      { value: values[index(x0, y1)], weight: (1 - tx) * ty },
      { value: values[index(x1, y1)], weight: tx * ty },
    ]
    const validWeight = corners.reduce((total, corner) => total + (Number.isFinite(corner.value) ? corner.weight : 0), 0)
    // No usable neighbour means no data at this point, and that has to be said with
    // NaN rather than with a number. Returning 0 here looked harmless for the wind
    // field, where 0 km/h is transparent anyway, but every other field takes it as
    // a real reading: mean sea level pressure rendered the continents as 0 hPa, the
    // coldest pressure on the planet, painted in the deepest colour on the ramp.
    if (validWeight === 0) return Number.NaN
    return corners.reduce((total, corner) => total + (Number.isFinite(corner.value) ? corner.value * corner.weight : 0), 0) / validWeight
  }
  return interpolate()
}

const sampleFrame = (frame: LoadedFrame, longitude: number, latitude: number, grid: ManifestGrid): WindVector => ({
  u: sampleScalarFrame(frame, WIND_U_FIELD, longitude, latitude, grid),
  v: sampleScalarFrame(frame, WIND_V_FIELD, longitude, latitude, grid),
})

/**
 * Interpolate between two frames, ignoring an end that has nothing in it.
 *
 * A frame nobody has fetched samples as NaN, and NaN poisons an interpolation
 * even when its weight is zero: at the first published step the lower bracket is
 * the step *before* it, which is never loaded, because the opening fetch lands on the
 * last step at or before now. So `u + (v - u) * 0` with a NaN end is NaN, and a
 * single unfetched frame silently blanks every sample taken through it.
 *
 * Dropping the empty end is the honest reading rather than a workaround: with one
 * frame resident there is nothing to blend towards, so the resident frame is the
 * answer.
 */
const blendSampled = (first: number, second: number, alpha: number): number => {
  if (!Number.isFinite(first)) return second
  if (!Number.isFinite(second)) return first
  return first + (second - first) * alpha
}

const createAifsSample = (frames: LoadedFrame[], grid: ManifestGrid) => {
  const sortedFrames = [...frames].sort((a, b) => a.offsetHours - b.offsetHours)
  return (
    longitude: number,
    latitude: number,
    offsetHours: number,
    alignment: WindAlignment | null = null,
  ): WindVector => {
    const firstOffset = sortedFrames[0].offsetHours
    const lastOffset = sortedFrames[sortedFrames.length - 1].offsetHours
    const boundedOffset = clampNumber(offsetHours, firstOffset, lastOffset)
    let frameIndex = sortedFrames.length - 1
    for (let index = 0; index < sortedFrames.length - 1; index += 1) {
      if (boundedOffset <= sortedFrames[index + 1].offsetHours) {
        frameIndex = index
        break
      }
    }
    const first = sortedFrames[frameIndex]
    const second = sortedFrames[Math.min(frameIndex + 1, sortedFrames.length - 1)]
    const span = second.offsetHours - first.offsetHours
    const alpha = span === 0 ? 0 : (boundedOffset - first.offsetHours) / span
    if (
      alignment &&
      alignment.lowerOffset === first.offsetHours &&
      alignment.upperOffset === second.offsetHours &&
      alpha > 0 &&
      alpha < 1
    ) {
      const coordinates = alignedSampleCoordinates(
        alignment,
        longitude,
        latitude,
        alpha,
      )
      const fromSample = sampleFrame(
        first,
        coordinates.from.longitude,
        coordinates.from.latitude,
        grid,
      )
      const toSample = sampleFrame(
        second,
        coordinates.to.longitude,
        coordinates.to.latitude,
        grid,
      )
      if (
        Number.isFinite(fromSample.u) &&
        Number.isFinite(fromSample.v) &&
        Number.isFinite(toSample.u) &&
        Number.isFinite(toSample.v)
      ) {
        return {
          u: blendSampled(fromSample.u, toSample.u, alpha),
          v: blendSampled(fromSample.v, toSample.v, alpha),
        }
      }
    }
    const firstSample = sampleFrame(first, longitude, latitude, grid)
    const secondSample = sampleFrame(second, longitude, latitude, grid)
    return {
      u: blendSampled(firstSample.u, secondSample.u, alpha),
      v: blendSampled(firstSample.v, secondSample.v, alpha),
    }
  }
}

/**
 * The storm-relative alignment for one interpolation interval.
 *
 * The model track is the only per-storm motion the map already trusts. If the track
 * does not cover both frames, or the step is implausibly large, no alignment is used
 * and the original blend is left alone.
 */
export const windAlignmentForOffset = (
  storm: TropicalStorm | null,
  offsetHours: number,
  frames: readonly { offsetHours: number }[],
): WindAlignment | null => {
  if (!storm || frames.length < 2) return null
  const ordered = [...frames].sort((left, right) => left.offsetHours - right.offsetHours)
  if (offsetHours <= ordered[0].offsetHours || offsetHours >= ordered[ordered.length - 1].offsetHours) {
    return null
  }
  for (let index = 0; index < ordered.length - 1; index += 1) {
    const lower = ordered[index]
    const upper = ordered[index + 1]
    if (offsetHours <= lower.offsetHours || offsetHours >= upper.offsetHours) continue
    const from = stormPointAtOffset(storm, lower.offsetHours)
    const to = stormPointAtOffset(storm, upper.offsetHours)
    if (!from || !to) return null
    const alignment: WindAlignment = {
      lowerOffset: lower.offsetHours,
      upperOffset: upper.offsetHours,
      lower: { longitude: from.longitude, latitude: from.latitude },
      upper: { longitude: to.longitude, latitude: to.latitude },
      innerRadiusKm: DEFAULT_ALIGNMENT_INNER_KM,
      outerRadiusKm: DEFAULT_ALIGNMENT_OUTER_KM,
    }
    return alignmentIsPlausible(alignment) ? alignment : null
  }
  return null
}

const createAifsScalarSample = (frames: LoadedFrame[], grid: ManifestGrid, field: string) => {
  const sortedFrames = [...frames].sort((a, b) => a.offsetHours - b.offsetHours)
  return (longitude: number, latitude: number, offsetHours: number): number => {
    const firstOffset = sortedFrames[0].offsetHours
    const lastOffset = sortedFrames[sortedFrames.length - 1].offsetHours
    const boundedOffset = clampNumber(offsetHours, firstOffset, lastOffset)
    let frameIndex = sortedFrames.length - 1
    for (let index = 0; index < sortedFrames.length - 1; index += 1) {
      if (boundedOffset <= sortedFrames[index + 1].offsetHours) {
        frameIndex = index
        break
      }
    }
    const first = sortedFrames[frameIndex]
    const second = sortedFrames[Math.min(frameIndex + 1, sortedFrames.length - 1)]
    const span = second.offsetHours - first.offsetHours
    const alpha = span === 0 ? 0 : (boundedOffset - first.offsetHours) / span
    const firstValue = sampleScalarFrame(first, field, longitude, latitude, grid)
    const secondValue = sampleScalarFrame(second, field, longitude, latitude, grid)
    return blendSampled(firstValue, secondValue, alpha)
  }
}

const normalizeTrackPoint = (point: TrackPointWire, fallbackTime: string): StormPoint | null => {
  if (!Number.isFinite(point.offsetHours) || !Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) return null
  const time = point.validTime ?? point.time ?? fallbackTime
  return {
    offsetHours: point.offsetHours,
    time,
    validTime: point.validTime ?? time,
    longitude: wrapLongitude(point.longitude),
    latitude: point.latitude,
    windKmh: typeof point.windMps === 'number' && Number.isFinite(point.windMps) ? point.windMps * 3.6 : undefined,
    pressure: Number.isFinite(point.pressureHpa) ? point.pressureHpa : undefined,
    kind: point.kind === 'analysis' ? 'analysis' : point.offsetHours === 0 ? 'observed' : 'forecast',
  }
}

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const normalizeObserved = (fix: ObservedWire): StormPoint | null => {
  const time = typeof fix?.time === 'string' ? fix.time : null
  const latitude = finiteNumber(fix?.latitude)
  const longitude = finiteNumber(fix?.longitude)
  // Rejected on type as well as value: `Number(null)` is 0, so a missing coordinate
  // coerced into a number would land the storm in the Gulf of Guinea, which is worse
  // than dropping it because it looks like a real fix.
  if (time === null || latitude === undefined || longitude === undefined) return null
  const windKmh = finiteNumber(fix.windKmh)
  const pressure = finiteNumber(fix.pressureHpa)
  return {
    offsetHours: 0,
    time,
    validTime: time,
    longitude: wrapLongitude(longitude),
    latitude,
    ...(windKmh === undefined ? {} : { windKmh }),
    ...(pressure === undefined ? {} : { pressure }),
    ...(typeof fix.category === 'string' && fix.category ? { category: fix.category } : {}),
    ...(typeof fix.source === 'string' && fix.source ? { source: fix.source } : {}),
    kind: 'observed' as const,
  }
}

const normalizeObservedCurrent = (fix?: ObservedCurrentWire): AuthorityObservation | undefined => {
  if (!fix || typeof fix.time !== 'string') return undefined
  const windKmh = finiteNumber(fix.windKmh)
  const pressureHpa = finiteNumber(fix.pressureHpa)
  const latitude = finiteNumber(fix.latitude)
  const longitude = finiteNumber(fix.longitude)
  const category = typeof fix.category === 'string' && fix.category ? fix.category : undefined
  const source = typeof fix.source === 'string' && fix.source ? fix.source : undefined
  if (windKmh === undefined && pressureHpa === undefined && category === undefined) return undefined
  return {
    time: fix.time,
    ...(latitude === undefined ? {} : { latitude }),
    ...(longitude === undefined ? {} : { longitude: wrapLongitude(longitude) }),
    ...(category === undefined ? {} : { category }),
    ...(windKmh === undefined ? {} : { windKmh }),
    ...(pressureHpa === undefined ? {} : { pressureHpa }),
    ...(source === undefined ? {} : { source }),
    ...(fix.fieldSources ? { fieldSources: fix.fieldSources } : {}),
  }
}

export const normalizeTracks = (document: TrackDocument, manifest: AifsManifest): TropicalStorm[] => {
  if (!Array.isArray(document.tracks)) return []
  return document.tracks.flatMap((track) => {
    if (!track || typeof track.id !== 'string' || !Array.isArray(track.points)) return []
    const points = track.points
      .map((point) => normalizeTrackPoint(point, manifest.runTime))
      .filter((point): point is StormPoint => point !== null)
      .sort((a, b) => a.offsetHours - b.offsetHours)
    if (points.length === 0) return []
    // The agency's observed track, through the same guards as the forecast so a malformed
    // entry is dropped rather than drawn at the origin. Kept as its own array because its
    // times are absolute, where the forecast's are offsets from the run.
    const observed = (Array.isArray(track.observed) ? track.observed : [])
      .map(normalizeObserved)
      .filter((point): point is StormPoint => point !== null)
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    const observedCurrent = normalizeObservedCurrent(track.observedCurrent)
    return [{
      id: track.id,
      // Falls back to the id, which is the honest description: an unnamed cyclone.
      name: track.name || track.id,
      ...(track.nameZh ? { nameZh: track.nameZh } : {}),
      ...(track.internationalNumber ? { internationalNumber: track.internationalNumber } : {}),
      ...(track.jtwcNumber ? { jtwcNumber: String(track.jtwcNumber) } : {}),
      ...(track.canonicalId ? { canonicalId: track.canonicalId } : {}),
      ...(track.hkoTrackId ? { hkoTrackId: track.hkoTrackId } : {}),
      ...(track.jmaTrackId ? { jmaTrackId: track.jmaTrackId } : {}),
      ...(track.jtwcTrackId ? { jtwcTrackId: track.jtwcTrackId } : {}),
      basin: track.basin ?? 'AIFS basin',
      status: track.status ?? 'Forecast',
      source: `${manifest.model} · ${manifest.source}`,
      centreSource: track.centreSource === 'agency' ? 'agency' : 'model',
      points,
      ...(observed.length > 0 ? { observed } : {}),
      ...(observedCurrent ? { observedCurrent } : {}),
    }]
  })
}

/**
 * The current authority measurement for a storm.
 *
 * Prefers the storm-level record. Falls back to the last observed fix that carries
 * any measured value, which is what an older packet has instead. No fallback to the
 * model's forecast: a category or intensity the agency did not report is absent.
 */
export const currentAuthority = (storm: TropicalStorm | null): AuthorityObservation | undefined => {
  if (!storm) return undefined
  if (storm.observedCurrent) return storm.observedCurrent
  for (let index = (storm.observed?.length ?? 0) - 1; index >= 0; index -= 1) {
    const point = storm.observed![index]
    if (point.category || point.windKmh !== undefined || point.pressure !== undefined) {
      return {
        time: point.time,
        latitude: point.latitude,
        longitude: point.longitude,
        ...(point.category ? { category: point.category } : {}),
        ...(point.windKmh === undefined ? {} : { windKmh: point.windKmh }),
        ...(point.pressure === undefined ? {} : { pressureHpa: point.pressure }),
        ...(point.source ? { source: point.source } : {}),
      }
    }
  }
  return undefined
}

const loadEnsemble = async (
  manifest: AifsManifest,
  manifestUrl: string,
): Promise<EnsembleDocument | null> => {
  const url = manifest.ensembleTracks
    ? resolveUrl(manifestUrl, manifest.ensembleTracks)
    : null
  if (!url) return null
  try {
    const value = await fetchJson(url)
    // The document has to be about the run on screen. A manifest names its own file, so a
    // mismatch there would be a broken publish.
    if (!isEnsembleDocument(value) || value.runTime !== manifest.runTime) return null
    return value
  } catch {
    // Optional in every sense: a run that never wrote the document, one whose fetch
    // failed, and one whose document no longer parses all end as "no ensemble layer".
    return null
  }
}

const loadAifs = async (
  manifestPointerUrl: string,
  options: ForecastLoadOptions = {},
): Promise<ForecastLoadResult> => {
  const pointer = await fetchJson(manifestPointerUrl)
  if (!isPointer(pointer)) throw new Error('AIFS latest pointer did not match the expected schema')
  const manifestUrl = resolveUrl(manifestPointerUrl, pointer.manifest)
  // The slim advisory document is what the panel needs. The full packet is only a
  // fallback for runs published before advisory.json existed; it carries evidence,
  // satellite contours and research metadata the opening view does not use.
  const packetPromise = fetchOptionalJson(resolveUrl(manifestUrl, 'advisory.json')).then(
    (value) => value ?? fetchOptionalJson(resolveUrl(manifestUrl, 'packet.json')),
  )
  // The pointer names the tracks document where it has one. Starting it beside the
  // manifest removes a round trip; a stale or missing pointer entry falls back to the
  // manifest's own path below.
  const earlyTracks = pointer.tracks
    ? fetchJson(resolveUrl(manifestPointerUrl, pointer.tracks)).catch(() => null)
    : Promise.resolve(null)
  const satelliteObservationsUrl = resolveUrl(
    manifestUrl,
    'satellite-observations.json',
  )
  const replayId = replaySlotId()
  const replaySlotPromise = replayId
    ? fetchOptionalJson(resolveUrl(manifestPointerUrl, '../slot.json'))
    : Promise.resolve(null)
  const [manifestValue, packetValue, replaySlotValue] = await Promise.all([
    fetchJson(manifestUrl),
    packetPromise,
    replaySlotPromise,
  ])
  if (!isManifest(manifestValue)) throw new Error('AIFS manifest did not match the expected schema')
  const manifest = manifestValue
  const replaySlot = replayId ? normalizeHistoricalSlot(replaySlotValue) : null
  const replay = replaySlot && replaySlot.slotId === replayId ? replayFromSlot(replaySlot) : null
  // A field-model preview keeps the AIFS storms and advisory, but reads its frames,
  // variable metadata, steering and optional track from the second manifest. The
  // advisory remains AIFS; the displayed forecast track follows the selected model.
  let fieldManifest = manifest
  let fieldManifestUrlResolved = manifestUrl
  let fieldTracksPromise: Promise<unknown> = Promise.resolve(null)
  let fieldEnsemblePromise: Promise<unknown> = Promise.resolve(null)
  if (options.fieldManifestUrl) {
    const fieldPointer = await fetchJson(options.fieldManifestUrl)
    if (!isPointer(fieldPointer)) {
      throw new Error('field model pointer did not match the expected schema')
    }
    const fieldUrl = resolveUrl(options.fieldManifestUrl, fieldPointer.manifest)
    const fieldValue = await fetchJson(fieldUrl)
    if (!isManifest(fieldValue)) {
      throw new Error('field model manifest did not match the expected schema')
    }
    fieldManifest = fieldValue
    fieldManifestUrlResolved = fieldUrl

    // A field model publishes on its own clock. If its newest run is newer than the
    // primary AIFS run, using it would draw the storm's wind six hours away from the
    // advisory and track. Prefer the field run with the same initialization time and
    // fall back to the newest one only when no matching run was published.
    if (fieldManifest.runTime !== manifest.runTime) {
      const runId = manifest.runTime.replace(/[-:]/g, '')
      const modelBase = resolveUrl(options.fieldManifestUrl, './')
      const matchingUrl = resolveUrl(modelBase, `runs/${runId}/manifest.json`)
      try {
        const matching = await fetchJson(matchingUrl)
        if (isManifest(matching) && matching.runTime === manifest.runTime) {
          fieldManifest = matching
          fieldManifestUrlResolved = matchingUrl
        }
      } catch {
        // No same-cycle run is a normal state while the two models are between cycles;
        // the newest run remains a usable preview, but the badge makes the distinction
        // visible rather than silently claiming the two runs share a clock.
      }
    }
    // The field model's own deterministic track, when it publishes one. Loaded beside
    // its manifest so the displayed forecast line follows the selected field model
    // rather than borrowing the AIFS track from the advisory run.
    fieldTracksPromise = fieldManifest.tracks
      ? fetchOptionalJson(resolveUrl(fieldManifestUrlResolved, fieldManifest.tracks))
      : Promise.resolve(null)
    fieldEnsemblePromise = fieldManifest.ensembleTracks
      ? fetchOptionalJson(
          resolveUrl(fieldManifestUrlResolved, fieldManifest.ensembleTracks),
        )
      : Promise.resolve(null)
  }
  const steeringSource = fieldManifest !== manifest ? fieldManifest : manifest
  const steeringSourceUrl =
    fieldManifest !== manifest ? fieldManifestUrlResolved : manifestUrl
  // Temperatures are published in kelvin and read in Celsius. Converting the manifest's
  // own metadata before anything uses it moves the frame decode, the palette domain, the
  // legend ticks and the probe together; a conversion later, on sampled values only,
  // would leave the legend labelling a celsius colour with kelvin numbers. A run already
  // published in Celsius only has its unit spelling normalised.
  for (const [name, variable] of Object.entries(manifest.variables)) {
    toCelsius(name, variable)
  }
  if (fieldManifest !== manifest) {
    for (const [name, variable] of Object.entries(fieldManifest.variables)) {
      toCelsius(name, variable)
    }
  }
  // Built without fetching anything. A field's data is added per position as it is
  // needed, so the frames are the index everything else keys on rather than the unit of
  // download.
  const frames: LoadedFrame[] = fieldManifest.frames.map((frame) => ({
    ...frame,
    label: frame.offsetHours === 0 ? 'Now' : `+${frame.offsetHours}h`,
    fields: {},
  }))
  const windAvailable = fieldManifest.frames.every(
    (frame) => frame.files[WIND_U_FIELD] && frame.files[WIND_V_FIELD],
  )
  // The first frame to fetch. The playhead opens at the clock, which usually sits between
  // two published steps, but loadFieldAt only accepts a published offset. This fetches the
  // last step at or before now -- usually the left edge of the band around the playhead --
  // instead of the first step, which nobody would be shown. The prefetcher loads the band.
  const initialOffset = openingOffset(
    fieldManifest.frames.map(({ offsetHours, validTime }) => ({ offsetHours, validTime })),
    replay ? new Date(replay.asOf) : new Date(),
    fieldManifest.runTime,
  )
  const tracksValue = (await earlyTracks) ?? await fetchJson(resolveUrl(manifestUrl, manifest.tracks))
  const storms = normalizeTracks(tracksValue as TrackDocument, manifest)

  const availableFields = Object.keys(fieldManifest.variables).filter(
    (name) =>
      name !== WIND_U_FIELD &&
      name !== WIND_V_FIELD &&
      // A layer is offered when any published step carries it. Requiring every step
      // hid the six-hour accumulation when its first block was absent, which is the
      // step a reader is most likely to open on.
      fieldManifest.frames.some((frame) => frame.files[name]),
  )
  const frameByOffset = new Map(frames.map((frame) => [frame.offsetHours, frame]))

  /**
   * One sampler per field, built once.
   *
   * This was rebuilt on every call, and a sampler is not free: it copies the frame array
   * and sorts it. Building a field's grid takes a sample per pixel, which is a little
   * over a million of them, so the grid cost a million array copies and a million sorts.
   * The wind sampler beside it was already hoisted, which is why the map was slow only
   * once a field layer was on it, and why a 16ms timer was taking over a second.
   */
  const fieldSamplers = new Map<string, ReturnType<typeof createAifsScalarSample>>()
  const fieldSampler = (name: string) => {
    const existing = fieldSamplers.get(name)
    if (existing) return existing
    const sampler = createAifsScalarSample(frames, fieldManifest.grid, name)
    fieldSamplers.set(name, sampler)
    return sampler
  }

  /**
   * One in-flight request per field and position, and a way to cancel a whole field.
   *
   * Keyed on both because a field is now fetched a position at a time: a promise held
   * against the field alone would have been shared by every position, so scrubbing to a
   * new one would wait on a fetch for an old one, or silently return without fetching.
   */
  const inFlight = new Map<string, Promise<boolean>>()
  const inflightControllers = new Map<string, AbortController>()
  // Keyed the same way as inFlight, so a failure and the request that caused it are about
  // the same thing. An abort is not recorded: a reader who changes their mind about which
  // layer they want should not come back to an error about the layer they cancelled.
  const failedKeys = new Set<string>()
  // Computed once per resident frame, and only when something asks. The scan is a
  // millisecond over a million cells, and doing it eagerly for every frame of every
  // layer would cost more than the frames themselves.
  const emptyFrames = new Map<string, boolean>()

  const cancelField = (name: string): void => {
    const controller = inflightControllers.get(name)
    if (controller) {
      controller.abort()
      inflightControllers.delete(name)
    }
  }

  /**
   * Fetch one frame of one field.
   *
   * Returns false rather than throwing, because a field that will not load is a state
   * the map paints around, not an exception that should take the page down. Already
   * resident frames are not refetched, which is what makes switching back to a layer
   * free and what makes an aborted fetch harmless: it is recorded as absent, not as
   * half-loaded.
   */
  const loadFieldAt = (name: string, offsetHours: number): Promise<boolean> => {
    const frame = frameByOffset.get(offsetHours)
    if (!frame) return Promise.resolve(false)
    if (frame.fields[name]) return Promise.resolve(true)
    if (!availableFields.includes(name) && name !== WIND_U_FIELD && name !== WIND_V_FIELD) {
      return Promise.resolve(false)
    }
    const key = `${name}@${offsetHours}`
    const existing = inFlight.get(key)
    if (existing) return existing
    // Asking again is how a retry works, so a field that failed once does not go on
    // returning the failure without the reader having asked for it a second time.
    failedKeys.delete(key)
    const file = frame.files[name]
    const variable = fieldManifest.variables[name]
    if (!file || !variable) return Promise.resolve(false)
    const controller = new AbortController()
    inflightControllers.set(name, controller)
    const request = (async () => {
      const response = await fetch(versionedBinaryUrl(resolveUrl(fieldManifestUrlResolved, file.url)), {
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`Frame request failed with ${response.status}`)
      const values = decodeFrame(await response.arrayBuffer(), variable, frame.width * frame.height)
      // Only recorded once the whole frame has decoded, so an abort part-way through
      // cannot leave a truncated array in place of a real field.
      emptyFrames.set(key, !values.some((v) => !Number.isNaN(v)))
      frame.fields[name] = values
      return true
    })()
      .catch(() => {
        if (controller.signal.aborted) return false
        failedKeys.add(key)
        return false
      })
      .finally(() => {
        inFlight.delete(key)
        if (inflightControllers.get(name) === controller) inflightControllers.delete(name)
      })
    inFlight.set(key, request)
    return request
  }

  /**
   * Fetch every position of a field, for the playback prefetcher.
   *
   * Sequential on purpose: the prefetcher is running ahead of a playhead, so the next
   * position is worth more than the last one, and a parallel burst of 25 requests at
   * 2MB each is the same thing that got the portal rate-limiting us.
   */
  const loadField = async (name: string, options: { signal?: AbortSignal } = {}): Promise<boolean> => {
    let complete = true
    for (const frame of frames) {
      if (options.signal?.aborted) return false
      const loaded = await loadFieldAt(name, frame.offsetHours)
      if (!loaded) complete = false
    }
    return complete
  }

  // Register each published level's scale before any UI asks for its palette, so
  // a level that is switched to on first paint already has a ramp.
  // Register the field manifest first so its published scale wins for layers it shares
  // with AIFS, then fill in the AIFS-only layers. Without the second pass an AIGFS
  // preview would not know the height, shear or humidity layers exist, so the picker
  // could not show them disabled with a reason. The registry is rebuilt from the current
  // pair of manifests so a model switch cannot inherit the previous model's ramp.
  resetManifestPalettes()
  for (const source of [fieldManifest, manifest]) {
    for (const [name, variable] of Object.entries(source.variables)) {
      const display = variable.display
      if (!display || typeof display.min !== 'number' || typeof display.max !== 'number') continue
    // The display is forwarded whole, not rebuilt key by key. Rebuilding it was the
    // fault behind invisible rain: the pipeline published `alphaCurve` and this call
    // did not mention it, so every field came back with the ribbon smoothstep, which
    // put the median accumulation at alpha 0. A new display key would have been
    // dropped the same way and the type would not have complained, because the
    // omission was in the argument and not in a declared type. `units` is the one
    // addition, and it comes off the variable rather than the display block.
    // min and max are destructured out and put back, because the guard above
    // establishes they are numbers while the wire type still has them optional.
      const { min, max, ...rest } = display
      registerFieldDisplay(name, { ...rest, min, max, units: variable.units })
    }
  }

  // The advisory is read from the packet. It is assembled by code and exists whether
  // or not a model was ever asked. A miss is ordinary: a run published before the
  // advisory existed has none.
  let advisory = null
  const advisories: Advisory[] = []
  let packet: PacketDocument | null = null
  if (packetValue && typeof packetValue === 'object') {
    packet = packetValue as PacketDocument
    const candidate = packet.advisory
    if (isAdvisory(candidate)) advisory = candidate
    // Every named storm's advisory, when the run covers more than the default one.
    // Read alongside the singular form, which stays the primary for anything that only
    // knows about one: old packets have no list, and the list is never required to be
    // present for the primary to work.
    if (Array.isArray(packet.advisories)) {
      for (const entry of packet.advisories) {
        if (isAdvisory(entry)) advisories.push(entry)
      }
    }
  }

  // Optional documents. They are declared before the forecast object because the
  // closures below read them: the contour and steering loaders are usable at bootstrap
  // and start returning data once the supplement has filled these in.
  let ridges: RidgeDocument | null = null
  let troughs: TroughDocument | null = null
  let contours: ContourDocument | null = null
  let contoursDocumentUrl: string | null = null
  let steering: SteeringDocument | null = null
  let steeringDocumentUrl: string | null = null
  let flow: FlowDocument | null = null
  let flowDocumentUrl: string | null = null
  let environment: EnvironmentDocument | null = null
  let ensemble: EnsembleDocument | null = null
  let modelTracks: ModelTrackSource[] = []
  const satelliteObservations: SatelliteObservation[] = []

  // Ridge and trough axes are only drawn by the height-field overlays. They are a large
  // JSON parse and are not part of the opening wind view, so they are fetched when a
  // height layer first asks for them rather than with every run.
  let ridgesPromise: Promise<RidgeDocument | null> | null = null
  const loadRidges = (): Promise<RidgeDocument | null> => {
    if (ridges) return Promise.resolve(ridges)
    if (!steeringSource.ridges) return Promise.resolve(null)
    if (!ridgesPromise) {
      ridgesPromise = fetchOptionalJson(
        resolveUrl(steeringSourceUrl, steeringSource.ridges),
      ).then(
        (value) => {
          ridges = value as RidgeDocument | null
          // The object is already on screen by the time a height layer asks for this;
          // keeping its field in step means the later supplemental merge cannot put the
          // null it was created with back over the document.
          forecast.ridges = ridges
          return ridges
        },
      )
    }
    return ridgesPromise
  }

  let troughsPromise: Promise<TroughDocument | null> | null = null
  const loadTroughs = (): Promise<TroughDocument | null> => {
    if (troughs) return Promise.resolve(troughs)
    if (!steeringSource.troughs) return Promise.resolve(null)
    if (!troughsPromise) {
      troughsPromise = fetchOptionalJson(
        resolveUrl(steeringSourceUrl, steeringSource.troughs),
      ).then(
        (value) => {
          troughs = value as TroughDocument | null
          forecast.troughs = troughs
          return troughs
        },
      )
    }
    return troughsPromise
  }

  /**
   * Precomputed contour geometry, read defensively like every optional document.
   *
   * The index is tiny; the geometry it names is fetched one field and hour at a time.
   * A malformed index, or a failed request for one file, leaves `contours` null and the
   * contour layer empty.
   */
  const contourCache = new Map<string, ContourCollection | null>()
  const contourInFlight = new Map<string, Promise<ContourCollection | null>>()
  const contourKey = (field: string, offsetHours: number) => `${field}@${offsetHours}`

  const loadContoursAt = (
    field: string,
    offsetHours: number,
  ): Promise<ContourCollection | null> => {
    const key = contourKey(field, offsetHours)
    if (contourCache.has(key)) return Promise.resolve(contourCache.get(key) ?? null)
    const existing = contourInFlight.get(key)
    if (existing) return existing
    const relative = contourUrlAt(contours, field, offsetHours)
    if (!relative || !contoursDocumentUrl) {
      // No geometry for this field/hour is not a failed request, so it is not cached as
      // a miss: a different run or a later frame may have it.
      return Promise.resolve(null)
    }
    const request = (async () => {
      try {
        const parsed = await fetchJson(resolveUrl(contoursDocumentUrl, relative))
        const collection = isContourCollection(parsed) ? parsed : null
        contourCache.set(key, collection)
        return collection
      } catch {
        contourCache.set(key, null)
        return null
      } finally {
        contourInFlight.delete(key)
      }
    })()
    contourInFlight.set(key, request)
    return request
  }

  const contoursAt = (field: string, offsetHours: number): ContourCollection | null =>
    contourCache.get(contourKey(field, offsetHours)) ?? null

  // The steering field, read the same way and failing the same way: a run without one is
  // simply a run whose steering layers have nothing to draw.
  //
  // The document alone is a few kilobytes -- the grid, the bands, the fitted circulations and
  // a filename per lead time. The bands themselves are not fetched here: they used to ride
  // along inside this document, which made every open of the app pay 4.25MB for flow that is
  // only drawn if a steering layer is switched on, and only for the hour on screen. They are
  // now one int16 file per lead time, fetched by `loadSteeringAt` when a layer asks.
  /**
   * Fetch one lead time's bands, decoding every band in the file at once.
   *
   * All of them rather than the one the reader is looking at, because they share a file: a
   * second request for another band of the same hour would be the same two and a half
   * megabytes again.
   */
  const steeringFieldsCache = new Map<number, SteeringFields | null>()
  const steeringInFlight = new Map<number, Promise<boolean>>()
  const steeringUrlOf = (offsetHours: number): string | null => {
    const lead = steering?.leadTimes?.find((step) => step?.offsetHours === offsetHours)
    return lead?.field ?? null
  }

  const loadSteeringAt = (offsetHours: number): Promise<boolean> => {
    const url = steeringUrlOf(offsetHours)
    if (!url) return Promise.resolve(false)
    if (steeringFieldsCache.has(offsetHours)) return Promise.resolve(true)
    const existing = steeringInFlight.get(offsetHours)
    if (existing) return existing
    const request = (async () => {
      try {
        const response = await fetch(
          versionedBinaryUrl(resolveUrl(steeringDocumentUrl ?? manifestUrl, url)),
        )
        if (!response.ok) throw new Error(`Steering request failed with ${response.status}`)
        const buffer = await response.arrayBuffer()
        const bands: SteeringFields['bands'] = {}
        for (const band of steering?.bands ?? []) {
          const decoded = decodeSteeringFields(buffer, steering, band.key)
          if (decoded?.bands[band.key]) bands[band.key] = decoded.bands[band.key]
        }
        // Recorded only once every band has decoded, so an abort part-way through cannot
        // leave a half-decoded hour in place of a real one.
        steeringFieldsCache.set(offsetHours, Object.keys(bands).length > 0 ? { bands } : null)
        return true
      } catch {
        steeringFieldsCache.set(offsetHours, null)
        return false
      } finally {
        steeringInFlight.delete(offsetHours)
      }
    })()
    steeringInFlight.set(offsetHours, request)
    return request
  }

  /** The bands for one lead time, or null while they are still on their way. */
  const steeringFieldsAt = (offsetHours: number): SteeringFields | null =>
    steeringFieldsCache.get(offsetHours) ?? null

  // The outflow/inflow flow. One file per level and hour, fetched only when a
  // divergence layer asks for that hour. The decoded bytes are cached as int8;
  // the Float32 view is built by the map only for the hour it is tracing.
  const flowFieldsCache = new Map<string, FlowGrid | null>()
  const flowInFlight = new Map<string, Promise<boolean>>()
  const flowKey = (level: number, offsetHours: number) => `${level}:${offsetHours}`
  const flowUrlOf = (level: number, offsetHours: number): string | null => {
    const lead = flow?.leadTimes?.find((step) => step?.offsetHours === offsetHours)
    return lead?.files?.[String(level)] ?? null
  }

  const loadFlowAt = (level: number, offsetHours: number): Promise<boolean> => {
    const key = flowKey(level, offsetHours)
    // A null entry is a failed decode, not a loaded hour: let the next call retry
    // instead of reporting success for a grid that is not there.
    if (flowFieldsCache.get(key)) return Promise.resolve(true)
    const existing = flowInFlight.get(key)
    if (existing) return existing
    const url = flowUrlOf(level, offsetHours)
    if (!url) return Promise.resolve(false)
    const request = (async () => {
      try {
        const response = await fetch(
          versionedBinaryUrl(resolveUrl(flowDocumentUrl ?? manifestUrl, url)),
        )
        if (!response.ok) throw new Error(`Flow request failed with ${response.status}`)
        const buffer = await response.arrayBuffer()
        const grid = decodeFlowFields(buffer, flow)
        flowFieldsCache.set(key, grid)
        return grid !== null
      } catch {
        flowFieldsCache.set(key, null)
        return false
      } finally {
        flowInFlight.delete(key)
      }
    })()
    flowInFlight.set(key, request)
    return request
  }

  /** The decoded flow grid for one level and hour, or null while it is on its way. */
  const flowFieldsAt = (level: number, offsetHours: number): FlowGrid | null =>
    flowFieldsCache.get(flowKey(level, offsetHours)) ?? null

  const fieldOverlay = fieldManifest !== manifest
  const forecast: ForecastData = {
    model: fieldManifest.model,
    sourceLabel: fieldOverlay
      ? `${fieldManifest.model} fields · ${manifest.model} advisory · ${fieldManifest.model} track`
      : manifest.attribution ?? `${manifest.model} · ${manifest.source}`,
    updatedAt: manifest.updatedAt,
    // The advisory and its agency observations remain keyed to the AIFS run. A field
    // model with its own deterministic track replaces only the displayed forecast
    // points; the field frames carry their own valid times against the same timeline.
    runTime: manifest.runTime,
    manifestUrl,
    fieldModelId: fieldManifest.modelId,
    fieldRunTime: fieldManifest.runTime,
    fieldUpdatedAt: fieldManifest.updatedAt,
    frames: frames.map(({ offsetHours, validTime, label }) => ({ offsetHours, validTime, label })),
    sample: createAifsSample(frames, fieldManifest.grid),
    availableFields,
    loadFieldAt,
    loadField,
    cancelField,
    fieldFailedAt: (name: string, offsetHours: number) => failedKeys.has(`${name}@${offsetHours}`),
    fieldIsEmptyAt: (name: string, offsetHours: number) => {
      const key = `${name}@${offsetHours}`
      if (emptyFrames.has(key)) return emptyFrames.get(key) ?? false
      const values = frameByOffset.get(offsetHours)?.fields[name]
      if (!values) return false
      const empty = !values.some((v) => !Number.isNaN(v))
      emptyFrames.set(key, empty)
      return empty
    },
    retryFieldAt: (name: string, offsetHours: number) => loadFieldAt(name, offsetHours),
    hasFieldAt: (name: string, offsetHours: number) => {
      const frame = frameByOffset.get(offsetHours)
      return Boolean(frame?.fields[name])
    },
    // Every position the run declares, which is what the prefetcher walks. Kept
    // alongside the offset list because a caller asking for "the rest of this field"
    // should not have to re-derive which positions exist.
    fieldOffsets: frames.map((frame) => frame.offsetHours),
    sampleField: (name: string, longitude: number, latitude: number, offsetHours: number) =>
      fieldSampler(name)(longitude, latitude, offsetHours),
    ridges,
    loadRidges,
    troughs,
    loadTroughs,
    contours,
    loadContoursAt,
    contoursAt,
    steering,
    loadSteeringAt,
    steeringFieldsAt,
    flow,
    loadFlowAt,
    flowFieldsAt,
    ensemble,
    advisory,
    advisories,
    detectedCentre: detectedCentreOf(packet),
    authorityFirstSeen: authorityFirstSeenOf(packet),
    satelliteObservations,
    loadSatelliteObservations: async () => satelliteObservations,
    environment,
    modelTracks,
    isDemo: false,
    ...(replay ? { replay } : {}),
  }

  // The satellite document is not part of the opening wind view. The app calls this
  // when the satellite layer, inset, tour or the data-updates page needs it.
  let satellitePromise: Promise<SatelliteObservation[]> | null = null
  forecast.loadSatelliteObservations = () => {
    if (satellitePromise) return satellitePromise
    satellitePromise = (async () => {
      const value = await fetchOptionalJson(satelliteObservationsUrl)
      let updatedAt: string | undefined
      let observations: SatelliteObservation[] = []
      if (value) {
        try {
          updatedAt =
            typeof (value as { updatedAt?: unknown }).updatedAt === 'string'
              ? (value as { updatedAt: string }).updatedAt
              : undefined
          observations = normalizeSatelliteObservations(value)
        } catch {
          observations = []
        }
      }
      satelliteObservations.splice(0, satelliteObservations.length, ...observations)
      forecast.satelliteObservations = satelliteObservations
      forecast.satelliteUpdatedAt = updatedAt
      return satelliteObservations
    })()
    return satellitePromise
  }

  // A usable run: identity, storms, advisory, frames and the loaders. Nothing that the
  // opening view does not need is allowed to hold this back.
  options.onBootstrap?.({ forecast, storms })

  // Only the current position of the wind is fetched up front. The whole run used to be,
  // which is 51MB at 13 frames and 103MB at 25; a position is 2MB. Everything else is a
  // position at a time, and playback prefetches ahead of itself.
  if (windAvailable) {
    await Promise.all([
      loadFieldAt(WIND_U_FIELD, initialOffset),
      loadFieldAt(WIND_V_FIELD, initialOffset),
    ])
  }
  // Settled either way: a failed frame must not leave the map waiting for a success.
  options.onFieldReady?.()

  // The rest is best effort. It runs after the opening field so the first paint is not
  // competing with documents the opening view does not use, and a missing document
  // leaves its layer empty rather than failing the run. Ridge and trough axes are not
  // here at all: they load the first time a height layer asks for them.
  const environmentUrl = resolveUrl(manifestUrl, 'environment.json')
  const [
    ensembleDocument,
    contoursDocument,
    steeringDocument,
    flowDocument,
    environmentDocument,
    guidance,
    fieldTrackValue,
    fieldEnsembleValue,
  ] = await Promise.all([
    loadEnsemble(manifest, manifestUrl),
    fetchOptionalJson(
      steeringSource.contours
        ? resolveUrl(steeringSourceUrl, steeringSource.contours)
        : null,
    ),
    fetchOptionalJson(
      steeringSource.steering
        ? resolveUrl(steeringSourceUrl, steeringSource.steering)
        : null,
    ),
    fetchOptionalJson(
      steeringSource.flow
        ? resolveUrl(steeringSourceUrl, steeringSource.flow)
        : null,
    ),
    fetchOptionalJson(environmentUrl),
    // Guidance is the same document in live and replay. A slot that has no guidance
    // document simply draws no comparison tracks; it is not a reason for the frontend
    // to special-case replay.
    loadGuidance().catch(() => [] as ModelTrackSource[]),
    fieldTracksPromise,
    fieldEnsemblePromise,
  ])

  ensemble = ensembleDocument
  if (contoursDocument && steeringSource.contours) {
    const url = resolveUrl(steeringSourceUrl, steeringSource.contours)
    contours = isContourDocument(contoursDocument) ? contoursDocument : null
    contoursDocumentUrl = contours ? url : null
  }
  if (steeringDocument && steeringSource.steering) {
    steering = steeringDocument as SteeringDocument | null
    steeringDocumentUrl = resolveUrl(steeringSourceUrl, steeringSource.steering)
  }
  if (flowDocument && steeringSource.flow) {
    flow = flowDocument as FlowDocument | null
    flowDocumentUrl = resolveUrl(steeringSourceUrl, steeringSource.flow)
  }
  if (isEnvironmentDocument(environmentDocument)) environment = environmentDocument
  modelTracks = guidance
  if (
    fieldManifest !== manifest &&
    isModelTrackDocument(fieldTrackValue) &&
    fieldTrackValue.runTime === fieldManifest.runTime
  ) {
    const guidanceSource = modelTracks.find(
      (source) => source.id === fieldManifest.modelId,
    )
    const fieldEnsemble =
      isEnsembleDocument(fieldEnsembleValue) &&
      fieldEnsembleValue.runTime === fieldManifest.runTime
        ? fieldEnsembleValue
        : (guidanceSource?.spread ?? null)
    const fieldTrackSource: ModelTrackSource = {
      id: fieldManifest.modelId,
      label: fieldManifest.model,
      kind: 'deterministic',
      source: fieldManifest.source,
      runTime: fieldTrackValue.runTime,
      tracks: fieldTrackValue.tracks,
      ...(fieldEnsemble ? { spread: fieldEnsemble } : {}),
    }
    modelTracks = [
      ...modelTracks.filter((source) => source.id !== fieldTrackSource.id),
      fieldTrackSource,
    ]
  }

  forecast.ensemble = ensemble
  forecast.contours = contours
  forecast.steering = steering
  forecast.flow = flow
  forecast.environment = environment
  forecast.modelTracks = modelTracks
  forecast.satelliteObservations = satelliteObservations

  return { forecast, storms }
}

/**
 * The first step's centre, which is the position the run was built around and the
 * one the advisory's storm was matched to.
 */
const detectedCentreOf = (packet: PacketDocument | null): { longitude: number; latitude: number } | null => {
  const direct = packet?.detectedCentre
  if (direct && Number.isFinite(direct.longitude) && Number.isFinite(direct.latitude)) {
    return { longitude: direct.longitude, latitude: direct.latitude }
  }
  const centre = packet?.steps?.[0]?.centre
  if (!centre || !Number.isFinite(centre.longitude) || !Number.isFinite(centre.latitude)) return null
  return { longitude: centre.longitude, latitude: centre.latitude }
}

const authorityFirstSeenOf = (
  packet: PacketDocument | null,
): Record<string, Record<string, string>> | undefined => {
  const value = packet?.authorityFirstSeen
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const found: Record<string, Record<string, string>> = {}
  for (const [source, entries] of Object.entries(value as Record<string, unknown>)) {
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue
    const clean: Record<string, string> = {}
    for (const [time, seen] of Object.entries(entries as Record<string, unknown>)) {
      if (typeof time === 'string' && typeof seen === 'string') clean[time] = seen
    }
    if (Object.keys(clean).length > 0) found[source.toLowerCase()] = clean
  }
  return Object.keys(found).length > 0 ? found : undefined
}

const demoResult = (warning?: string): ForecastLoadResult => ({
  forecast: createDemoForecast(),
  storms: createDemoStorms(),
  warning,
})

/**
 * Whether to serve the synthetic field instead of the real run.
 *
 * Opt in from the URL, never automatic. This used to be reachable two ways that
 * nobody chose deliberately: a VITE_DEMO_MODE build flag, and a catch that quietly
 * substituted the demo whenever the manifest failed to load. Both meant a reader could
 * be shown a smooth, plausible cyclone that was invented, with nothing to say so
 * beyond a small pill in a corner. A forecast tool that invents its own data is worse
 * than one that admits it has none, so the only route left is typing ?demo=1.
 */
export const urlDemo = (): boolean => {
  if (typeof window === 'undefined') return false
  const value = new URLSearchParams(window.location.search).get('demo')
  return value === '1' || value === 'true'
}

export const manifestUrl = (): string => {
  const slot = replaySlotId()
  if (slot) return historicalManifestUrl(slot)
  return import.meta.env.VITE_FORECAST_MANIFEST_URL || DEFAULT_MANIFEST_URL
}

/**
 * A non-production field-model preview selected with `?field=aigfs`.
 *
 * The trial tree is served by the dev server from `AIGFS_TRIAL_ROOT`; a production
 * build needs an explicit URL because the trial is deliberately not in R2. Keeping the
 * fallback development-only means a deployed app cannot silently show an experimental
 * field model.
 */
export const previewFieldManifestUrl = (modelId: string): string | undefined => {
  if (modelId !== 'aigfs') return undefined
  const configured = import.meta.env.VITE_AIGFS_TRIAL_MANIFEST_URL
  if (configured) return configured
  return import.meta.env.DEV ? '/aigfs/latest.json' : undefined
}

const requestedFieldModel = (): string | undefined => {
  if (typeof window === 'undefined') return undefined
  const value = new URLSearchParams(window.location.search).get('field')
  return value && value.trim() ? value.trim().toLowerCase() : undefined
}

/** The field-model preview currently selected, or `aifs` for the primary run. */
export const fieldModelPreview = (): 'aifs' | 'aigfs' =>
  requestedFieldModel() === 'aigfs' ? 'aigfs' : 'aifs'

/** Whether this build has a local trial URL for the AIGFS field preview. */
export const fieldModelPreviewAvailable = (): boolean =>
  Boolean(import.meta.env.DEV || import.meta.env.VITE_AIGFS_TRIAL_MANIFEST_URL)

/**
 * Reload on the selected field model.
 *
 * A reload is deliberate for the preview: the whole field cache, palettes and map
 * sampler are keyed to the run, and rebuilding them in place would be a larger change
 * than the preview needs. The primary AIFS advisory and tracks are reloaded too, and
 * the overlay in `loadAifs` keeps them regardless of which field manifest is active.
 */
export const setFieldModelPreview = (modelId: 'aifs' | 'aigfs'): void => {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (modelId === 'aigfs') url.searchParams.set('field', 'aigfs')
  else url.searchParams.delete('field')
  window.location.assign(url.toString())
}

/**
 * Load the real run, or the demo when explicitly asked for.
 *
 * Throws on failure. The caller shows the reason; it does not get an invented
 * substitute, because the one thing a reader cannot check for themselves is whether
 * the wind in front of them was ever measured.
 */
export const loadForecast = async (
  options: ForecastLoadOptions = {},
): Promise<ForecastLoadResult> => {
  if (urlDemo()) {
    const result = demoResult()
    // The demo is already in memory, so both phases are over before the caller can
    // paint. Keeping the callbacks means the app does not need a second path for it.
    options.onBootstrap?.(result)
    options.onFieldReady?.()
    return result
  }
  const fieldModel = requestedFieldModel()
  const fieldManifestUrl =
    options.fieldManifestUrl ??
    (fieldModel ? previewFieldManifestUrl(fieldModel) : undefined)
  return loadAifs(manifestUrl(), { ...options, fieldManifestUrl })
}

/**
 * Forecast dots to draw, excluding the step already marked by the current-position
 * dot. The orange marker is the only thing that should sit at the playhead; a white
 * forecast dot underneath it reads as a second, older position for the same centre.
 */
export const forecastPointsForDisplay = <T extends { offsetHours: number }>(
  points: readonly T[],
  currentOffset: number | undefined,
): T[] =>
  currentOffset === undefined
    ? [...points]
    : points.filter((point) => point.offsetHours !== currentOffset)

/**
 * The model points that are still ahead of the latest authority observation.
 *
 * The observed line is the authority for where the storm has been. A model forecast
 * position stamped before the latest observed fix is a claim about a time already
 * covered by observations, so drawing it beside the observed line presents a stale
 * forecast as if it were still useful. Keep the model points after that instant; the
 * timeline and current-position code still use the full `storm.points` array.
 */
export const forecastPointsAfterObserved = (storm: TropicalStorm): StormPoint[] => {
  const points = [...storm.points].sort((left, right) => left.offsetHours - right.offsetHours)
  let latestObserved = Number.NEGATIVE_INFINITY
  for (const observation of [
    ...(storm.observed ?? []),
    ...(storm.observedCurrent ? [storm.observedCurrent] : []),
  ]) {
    const stamp = 'validTime' in observation ? observation.validTime ?? observation.time : observation.time
    const at = Date.parse(stamp)
    if (Number.isFinite(at)) latestObserved = Math.max(latestObserved, at)
  }
  if (!Number.isFinite(latestObserved)) return points
  return points.filter((point) => {
    const at = Date.parse(point.validTime ?? point.time)
    return !Number.isFinite(at) || at > latestObserved
  })
}

/**
 * The segment that joins the latest observed position to the first forecast point.
 *
 * The solid observed line and the dotted forecast line used to start at different
 * places, leaving a gap exactly where the two claims meet. The connector is drawn as
 * part of the forecast line, so the reader sees where the model takes over.
 */
export const forecastConnector = (
  storm: TropicalStorm,
): [StormPoint, StormPoint] | null => {
  const observed = [...(storm.observed ?? [])]
    .filter((point) => Number.isFinite(Date.parse(point.validTime ?? point.time)))
    .sort((left, right) => Date.parse(left.validTime ?? left.time) - Date.parse(right.validTime ?? right.time))
  const forecast = forecastPointsAfterObserved(storm)
  if (observed.length === 0 || forecast.length === 0) return null
  return [observed[observed.length - 1], forecast[0]]
}

/** The forecast polyline including the connector from the last observation. */
export const forecastLinePoints = (storm: TropicalStorm): StormPoint[] => {
  const forecast = forecastPointsAfterObserved(storm)
  const connector = forecastConnector(storm)
  return connector ? [connector[0], ...forecast] : forecast
}

const pointTimeMs = (point: StormPoint): number =>
  Date.parse(point.validTime ?? point.time)

const interpolateStormPoint = (
  previous: StormPoint,
  next: StormPoint,
  alpha: number,
  offsetHours: number,
): StormPoint => {
  const longitudeDelta = ((next.longitude - previous.longitude + 540) % 360) - 180
  const startTime = pointTimeMs(previous)
  const endTime = pointTimeMs(next)
  const time = new Date(startTime + (endTime - startTime) * alpha).toISOString()
  const interpolateOptional = (a?: number, b?: number) =>
    Number.isFinite(a) && Number.isFinite(b)
      ? (a as number) + ((b as number) - (a as number)) * alpha
      : a ?? b
  return {
    offsetHours,
    time,
    validTime: time,
    longitude: wrapLongitude(previous.longitude + longitudeDelta * alpha),
    latitude: previous.latitude + (next.latitude - previous.latitude) * alpha,
    windKmh: interpolateOptional(previous.windKmh, next.windKmh),
    pressure: interpolateOptional(previous.pressure, next.pressure),
    kind: alpha < 1 ? previous.kind : next.kind,
  }
}

const pointOnTrackAtTime = (
  points: readonly StormPoint[],
  at: number,
  offsetHours: number,
): StormPoint | undefined => {
  const timed = points
    .filter(
      (point) =>
        Number.isFinite(point.longitude) &&
        Number.isFinite(point.latitude) &&
        Number.isFinite(pointTimeMs(point)),
    )
    .sort((left, right) => pointTimeMs(left) - pointTimeMs(right))
  if (timed.length === 0) return undefined
  if (at < pointTimeMs(timed[0]) || at > pointTimeMs(timed[timed.length - 1])) {
    return undefined
  }
  if (at === pointTimeMs(timed[0])) return { ...timed[0], offsetHours }
  if (at === pointTimeMs(timed[timed.length - 1])) {
    return { ...timed[timed.length - 1], offsetHours }
  }
  for (let index = 0; index < timed.length - 1; index += 1) {
    const previous = timed[index]
    const next = timed[index + 1]
    const start = pointTimeMs(previous)
    const end = pointTimeMs(next)
    if (at < start || at > end) continue
    const span = end - start
    return interpolateStormPoint(
      previous,
      next,
      span === 0 ? 0 : (at - start) / span,
      offsetHours,
    )
  }
  return undefined
}

/**
 * The position on the line the map actually draws, for the current timeline offset.
 *
 * The observed line is solid; the forecast line begins with a connector from its last
 * point to the first forecast step and is dashed thereafter. Using `stormPointAtOffset`
 * alone jumps from the model track to the observed line at the wrong place whenever the
 * authority fix and the six-hourly model grid are not aligned. This follows the displayed
 * polyline instead: the observed segment while the playhead is on it, the connector
 * between the last observation and the first forecast step, and the forecast points after
 * that.
 */
export const displayedTrackPointAtOffset = (
  storm: TropicalStorm,
  offsetHours: number,
  frames: readonly { offsetHours: number; validTime: string }[],
): StormPoint | undefined => {
  const current = validTimeAt([...frames], offsetHours)
  const at = current?.getTime() ?? Number.NaN
  if (!Number.isFinite(at)) return stormPointAtOffset(storm, offsetHours)

  const connector = forecastConnector(storm)
  if (!connector) return stormPointAtOffset(storm, offsetHours)

  const [lastObserved, firstForecast] = connector
  const lastObservedAt = pointTimeMs(lastObserved)
  const firstForecastAt = pointTimeMs(firstForecast)

  if (at <= lastObservedAt) {
    const observed = pointOnTrackAtTime(storm.observed ?? [], at, offsetHours)
    if (observed) return observed
  } else if (at < firstForecastAt) {
    const span = firstForecastAt - lastObservedAt
    return interpolateStormPoint(
      lastObserved,
      firstForecast,
      span === 0 ? 0 : (at - lastObservedAt) / span,
      offsetHours,
    )
  } else {
    const forecast = pointOnTrackAtTime(
      forecastPointsAfterObserved(storm),
      at,
      offsetHours,
    )
    if (forecast) return forecast
  }

  return stormPointAtOffset(storm, offsetHours)
}

export const stormPointAtOffset = (storm: TropicalStorm, offsetHours: number): StormPoint | undefined => {
  const points = [...storm.points].sort((a, b) => a.offsetHours - b.offsetHours)
  if (points.length === 0) return undefined
  const first = points[0]
  const last = points[points.length - 1]
  if (offsetHours < first.offsetHours || offsetHours > last.offsetHours) return undefined
  const boundedOffset = clampNumber(offsetHours, first.offsetHours, last.offsetHours)
  if (boundedOffset === first.offsetHours) return { ...first, offsetHours: boundedOffset }
  if (boundedOffset === last.offsetHours) return { ...last, offsetHours: boundedOffset }
  let nextIndex = 1
  while (nextIndex < points.length && points[nextIndex].offsetHours < boundedOffset) nextIndex += 1
  const previous = points[nextIndex - 1]
  const next = points[nextIndex]
  const span = next.offsetHours - previous.offsetHours
  const alpha = span === 0 ? 0 : (boundedOffset - previous.offsetHours) / span
  const longitudeDelta = ((next.longitude - previous.longitude + 540) % 360) - 180
  const interpolateOptional = (a?: number, b?: number) =>
    Number.isFinite(a) && Number.isFinite(b) ? (a as number) + ((b as number) - (a as number)) * alpha : a ?? b
  const startTime = new Date(previous.time).getTime()
  const endTime = new Date(next.time).getTime()
  const time = new Date(startTime + (endTime - startTime) * alpha).toISOString()
  return {
    offsetHours: boundedOffset,
    time,
    validTime: time,
    longitude: wrapLongitude(previous.longitude + longitudeDelta * alpha),
    latitude: previous.latitude + (next.latitude - previous.latitude) * alpha,
    windKmh: interpolateOptional(previous.windKmh, next.windKmh),
    pressure: interpolateOptional(previous.pressure, next.pressure),
    kind: boundedOffset === 0 ? 'observed' : 'forecast',
  }
}

const stormPoint = (
  offsetHours: number,
  time: string,
  longitude: number,
  latitude: number,
  windKnots: number,
  pressure: number,
  kind: 'observed' | 'forecast',
): StormPoint => ({ offsetHours, time, validTime: time, longitude, latitude, windKmh: windKnots * 1.852, pressure, kind })

const createTimeSeries = (start: Date, hours: number) =>
  Array.from({ length: hours / 6 + 1 }, (_, index) => new Date(start.getTime() + index * 6 * 60 * 60 * 1000).toISOString())

export const createDemoStorms = (): TropicalStorm[] => {
  const now = new Date()
  const times = createTimeSeries(now, 36)
  return [
    {
      id: 'aster-2026',
      name: 'Aster',
      basin: 'West Pacific',
      status: 'Developing',
      source: 'Demo scenario',
      centreSource: 'model',
      points: [
        stormPoint(0, times[0], 132.4, 10.8, 35, 1004, 'observed'),
        stormPoint(6, times[1], 130.2, 12.4, 40, 1001, 'forecast'),
        stormPoint(12, times[2], 128.0, 14.3, 45, 998, 'forecast'),
        stormPoint(18, times[3], 126.0, 16.6, 50, 994, 'forecast'),
        stormPoint(24, times[4], 124.1, 19.0, 55, 990, 'forecast'),
        stormPoint(30, times[5], 122.0, 21.3, 60, 986, 'forecast'),
      ],
    },
    {
      id: 'lina-2026',
      name: 'Lina',
      basin: 'South China Sea',
      status: 'Watch',
      source: 'Demo scenario',
      centreSource: 'model',
      points: [
        stormPoint(0, times[0], 116.7, 14.1, 30, 1006, 'observed'),
        stormPoint(6, times[1], 115.5, 15.2, 35, 1002, 'forecast'),
        stormPoint(12, times[2], 114.3, 16.6, 40, 998, 'forecast'),
        stormPoint(18, times[3], 113.0, 18.0, 45, 994, 'forecast'),
        stormPoint(24, times[4], 111.5, 19.4, 50, 990, 'forecast'),
      ],
    },
    {
      id: 'niko-2026',
      name: 'Niko',
      basin: 'East Pacific',
      status: 'Active',
      source: 'Demo scenario',
      centreSource: 'model',
      points: [
        stormPoint(0, times[0], -112.2, 14.2, 45, 1000, 'observed'),
        stormPoint(6, times[1], -114.0, 15.1, 50, 996, 'forecast'),
        stormPoint(12, times[2], -115.6, 16.3, 55, 992, 'forecast'),
        stormPoint(18, times[3], -117.0, 17.5, 60, 988, 'forecast'),
      ],
    },
  ]
}

export const formatWind = (windKmh?: number) => (Number.isFinite(windKmh) ? `${Math.round(windKmh as number)} km/h` : '—')
export const formatPressure = (pressure?: number) => (Number.isFinite(pressure) ? `${Math.round(pressure as number)} hPa` : '—')
export const formatLongitude = (longitude: number) => {
  const direction = longitude >= 0 ? 'E' : 'W'
  return `${Math.abs(longitude).toFixed(1)}°${direction}`
}
export const formatLatitude = (latitude: number) => {
  const direction = latitude >= 0 ? 'N' : 'S'
  return `${Math.abs(latitude).toFixed(1)}°${direction}`
}
export const formatLongitudePrecise = (longitude: number) => {
  const direction = longitude >= 0 ? 'E' : 'W'
  return `${Math.abs(longitude).toFixed(4)}°${direction}`
}
export const formatLatitudePrecise = (latitude: number) => {
  const direction = latitude >= 0 ? 'N' : 'S'
  return `${Math.abs(latitude).toFixed(4)}°${direction}`
}
export const formatCoordinatePair = (latitude: number, longitude: number) =>
  `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
const EARTH_RADIUS_KM = 6371.0088
export const distanceKm = (latitudeA: number, longitudeA: number, latitudeB: number, longitudeB: number) => {
  const dLat = (latitudeB - latitudeA) * DEG_TO_RAD
  const dLon = (longitudeB - longitudeA) * DEG_TO_RAD
  const latA = latitudeA * DEG_TO_RAD
  const latB = latitudeB * DEG_TO_RAD
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(latA) * Math.cos(latB) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}
export const formatOffset = (offsetHours: number, t: (key: string) => string = (key) => key) => {
  // Not "Now". Step zero is the run's initialisation time, which is an analysis and can
  // be eleven hours old; calling it now is a false claim about the clock, and it is also
  // empty for anything accumulated, which makes it look broken rather than old.
  if (offsetHours === 0) return t('timeline.runTime')
  const sign = offsetHours > 0 ? '+' : ''
  // Minutes rather than a rounded hour, because the timeline is continuous: a playhead
  // sitting on +141h24m labelled "+141h" is 24 minutes from where it says it is, which is
  // the whole thing a continuous timeline is for. Whole hours stay as they were, so every
  // published step still reads the way it always has. The units are the bare letters
  // already used throughout the interface ("+6h", "km/h", "m/s"), so this needs no
  // translation of its own.
  const whole = Math.floor(Math.abs(offsetHours))
  const minutes = Math.round((Math.abs(offsetHours) - whole) * 60)
  if (minutes === 0) return `${sign}${whole}h`
  // Rounding 59.7 minutes can carry into the next hour, which would read as +141h60m.
  if (minutes === 60) return `${sign}${whole + 1}h`
  return `${sign}${whole}h${minutes}m`
}
export const degreesToRadians = (degrees: number) => degrees * DEG_TO_RAD
export const radiansToDegrees = (radians: number) => radians / DEG_TO_RAD
export const angularDistance = (longitude: number, centerLongitude: number) => {
  let delta = longitude - centerLongitude
  if (delta > 180) delta -= 360
  if (delta < -180) delta += 360
  return delta * DEG_TO_RAD
}
