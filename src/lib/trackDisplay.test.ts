import { describe, expect, it } from 'vitest'

import { displayedTrackPointAtOffset, forecastPointsForDisplay } from './forecast'
import type { TropicalStorm } from '../types/weather'

const RUN = '2026-11-05T06:00:00Z'

const frames = Array.from({ length: 5 }, (_, index) => ({
  offsetHours: index * 6,
  validTime: new Date(new Date(RUN).getTime() + index * 6 * 3600_000).toISOString(),
}))

const storm: TropicalStorm = {
  id: '37W',
  name: 'IN-FA',
  basin: 'West Pacific',
  status: 'active',
  source: 'test',
  centreSource: 'model',
  points: [
    {
      offsetHours: 0,
      time: '2026-11-05T06:00:00Z',
      validTime: '2026-11-05T06:00:00Z',
      longitude: 141.4,
      latitude: 29.4,
      kind: 'analysis',
    },
    {
      offsetHours: 6,
      time: '2026-11-05T12:00:00Z',
      validTime: '2026-11-05T12:00:00Z',
      longitude: 144.0,
      latitude: 31.6,
      kind: 'forecast',
    },
    {
      offsetHours: 12,
      time: '2026-11-05T18:00:00Z',
      validTime: '2026-11-05T18:00:00Z',
      longitude: 147.6,
      latitude: 34.5,
      kind: 'forecast',
    },
    {
      offsetHours: 18,
      time: '2026-11-06T00:00:00Z',
      validTime: '2026-11-06T00:00:00Z',
      longitude: 152.4,
      latitude: 38.1,
      kind: 'forecast',
    },
  ],
  observed: [
    {
      offsetHours: 0,
      time: '2026-11-05T12:00:00Z',
      validTime: '2026-11-05T12:00:00Z',
      longitude: 144.2,
      latitude: 31.3,
      kind: 'observed',
    },
    {
      offsetHours: 0,
      time: '2026-11-05T15:00:00Z',
      validTime: '2026-11-05T15:00:00Z',
      longitude: 146.4,
      latitude: 33.0,
      kind: 'observed',
    },
  ],
}

describe('the current position on the displayed track', () => {
  it('follows the observed line while the playhead is on the past track', () => {
    const point = displayedTrackPointAtOffset(storm, 6, frames)
    expect(point?.longitude).toBeCloseTo(144.2)
    expect(point?.latitude).toBeCloseTo(31.3)
  })

  it('interpolates inside the observed segment by valid time', () => {
    const point = displayedTrackPointAtOffset(storm, 7.5, frames)
    expect(point?.longitude).toBeCloseTo(145.3)
    expect(point?.latitude).toBeCloseTo(32.15)
  })

  it('interpolates the connector to the first forecast step', () => {
    // 16Z is one third of the way from the 15Z observation to the 18Z forecast.
    const point = displayedTrackPointAtOffset(storm, 10, frames)
    expect(point?.longitude).toBeCloseTo(146.8)
    expect(point?.latitude).toBeCloseTo(33.5)
  })

  it('leaves the connector and follows the forecast points afterwards', () => {
    const first = displayedTrackPointAtOffset(storm, 12, frames)
    expect(first?.longitude).toBeCloseTo(147.6)
    expect(first?.latitude).toBeCloseTo(34.5)

    const later = displayedTrackPointAtOffset(storm, 18, frames)
    expect(later?.longitude).toBeCloseTo(152.4)
    expect(later?.latitude).toBeCloseTo(38.1)
  })

  it('falls back to the model track when the storm has no observations', () => {
    const point = displayedTrackPointAtOffset(
      { ...storm, observed: [] },
      6,
      frames,
    )
    expect(point?.longitude).toBeCloseTo(144.0)
    expect(point?.latitude).toBeCloseTo(31.6)
  })
})

describe('forecast dots around the current marker', () => {
  it('does not draw a white forecast dot under the current position', () => {
    const points = [{ offsetHours: 0 }, { offsetHours: 6 }, { offsetHours: 12 }]
    expect(forecastPointsForDisplay(points, 6)).toEqual([
      { offsetHours: 0 },
      { offsetHours: 12 },
    ])
  })

  it('keeps every forecast dot when the current position is between steps', () => {
    const points = [{ offsetHours: 0 }, { offsetHours: 6 }, { offsetHours: 12 }]
    expect(forecastPointsForDisplay(points, 7.5)).toEqual(points)
  })
})
