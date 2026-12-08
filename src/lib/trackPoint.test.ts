import { describe, expect, it } from 'vitest'

import {
  decimateByScreenDistance,
  forecastIntensityTrends,
  formatTrackPointTime,
  intensityTrendBetween,
  trackLabelNormal,
  trackLabelPoints,
  trackPointDetails,
  trackPointLabelText,
} from './trackPoint'
import type { TropicalStorm } from '../types/weather'

/**
 * A point on the track is read at one instant, in the zone the rest of the app uses.
 *
 * The date matters as much as the time here: a track crosses midnight, and a card that
 * said only "02:00" would leave the reader to guess which day it belongs to.
 */
describe('the time on a track point', () => {
  it('states the Hong Kong date and time, not the browser\u2019s', () => {
    const text = formatTrackPointTime('2026-01-01T18:00:00Z', 'en')
    expect(text).toContain('2 Jan 2026')
    expect(text).toContain('02:00')
    expect(text).toMatch(/HKT$/)
  })

  it('writes the date in the reader\u2019s language', () => {
    const text = formatTrackPointTime('2026-01-01T18:00:00Z', 'zh-Hant')
    expect(text).toContain('2026')
    expect(text).toContain('02:00')
    expect(text).not.toBe(formatTrackPointTime('2026-01-01T18:00:00Z', 'en'))
  })

  it('is absent rather than showing a broken date', () => {
    expect(formatTrackPointTime(undefined, 'en')).toBe('')
    expect(formatTrackPointTime('not a time', 'en')).toBe('')
  })
})

/**
 * What the card says at a point.
 *
 * The forecast has a wind but usually no category, and the agency's past track has both.
 * A category is shown only when the point carries one: deriving it from the wind here
 * would put a forecast on the measuring agency's scale, which is a different claim.
 */
describe('the details at a track point', () => {
  const observed = {
    time: '2026-01-01T18:00:00Z',
    offsetHours: 0,
    windKmh: 120,
    pressure: 968,
    category: 'typhoon',
    source: 'hko',
  }

  it('shows the date, wind, category and source where the agency measured them', () => {
    const details = trackPointDetails(observed, 'observed', 'en')
    expect(details.phaseLabel).toBe('Observed')
    expect(details.time).toContain('02:00')
    expect(details.wind).toBe('120 km/h')
    expect(details.trend).toBe('')
    expect(details.pressure).toBe('968 hPa')
    expect(details.category).toBe('Typhoon')
    expect(details.source).toBe('HKO')
    expect(details.hasMeasurement).toBe(true)
  })

  it('localizes the model trend for a forecast point', () => {
    const details = trackPointDetails(
      { time: '2026-01-02T00:00:00Z', offsetHours: 24, trend: 'strengthening' },
      'forecast',
      'zh-Hant',
    )
    expect(details.trend).toBe('增強 ↗')
    expect(details.wind).toBe('')
    expect(details.hasMeasurement).toBe(true)
  })

  it('leaves the category blank on a forecast that has only wind', () => {
    // The requirement is conditional: the row is hidden, not filled from the wind.
    const details = trackPointDetails(
      { time: '2026-01-02T00:00:00Z', offsetHours: 24, windKmh: 158, pressure: 961 },
      'forecast',
      'en',
    )
    expect(details.phaseLabel).toBe('Forecast +24 h')
    expect(details.wind).toBe('158 km/h')
    expect(details.category).toBe('')
  })

  it('does not pass an unrecognised category through as raw text', () => {
    const details = trackPointDetails(
      { time: '2026-01-02T00:00:00Z', category: 'not-a-scale-key' },
      'forecast',
      'en',
    )
    expect(details.category).toBe('')
  })

  it('labels the base step as the model analysis, not a forecast at zero', () => {
    const details = trackPointDetails(
      { time: '2026-01-01T00:00:00Z', offsetHours: 0 },
      'analysis',
      'en',
    )
    expect(details.phaseLabel).toBe('Model analysis')
    expect(details.phase).toBe('analysis')
  })

  it('says there is no measurement only when there is none at all', () => {
    const empty = trackPointDetails(
      { time: '2026-01-01T00:00:00Z', offsetHours: 0 },
      'forecast',
      'en',
    )
    expect(empty.wind).toBe('')
    expect(empty.category).toBe('')
    expect(empty.hasMeasurement).toBe(false)

    // A pressure by itself is still a measurement, even with no wind or category.
    expect(
      trackPointDetails({ pressure: 1000 }, 'forecast', 'en').hasMeasurement,
    ).toBe(true)
    expect(
      trackPointDetails({ category: 'tropical_storm' }, 'observed', 'en').hasMeasurement,
    ).toBe(true)
  })

  it('uses the valid time when one is present and falls back to the point time', () => {
    const withValid = trackPointDetails(
      { time: '2026-01-01T00:00:00Z', validTime: '2026-01-01T06:00:00Z' },
      'forecast',
      'en',
    )
    const withoutValid = trackPointDetails(
      { time: '2026-01-01T06:00:00Z' },
      'forecast',
      'en',
    )
    expect(withValid.time).toBe(withoutValid.time)
  })
})

describe('the short label beside a track point', () => {
  const now = new Date('2026-01-02T00:00:00Z')

  it('uses today, yesterday and tomorrow in Hong Kong time', () => {
    expect(
      trackPointLabelText({ time: '2026-01-02T06:00:00Z', phase: 'forecast' }, 'en', now).time,
    ).toBe('Today 14:00')
    expect(
      trackPointLabelText({ time: '2026-01-01T06:00:00Z', phase: 'forecast' }, 'en', now).time,
    ).toBe('Yesterday 14:00')
    expect(
      trackPointLabelText({ time: '2026-01-03T06:00:00Z', phase: 'forecast' }, 'en', now).time,
    ).toBe('Tomorrow 14:00')
    expect(
      trackPointLabelText({ time: '2026-01-05T06:00:00Z', phase: 'forecast' }, 'en', now).time,
    ).toBe('05/01 14:00')
    expect(
      trackPointLabelText({ time: '2026-01-02T06:00:00Z', phase: 'forecast' }, 'zh-Hant', now).time,
    ).toBe('今日 14:00')
  })

  it('keeps the measured wind on an observation', () => {
    const observed = trackPointLabelText(
      {
        time: '2026-01-02T06:00:00Z',
        category: 'typhoon',
        windKmh: 120,
        phase: 'observed',
      },
      'en',
      now,
    )
    expect(observed.category).toBe('Typhoon')
    expect(observed.wind).toBe('120 km/h')
    expect(observed.trend).toBe('')
  })

  it('replaces a forecast wind with the step trend', () => {
    const forecast = trackPointLabelText(
      {
        time: '2026-01-02T06:00:00Z',
        windKmh: 134,
        phase: 'forecast',
        trend: 'strengthening',
      },
      'en',
      now,
    )
    expect(forecast.category).toBe('')
    expect(forecast.wind).toBe('')
    expect(forecast.trend).toBe('Strengthening ↗')

    expect(
      trackPointLabelText(
        { time: '2026-01-02T06:00:00Z', phase: 'forecast', trend: 'weakening' },
        'zh-Hant',
        now,
      ).trend,
    ).toBe('減弱 ↘')
  })

  it('does not fall back to a forecast wind when the trend is unknown', () => {
    const forecast = trackPointLabelText(
      { time: '2026-01-02T06:00:00Z', windKmh: 134, phase: 'forecast' },
      'en',
      now,
    )
    expect(forecast.wind).toBe('')
    expect(forecast.trend).toBe('')
  })

  it('keeps the model analysis wind as the baseline when it has no earlier step', () => {
    const analysis = trackPointLabelText(
      { time: '2026-01-02T06:00:00Z', windKmh: 110, phase: 'analysis' },
      'en',
      now,
    )
    expect(analysis.wind).toBe('110 km/h')
    expect(analysis.trend).toBe('')
  })
})

describe('the intensity trend between two forecast steps', () => {
  it('calls a rise or fall of more than half a metre per second a change', () => {
    expect(intensityTrendBetween({ windKmh: 100 }, { windKmh: 102 })).toBe('strengthening')
    expect(intensityTrendBetween({ windKmh: 100 }, { windKmh: 98 })).toBe('weakening')
  })

  it('calls a smaller change steady', () => {
    expect(intensityTrendBetween({ windKmh: 100 }, { windKmh: 101 })).toBe('steady')
    expect(intensityTrendBetween({ windKmh: 100 }, { windKmh: 99 })).toBe('steady')
    expect(intensityTrendBetween({ windKmh: 100 }, { windKmh: 100 })).toBe('steady')
  })

  it('has no answer when either step has no wind', () => {
    expect(intensityTrendBetween({}, { windKmh: 100 })).toBeUndefined()
    expect(intensityTrendBetween({ windKmh: 100 }, {})).toBeUndefined()
  })
})

describe('the labels on a selected track', () => {
  const storm: TropicalStorm = {
    id: 'TEST',
    name: 'TEST',
    basin: 'test',
    status: 'active',
    source: 'test',
    centreSource: 'agency',
    points: [
      {
        offsetHours: 0,
        time: '2026-01-01T00:00:00Z',
        validTime: '2026-01-01T00:00:00Z',
        longitude: 140,
        latitude: 14,
        windKmh: 100,
        kind: 'analysis',
      },
      {
        offsetHours: 6,
        time: '2026-01-01T06:00:00Z',
        validTime: '2026-01-01T06:00:00Z',
        longitude: 140.5,
        latitude: 14.3,
        windKmh: 110,
        kind: 'forecast',
      },
    ],
    observed: [
      {
        offsetHours: 0,
        time: '2025-12-31T18:00:00Z',
        validTime: '2025-12-31T18:00:00Z',
        longitude: 139.5,
        latitude: 13.8,
        windKmh: 90,
        category: 'tropical_storm',
        kind: 'observed',
      },
    ],
  }

  it('puts the latest observation first, then the rest newest first', () => {
    const labels = trackLabelPoints(storm)
    expect(labels.map((point) => point.phase)).toEqual([
      'observed',
      'forecast',
      'analysis',
    ])
    expect(labels[0].time).toBe('2025-12-31T18:00:00Z')
    // The forecast end is next in line, so it still wins over an older model point
    // when the current fix is not crowding it.
    expect(labels[1].time).toBe('2026-01-01T06:00:00Z')
    expect(labels.at(-1)?.time).toBe('2026-01-01T00:00:00Z')
  })

  it('marks a forecast step against the model step before it', () => {
    const labels = trackLabelPoints(storm)
    expect(labels.find((point) => point.phase === 'forecast')?.trend).toBe(
      'strengthening',
    )
    // The analysis is the first model step, so there is nothing earlier to compare.
    expect(labels.find((point) => point.phase === 'analysis')?.trend).toBeUndefined()
    // An agency's observed wind is measured, not a model trend.
    expect(labels.find((point) => point.phase === 'observed')?.trend).toBeUndefined()
  })

  it('computes the trend from the whole series, not from the displayed subset', () => {
    const trends = forecastIntensityTrends(storm)
    expect(trends.get(storm.points[0])).toBeUndefined()
    expect(trends.get(storm.points[1])).toBe('strengthening')
  })

  it('does not invent a trend when the previous model step has no wind', () => {
    const sparse: TropicalStorm = {
      ...storm,
      points: [
        { ...storm.points[0], windKmh: undefined },
        { ...storm.points[1], windKmh: 110 },
      ],
    }
    expect(forecastIntensityTrends(sparse).get(sparse.points[1])).toBeUndefined()
  })

  it('treats a satellite fix as an observation when choosing the first label', () => {
    const withSatellite: TropicalStorm = {
      ...storm,
      observed: [
        ...(storm.observed ?? []),
        {
          offsetHours: 0,
          time: '2025-12-31T20:00:00Z',
          validTime: '2025-12-31T20:00:00Z',
          longitude: 139.8,
          latitude: 13.9,
          kind: 'satellite',
        },
      ],
    }

    const labels = trackLabelPoints(withSatellite)
    expect(labels[0].phase).toBe('satellite')
    expect(labels[0].time).toBe('2025-12-31T20:00:00Z')
  })

  it('keeps the first candidate in each screen patch', () => {
    const candidates = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 20, y: 0 },
      { x: 22, y: 0 },
      { x: 0, y: 30 },
    ]
    expect(
      decimateByScreenDistance(candidates, (candidate) => candidate, 10),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 0, y: 30 },
    ])
  })

  it('takes the normal from the neighbouring screen positions', () => {
    const flat = trackLabelNormal(
      { x: 5, y: 0 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    )
    expect(flat.x).toBeCloseTo(0)
    expect(flat.y).toBeCloseTo(1)

    const vertical = trackLabelNormal(
      { x: 0, y: 5 },
      { x: 0, y: 0 },
      { x: 0, y: 10 },
    )
    expect(vertical.x).toBeCloseTo(-1)
    expect(vertical.y).toBeCloseTo(0)

    expect(trackLabelNormal({ x: 0, y: 0 }, null, null)).toEqual({ x: 1, y: 0 })
  })
})
