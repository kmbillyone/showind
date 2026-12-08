/**
 * Storm-relative wind interpolation.
 *
 * A six-hour step can move a tropical cyclone farther than its eyewall is wide. A plain
 * blend of the two wind fields therefore leaves two vortices, one from each frame. The
 * helpers below place both fields on the interpolated track position before they are
 * blended. The warp is local: it fades out before it can move a neighbouring storm.
 */

export interface GeoPoint {
  longitude: number
  latitude: number
}

export interface WindAlignment {
  lowerOffset: number
  upperOffset: number
  lower: GeoPoint
  upper: GeoPoint
  innerRadiusKm: number
  outerRadiusKm: number
}

export interface AlignedSampleCoordinates {
  from: GeoPoint
  to: GeoPoint
  weight: number
}

export const DEFAULT_ALIGNMENT_INNER_KM = 600
export const DEFAULT_ALIGNMENT_OUTER_KM = 1500
/** Refuse a jump larger than this; a corrupt track should not warp the whole field. */
export const MAX_ALIGNMENT_SHIFT_DEGREES = 8

const KM_PER_DEGREE = 111.32

export const wrapLongitude = (longitude: number): number =>
  ((((longitude + 180) % 360) + 360) % 360) - 180

export const alignmentProgress = (alignment: WindAlignment, offsetHours: number): number => {
  const span = alignment.upperOffset - alignment.lowerOffset
  if (!Number.isFinite(span) || span === 0) return 0
  return Math.max(0, Math.min(1, (offsetHours - alignment.lowerOffset) / span))
}

const interpolatedCentre = (alignment: WindAlignment, alpha: number): GeoPoint => {
  const delta = wrapLongitude(alignment.upper.longitude - alignment.lower.longitude)
  return {
    longitude: wrapLongitude(alignment.lower.longitude + delta * alpha),
    latitude: alignment.lower.latitude + (alignment.upper.latitude - alignment.lower.latitude) * alpha,
  }
}

export const alignmentDistanceKm = (first: GeoPoint, second: GeoPoint): number => {
  const latitude = ((first.latitude + second.latitude) / 2) * (Math.PI / 180)
  const deltaLongitude = wrapLongitude(second.longitude - first.longitude) * Math.cos(latitude)
  const deltaLatitude = second.latitude - first.latitude
  return Math.hypot(deltaLongitude, deltaLatitude) * KM_PER_DEGREE
}

const smoothstep = (value: number): number => {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}

export const alignmentWeight = (
  alignment: WindAlignment,
  longitude: number,
  latitude: number,
  alpha: number,
): number => {
  const centre = interpolatedCentre(alignment, alpha)
  const distance = alignmentDistanceKm({ longitude, latitude }, centre)
  if (distance <= alignment.innerRadiusKm) return 1
  if (distance >= alignment.outerRadiusKm) return 0
  return 1 - smoothstep(
    (distance - alignment.innerRadiusKm) /
      Math.max(1e-6, alignment.outerRadiusKm - alignment.innerRadiusKm),
  )
}

/**
 * The coordinates to sample from each frame at an output point.
 *
 * At the storm centre the two source points are the storm's own centres in the two
 * frames, so both vortices land on the interpolated track position. Outside the outer
 * radius the shifts are zero and the original fields are untouched.
 */
export const alignedSampleCoordinates = (
  alignment: WindAlignment,
  longitude: number,
  latitude: number,
  alpha: number,
): AlignedSampleCoordinates => {
  const weight = alignmentWeight(alignment, longitude, latitude, alpha)
  const deltaLongitude = wrapLongitude(alignment.upper.longitude - alignment.lower.longitude)
  const deltaLatitude = alignment.upper.latitude - alignment.lower.latitude
  return {
    from: {
      longitude: wrapLongitude(longitude - weight * alpha * deltaLongitude),
      latitude: latitude - weight * alpha * deltaLatitude,
    },
    to: {
      longitude: wrapLongitude(longitude + weight * (1 - alpha) * deltaLongitude),
      latitude: latitude + weight * (1 - alpha) * deltaLatitude,
    },
    weight,
  }
}

export const alignmentIsPlausible = (alignment: WindAlignment): boolean => {
  const distance = alignmentDistanceKm(alignment.lower, alignment.upper)
  return Number.isFinite(distance) && distance / KM_PER_DEGREE <= MAX_ALIGNMENT_SHIFT_DEGREES
}

/** A URL escape hatch (`?windalign=0`) for A/B and for a field regression. */
export const windAlignmentEnabled = (): boolean => {
  if (typeof window === 'undefined') return true
  return new URLSearchParams(window.location.search).get('windalign') !== '0'
}
