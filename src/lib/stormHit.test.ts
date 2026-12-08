import { describe, expect, it } from 'vitest'
import {
  STORM_HIT_FALLBACK_KM,
  STORM_HIT_MIN_WIND_KMH,
  stormAtPoint,
  stormHitRadiusKm,
} from './stormHit'
import type { TropicalStorm } from '../types/weather'
import { distanceKm } from './forecast'

/**
 * A track at one longitude, so the assertions are about the distance and not about the
 * curvature of a great circle nobody is testing here.
 */
const track = (id: string, longitude: number, windKmh?: number, points = 3): TropicalStorm => ({
  id,
  name: id,
  basin: 'AIFS basin',
  status: 'active',
  source: 'test',
  centreSource: 'agency',
  points: Array.from({ length: points }, (_, index) => ({
    offsetHours: index * 6,
    time: `t+${index * 6}`,
    longitude,
    latitude: 20,
    windKmh,
    kind: 'forecast' as const,
  })),
})

/**
 * Degrees of longitude for a distance in km, at the latitude the tracks below sit at.
 *
 * Measured rather than worked out: a degree of longitude is 111km at the equator and 0km at
 * the pole, so a test that hardcodes 111.32 is testing a different latitude than the one it
 * put the storm at. Asking distanceKm for a degree and dividing gets the same number the
 * hit test will use.
 */
const lonForKm = (km: number) => km / distanceKm(20, 0, 20, 1)

describe('stormHitRadiusKm', () => {
  it('gives a weak system a small target and a strong one a large one', () => {
    // The whole point: a constant radius would make a 30kt system as easy to hit as a
    // typhoon, and neither of those is how large they look.
    expect(stormHitRadiusKm(56)).toBeLessThan(stormHitRadiusKm(120))
  })

  it('keeps the radius inside its own bounds whatever it is given', () => {
    // A number that has been through a decode can be negative, and an unbounded line
    // through two points will happily return a negative radius, which makes every point a
    // hit.
    expect(stormHitRadiusKm(0)).toBeGreaterThan(0)
    expect(stormHitRadiusKm(-40)).toBeGreaterThan(0)
    expect(stormHitRadiusKm(100000)).toBeLessThanOrEqual(500)
  })
})

describe('stormAtPoint', () => {
  it('finds a storm when the point is inside it', () => {
    const storm = track('ragasa', 114, 120)
    expect(stormAtPoint([storm], 114.5, 20, 0)?.id).toBe('ragasa')
  })

  it('returns null in open water', () => {
    const storm = track('ragasa', 114, 120)
    expect(stormAtPoint([storm], 130, 20, 0)).toBeNull()
  })

  // A 300km fallback for a storm with no useful wind field is wider than the radius of a
  // 30kt system, so a weak storm next to a strong one would swallow taps meant for its
  // neighbour without this.
  it('prefers the nearer centre when two storms both reach the point', () => {
    const weak = track('weak', 114, 10)
    const strong = track('strong', 118, 140)
    expect(stormAtPoint([weak, strong], 114.2, 20, 0)?.id).toBe('weak')
    expect(stormAtPoint([weak, strong], 117.8, 20, 0)?.id).toBe('strong')
  })

  it('uses the centre at the selected step, not the centre anywhere', () => {
    // Five degrees of longitude a step. The point below is inside the storm at the first
    // step and in open water at the last, where the storm has moved three steps east.
    const storm = track('moving', 114, 120)
    for (const point of storm.points) point.longitude = 114 + (point.offsetHours / 6) * 5
    const middle = 114 + lonForKm(200)
    expect(stormAtPoint([storm], middle, 20, 0)?.id).toBe('moving')
    expect(stormAtPoint([storm], middle, 20, 12)).toBeNull()
  })

  it('returns nothing for a storm that has no position at this hour', () => {
    // The track ends at +12h and the reader is at +999h. The storm is not drawn on the map
    // there, so it cannot be clicked there either -- and answering with its last point put
    // the disc thousands of kilometres away, selecting a cyclone the reader never tapped.
    const storm = track('ragasa', 114, 120)
    expect(stormAtPoint([storm], 114.4, 20, 999)).toBeNull()
  })

  it('returns nothing for a storm that has not started yet', () => {
    // 70S began at +72h. At +0h it is not on the map, so it is not selectable either.
    const storm = track('seventy-s', 114, 120)
    for (const point of storm.points) point.offsetHours += 72
    expect(stormAtPoint([storm], 114.4, 20, 0)).toBeNull()
    expect(stormAtPoint([storm], 114.4, 20, 72)?.id).toBe('seventy-s')
  })

  it('centres the disc on the interpolated position between two points', () => {
    // A two-point track, so the only hour that is not a gap is the hour that has one. The
    // storm moves five degrees of longitude per step; the click below is ~157km from it at
    // +6h and ~366km from it at +0h, either side of the ~326km the 120km/h wind gives, and
    // at +12h the track has ended. An exact-match lookup missed all three and reached for
    // the end of the array instead.
    const storm = track('sparse', 114, 120, 2)
    storm.points[0].longitude = 114
    storm.points[1].longitude = 119
    expect(stormAtPoint([storm], 117.5, 20, 6)?.id).toBe('sparse')
    expect(stormAtPoint([storm], 117.5, 20, 0)).toBeNull()
    expect(stormAtPoint([storm], 117.5, 20, 12)).toBeNull()
  })

  it('hits at the fractional hours that playback and the scrubber produce', () => {
    // Playback advances by 0.1h a tick and the range input sets whatever it is dragged to,
    // so the playhead is routinely at an hour no published track carries a point for. The
    // disc has to follow the interpolated position or the storm on screen cannot be tapped.
    const storm = track('ragasa', 114, 120)
    for (const point of storm.points) point.longitude = 114 + (point.offsetHours / 6) * 5
    const middle = 114 + lonForKm(200)
    expect(stormAtPoint([storm], middle, 20, 3.4)?.id).toBe('ragasa')
  })

  it('ignores a storm with no points at all', () => {
    const empty = { ...track('empty', 114, 120), points: [] }
    expect(stormAtPoint([empty], 114, 20, 0)).toBeNull()
  })

  it('treats a storm below the minimum wind as a fallback-radius target', () => {
    // Either side of the boundary, so the constant and the comparison cannot drift apart.
    const weak = track('weak', 114, STORM_HIT_MIN_WIND_KMH - 1)
    expect(stormAtPoint([weak], 114 + lonForKm(STORM_HIT_FALLBACK_KM * 0.9), 20, 0)?.id).toBe(
      'weak',
    )
    expect(stormAtPoint([weak], 114 + lonForKm(STORM_HIT_FALLBACK_KM * 1.1), 20, 0)).toBeNull()
  })
})
