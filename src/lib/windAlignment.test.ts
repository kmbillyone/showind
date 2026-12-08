import { describe, expect, it } from 'vitest'

import { windAlignmentForOffset } from './forecast'
import {
  alignedSampleCoordinates,
  alignmentWeight,
  type WindAlignment,
} from './windAlignment'
import type { TropicalStorm } from '../types/weather'

const storm = {
  id: '37W',
  name: 'IN-FA',
  points: [
    {
      offsetHours: 0,
      time: '2026-10-31T00:00:00Z',
      validTime: '2026-10-31T00:00:00Z',
      latitude: 16,
      longitude: 151,
      kind: 'analysis',
    },
    {
      offsetHours: 6,
      time: '2026-10-31T06:00:00Z',
      validTime: '2026-10-31T06:00:00Z',
      latitude: 17,
      longitude: 150,
      kind: 'forecast',
    },
  ],
} as unknown as TropicalStorm

const alignment: WindAlignment = {
  lowerOffset: 0,
  upperOffset: 6,
  lower: { latitude: 16, longitude: 151 },
  upper: { latitude: 17, longitude: 150 },
  innerRadiusKm: 600,
  outerRadiusKm: 1500,
}

describe('storm-relative wind alignment', () => {
  it('finds the interval and the two track centres', () => {
    const found = windAlignmentForOffset(storm, 3, [
      { offsetHours: 0 },
      { offsetHours: 6 },
    ])
    expect(found).toMatchObject({
      lowerOffset: 0,
      upperOffset: 6,
      lower: { latitude: 16, longitude: 151 },
      upper: { latitude: 17, longitude: 150 },
    })
  })

  it('does not align at a published step or outside the track', () => {
    expect(windAlignmentForOffset(storm, 0, [{ offsetHours: 0 }, { offsetHours: 6 }])).toBeNull()
    expect(windAlignmentForOffset(storm, 9, [{ offsetHours: 0 }, { offsetHours: 6 }])).toBeNull()
  })

  it('maps the interpolated centre to the two storm centres', () => {
    const coordinates = alignedSampleCoordinates(
      alignment,
      150.5,
      16.5,
      0.5,
    )
    expect(coordinates.weight).toBe(1)
    expect(coordinates.from.latitude).toBeCloseTo(16, 5)
    expect(coordinates.from.longitude).toBeCloseTo(151, 5)
    expect(coordinates.to.latitude).toBeCloseTo(17, 5)
    expect(coordinates.to.longitude).toBeCloseTo(150, 5)
  })

  it('leaves a point outside the outer radius untouched', () => {
    const coordinates = alignedSampleCoordinates(alignment, 130, 16, 0.5)
    expect(coordinates.weight).toBe(0)
    expect(coordinates.from).toEqual({ latitude: 16, longitude: 130 })
    expect(coordinates.to).toEqual({ latitude: 16, longitude: 130 })
  })

  it('fades the weight between the inner and outer radius', () => {
    const centre = { latitude: 16.5, longitude: 150.5 }
    expect(alignmentWeight(alignment, centre.longitude, centre.latitude, 0.5)).toBe(1)
    expect(
      alignmentWeight(
        alignment,
        centre.longitude,
        centre.latitude + 6,
        0.5,
      ),
    ).toBeGreaterThan(0)
  })
})
