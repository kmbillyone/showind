import { describe, expect, it } from 'vitest'

import {
  envelopePath,
  galeAt,
  galeRing,
  ringPath,
} from './galeArea'
import type { GaleQuadrants, ModelTrackPoint } from './guidance'

const quadrants = (NE: number, SE = NE, SW = NE, NW = NE): GaleQuadrants => ({
  NE,
  SE,
  SW,
  NW,
})

const gale = (NE: number, SE = NE, SW = NE, NW = NE) => ({
  thresholdKt: 34 as const,
  averaging: '10min' as const,
  nativeAveraging: '1min' as const,
  method: 'test',
  quadrantsNm: quadrants(NE, SE, SW, NW),
})

const point = (
  offsetHours: number,
  longitude: number,
  latitude: number,
  radii?: ReturnType<typeof gale>,
): ModelTrackPoint => ({
  offsetHours,
  validTime: `2026-11-03T${String(offsetHours).padStart(2, '0')}:00:00Z`,
  longitude,
  latitude,
  ...(radii ? { gale: radii } : {}),
})

describe('galeAt', () => {
  it('returns nothing when no point carries radii', () => {
    expect(galeAt([point(0, 140, 20)], 0)).toBeNull()
  })

  it('returns nothing for a non-finite playhead', () => {
    expect(galeAt([point(0, 140, 20, gale(60))], Number.NaN)).toBeNull()
  })

  it('returns the exact point at its own lead hour', () => {
    const result = galeAt(
      [point(0, 140, 20), point(12, 141, 21, gale(120, 100, 80, 110))],
      12,
    )
    expect(result?.gale.quadrantsNm.NE).toBe(120)
    expect(result?.centre).toEqual([141, 21])
  })

  it('interpolates both the centre and the quadrant radii', () => {
    const result = galeAt(
      [
        point(0, 140, 20),
        point(12, 141, 21, gale(120, 100, 80, 110)),
        point(24, 143, 23, gale(160, 140, 120, 150)),
      ],
      18,
    )
    expect(result?.centre[0]).toBeCloseTo(142)
    expect(result?.centre[1]).toBeCloseTo(22)
    expect(result?.gale.quadrantsNm.NE).toBeCloseTo(140)
    expect(result?.gale.quadrantsNm.SW).toBeCloseTo(100)
    expect(result?.point.offsetHours).toBe(12)
  })

  it('does not extend the first or last ring beyond the published leads', () => {
    const points = [point(12, 141, 21, gale(120)), point(24, 143, 23, gale(160))]
    expect(galeAt(points, 6)).toBeNull()
    expect(galeAt(points, 36)).toBeNull()
  })

  it('interpolates across a lead with no radii rather than treating it as calm', () => {
    const result = galeAt(
      [
        point(12, 141, 21, gale(100)),
        point(18, 142, 22),
        point(24, 143, 23, gale(200)),
      ],
      18,
    )
    expect(result?.gale.quadrantsNm.NE).toBeCloseTo(150)
    expect(result?.centre[0]).toBeCloseTo(142)
  })
})

describe('galeRing', () => {
  it('builds one closed 73-point ring when all four quadrants reach gale', () => {
    const ring = galeRing([140, 20], quadrants(60))
    expect(ring).not.toBeNull()
    expect(ring).toHaveLength(73)
    expect(ring?.[0]).toEqual(ring?.[ring.length - 1])
  })

  it('keeps each quadrant radius at its quadrant midpoint', () => {
    const centre: [number, number] = [140, 20]
    const ring = galeRing(centre, quadrants(60, 90, 120, 150))!
    const cosLat = Math.cos((centre[1] * Math.PI) / 180)
    // 45 degrees is the NE control, 135 the SE control, and so on.
    const northEast = ring[9]
    const southEast = ring[27]
    expect(northEast[0] - centre[0]).toBeCloseTo(
      (60 * 1.852 * Math.sin(Math.PI / 4)) / (111.32 * cosLat),
    )
    expect(northEast[1] - centre[1]).toBeCloseTo(
      (60 * 1.852 * Math.cos(Math.PI / 4)) / 111.32,
    )
    expect(southEast[0] - centre[0]).toBeCloseTo(
      (90 * 1.852 * Math.sin((3 * Math.PI) / 4)) / (111.32 * cosLat),
    )
  })

  it('blends across a cardinal bearing instead of stepping', () => {
    const centre: [number, number] = [140, 20]
    const ring = galeRing(centre, quadrants(60, 90, 120, 150))!
    const cosLat = Math.cos((centre[1] * Math.PI) / 180)
    // 0 degrees is north, 90 east, 180 south, 270 west. Each cardinal sits between
    // two control radii, so the curve has no radial edge there.
    expect(ring[0][1] - centre[1]).toBeCloseTo((105 * 1.852) / 111.32)
    expect(ring[18][0] - centre[0]).toBeCloseTo(
      (75 * 1.852) / (111.32 * cosLat),
    )
    expect(ring[36][1] - centre[1]).toBeCloseTo((-105 * 1.852) / 111.32)
    expect(ring[54][0] - centre[0]).toBeCloseTo(
      (-135 * 1.852) / (111.32 * cosLat),
    )
  })

  it('pulls a zero quadrant to the centre rather than cutting a sector', () => {
    const ring = galeRing([140, 20], quadrants(60, 0, 0, 0))
    expect(ring).not.toBeNull()
    // 135 degrees is the SE control; zero radius puts that vertex on the centre.
    expect(ring?.[27]).toEqual([140, 20])
  })

  it('keeps opposite quadrants in one ring with a pinch at the centre', () => {
    const ring = galeRing([140, 20], quadrants(60, 0, 80, 0))
    expect(ring).not.toBeNull()
    expect(ring?.[27]).toEqual([140, 20])
    expect(ring?.[63]).toEqual([140, 20])
  })

  it('returns nothing when every quadrant is zero', () => {
    expect(galeRing([140, 20], quadrants(0))).toBeNull()
  })
})

describe('ringPath and envelopePath', () => {
  const project = (lon: number, lat: number) => ({ x: lon * 10, y: lat * 10 })

  it('writes one move followed by lines', () => {
    const path = ringPath(
      [
        [140, 20],
        [141, 21],
      ],
      project,
    )
    expect(path).toBe('M1400.0 200.0 L1410.0 210.0')
  })

  it('draws every ring of a Polygon and a MultiPolygon', () => {
    const polygon = {
      type: 'Polygon' as const,
      coordinates: [
        [
          [140, 20],
          [141, 20],
          [141, 21],
          [140, 20],
        ],
      ],
    }
    expect(envelopePath(polygon, project)).toBe(
      'M1400.0 200.0 L1410.0 200.0 L1410.0 210.0 L1400.0 200.0 Z',
    )
    const multi = {
      type: 'MultiPolygon' as const,
      coordinates: [polygon.coordinates, polygon.coordinates],
    }
    expect(envelopePath(multi, project).match(/Z/g)).toHaveLength(2)
  })
})
