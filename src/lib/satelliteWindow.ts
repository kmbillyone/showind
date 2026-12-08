import {
  GIBS_WMS_URL,
  gibsTime,
  type SatelliteFrame,
  type SatelliteProduct,
} from './satellite'
import type { TropicalStorm } from '../types/weather'

/**
 * A georeferenced image window for later analysis.
 *
 * The map draws Web Mercator tiles because that is what MapLibre wants. An eye-size
 * measurement wants the opposite: a small, storm-centred rectangle whose pixel
 * grid can be addressed by longitude and latitude without a tile pyramid in the
 * way. GIBS's WMS endpoint returns exactly that, and is used here rather than in
 * the map layer so the map keeps its efficient viewport tiles.
 *
 * Nothing in this module detects an eye. It prepares the input a later phase can
 * rely on: the observation time, the exact bounds, the pixel scale and the
 * coordinate transforms, all in one object.
 */

export interface SatelliteWindowBounds {
  west: number
  south: number
  east: number
  north: number
}

export interface SatelliteWindowRequest {
  product: SatelliteProduct
  frame: SatelliteFrame
  bounds: SatelliteWindowBounds
  width: number
  height: number
  format?: 'png' | 'jpeg'
}

export interface SatelliteWindow extends SatelliteWindowRequest {
  url: string
  /** Kilometres represented by one pixel, approximately, at the window centre. */
  kmPerPixelX: number
  kmPerPixelY: number
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value))

const normalizeBounds = (bounds: SatelliteWindowBounds): SatelliteWindowBounds => {
  const west = clamp(bounds.west, -180, 180)
  let east = clamp(bounds.east, -180, 180)
  if (east < west) east += 360
  return {
    west,
    east,
    south: clamp(bounds.south, -85, 85),
    north: clamp(bounds.north, -85, 85),
  }
}

const kmPerDegreeLatitude = 110.574
const kmPerDegreeLongitude = (latitude: number): number =>
  111.320 * Math.cos((clamp(latitude, -85, 85) * Math.PI) / 180)

/**
 * Where the agency's observed track places a storm at an instant.
 *
 * Satellite frames are historical, so the model's forecast points are the wrong
 * source even when they happen to cover the hour. The observed fixes are interpolated
 * instead, with the current fix used when there is no pair to bracket the time. A
 * storm with no observed track has no honest centre in this window and returns null.
 */
export const stormCentreAtTime = (
  storm: TropicalStorm | null,
  validTime: string,
): { longitude: number; latitude: number } | null => {
  if (!storm) return null
  const fixes = [...(storm.observed ?? [])]
    .map((point) => ({ ...point, at: Date.parse(point.validTime ?? point.time) }))
    .filter((point) => Number.isFinite(point.at))
    .sort((left, right) => left.at - right.at)
  const target = Date.parse(validTime)
  if (fixes.length === 0) {
    const current = storm.observedCurrent
    return current && Number.isFinite(current.longitude) && Number.isFinite(current.latitude)
      ? { longitude: current.longitude!, latitude: current.latitude! }
      : null
  }
  if (!Number.isFinite(target) || target <= fixes[0].at) {
    return { longitude: fixes[0].longitude, latitude: fixes[0].latitude }
  }
  const last = fixes[fixes.length - 1]
  if (target >= last.at) return { longitude: last.longitude, latitude: last.latitude }
  for (let index = 1; index < fixes.length; index += 1) {
    const previous = fixes[index - 1]
    const next = fixes[index]
    if (target > next.at) continue
    const span = next.at - previous.at
    const alpha = span === 0 ? 0 : (target - previous.at) / span
    const deltaLongitude = ((next.longitude - previous.longitude + 540) % 360) - 180
    return {
      longitude: previous.longitude + deltaLongitude * alpha,
      latitude: previous.latitude + (next.latitude - previous.latitude) * alpha,
    }
  }
  return { longitude: last.longitude, latitude: last.latitude }
}

/** A storm-centred window using the observed track rather than a forecast point. */
export const stormSatelliteWindowForStorm = (options: {
  product: SatelliteProduct
  frame: SatelliteFrame
  storm: TropicalStorm | null
  spanDegrees?: number
  sizePx?: number
  format?: 'png' | 'jpeg'
}): SatelliteWindow | null => {
  const centre = stormCentreAtTime(options.storm, options.frame.validTime)
  if (!centre) return null
  return stormSatelliteWindow({
    product: options.product,
    frame: options.frame,
    centre,
    spanDegrees: options.spanDegrees,
    sizePx: options.sizePx,
    format: options.format,
  })
}

/**
 * A storm-centred window, with a degree span on each axis.
 *
 * The defaults are deliberately modest. At 1024 pixels over 12 degrees the IR
 * product is sampled at about 1.3 km/pixel, which is finer than its native 2 km
 * footprint but still enough to place and measure a 20-60 km eye without turning
 * the request into a basin-scale image. The caller can ask for a wider window when
 * it needs the bands rather than the core.
 */
export const stormSatelliteWindow = (options: {
  product: SatelliteProduct
  frame: SatelliteFrame
  centre: { longitude: number; latitude: number }
  spanDegrees?: number
  sizePx?: number
  format?: 'png' | 'jpeg'
}): SatelliteWindow => {
  const span = Math.max(0.5, Math.min(60, options.spanDegrees ?? 12))
  const size = Math.max(64, Math.min(2048, Math.round(options.sizePx ?? 1024)))
  const half = span / 2
  const longitude = options.centre.longitude
  const latitude = clamp(options.centre.latitude, -84 + half, 84 - half)
  const bounds = normalizeBounds({
    west: longitude - half,
    south: latitude - half,
    east: longitude + half,
    north: latitude + half,
  })
  return satelliteWindow({
    product: options.product,
    frame: options.frame,
    bounds,
    width: size,
    height: size,
    format: options.format ?? 'png',
  })
}

export const satelliteWindow = (request: SatelliteWindowRequest): SatelliteWindow => {
  const width = Math.max(1, Math.round(request.width))
  const height = Math.max(1, Math.round(request.height))
  const bounds = normalizeBounds(request.bounds)
  const format = request.format ?? 'png'
  const centerLatitude = (bounds.south + bounds.north) / 2
  const centerLongitudeSpan =
    (bounds.east - bounds.west) * kmPerDegreeLongitude(centerLatitude)
  const url =
    `${GIBS_WMS_URL}?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1` +
    `&LAYERS=${encodeURIComponent(request.product.layer)}` +
    `&SRS=EPSG:4326&BBOX=${bounds.west},${bounds.south},${bounds.east},${bounds.north}` +
    `&WIDTH=${width}&HEIGHT=${height}&FORMAT=image/${format}` +
    `&TRANSPARENT=TRUE&TIME=${encodeURIComponent(gibsTime(request.product, request.frame.time))}`
  return {
    ...request,
    bounds,
    width,
    height,
    format,
    url,
    kmPerPixelX: centerLongitudeSpan / width,
    kmPerPixelY: ((bounds.north - bounds.south) * kmPerDegreeLatitude) / height,
  }
}

export interface SatellitePixel {
  x: number
  y: number
}

/**
 * Longitude/latitude to a pixel in the window.
 *
 * The x axis is linear in longitude and the y axis is linear in latitude because
 * the WMS request asks for EPSG:4326. Following the image the map draws, which is
 * Mercator, would put a storm 10 degrees from the centre in the wrong row.
 */
export const satelliteWindowPixel = (
  window: SatelliteWindow,
  longitude: number,
  latitude: number,
): SatellitePixel => {
  const { west, east, south, north } = window.bounds
  const x = ((longitude - west) / (east - west)) * window.width
  const y = ((north - latitude) / (north - south)) * window.height
  return { x: clamp(x, 0, window.width), y: clamp(y, 0, window.height) }
}

/** Pixel to longitude/latitude, for scanning a detected eye back onto the map. */
export const satelliteWindowLonLat = (
  window: SatelliteWindow,
  x: number,
  y: number,
): { longitude: number; latitude: number } => {
  const { west, east, south, north } = window.bounds
  return {
    longitude: west + (clamp(x, 0, window.width) / window.width) * (east - west),
    latitude: north - (clamp(y, 0, window.height) / window.height) * (north - south),
  }
}

/** Download the window as a Blob. Later phases decode it into an ImageBitmap. */
export const fetchSatelliteWindow = async (
  window: SatelliteWindow,
  signal?: AbortSignal,
): Promise<Blob> => {
  const response = await fetch(window.url, { signal })
  if (!response.ok) throw new Error(`Satellite window failed with ${response.status}`)
  return response.blob()
}
