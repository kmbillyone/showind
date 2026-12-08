/**
 * Geometry for the forecast-track gale area.
 *
 * The publisher sends four quadrant radii (NE/SE/SW/NW) at each track point and, per
 * storm, the union of every forecast polygon in the cycle. The overlay draws both, but
 * the number-crunching lives here so it can be tested without a map or a browser.
 */

import type {
  GaleEnvelope,
  GaleQuadrants,
  GaleRadii,
  ModelTrackPoint,
} from './guidance'

const BEARINGS = Array.from({ length: 72 }, (_, index) => index * 5)
const CONTROL_OFFSET_DEG = 45
const NM_TO_KM = 1.852

const interpolate = (left: number, right: number, alpha: number): number =>
  left + (right - left) * alpha

const interpolateQuadrants = (
  left: GaleQuadrants,
  right: GaleQuadrants,
  alpha: number,
): GaleQuadrants => ({
  NE: interpolate(left.NE, right.NE, alpha),
  SE: interpolate(left.SE, right.SE, alpha),
  SW: interpolate(left.SW, right.SW, alpha),
  NW: interpolate(left.NW, right.NW, alpha),
})

/**
 * The gale area at a playhead offset, interpolated between the two nearest points
 * that actually carry radii.
 *
 * Points without radii are skipped rather than treated as zero: a model can publish a
 * track with radii on some leads only, and a gap is not a calm. Outside the range of
 * the radii-bearing points there is no ring, because extending the end value would
 * invent a forecast the source did not issue.
 */
export const galeAt = (
  points: readonly ModelTrackPoint[],
  offsetHours: number,
): {
  point: ModelTrackPoint
  gale: GaleRadii
  centre: [number, number]
} | null => {
  if (!Number.isFinite(offsetHours)) return null
  const usable = points
    .filter(
      (point): point is ModelTrackPoint & { gale: GaleRadii } =>
        Boolean(point.gale),
    )
    .sort((left, right) => left.offsetHours - right.offsetHours)
  if (usable.length === 0) return null
  let before = usable[0]
  let after = usable[usable.length - 1]
  for (const point of usable) {
    if (point.offsetHours <= offsetHours) before = point
    if (point.offsetHours >= offsetHours) {
      after = point
      break
    }
  }
  if (
    offsetHours < usable[0].offsetHours ||
    offsetHours > usable[usable.length - 1].offsetHours
  ) {
    return null
  }
  if (before.offsetHours === after.offsetHours) {
    return {
      point: before,
      gale: before.gale,
      centre: [before.longitude, before.latitude],
    }
  }
  const alpha =
    (offsetHours - before.offsetHours) /
    (after.offsetHours - before.offsetHours)
  return {
    point: before,
    gale: {
      ...before.gale,
      quadrantsNm: interpolateQuadrants(
        before.gale.quadrantsNm,
        after.gale.quadrantsNm,
        alpha,
      ),
    },
    centre: [
      interpolate(before.longitude, after.longitude, alpha),
      interpolate(before.latitude, after.latitude, alpha),
    ],
  }
}

/**
 * A continuous gale ring at one point, or null when every quadrant is zero.
 *
 * Each quadrant radius is a control at the middle of its quadrant: NE at 045°, SE at
 * 135°, SW at 225°, NW at 315°. A cosine blend between neighbouring controls removes
 * the cardinal-direction steps of a four-arc construction, so the analysis ring and the
 * envelope read as one curved shape. A zero quadrant pulls the curve to the centre at
 * its control bearing instead of creating a hard sector edge.
 */
export const galeRing = (
  centre: readonly [number, number],
  quadrants: GaleQuadrants,
): number[][] | null => {
  const values = [quadrants.NE, quadrants.SE, quadrants.SW, quadrants.NW].map(
    (value) => Math.max(0, value),
  )
  if (!values.some((value) => value > 0)) return null
  const cosLat = Math.max(Math.cos((centre[1] * Math.PI) / 180), 1e-6)
  const radiusAt = (bearing: number): number => {
    const relative = ((bearing - CONTROL_OFFSET_DEG) % 360 + 360) % 360
    const index = Math.floor(relative / 90)
    const alpha = (relative % 90) / 90
    const blend = (1 - Math.cos(Math.PI * alpha)) / 2
    return values[index] * (1 - blend) + values[(index + 1) % 4] * blend
  }
  const ring = BEARINGS.map((bearing) => {
    const radiusKm = radiusAt(bearing) * NM_TO_KM
    const theta = (bearing * Math.PI) / 180
    return [
      centre[0] + (radiusKm * Math.sin(theta)) / (111.32 * cosLat),
      centre[1] + (radiusKm * Math.cos(theta)) / 111.32,
    ]
  })
  ring.push([...ring[0]])
  return ring
}

/** An SVG path for one ring, using the map's own projection. */
export const ringPath = (
  ring: readonly number[][],
  project: (lon: number, lat: number) => { x: number; y: number },
): string =>
  ring
    .map(([lon, lat], index) => {
      const point = project(lon, lat)
      return `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`
    })
    .join(' ')

/** An SVG path for a GeoJSON Polygon or MultiPolygon envelope. */
export const envelopePath = (
  envelope: GaleEnvelope,
  project: (lon: number, lat: number) => { x: number; y: number },
): string => {
  if (envelope.type === 'Polygon') {
    return (envelope.coordinates as number[][][])
      .map((ring) => `${ringPath(ring, project)} Z`)
      .join(' ')
  }
  return (envelope.coordinates as number[][][][])
    .flatMap((polygon) => polygon.map((ring) => `${ringPath(ring, project)} Z`))
    .join(' ')
}
