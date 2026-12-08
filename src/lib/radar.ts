/**
 * Observed weather radar for the northwest Pacific.
 *
 * Three products are deliberately kept apart rather than blended into one picture:
 *
 * - RainViewer is a broad composite of national radar networks. It is the only free
 *   source that reaches across the whole basin, but its public API stops at zoom 7 and
 *   its terms are for personal and educational use.
 * - JMA publishes the Japanese high-resolution precipitation nowcast as Web Mercator
 *   tiles. It is official, five-minute data, and covers Japan and its offshore waters.
 * - HKO publishes Hong Kong's 64, 128 and 256 km radar as georeferenced PNGs. The
 *   images have no CORS headers, so the pipeline republishes them beside the forecast.
 *
 * A reader who is looking at Japan should get JMA, a reader over Hong Kong should get
 * HKO, and everyone else should get RainViewer. That is what `bestRadarProduct` is for.
 */

import {
  buildSatelliteRange,
  satelliteLongitudeIntervals,
  type SatelliteFrame,
  type SatelliteRangeSet,
} from './satellite'

export const RADAR_LAYER_PREFIX = 'radar:'
export const RADAR_BEST_KEY = `${RADAR_LAYER_PREFIX}best`

export const RAINVIEWER_API_URL = 'https://api.rainviewer.com/public/weather-maps.json'
export const JMA_N1_URL = 'https://www.jma.go.jp/bosai/jmatile/data/nowc/targetTimes_N1.json'
export const JMA_TILE_ROOT = 'https://www.jma.go.jp/bosai/jmatile/data/nowc'

/**
 * Where the HKO publisher writes its document. It is on the forecast host rather than
 * hko.gov.hk because HKO sends no CORS headers and a browser cannot read the images
 * across origins.
 */
export const DEFAULT_RADAR_DOCUMENT_URL =
  'https://winddata.littleai.space/radar/latest.json'

export const radarDocumentUrl = (): string =>
  import.meta.env.VITE_RADAR_DOCUMENT_URL || DEFAULT_RADAR_DOCUMENT_URL

export type RadarKind = 'composite' | 'regional'
export type RadarDelivery = 'tiles' | 'image'
export type RadarLegendKind =
  | 'rain-rate'
  | 'intensity'
  | 'hko-rain-rate'
  | 'rainviewer-dbz'

/**
 * A product whose coverage is a single radar range circle. The circle is the area with
 * data; the rectangle around it is the image footprint, whose corners are not observed.
 */
export interface RadarCoverageMask {
  longitude: number
  latitude: number
  radiusKm: number
}

export interface RadarBounds {
  west: number
  south: number
  east: number
  north: number
}

export interface RadarProduct {
  id: string
  /** i18n key for the product name shown in the picker and legend. */
  labelKey: string
  kind: RadarKind
  delivery: RadarDelivery
  /** Pixel size of one source tile. RainViewer supports 256 and 512. */
  tileSize: 256 | 512
  /** What the colours mean, which decides the legend's unit and ticks. */
  legend: RadarLegendKind
  /** A fixed range circle for products whose image corners are not observed. */
  coverageMask?: RadarCoverageMask
  source: string
  attribution: string
  attributionUrl: string
  coverage: RadarBounds
  cadenceMinutes: number
  /** Native resolution, approximately, at the product's centre. */
  nativeResolutionKm: number
  /** Highest zoom the source publishes; MapLibre overzooms above it. */
  maxZoom: number
  /** Default playback window in hours. */
  defaultSpanHours: number
  /** Longest window the source can provide. */
  maxSpanHours: number
  /** Default playback interval in minutes. */
  defaultStepMinutes: number
  /** Smaller means a more local, higher-resolution product for "best available". */
  rank: number
}

export interface RadarSourceFrame {
  validTime: string
  /** Tile template with `{z}`, `{x}` and `{y}` for tile products. */
  tileTemplate?: string
  /**
   * A coverage mask for tile products. Transparent cells have radar coverage; opaque
   * cells do not. RainViewer publishes this separately from the radar frame.
   */
  coverageTileTemplate?: string
  /** Absolute or document-relative image URL for image products. */
  imageUrl?: string
  /** The image's geographic rectangle, when it is not the product's own coverage. */
  bounds?: RadarBounds
  /** JMA's two timestamps, kept for the tile path and for tests. */
  basetime?: string
  validtime?: string
}

export interface RadarFrame extends RadarSourceFrame {
  /** Hours from the first frame in the selected window. */
  offsetHours: number
  /** Full ISO instant, used by the timeline and labels. */
  time: string
}

export interface RadarRangeSet {
  timelineFrames: RadarFrame[]
  playbackFrames: RadarFrame[]
  stepMinutes: number
  spanHours: number
  latestTime: string | null
}

const PRODUCTS: RadarProduct[] = [
  {
    id: 'rainviewer-nwp',
    labelKey: 'radar.product.rainviewer',
    kind: 'composite',
    delivery: 'tiles',
    tileSize: 512,
    legend: 'rainviewer-dbz',
    source: 'RainViewer',
    attribution: 'RainViewer radar composite',
    attributionUrl: 'https://www.rainviewer.com/',
    coverage: { west: 90, south: -10, east: 180, north: 50 },
    cadenceMinutes: 10,
    nativeResolutionKm: 4,
    maxZoom: 7,
    defaultSpanHours: 1,
    maxSpanHours: 2,
    defaultStepMinutes: 10,
    rank: 30,
  },
  {
    id: 'jma-hrpn',
    labelKey: 'radar.product.jma',
    kind: 'regional',
    delivery: 'tiles',
    tileSize: 256,
    legend: 'rain-rate',
    source: 'Japan Meteorological Agency',
    attribution: 'Japan Meteorological Agency, High-Resolution Precipitation Nowcast',
    attributionUrl: 'https://www.jma.go.jp/bosai/nowc/',
    coverage: { west: 122, south: 22, east: 149, north: 46 },
    cadenceMinutes: 5,
    nativeResolutionKm: 1,
    maxZoom: 6,
    defaultSpanHours: 3,
    maxSpanHours: 3,
    defaultStepMinutes: 10,
    rank: 20,
  },
  {
    id: 'hko-radar-256',
    labelKey: 'radar.product.hko256',
    kind: 'regional',
    delivery: 'image',
    tileSize: 256,
    legend: 'hko-rain-rate',
    coverageMask: { longitude: 114.17167, latitude: 22.303335, radiusKm: 256 },
    source: 'Hong Kong Observatory',
    attribution: 'Hong Kong Observatory weather radar, 256 km range',
    attributionUrl: 'https://www.hko.gov.hk/en/wxinfo/radars/radar.htm',
    coverage: { west: 111.68321, south: 19.98259, east: 116.66013, north: 24.58614 },
    cadenceMinutes: 6,
    nativeResolutionKm: 0.5,
    maxZoom: 10,
    defaultSpanHours: 2,
    maxSpanHours: 2,
    defaultStepMinutes: 6,
    rank: 12,
  },
  {
    id: 'hko-radar-128',
    labelKey: 'radar.product.hko128',
    kind: 'regional',
    delivery: 'image',
    tileSize: 256,
    legend: 'hko-rain-rate',
    coverageMask: { longitude: 114.17167, latitude: 22.303335, radiusKm: 128 },
    source: 'Hong Kong Observatory',
    attribution: 'Hong Kong Observatory weather radar, 128 km range',
    attributionUrl: 'https://www.hko.gov.hk/en/wxinfo/radars/radar.htm',
    coverage: { west: 112.92745, south: 21.14752, east: 115.41589, north: 23.44966 },
    cadenceMinutes: 6,
    nativeResolutionKm: 0.25,
    maxZoom: 11,
    defaultSpanHours: 2,
    maxSpanHours: 2,
    defaultStepMinutes: 6,
    rank: 10,
  },
  {
    id: 'hko-radar-064',
    labelKey: 'radar.product.hko64',
    kind: 'regional',
    delivery: 'image',
    tileSize: 256,
    legend: 'hko-rain-rate',
    coverageMask: { longitude: 114.17167, latitude: 22.303335, radiusKm: 64 },
    source: 'Hong Kong Observatory',
    attribution: 'Hong Kong Observatory weather radar, 64 km range',
    attributionUrl: 'https://www.hko.gov.hk/en/wxinfo/radars/radar_range1.htm',
    coverage: { west: 113.54956, south: 21.72659, east: 114.79378, north: 22.8777 },
    cadenceMinutes: 6,
    nativeResolutionKm: 0.125,
    maxZoom: 12,
    defaultSpanHours: 2,
    maxSpanHours: 2,
    defaultStepMinutes: 6,
    rank: 8,
  },
]

export const radarProducts = (): RadarProduct[] => PRODUCTS

export const radarProduct = (id: string | null | undefined): RadarProduct | null =>
  PRODUCTS.find((product) => product.id === id) ?? null

export const radarLayerKey = (id: string): string => `${RADAR_LAYER_PREFIX}${id}`

export const isRadarLayerKey = (key: string): boolean => key.startsWith(RADAR_LAYER_PREFIX)

export const radarProductIdOfLayerKey = (key: string): string | null =>
  isRadarLayerKey(key) && key !== RADAR_BEST_KEY
    ? key.slice(RADAR_LAYER_PREFIX.length)
    : null

/** Whether a point lies inside a product's published footprint. */
export const radarCoverageContains = (
  product: Pick<RadarProduct, 'coverage'>,
  longitude: number,
  latitude: number,
): boolean => {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return false
  const south = Math.min(product.coverage.south, product.coverage.north)
  const north = Math.max(product.coverage.south, product.coverage.north)
  if (latitude < south || latitude > north) return false
  const intervals = satelliteLongitudeIntervals(product.coverage)
  return intervals.some(([west, east]) => longitude >= west && longitude <= east)
}

/**
 * Whether a product has any imagery over the visible map rectangle.
 *
 * This is the same intersection test the satellite picker uses, so a viewport that
 * merely clips the edge of a radar footprint still leaves the product selectable.
 */
export const radarProductCoversBounds = (
  product: RadarProduct,
  bounds: RadarBounds,
): boolean => {
  const south = Math.min(bounds.south, bounds.north)
  const north = Math.max(bounds.south, bounds.north)
  if (north < product.coverage.south || south > product.coverage.north) return false
  const visible = satelliteLongitudeIntervals(bounds)
  const covered = satelliteLongitudeIntervals(product.coverage)
  return visible.some(([left, right]) =>
    covered.some(([coverLeft, coverRight]) => left < coverRight && coverLeft < right),
  )
}

/** Whether one product's footprint contains the whole viewport. */
export const radarCoverageContainsBounds = (
  product: Pick<RadarProduct, 'coverage'>,
  bounds: RadarBounds,
): boolean => {
  const south = Math.min(bounds.south, bounds.north)
  const north = Math.max(bounds.south, bounds.north)
  if (south < product.coverage.south || north > product.coverage.north) return false
  const visible = satelliteLongitudeIntervals(bounds)
  const covered = satelliteLongitudeIntervals(product.coverage)
  return visible.every(([left, right]) =>
    covered.some(([coverLeft, coverRight]) => left >= coverLeft && right <= coverRight),
  )
}

/**
 * The highest-resolution product that contains the whole viewport.
 *
 * HKO's three ranges are tried from the tightest outward, then JMA, then the basin
 * composite. If no product contains the viewport, the widest intersecting product wins:
 * a basin-wide view that happens to include Hong Kong must not be answered with the 64 km
 * box merely because the centre is inside it.
 */
export const bestRadarProduct = (
  bounds: RadarBounds,
  products: RadarProduct[] = PRODUCTS,
): RadarProduct | null => {
  const containing = products
    .filter((product) => radarCoverageContainsBounds(product, bounds))
    .sort((left, right) => left.rank - right.rank)
  if (containing.length > 0) return containing[0]
  const area = (product: RadarProduct) =>
    Math.abs(product.coverage.east - product.coverage.west) *
    Math.abs(product.coverage.north - product.coverage.south)
  return (
    [...products]
      .filter((product) => radarProductCoversBounds(product, bounds))
      .sort((left, right) => area(right) - area(left))[0] ?? null
  )
}

/**
 * The basin-wide fallback for "best radar" before the map has reported its bounds.
 *
 * RainViewer is the only product that covers the whole northwest Pacific, so it is the
 * honest default while the viewport is unknown. Once the map reports a rectangle, the
 * best product is recomputed from it.
 */
export const RADAR_BEST_FALLBACK_BOUNDS: RadarBounds = {
  west: 100,
  south: 0,
  east: 160,
  north: 35,
}

/** Resolve a picker value to the product currently drawn for it. */
export const resolveRadarProduct = (
  id: string | null | undefined,
  bounds: RadarBounds | null,
): RadarProduct | null =>
  id === RADAR_BEST_KEY
    ? bestRadarProduct(bounds ?? RADAR_BEST_FALLBACK_BOUNDS)
    : radarProduct(id)

/** The default playback window for a newly selected product. */
export const defaultRadarSpanHours = (product: RadarProduct): number =>
  product.defaultSpanHours

/** The default frame interval for a newly selected product. */
export const defaultRadarStepMinutes = (product: RadarProduct): number =>
  product.defaultStepMinutes

export const DEFAULT_RADAR_OPACITY = 0.82

const isoSecond = (milliseconds: number): string =>
  new Date(milliseconds).toISOString().replace(/\.\d{3}Z$/, 'Z')

const jmaTime = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(value.trim())
  if (!match) return null
  const [, year, month, day, hour, minute, second] = match
  return `${year}-${month}-${day}T${hour}:${minute}:${second}Z`
}

/**
 * Parse RainViewer's public index into source frames.
 *
 * The path is opaque and can change; the host is part of the response for the same
 * reason. Both are used verbatim, so a path scheme change does not need a code change.
 */
export const parseRainViewerFrames = (value: unknown): RadarSourceFrame[] => {
  if (!value || typeof value !== 'object') return []
  const root = value as { host?: unknown; radar?: { past?: unknown } }
  const host = typeof root.host === 'string' ? root.host.replace(/\/+$/, '') : ''
  const past = root.radar?.past
  if (!host || !Array.isArray(past)) return []
  const frames: RadarSourceFrame[] = []
  const seen = new Set<string>()
  for (const entry of past) {
    if (!entry || typeof entry !== 'object') continue
    const frame = entry as { time?: unknown; path?: unknown }
    if (typeof frame.time !== 'number' || !Number.isFinite(frame.time)) continue
    if (typeof frame.path !== 'string' || !frame.path.startsWith('/')) continue
    const validTime = isoSecond(frame.time * 1000)
    if (seen.has(validTime)) continue
    seen.add(validTime)
    frames.push({
      validTime,
      tileTemplate: `${host}${frame.path}/512/{z}/{x}/{y}/2/1_0.png`,
      coverageTileTemplate: `${host}/v2/coverage/0/512/{z}/{x}/{y}/0/0_0.png`,
    })
  }
  return frames.sort((left, right) => Date.parse(left.validTime) - Date.parse(right.validTime))
}

/**
 * Where the RainViewer index is read from.
 *
 * Production points this at the R2-backed Worker so the browser never spends its own
 * RainViewer request budget on the index. Development and an unconfigured build keep
 * the public endpoint, which is still usable at the reduced frame count.
 */
export const RAINVIEWER_PROXY_INDEX_URL =
  'https://winddata.littleai.space/rainviewer/index.json'

/**
 * Production builds use the R2-backed proxy even when the build environment does not
 * set an explicit URL. A Cloudflare build of this repository runs `npm run build`, not
 * `build:production`, so relying on an environment variable alone left the deployed app
 * calling RainViewer directly. Development keeps the direct endpoint so the local map
 * works without a Worker deploy.
 */
export const DEFAULT_RAINVIEWER_INDEX_URL = import.meta.env.DEV
  ? RAINVIEWER_API_URL
  : RAINVIEWER_PROXY_INDEX_URL

export const rainViewerIndexUrl = (): string =>
  import.meta.env.VITE_RAINVIEWER_INDEX_URL || DEFAULT_RAINVIEWER_INDEX_URL

const RAINVIEWER_INDEX_TTL_MS = 5 * 60_000
const RAINVIEWER_INDEX_MAX_RETRY_MS = 5_000

interface RainViewerIndexCache {
  fetchedAt: number
  frames: RadarSourceFrame[]
}

let rainViewerIndexCache: RainViewerIndexCache | null = null
let rainViewerIndexInFlight: Promise<RadarSourceFrame[]> | null = null

/** Test hook: clear the module cache without exposing it to the app. */
export const resetRainViewerIndexCache = (): void => {
  rainViewerIndexCache = null
  rainViewerIndexInFlight = null
}

const retryAfterMs = (response: Response): number | null => {
  const value = response.headers.get('retry-after')
  if (!value) return null
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null
}

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    globalThis.setTimeout(resolve, milliseconds)
  })

const fetchRainViewerIndex = async (force: boolean): Promise<RadarSourceFrame[]> => {
  if (!force && rainViewerIndexCache && Date.now() - rainViewerIndexCache.fetchedAt < RAINVIEWER_INDEX_TTL_MS) {
    return rainViewerIndexCache.frames
  }
  if (!force && rainViewerIndexInFlight) return rainViewerIndexInFlight

  const task = (async () => {
    let response: Response | null = null
    for (let attempt = 0; attempt < 2; attempt += 1) {
      response = await fetch(rainViewerIndexUrl(), {
        cache: 'no-cache',
        headers: { accept: 'application/json' },
      })
      if (response.status !== 429) break
      const delay = retryAfterMs(response) ?? 1_000
      if (attempt > 0 || delay > RAINVIEWER_INDEX_MAX_RETRY_MS) break
      await wait(delay)
    }
    if (!response) throw new Error('RainViewer index unavailable')
    if (!response.ok) {
      const delay = retryAfterMs(response)
      throw new Error(
        `RainViewer index failed with ${response.status}` +
          (delay === null ? '' : `; retry after ${Math.ceil(delay / 1000)}s`),
      )
    }
    const frames = parseRainViewerFrames(await response.json())
    if (frames.length === 0) throw new Error('RainViewer index contained no frames')
    rainViewerIndexCache = { fetchedAt: Date.now(), frames }
    return frames
  })()

  rainViewerIndexInFlight = task
  try {
    return await task
  } finally {
    if (rainViewerIndexInFlight === task) rainViewerIndexInFlight = null
  }
}

export const fetchRainViewerFrames = async (
  _signal?: AbortSignal,
  force = false,
): Promise<RadarSourceFrame[]> => fetchRainViewerIndex(force)

/**
 * Parse JMA's N1 manifest into analysis frames.
 *
 * The manifest contains both the analysis leg (basetime == validtime) and a forecast
 * leg. Only the analysis leg is observed radar; the forecast leg is JMA's nowcast and
 * is deliberately not mixed into a layer whose label says "observed".
 */
export const parseJmaFrames = (value: unknown): RadarSourceFrame[] => {
  if (!Array.isArray(value)) return []
  const frames: RadarSourceFrame[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as { basetime?: unknown; validtime?: unknown }
    if (record.basetime !== record.validtime) continue
    const validTime = jmaTime(record.validtime)
    const basetime = typeof record.basetime === 'string' ? record.basetime.trim() : ''
    if (!validTime || !basetime || seen.has(validTime)) continue
    seen.add(validTime)
    frames.push({
      validTime,
      basetime,
      validtime: basetime,
      tileTemplate:
        `${JMA_TILE_ROOT}/${basetime}/none/${basetime}/surf/hrpns/{z}/{x}/{y}.png`,
    })
  }
  return frames.sort((left, right) => Date.parse(left.validTime) - Date.parse(right.validTime))
}

export const fetchJmaFrames = async (signal?: AbortSignal): Promise<RadarSourceFrame[]> => {
  const response = await fetch(JMA_N1_URL, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error(`JMA radar index failed with ${response.status}`)
  return parseJmaFrames(await response.json())
}

export interface HkoRadarFrameWire {
  validTime: string
  url: string
  bounds?: RadarBounds
}

export interface HkoRadarProductWire {
  id: string
  rangeKm: number
  cadenceMinutes: number
  bounds: RadarBounds
  frames: HkoRadarFrameWire[]
}

export interface HkoRadarDocument {
  schemaVersion: 1
  generatedAt: string
  products: HkoRadarProductWire[]
}

const isBounds = (value: unknown): value is RadarBounds => {
  if (!value || typeof value !== 'object') return false
  const bounds = value as Partial<RadarBounds>
  return (
    [bounds.west, bounds.south, bounds.east, bounds.north].every(
      (number) => typeof number === 'number' && Number.isFinite(number),
    )
  )
}

export const isHkoRadarDocument = (value: unknown): value is HkoRadarDocument => {
  if (!value || typeof value !== 'object') return false
  const document = value as Partial<HkoRadarDocument>
  return (
    document.schemaVersion === 1 &&
    typeof document.generatedAt === 'string' &&
    Array.isArray(document.products) &&
    document.products.every(
      (product) =>
        product &&
        typeof product.id === 'string' &&
        Number.isFinite(product.rangeKm) &&
        Number.isFinite(product.cadenceMinutes) &&
        isBounds(product.bounds) &&
        Array.isArray(product.frames) &&
        product.frames.every(
          (frame) =>
            frame &&
            typeof frame.validTime === 'string' &&
            typeof frame.url === 'string' &&
            (frame.bounds === undefined || isBounds(frame.bounds)),
        ),
    )
  )
}

const resolveUrl = (base: string, relative: string): string => {
  try {
    const absoluteBase = new URL(
      base,
      typeof window === 'undefined' ? 'http://localhost/' : window.location.href,
    ).toString()
    return new URL(relative, absoluteBase).toString()
  } catch {
    return relative
  }
}

let hkoDocumentPromise: Promise<HkoRadarDocument | null> | null = null

/** Fetch the HKO document once per session; the three ranges share it. */
export const loadHkoRadarDocument = (
  signal?: AbortSignal,
  force = false,
): Promise<HkoRadarDocument | null> => {
  if (force) hkoDocumentPromise = null
  if (hkoDocumentPromise) return hkoDocumentPromise
  const url = radarDocumentUrl()
  hkoDocumentPromise = (async () => {
    try {
      const response = await fetch(url, { signal, cache: 'no-store' })
      if (!response.ok) return null
      const value = await response.json()
      return isHkoRadarDocument(value) ? value : null
    } catch {
      return null
    }
  })()
  // A missing or malformed document is not cached for the session: the publisher may
  // appear between two attempts, and the retry button must be able to ask again.
  void hkoDocumentPromise.then((document) => {
    if (document === null) hkoDocumentPromise = null
  })
  return hkoDocumentPromise
}

export const hkoFramesForProduct = (
  document: HkoRadarDocument | null,
  productId: string,
): RadarSourceFrame[] => {
  const product = document?.products.find((candidate) => candidate.id === productId)
  if (!product) return []
  const base = radarDocumentUrl()
  return product.frames
    .map((frame) => ({
      validTime: frame.validTime,
      imageUrl: resolveUrl(base, frame.url),
      bounds: frame.bounds ?? product.bounds,
    }))
    .sort((left, right) => Date.parse(left.validTime) - Date.parse(right.validTime))
}

export const fetchRadarFrames = async (
  product: RadarProduct,
  signal?: AbortSignal,
  force = false,
): Promise<RadarSourceFrame[]> => {
  if (product.id === 'rainviewer-nwp') return fetchRainViewerFrames(signal, force)
  if (product.id === 'jma-hrpn') return fetchJmaFrames(signal)
  const document = await loadHkoRadarDocument(signal, force)
  return hkoFramesForProduct(document, product.id)
}

/**
 * Turn source frames into the timeline and playback lists the map expects.
 *
 * The frame builder is shared with satellite: both are lists of real observations
 * with gaps, and the same bucketing rules keep a missing slot a missing slot rather
 * than inventing a frame.
 */
export const buildRadarRange = (
  sourceFrames: readonly RadarSourceFrame[],
  options: {
    spanHours: number
    stepMinutes: number
    maxFrames?: number
  },
): RadarRangeSet => {
  if (sourceFrames.length === 0) {
    return {
      timelineFrames: [],
      playbackFrames: [],
      stepMinutes: options.stepMinutes,
      spanHours: 0,
      latestTime: null,
    }
  }
  const byTime = new Map<number, RadarSourceFrame>()
  for (const frame of sourceFrames) {
    const at = Date.parse(frame.validTime)
    if (Number.isFinite(at)) byTime.set(at, frame)
  }
  const times = [...byTime.keys()].sort((left, right) => left - right)
  const latest = times[times.length - 1]
  const spanHours = Math.max(0, options.spanHours)
  const startMs = spanHours > 0 ? latest - spanHours * 3_600_000 : times[0]
  const range: SatelliteRangeSet = buildSatelliteRange(
    times.map((time) => isoSecond(time)),
    {
      startMs,
      endMs: latest,
      playbackStartMs: startMs,
      stepMinutes: options.stepMinutes,
      nativeStepMinutes: Math.max(1, options.stepMinutes),
      maxFrames: options.maxFrames ?? 60,
    },
  )
  const toRadar = (frame: SatelliteFrame): RadarFrame | null => {
    const source = byTime.get(Date.parse(frame.validTime))
    if (!source) return null
    return {
      ...source,
      offsetHours: frame.offsetHours,
      time: frame.time,
    }
  }
  const timelineFrames = range.timelineFrames
    .map(toRadar)
    .filter((frame): frame is RadarFrame => frame !== null)
  const playbackFrames = range.playbackFrames
    .map(toRadar)
    .filter((frame): frame is RadarFrame => frame !== null)
  return {
    timelineFrames,
    playbackFrames: playbackFrames.length > 0 ? playbackFrames : timelineFrames,
    stepMinutes: range.stepMinutes,
    spanHours: range.spanHours,
    latestTime: range.latestTime,
  }
}

export const radarFrameAtOffset = (
  frames: readonly RadarFrame[],
  offsetHours: number,
): RadarFrame | null => {
  if (frames.length === 0) return null
  let best = frames[0]
  for (const frame of frames) {
    if (Math.abs(frame.offsetHours - offsetHours) < Math.abs(best.offsetHours - offsetHours)) {
      best = frame
    }
  }
  return best
}

export const radarFrameIndexAtOffset = (
  frames: readonly RadarFrame[],
  offsetHours: number,
): number => {
  if (frames.length === 0) return -1
  let best = 0
  for (let index = 1; index < frames.length; index += 1) {
    if (
      Math.abs(frames[index].offsetHours - offsetHours) <
      Math.abs(frames[best].offsetHours - offsetHours)
    ) {
      best = index
    }
  }
  return best
}

export const nextRadarOffset = (
  frames: readonly RadarFrame[],
  offsetHours: number,
): number | null => {
  for (const frame of frames) {
    if (frame.offsetHours > offsetHours + 0.001) return frame.offsetHours
  }
  return null
}

/** The tile URL for one tile of one frame, or null for image products. */
export const radarTileUrl = (
  frame: RadarSourceFrame,
  zoom: number,
  x: number,
  y: number,
): string | null => {
  if (!frame.tileTemplate) return null
  return frame.tileTemplate
    .replace('{z}', String(zoom))
    .replace('{x}', String(x))
    .replace('{y}', String(y))
}

/** The image coordinates MapLibre expects: top-left, top-right, bottom-right, bottom-left. */
export const radarImageCoordinates = (
  bounds: RadarBounds,
): [[number, number], [number, number], [number, number], [number, number]] => [
  [bounds.west, bounds.north],
  [bounds.east, bounds.north],
  [bounds.east, bounds.south],
  [bounds.west, bounds.south],
]

const KM_PER_DEGREE_LATITUDE = 110.574
const KM_PER_DEGREE_LONGITUDE = 111.32

/**
 * A polygon that fills everything outside a product's range circle.
 *
 * HKO's image is a rectangle but the radar observes a circle; the transparent corners
 * are not "no rain", they are "no radar". This mask is drawn under the image so the
 * corners read as a coverage gap. The outer ring is the image footprint, expanded a
 * little if the circle reaches past it.
 */
export const radarCoverageMaskGeoJson = (product: RadarProduct) => {
  const mask = product.coverageMask
  if (!mask) return null
  const points: [number, number][] = []
  const steps = 160
  const latitudeRadians = (mask.latitude * Math.PI) / 180
  const longitudeScale =
    KM_PER_DEGREE_LONGITUDE * Math.max(0.15, Math.cos(latitudeRadians))
  for (let index = 0; index <= steps; index += 1) {
    const angle = (index / steps) * Math.PI * 2
    points.push([
      mask.longitude + (mask.radiusKm / longitudeScale) * Math.cos(angle),
      mask.latitude + (mask.radiusKm / KM_PER_DEGREE_LATITUDE) * Math.sin(angle),
    ])
  }
  const longitudes = points.map(([longitude]) => longitude)
  const latitudes = points.map(([, latitude]) => latitude)
  const margin = 0.02
  const west = Math.min(product.coverage.west, ...longitudes) - margin
  const east = Math.max(product.coverage.east, ...longitudes) + margin
  const south = Math.min(product.coverage.south, ...latitudes) - margin
  const north = Math.max(product.coverage.north, ...latitudes) + margin
  // Outer ring counter-clockwise, hole clockwise, which is the GeoJSON convention.
  const outer: [number, number][] = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ]
  const hole = [...points].reverse()
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: [outer, hole],
    },
  }
}
