/**
 * Free satellite imagery for tropical cyclones, from NASA GIBS.
 *
 * GIBS is the source because it needs no API key, sends CORS headers, offers Web
 * Mercator tiles, and publishes the exact observation times through WMTS
 * DescribeDomains. That last point is what lets the timeline animate real frames
 * instead of guessing at a ten-minute grid that may contain gaps.
 *
 * The registry is deliberately about products rather than fields. A satellite
 * product is a picture at a time, not a scalar on the model grid, and the app keeps
 * the two kinds of layer apart: the field picker reads the model, the satellite
 * picker reads the sky.
 */

export const GIBS_WMTS_ROOT = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best'
export const GIBS_WMS_URL = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi'
export const SATELLITE_LAYER_PREFIX = 'sat:'

export type SatelliteExtension = 'png' | 'jpeg'

export interface SatelliteBounds {
  west: number
  south: number
  east: number
  north: number
}

export interface SatelliteProduct {
  id: string
  /** i18n key for the product name shown in the picker and legend. */
  labelKey: string
  platform: string
  instrument: string
  /** Band identifier, when the product is a single band. */
  band?: string
  /** Centre wavelength in micrometres, for single-band products. */
  wavelengthUm?: number
  /** GIBS WMTS layer identifier. */
  layer: string
  extension: SatelliteExtension
  tileMatrixSet: string
  /** Highest zoom the source actually publishes. MapLibre overzooms above this. */
  maxZoom: number
  /** Approximate native resolution at the sub-satellite point. */
  nativeResolutionKm: number
  /** Native frame interval in minutes. */
  cadenceMinutes: number
  /** One frame per day rather than a continuous geostationary loop. */
  daily?: boolean
  /** The visible band is black at night. */
  daylightOnly?: boolean
  /** Short credit line, used by the legend and the article. */
  attribution: string
  /** Where the reader can read the source's own terms. */
  attributionUrl: string
  /** Rough area this product covers. Kept for the UI, not for clipping. */
  coverage: SatelliteBounds
}

export interface SatelliteFrame {
  /** Hours from the first frame in the selected window. */
  offsetHours: number
  /** Full ISO instant, used by the app's timeline and labels. */
  validTime: string
  /** Canonical GIBS time, full ISO for subdaily products and a date for daily. */
  time: string
}

export interface SatelliteFrameSet {
  frames: SatelliteFrame[]
  /** The interval actually used after decimation to the frame cap. */
  stepMinutes: number
  /** The latest observation represented by the set. */
  latestTime: string | null
  /** Length of the window, in hours, measured between the first and last frame. */
  spanHours: number
}

/** The product cap. A loop longer than this is a film, not a weather animation. */
export const SATELLITE_MAX_FRAMES = 60
/** Playback is allowed to keep the configured interval across the full archive. */
export const SATELLITE_PLAYBACK_MAX_FRAMES = 20_000

const PRODUCTS: SatelliteProduct[] = [
  {
    id: 'himawari-ir',
    labelKey: 'satellite.product.himawariIr',
    platform: 'Himawari',
    instrument: 'AHI',
    band: '13',
    wavelengthUm: 10.3,
    layer: 'Himawari_AHI_Band13_Clean_Infrared',
    extension: 'png',
    tileMatrixSet: 'GoogleMapsCompatible_Level6',
    maxZoom: 6,
    nativeResolutionKm: 2,
    cadenceMinutes: 10,
    attribution: 'JMA Himawari AHI via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: 59, south: -75, east: -138, north: 75 },
  },
  {
    id: 'himawari-visible',
    labelKey: 'satellite.product.himawariVisible',
    platform: 'Himawari',
    instrument: 'AHI',
    band: '3',
    wavelengthUm: 0.64,
    layer: 'Himawari_AHI_Band3_Red_Visible_1km',
    extension: 'png',
    tileMatrixSet: 'GoogleMapsCompatible_Level7',
    maxZoom: 7,
    nativeResolutionKm: 1,
    cadenceMinutes: 10,
    daylightOnly: true,
    attribution: 'JMA Himawari AHI via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: 59, south: -75, east: -138, north: 75 },
  },
  {
    id: 'himawari-airmass',
    labelKey: 'satellite.product.himawariAirMass',
    platform: 'Himawari',
    instrument: 'AHI',
    layer: 'Himawari_AHI_Air_Mass',
    extension: 'png',
    tileMatrixSet: 'GoogleMapsCompatible_Level6',
    maxZoom: 6,
    nativeResolutionKm: 2,
    cadenceMinutes: 10,
    attribution: 'JMA Himawari AHI via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: 59, south: -75, east: -138, north: 75 },
  },
  {
    id: 'goes-east-geocolor',
    labelKey: 'satellite.product.goesEastGeoColor',
    platform: 'GOES-East',
    instrument: 'ABI',
    layer: 'GOES-East_ABI_GeoColor',
    extension: 'png',
    tileMatrixSet: 'GoogleMapsCompatible_Level7',
    maxZoom: 7,
    nativeResolutionKm: 1,
    cadenceMinutes: 10,
    attribution: 'NOAA GOES ABI via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: -156, south: -75, east: 6, north: 75 },
  },
  {
    id: 'goes-east-ir',
    labelKey: 'satellite.product.goesEastIr',
    platform: 'GOES-East',
    instrument: 'ABI',
    band: '13',
    wavelengthUm: 10.3,
    layer: 'GOES-East_ABI_Band13_Clean_Infrared',
    extension: 'png',
    tileMatrixSet: 'GoogleMapsCompatible_Level6',
    maxZoom: 6,
    nativeResolutionKm: 2,
    cadenceMinutes: 10,
    attribution: 'NOAA GOES ABI via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: -156, south: -75, east: 6, north: 75 },
  },
  {
    id: 'goes-west-geocolor',
    labelKey: 'satellite.product.goesWestGeoColor',
    platform: 'GOES-West',
    instrument: 'ABI',
    layer: 'GOES-West_ABI_GeoColor',
    extension: 'png',
    tileMatrixSet: 'GoogleMapsCompatible_Level7',
    maxZoom: 7,
    nativeResolutionKm: 1,
    cadenceMinutes: 10,
    attribution: 'NOAA GOES ABI via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: 142, south: -75, east: -56, north: 75 },
  },
  {
    id: 'goes-west-ir',
    labelKey: 'satellite.product.goesWestIr',
    platform: 'GOES-West',
    instrument: 'ABI',
    band: '13',
    wavelengthUm: 10.3,
    layer: 'GOES-West_ABI_Band13_Clean_Infrared',
    extension: 'png',
    tileMatrixSet: 'GoogleMapsCompatible_Level6',
    maxZoom: 6,
    nativeResolutionKm: 2,
    cadenceMinutes: 10,
    attribution: 'NOAA GOES ABI via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: 142, south: -75, east: -56, north: 75 },
  },
  {
    id: 'modis-terra-truecolor',
    labelKey: 'satellite.product.modisTerra',
    platform: 'Terra',
    instrument: 'MODIS',
    layer: 'MODIS_Terra_CorrectedReflectance_TrueColor',
    extension: 'jpeg',
    tileMatrixSet: 'GoogleMapsCompatible_Level9',
    maxZoom: 9,
    nativeResolutionKm: 0.25,
    cadenceMinutes: 1440,
    daily: true,
    daylightOnly: true,
    attribution: 'NASA MODIS via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: -180, south: -85, east: 180, north: 85 },
  },
  {
    id: 'viirs-noaa20-truecolor',
    labelKey: 'satellite.product.viirsNoaa20',
    platform: 'NOAA-20',
    instrument: 'VIIRS',
    layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor',
    extension: 'jpeg',
    tileMatrixSet: 'GoogleMapsCompatible_Level9',
    maxZoom: 9,
    nativeResolutionKm: 0.75,
    cadenceMinutes: 1440,
    daily: true,
    daylightOnly: true,
    attribution: 'NOAA VIIRS via NASA GIBS',
    attributionUrl: 'https://earthdata.nasa.gov/gibs',
    coverage: { west: -180, south: -85, east: 180, north: 85 },
  },
]

export const satelliteProducts = (): SatelliteProduct[] => PRODUCTS

export const satelliteProduct = (id: string | null | undefined): SatelliteProduct | null =>
  PRODUCTS.find((product) => product.id === id) ?? null

export const isSatelliteProduct = (id: string | null | undefined): id is string =>
  satelliteProduct(id) !== null

export const satelliteLayerKey = (id: string): string => `${SATELLITE_LAYER_PREFIX}${id}`

export const isSatelliteLayerKey = (key: string): boolean =>
  key.startsWith(SATELLITE_LAYER_PREFIX)

export const satelliteProductIdOfLayerKey = (key: string): string | null =>
  isSatelliteLayerKey(key) ? key.slice(SATELLITE_LAYER_PREFIX.length) : null

type LongitudeInterval = readonly [number, number]

/**
 * Split a longitude range into one or two intervals inside [-180, 180).
 *
 * MapLibre may hand back a viewport that crosses the antimeridian as west > east,
 * or an unwrapped world copy such as -200..-160. A product coverage box can cross
 * the same line. Comparing raw west/east numbers therefore reports "no overlap" for
 * two areas that are physically on top of each other; splitting both into ordinary
 * intervals is what makes the test independent of how the range was written.
 */
export const satelliteLongitudeIntervals = (
  bounds: Pick<SatelliteBounds, 'west' | 'east'>,
): LongitudeInterval[] => {
  let west = bounds.west
  let east = bounds.east
  if (!Number.isFinite(west) || !Number.isFinite(east)) return []
  if (east < west) east += 360
  if (east - west >= 360) return [[-180, 180]]
  const shift = Math.floor((west + 180) / 360) * 360
  west -= shift
  east -= shift
  if (east <= 180) return [[west, east]]
  return [[west, 180], [-180, east - 360]]
}

/**
 * Whether a product has any imagery over the visible map rectangle.
 *
 * The coverage boxes are deliberately generous: a geostationary product reaches
 * roughly 81 degrees of longitude from its sub-satellite point, and the polar
 * products are global. The answer is "any overlap at all", so a viewport that
 * clips the edge of a satellite's disk still leaves the product selectable; only a
 * viewport wholly outside the box is disabled.
 */
export const satelliteProductCoversBounds = (
  product: SatelliteProduct,
  bounds: SatelliteBounds,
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


/**
 * The default playback range for a newly selected product.
 *
 * The scrubber still exposes the archive window, but Play starts near the recent end:
 * the last day of a geostationary loop is what a reader is usually following, and the
 * last three days give the daily overpass products enough frames to animate. Choosing
 * "All" in Settings still plays the whole archive.
 */
export const defaultSatelliteSpanHours = (product: SatelliteProduct): number =>
  product.daily ? 72 : 24

/** The default frame interval for a newly selected product. */
export const defaultSatelliteStepMinutes = (product: SatelliteProduct): number =>
  product.daily ? 1440 : 30

/** The default opacity. The imagery is the layer, so the opening view is full strength. */
export const DEFAULT_SATELLITE_OPACITY = 1

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const FULL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/

/** A complete ISO instant with seconds and no milliseconds, as GIBS writes it. */
export const isoSecond = (milliseconds: number): string =>
  new Date(milliseconds).toISOString().replace(/\.\d{3}Z$/, 'Z')

const normalizeDomainTime = (value: string): string | null => {
  const trimmed = value.trim()
  if (DATE_ONLY.test(trimmed)) return `${trimmed}T00:00:00Z`
  if (FULL_TIME.test(trimmed)) return trimmed.replace(/\.\d+Z$/, 'Z')
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? isoSecond(parsed) : null
}

const parseIsoDuration = (value: string): number | null => {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(
    value.trim(),
  )
  if (!match) return null
  const days = Number(match[1] ?? 0)
  const hours = Number(match[2] ?? 0)
  const minutes = Number(match[3] ?? 0)
  const seconds = Number(match[4] ?? 0)
  const total = ((days * 24 + hours) * 60 + minutes) * 60 + seconds
  return total > 0 ? total * 1000 : null
}

/**
 * Parse the small DescribeDomains response into the instants it actually contains.
 *
 * The response is a list of ISO 8601 periods, not a single start/end/interval: a
 * satellite outage appears as a break in the list, and a product that changed
 * cadence appears as a second period. Expanding each period and merging the result
 * is what keeps a gap a gap instead of pretending a frame exists inside it.
 */
export const parseSatelliteTimes = (xml: string): string[] => {
  const match = /<Domain>([\s\S]*?)<\/Domain>/.exec(xml)
  if (!match) return []
  const times = new Set<number>()
  for (const rawPeriod of match[1].split(',')) {
    const period = rawPeriod.trim()
    if (!period) continue
    const [rawStart, rawEnd, rawInterval] = period.split('/')
    const start = normalizeDomainTime(rawStart ?? '')
    const end = normalizeDomainTime(rawEnd ?? rawStart ?? '')
    if (!start || !end) continue
    const startMs = Date.parse(start)
    const endMs = Date.parse(end)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) continue
    const stepMs = (rawInterval ? parseIsoDuration(rawInterval) : null) ?? 24 * 3600 * 1000
    // A cap is a safety net against a malformed response, not a product limit: the
    // app only ever asks for a window of a few days.
    for (let at = startMs, count = 0; at <= endMs && count < 100_000; at += stepMs, count += 1) {
      times.add(at)
    }
  }
  return [...times].sort((left, right) => left - right).map(isoSecond)
}

export const satelliteDomainsUrl = (
  product: SatelliteProduct,
  startMs: number,
  endMs: number,
): string => {
  const low = Math.min(startMs, endMs)
  const high = Math.max(startMs, endMs)
  const format = (value: number) => {
    const iso = isoSecond(value)
    return product.daily ? iso.slice(0, 10) : iso
  }
  return (
    `${GIBS_WMTS_ROOT}/1.0.0/${product.layer}/default/${product.tileMatrixSet}` +
    `/all/${format(low)}--${format(high)}.xml`
  )
}

export const fetchSatelliteTimes = async (
  product: SatelliteProduct,
  startMs: number,
  endMs: number,
  signal?: AbortSignal,
): Promise<string[]> => {
  const response = await fetch(satelliteDomainsUrl(product, startMs, endMs), { signal })
  if (!response.ok) throw new Error(`Satellite time index failed with ${response.status}`)
  return parseSatelliteTimes(await response.text())
}

/**
 * The canonical time string GIBS expects in a tile path.
 *
 * Daily products take a date and subdaily products take a full instant. Both are
 * derived from the same `SatelliteFrame.time`, so the timeline and the tile URL
 * cannot disagree about which observation is on screen.
 */
export const gibsTime = (product: SatelliteProduct, time: string): string => {
  const normalized = normalizeDomainTime(time) ?? time
  return product.daily ? normalized.slice(0, 10) : normalized
}

export const gibsTileUrl = (
  product: SatelliteProduct,
  time: string,
  zoom: number,
  x: number,
  y: number,
): string =>
  `${GIBS_WMTS_ROOT}/${product.layer}/default/${gibsTime(product, time)}` +
  `/${product.tileMatrixSet}/${zoom}/${y}/${x}.${product.extension}`

/** The compact time carried in a wxsat:// tile URL, without colons. */
export const compactSatelliteTime = (product: SatelliteProduct, time: string): string => {
  const iso = normalizeDomainTime(time) ?? time
  const date = iso.slice(0, 10).replace(/-/g, '')
  if (product.daily) return date
  return `${date}T${iso.slice(11, 19).replace(/:/g, '')}Z`
}

export const satelliteTimeFromCompact = (
  product: SatelliteProduct,
  compact: string,
): string | null => {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/.exec(compact)
  if (!match) return null
  const [, year, month, day, hour = '00', minute = '00', second = '00'] = match
  return `${year}-${month}-${day}T${hour}:${minute}:${second}Z`
}

/**
 * Pick at most one observation per interval, choosing the one nearest the interval's
 * opening time. The opening rather than the midpoint keeps the first frame of a
 * window from drifting half an interval away from the start the reader asked for.
 */
const bucketTimes = (times: number[], startMs: number, stepMs: number): number[] => {
  const buckets = new Map<number, number>()
  for (const time of times) {
    const bucket = Math.floor((time - startMs) / stepMs)
    const slot = startMs + bucket * stepMs
    const current = buckets.get(bucket)
    if (current === undefined || Math.abs(time - slot) < Math.abs(current - slot)) {
      buckets.set(bucket, time)
    }
  }
  return [...buckets.values()].sort((left, right) => left - right)
}

/**
 * Keep the real first and last observation of the window.
 *
 * Bucketing can move the first frame by up to half an interval, which makes the
 * slider's left edge describe a time the reader did not ask for. The edge frames
 * are cheap and they are the ones a reader uses to judge the window, so they are
 * added explicitly and the interior frames remain the bucketed representatives.
 */
const withWindowEdges = (selected: number[], within: number[]): number[] => {
  const merged = new Set(selected)
  if (within.length > 0) {
    merged.add(within[0])
    merged.add(within[within.length - 1])
  }
  return [...merged].sort((left, right) => left - right)
}

/**
 * Turn a list of available instants into evenly spaced frames for the playhead.
 *
 * Bucketing rather than stepping through arithmetic is deliberate. The source has
 * gaps, and a frame generated on a grid point where no observation exists would be
 * a request for an image that is not there. Each bucket chooses the observation
 * closest to its opening time, so a missing ten-minute slot shifts the nearest
 * frame slightly instead of leaving a hole in the loop.
 */
export const buildSatelliteFrameSet = (
  times: readonly string[],
  options: {
    startMs: number
    endMs: number
    stepMinutes: number
    nativeStepMinutes?: number
    maxFrames?: number
  },
): SatelliteFrameSet => {
  const maxFrames = Math.max(2, options.maxFrames ?? SATELLITE_MAX_FRAMES)
  const native = Math.max(1, options.nativeStepMinutes ?? 10)
  const available = [...new Set(
    times
      .map((time) => Date.parse(time))
      .filter((time) => Number.isFinite(time)),
  )].sort((left, right) => left - right)
  const within = available.filter(
    (time) => time >= options.startMs - 1 && time <= options.endMs + 1,
  )
  if (within.length === 0) {
    return { frames: [], stepMinutes: options.stepMinutes, latestTime: null, spanHours: 0 }
  }

  let stepMinutes = Math.max(native, options.stepMinutes)
  let selected = withWindowEdges(
    bucketTimes(within, options.startMs, stepMinutes * 60_000),
    within,
  )
  // Raise the interval until the cap is met. The increments are the product's native
  // cadence, so the resulting interval is still a real observation interval rather
  // than a number invented by division.
  while (selected.length > maxFrames && stepMinutes < 24 * 60) {
    stepMinutes += native
    selected = withWindowEdges(
      bucketTimes(within, options.startMs, stepMinutes * 60_000),
      within,
    )
  }
  if (selected.length > maxFrames) {
    const stride = Math.ceil(selected.length / maxFrames)
    selected = selected.filter((_, index) => index % stride === 0)
  }

  const first = selected[0]
  const frames = selected.map((time) => ({
    offsetHours: (time - first) / 3_600_000,
    validTime: isoSecond(time),
    time: isoSecond(time),
  }))
  return {
    frames,
    stepMinutes,
    latestTime: frames.length > 0 ? frames[frames.length - 1].validTime : null,
    spanHours: frames.length > 0 ? frames[frames.length - 1].offsetHours : 0,
  }
}

/**
 * A full available-range timeline plus the subset used for playback.
 *
 * The timeline is the complete observation list, so a reader can scrub to any available
 * past time without being confined to the animation window. Playback still advances only
 * through the bucketed frames at the configured interval, which keeps the image sequence
 * and its network cost under control.
 */
export interface SatelliteRangeSet {
  timelineFrames: SatelliteFrame[]
  playbackFrames: SatelliteFrame[]
  stepMinutes: number
  spanHours: number
  latestTime: string | null
}

export const buildSatelliteRange = (
  times: readonly string[],
  options: {
    startMs: number
    endMs: number
    playbackStartMs?: number
    stepMinutes: number
    nativeStepMinutes?: number
    maxFrames?: number
  },
): SatelliteRangeSet => {
  const maxFrames = Math.max(2, options.maxFrames ?? SATELLITE_MAX_FRAMES)
  const native = Math.max(1, options.nativeStepMinutes ?? 10)
  const available = [...new Set(
    times
      .map((time) => Date.parse(time))
      .filter((time) => Number.isFinite(time)),
  )].sort((left, right) => left - right)
  const within = available.filter(
    (time) => time >= options.startMs - 1 && time <= options.endMs + 1,
  )
  if (within.length === 0) {
    return {
      timelineFrames: [],
      playbackFrames: [],
      stepMinutes: options.stepMinutes,
      spanHours: 0,
      latestTime: null,
    }
  }
  const first = within[0]
  const toFrame = (time: number): SatelliteFrame => ({
    offsetHours: (time - first) / 3_600_000,
    validTime: isoSecond(time),
    time: isoSecond(time),
  })
  const timelineFrames = within.map(toFrame)
  const playbackStart = Math.max(
    first,
    Math.min(options.playbackStartMs ?? first, within[within.length - 1]),
  )
  const playbackAvailable = within.filter((time) => time >= playbackStart - 1)
  let stepMinutes = Math.max(native, options.stepMinutes)
  let selected = withWindowEdges(
    bucketTimes(playbackAvailable, playbackStart, stepMinutes * 60_000),
    playbackAvailable,
  )
  while (selected.length > maxFrames && stepMinutes < 24 * 60) {
    stepMinutes += native
    selected = withWindowEdges(
      bucketTimes(playbackAvailable, playbackStart, stepMinutes * 60_000),
      playbackAvailable,
    )
  }
  if (selected.length > maxFrames) {
    const stride = Math.ceil(selected.length / maxFrames)
    selected = selected.filter((_, index) => index % stride === 0)
  }
  const playbackFrames = selected.map(toFrame)
  return {
    timelineFrames,
    playbackFrames: playbackFrames.length > 0 ? playbackFrames : timelineFrames,
    stepMinutes,
    spanHours: (within[within.length - 1] - first) / 3_600_000,
    latestTime: isoSecond(within[within.length - 1]),
  }
}

/** The frame nearest a continuous playhead position, or null when there are none. */
export const satelliteFrameAtOffset = (
  frames: readonly SatelliteFrame[],
  offsetHours: number,
): SatelliteFrame | null => {
  if (frames.length === 0) return null
  let best = frames[0]
  for (const frame of frames) {
    if (Math.abs(frame.offsetHours - offsetHours) < Math.abs(best.offsetHours - offsetHours)) {
      best = frame
    }
  }
  return best
}

export const satelliteFrameIndexAtOffset = (
  frames: readonly SatelliteFrame[],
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

/**
 * The offset of the frame nearest an ISO instant, or null when no frame is usable.
 *
 * The advisory's satellite phrase describes a particular analysis image, while the layer
 * opens on the newest frame. This is how the link's observation time becomes the frame
 * the loop should show. It returns the offset rather than the frame because that is what
 * the timeline's state stores.
 */
export const nearestSatelliteFrameOffset = (
  frames: readonly SatelliteFrame[],
  instant: string,
): number | null => {
  const target = Date.parse(instant)
  if (!Number.isFinite(target) || frames.length === 0) return null
  return frames.reduce((best, frame) =>
    Math.abs(Date.parse(frame.validTime) - target) <
    Math.abs(Date.parse(best.validTime) - target)
      ? frame
      : best,
  ).offsetHours
}

/** The next frame after the playhead, or null at the end of the loop. */
export const nextSatelliteOffset = (
  frames: readonly SatelliteFrame[],
  offsetHours: number,
): number | null => {
  for (const frame of frames) {
    if (frame.offsetHours > offsetHours + 0.001) return frame.offsetHours
  }
  return null
}

export interface SatelliteTileCoordinate {
  z: number
  x: number
  y: number
}

const clampLatitude = (latitude: number): number =>
  Math.min(85.051129, Math.max(-85.051129, latitude))

const longitudeToTileX = (longitude: number, zoom: number): number =>
  Math.floor(((longitude + 180) / 360) * 2 ** zoom)

const latitudeToTileY = (latitude: number, zoom: number): number => {
  const radians = (clampLatitude(latitude) * Math.PI) / 180
  return Math.floor(
    ((1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2) * 2 ** zoom,
  )
}

/**
 * The tiles covering a viewport, for prefetching.
 *
 * A viewport crossing the antimeridian is walked as an unwrapped range and each
 * column is wrapped back into the world, so the same function can be used on the
 * northwest Pacific and on a map centred at 180° without a second code path.
 */
export const tileRangeForBounds = (
  bounds: SatelliteBounds,
  zoom: number,
  options: { margin?: number; limit?: number } = {},
): SatelliteTileCoordinate[] => {
  const z = Math.max(0, Math.min(22, Math.round(zoom)))
  const margin = Math.max(0, options.margin ?? 0)
  const limit = Math.max(1, options.limit ?? 48)
  const world = 2 ** z
  const west = bounds.west
  let east = bounds.east
  if (east < west) east += 360
  const firstX = longitudeToTileX(west, z) - margin
  const lastX = longitudeToTileX(east, z) + margin
  const firstY = Math.max(0, latitudeToTileY(bounds.north, z) - margin)
  const lastY = Math.min(world - 1, latitudeToTileY(bounds.south, z) + margin)
  const seen = new Set<string>()
  const tiles: SatelliteTileCoordinate[] = []
  for (let y = firstY; y <= lastY; y += 1) {
    for (let x = firstX; x <= lastX; x += 1) {
      const wrapped = ((x % world) + world) % world
      const key = `${z}/${wrapped}/${y}`
      if (seen.has(key)) continue
      seen.add(key)
      tiles.push({ z, x: wrapped, y })
      if (tiles.length >= limit) return tiles
    }
  }
  return tiles
}
