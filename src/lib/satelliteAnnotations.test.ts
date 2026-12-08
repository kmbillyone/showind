import { describe, expect, it } from 'vitest'

import {
  circleRing,
  compassDirection,
  compassDirection16,
  destinationPoint,
  quadrantWedge,
  satelliteAnnotationModel,
} from './satelliteAnnotations'
import type { SatelliteObservation } from '../types/weather'

const observation = (overrides: Partial<SatelliteObservation> = {}): SatelliteObservation => ({
  stormId: '37W',
  observedAt: '2026-10-31T12:00:00Z',
  source: 'Himawari-9 AHI',
  metrics: {
    observedAt: '2026-10-31T12:00:00Z',
    centre: { latitude: 16, longitude: 151 },
    eye: {
      state: 'clear',
      confidence: 0.9,
      latitude: 16.1,
      longitude: 151.2,
      diameterKm: 60,
    },
    convection: {
      azimuth: [
        { sectorDeg: 0, meanTbC: -30, coldFraction: 0.2 },
        { sectorDeg: 45, meanTbC: -35, coldFraction: 0.5 },
      ],
      azimuthInner: [
        { sectorDeg: 180, meanTbC: -70, coldFraction: 0.7 },
      ],
      thermalBias: { sectorDeg: 180, bearingDeg: 202.5, meanTbC: -70, oppositeMeanTbC: -55, contrastK: 15 },
      radial: [
        { startKm: 75, endKm: 100, meanTbC: -50, coldFraction: 0.8 },
        { startKm: 100, endKm: 125, meanTbC: -45, coldFraction: 0.6 },
      ],
      shape: { eccentricity: 0.5, majorAxisKm: 400, minorAxisKm: 300, orientationDeg: 30 },
      contours: { minus70C: [{ rings: [[[150, 15], [151, 15], [151, 16], [150, 15]]] }] },
      bias: {
        quadrant: 'SW',
        bearingDeg: 225,
        coldFraction: 0.6,
        oppositeColdFraction: 0.3,
      },
      centroid: { offsetKm: 80, bearingDeg: 225 },
    },
    cloudTopC: -73,
  },
  ...overrides,
})

describe('satellite annotation geometry', () => {
  it('places a point south-west at the right distance', () => {
    const point = destinationPoint({ latitude: 16, longitude: 151 }, 225, 500)
    expect(point.latitude).toBeLessThan(16)
    expect(point.longitude).toBeLessThan(151)
  })

  it('builds a closed ring and a quadrant wedge', () => {
    const ring = circleRing({ latitude: 16, longitude: 151 }, 500, 12)
    expect(ring[0]).toEqual(ring[ring.length - 1])
    const wedge = quadrantWedge({ latitude: 16, longitude: 151 }, 225, 500)
    expect(wedge[0]).toEqual({ latitude: 16, longitude: 151 })
    expect(wedge[wedge.length - 1]).toEqual({ latitude: 16, longitude: 151 })
  })

  it('names the compass direction', () => {
    expect(compassDirection(225, 'en')).toBe('south-west')
    expect(compassDirection(225, 'zh-Hant')).toBe('西南')
    expect(compassDirection16(202.5, 'zh-Hant')).toBe('西南偏南')
    expect(compassDirection16(22.5, 'zh-Hant')).toBe('東北偏北')
  })

  it('withholds the eye and quadrant when the observation does not support them', () => {
    const model = satelliteAnnotationModel(
      observation({
        metrics: {
          centre: { latitude: 16, longitude: 151 },
          eye: { state: 'none', confidence: 0.9, latitude: 16, longitude: 151 },
          convection: {},
        },
      }),
      'en',
    )
    expect(model?.eye).toBeNull()
    expect(model?.quadrant).toBeNull()
  })

  it('draws the satellite fix only when it is close to the image time', () => {
    const oldFix = satelliteAnnotationModel(
      observation({
        fix: {
          time: '2026-10-30T00:00:00Z',
          latitude: 15,
          longitude: 150,
        },
      }),
      'en',
    )
    expect(oldFix?.fix).toBeNull()
    const currentFix = satelliteAnnotationModel(
      observation({
        fix: {
          time: '2026-10-31T12:05:00Z',
          latitude: 15,
          longitude: 150,
        },
      }),
      'en',
    )
    expect(currentFix?.fix).not.toBeNull()
  })
})


describe('the centre marker flag', () => {
  it('shows the analysis centre by default', () => {
    const model = satelliteAnnotationModel(observation(), 'en')
    expect(model?.showCentre).toBe(true)
  })

  it('hides the centre when the timing metadata says it is uncertain', () => {
    const model = satelliteAnnotationModel(
      observation({ timing: { showCentre: false } }),
      'en',
    )
    expect(model?.showCentre).toBe(false)
  })

  it('reads the flag from the note metadata when timing is absent', () => {
    const model = satelliteAnnotationModel(
      observation({ note: { metadata: { showCentre: false } } }),
      'en',
    )
    expect(model?.showCentre).toBe(false)
  })
})


describe('the extra annotation layers', () => {
  it('exposes azimuth, radial and shape geometry', () => {
    const model = satelliteAnnotationModel(observation(), 'en')
    expect(model?.azimuth).toHaveLength(2)
    expect(model?.azimuthInner).toHaveLength(1)
    expect(model?.thermalDirection).toBe('south-south-west')
    expect(model?.thermalContrastK).toBe(15)
    expect(model?.azimuth[0].bearingDeg).toBe(22.5)
    expect(model?.radial).toEqual([
      { radiusKm: 100, coldFraction: 0.8, meanTbC: -50 },
    ])
    expect(model?.shape?.length).toBeGreaterThan(10)
    expect(model?.contours[0]).toMatchObject({ key: 'minus70C', thresholdC: -70 })
    expect(model?.contours[0].groups[0][0]).toHaveLength(4)
  })

  it('exposes the eye offset when the eye is displaced', () => {
    const model = satelliteAnnotationModel(observation({
      metrics: {
        centre: { latitude: 16, longitude: 151 },
        eye: {
          state: 'clear',
          confidence: 0.9,
          latitude: 16.1,
          longitude: 151.2,
          diameterKm: 60,
          offsetKm: 25,
          bearingDeg: 90,
        },
      },
    }), 'en')
    expect(model?.eyeOffset).toMatchObject({ distanceKm: 25, bearingDeg: 90 })
  })
})
