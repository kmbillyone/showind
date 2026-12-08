import type { TropicalStorm } from '../types/weather'
import { distanceKm, stormPointAtOffset } from './forecast'

/**
 * Which cyclone a click on the map landed on.
 *
 * A click is a question with two possible answers, and where it landed decides which. On a
 * cyclone the question is nearly always "tell me about this one", so it switches the panel.
 * Anywhere else it is "what is the number here", which is what the probe has always
 * answered.
 *
 * "On a cyclone" is a disc around the centre at the selected step, and the radius is meant
 * to match how large the system looks on screen rather than being a constant: a small, tight
 * storm is a small target and a broad one is a broad target.
 */

/** 30 kt. Below this the system has no well-defined wind field, and the radius is a guess. */
export const STORM_HIT_MIN_WIND_KMH = 56

/**
 * The radius used when the storm is too weak for the radius to mean anything.
 *
 * Roughly the reach of the inner rainbands -- wide enough that an early, undeveloped system
 * is still tappable, narrow enough that it is not the whole screen.
 */
export const STORM_HIT_FALLBACK_KM = 300

const STORM_HIT_MIN_KM = 60
const STORM_HIT_MAX_KM = 500

/**
 * The radius to click, from the storm's own wind speed.
 *
 * A straight line through two points taken from HKO's R34 guidance -- about 100km at 30 kt
 * and about 265km at 64 kt -- which is closer than anything curved. The alternative was a
 * fit through the same two points that also respected a 30km circulation, and it was not
 * worth the extra shape for a number that is only ever compared against a 300km fallback.
 */
export const stormHitRadiusKm = (windKmh: number): number => {
  const km = STORM_HIT_MIN_KM + ((windKmh - STORM_HIT_MIN_WIND_KMH) * 2.6 + 100)
  return Math.min(STORM_HIT_MAX_KM, Math.max(STORM_HIT_MIN_KM, km))
}

/** The point on a track that belongs to the selected step, or nothing when there is none.
 *
 * Interpolated, and identical to what the map draws the marker from, so the disc is always
 * centred on the dot the reader can see. An earlier version looked for an exact
 * `offsetHours` match and otherwise reached for the last point in the array, which was
 * wrong twice over: the last point is the storm's furthest-future position rather than the
 * last one before the step, and the array is sorted by lead time, so it is the opposite end
 * of the track from the one being looked at. On a sparse track that put the disc thousands
 * of kilometres away -- clicking the storm on screen missed it, and clicking open water
 * near where it would be in three days' time selected it. It also missed entirely at the
 * fractional hours that playback and the scrubber produce, since no published track carries
 * a point at 47.6h.
 *
 * Nothing rather than a substitute is the answer for a storm with no position at this hour:
 * one that has not started or has stopped is not on the map to be clicked, and the caller
 * falls through to the probe.
 */
const pointAt = (
  storm: TropicalStorm,
  offsetHours: number,
): TropicalStorm['points'][number] | undefined => stormPointAtOffset(storm, offsetHours)

/**
 * The nearest cyclone whose disc contains the point, or null when it is in open water.
 *
 * The centre at the selected step, not the centre anywhere: a track that is 600km long by
 * the end of the run has a different footprint at every step, and clicking the middle of
 * last week's track should not select today's storm.
 *
 * Nearest centre wins. Two storms within a few hundred kilometres of each other are rare and
 * the reader tapped one of them; the closer one is the better guess of which, and the
 * alternative -- first in the list -- depends on how the storms were decoded.
 */
export const stormAtPoint = (
  storms: TropicalStorm[],
  longitude: number,
  latitude: number,
  offsetHours: number,
): TropicalStorm | null => {
  let best: { storm: TropicalStorm; km: number } | null = null
  for (const storm of storms) {
    const point = pointAt(storm, offsetHours)
    if (!point) continue
    const km = distanceKm(latitude, longitude, point.latitude, point.longitude)
    const radiusKm =
      point.windKmh != null && point.windKmh >= STORM_HIT_MIN_WIND_KMH
        ? stormHitRadiusKm(point.windKmh)
        : STORM_HIT_FALLBACK_KM
    if (km > radiusKm) continue
    if (!best || km < best.km) best = { storm, km }
  }
  return best?.storm ?? null
}
