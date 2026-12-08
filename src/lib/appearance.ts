import { DEFAULT_BASEMAP, isBasemap, resolveBasemap } from './basemaps'
import {
  DEFAULT_SATELLITE_OPACITY,
  defaultSatelliteSpanHours,
  defaultSatelliteStepMinutes,
  isSatelliteProduct,
  satelliteProduct,
} from './satellite'
import {
  DEFAULT_RADAR_OPACITY,
  defaultRadarSpanHours,
  defaultRadarStepMinutes,
  radarProduct,
  RADAR_BEST_KEY,
} from './radar'
import { DEFAULT_WIND_COLOR_SCALE, isWindColorScale } from './windHeatmap'

/**
 * Stored map appearance preferences: which basemap, and which wind colour scale.
 *
 * Both follow the same shape as the theme preference, deliberately, including the
 * URL override winning over the stored value. A basemap or a scale is worth being
 * able to link to, since both change what a map means rather than merely how it
 * looks, and ?heatres= already set that precedent.
 */

const BASEMAP_STORAGE_KEY = 'knowind.basemap'
const COLOR_SCALE_STORAGE_KEY = 'knowind.colorScale'
const SEA_VEIL_STORAGE_KEY = 'knowind.seaVeil'

const readUrl = (name: string): string | null => {
  if (typeof window === 'undefined') return null
  return new URLSearchParams(window.location.search).get(name)
}

const readStored = (key: string): string | null => {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

const writeStored = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // A blocked storage API costs persistence, not the switch itself.
  }
}

/**
 * The stored veil strength, and the bounds it is held to.
 *
 * A preference, not a look-up: a value outside the range would be clamped rather than
 * discarded, because 0.9 and "0.9" are the same request and only one of them is a
 * number. The ceiling is the basemap's, not this one's — this is the reader's dial
 * within whatever range the style allows.
 */
export const SEA_VEIL_DEFAULT = 0.7
export const SEA_VEIL_MIN = 0
export const SEA_VEIL_MAX = 1

const clampVeil = (value: number): number =>
  Math.min(SEA_VEIL_MAX, Math.max(SEA_VEIL_MIN, value))

/** Parses a veil strength, returning null for anything that is not one. */
const parseVeil = (value: string | null): number | null => {
  if (value === null || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? clampVeil(parsed) : null
}

const choose = (urlValue: string | null, stored: string | null, isValid: (id: string) => boolean, fallback: string) => {
  const requested = urlValue ?? stored
  return requested && isValid(requested) ? requested : fallback
}

export const detectBasemap = (): string =>
  resolveBasemap(
    choose(readUrl('basemap'), readStored(BASEMAP_STORAGE_KEY), isBasemap, DEFAULT_BASEMAP),
  ).id

export const saveBasemap = (id: string) => writeStored(BASEMAP_STORAGE_KEY, id)

export const detectColorScale = (): string =>
  choose(readUrl('scale'), readStored(COLOR_SCALE_STORAGE_KEY), isWindColorScale, DEFAULT_WIND_COLOR_SCALE)

export const saveColorScale = (id: string) => writeStored(COLOR_SCALE_STORAGE_KEY, id)

/**
 * How dark the sea is veiled, 0 to 1.
 *
 * The URL wins over the stored value, as it does for the basemap and the scale: a link
 * that says how dark the sea should be is worth being able to send. An unparseable
 * value falls back rather than being treated as zero, since zero means "no veil" and
 * that is a request, not a failure.
 */
export const detectSeaVeil = (): number =>
  parseVeil(readUrl('seaveil')) ?? parseVeil(readStored(SEA_VEIL_STORAGE_KEY)) ?? SEA_VEIL_DEFAULT

export const saveSeaVeil = (value: number) => writeStored(SEA_VEIL_STORAGE_KEY, String(clampVeil(value)))

const CHROME_STORAGE_KEY = 'knowind.chrome'

/**
 * Whether the map is shown on its own, with every panel hidden.
 *
 * Opt in rather than defaulting to it on a phone: the panels are the advisory
 * prose, which is a large part of why the app exists, and hiding them without
 * being asked would trade away the thing a reader came for. As a preference it
 * persists, and the URL override means a particular view can be linked to.
 */
// Stored as 'on' or 'off', the same words the URL uses, so there is one vocabulary
// for this preference rather than a stored value that means the opposite of what it
// says. An earlier version stored 'off' to mean focus was on, which made the
// parameter and the return value disagree about which way round they were.
export const detectFocusMap = (): boolean => {
  const requested = readUrl('chrome')
  if (requested === 'on' || requested === 'off') return requested === 'on'
  return readStored(CHROME_STORAGE_KEY) === 'on'
}

export const saveFocusMap = (focusOn: boolean) =>
  writeStored(CHROME_STORAGE_KEY, focusOn ? 'on' : 'off')

/**
 * The satellite layer is opt-in.
 *
 * The product is intentionally not restored from storage: opening on an observed
 * loop would hide the forecast field the app exists to show, for a reader who used
 * satellite once and may not want it on every visit. A URL is different -- a link
 * that names a product is a request to open that view -- so `?sat=himawari-ir` is
 * honoured.
 */
const SATELLITE_SPAN_STORAGE_KEY = 'knowind.satelliteSpan'
const SATELLITE_STEP_STORAGE_KEY = 'knowind.satelliteStep'
const SATELLITE_OPACITY_STORAGE_KEY = 'knowind.satelliteOpacity'

const positiveNumber = (value: string | null): number | null => {
  if (value === null || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

const nonNegativeNumber = (value: string | null): number | null => {
  if (value === null || value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

export const detectSatelliteProduct = (): string | null => {
  const requested = readUrl('sat')
  return requested && isSatelliteProduct(requested) ? requested : null
}

export const detectSatelliteSpan = (productId: string | null): number => {
  const product = satelliteProduct(productId)
  const fallback = product ? defaultSatelliteSpanHours(product) : 24
  return nonNegativeNumber(readUrl('satspan')) ?? nonNegativeNumber(readStored(SATELLITE_SPAN_STORAGE_KEY)) ?? fallback
}

export const saveSatelliteSpan = (hours: number) =>
  writeStored(SATELLITE_SPAN_STORAGE_KEY, String(hours))

export const detectSatelliteStep = (productId: string | null): number => {
  const product = satelliteProduct(productId)
  const fallback = product ? defaultSatelliteStepMinutes(product) : 30
  return positiveNumber(readUrl('satstep')) ?? positiveNumber(readStored(SATELLITE_STEP_STORAGE_KEY)) ?? fallback
}

export const saveSatelliteStep = (minutes: number) =>
  writeStored(SATELLITE_STEP_STORAGE_KEY, String(minutes))

const clampOpacity = (value: number): number => Math.min(1, Math.max(0.2, value))

export const detectSatelliteOpacity = (): number => {
  const requested = positiveNumber(readUrl('satopacity')) ?? positiveNumber(readStored(SATELLITE_OPACITY_STORAGE_KEY))
  return requested === null ? DEFAULT_SATELLITE_OPACITY : clampOpacity(requested)
}

export const saveSatelliteOpacity = (value: number) =>
  writeStored(SATELLITE_OPACITY_STORAGE_KEY, String(clampOpacity(value)))

/**
 * Radar is opt-in for the same reason satellite is: opening on an observed loop would
 * hide the forecast field. Only a URL that names a product restores it, so a shared
 * link can still open straight onto radar.
 */
const RADAR_SPAN_STORAGE_KEY = 'knowind.radarSpan'
const RADAR_STEP_STORAGE_KEY = 'knowind.radarStep'
const RADAR_OPACITY_STORAGE_KEY = 'knowind.radarOpacity'

export const detectRadarProduct = (): string | null => {
  const requested = readUrl('radar')
  if (requested === 'best') return RADAR_BEST_KEY
  return requested && radarProduct(requested) ? requested : null
}

export const detectRadarSpan = (productId: string | null): number => {
  const product = radarProduct(productId)
  const fallback = product ? defaultRadarSpanHours(product) : 2
  return nonNegativeNumber(readUrl('radarspan')) ?? nonNegativeNumber(readStored(RADAR_SPAN_STORAGE_KEY)) ?? fallback
}

export const saveRadarSpan = (hours: number) =>
  writeStored(RADAR_SPAN_STORAGE_KEY, String(hours))

export const detectRadarStep = (productId: string | null): number => {
  const product = radarProduct(productId)
  const fallback = product ? defaultRadarStepMinutes(product) : 10
  return positiveNumber(readUrl('radarstep')) ?? positiveNumber(readStored(RADAR_STEP_STORAGE_KEY)) ?? fallback
}

export const saveRadarStep = (minutes: number) =>
  writeStored(RADAR_STEP_STORAGE_KEY, String(minutes))

export const detectRadarOpacity = (): number => {
  const requested = positiveNumber(readUrl('radaropacity')) ?? positiveNumber(readStored(RADAR_OPACITY_STORAGE_KEY))
  return requested === null ? DEFAULT_RADAR_OPACITY : clampOpacity(requested)
}

export const saveRadarOpacity = (value: number) =>
  writeStored(RADAR_OPACITY_STORAGE_KEY, String(clampOpacity(value)))
