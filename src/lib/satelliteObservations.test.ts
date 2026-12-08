import { describe, expect, it } from 'vitest'

import {
  normalizeSatelliteObservations,
  satelliteFixForObservation,
  satelliteObservationForStorm,
  satelliteProductForObservation,
} from './satelliteObservations'

const observation = (overrides: Record<string, unknown> = {}) => ({
  stormId: '37W',
  observedAt: '2026-10-31T12:00:00Z',
  source: 'Himawari-9 AHI',
  metrics: {
    observedAt: '2026-10-31T12:00:00Z',
    centre: { latitude: 16.0, longitude: 151.0 },
    eye: {
      state: 'clear',
      confidence: 0.9,
      latitude: 16.1,
      longitude: 151.2,
      diameterKm: 60,
    },
  },
  ...overrides,
})

describe('the satellite observation document', () => {
  it('normalizes the observations object and sorts by time', () => {
    const values = normalizeSatelliteObservations({
      observations: {
        A: observation({ stormId: 'A', observedAt: '2026-10-31T06:00:00Z' }),
        B: observation({ stormId: 'B', observedAt: '2026-10-31T12:00:00Z' }),
      },
    })
    expect(values.map((value) => value.stormId)).toEqual(['A', 'B'])
  })

  it('drops malformed entries rather than putting a fix at the origin', () => {
    const values = normalizeSatelliteObservations({
      observations: {
        bad: { stormId: 'bad', observedAt: 'not a time', metrics: {} },
        good: observation(),
      },
    })
    expect(values).toHaveLength(1)
    expect(values[0].stormId).toBe('37W')
  })

  it('keeps the timing metadata that controls the centre marker', () => {
    const [value] = normalizeSatelliteObservations({
      observations: {
        '37W': observation({
          timing: { showCentre: false, analysisImageTime: '2026-10-31T09:00:00Z' },
          note: { metadata: { showCentre: false } },
        }),
      },
    })
    expect(value.timing).toMatchObject({
      showCentre: false,
      analysisImageTime: '2026-10-31T09:00:00Z',
    })
    expect(value.note?.metadata).toMatchObject({ showCentre: false })
  })

  it('matches a storm by the advisory id', () => {
    const values = normalizeSatelliteObservations({ observations: { '37W': observation() } })
    const found = satelliteObservationForStorm(values, { id: 'other' }, {
      storm: { id: '37W' },
    } as never)
    expect(found?.stormId).toBe('37W')
  })

  it('falls back to a confident eye when the worker did not write a fix', () => {
    const [value] = normalizeSatelliteObservations({ observations: { '37W': observation() } })
    expect(satelliteFixForObservation(value)).toMatchObject({
      latitude: 16.1,
      longitude: 151.2,
      source: 'satellite-b13',
      confidence: 'high',
    })
  })

  it('does not turn a low-confidence or missing eye into a fix', () => {
    const [value] = normalizeSatelliteObservations({
      observations: {
        '37W': observation({
          metrics: {
            centre: { latitude: 16, longitude: 151 },
            eye: { state: 'none', confidence: 0.9, latitude: 16, longitude: 151 },
          },
        }),
      },
    })
    expect(satelliteFixForObservation(value)).toBeNull()
  })
})

describe('the annotated inset product', () => {
  it('matches the analysis source to the IR product', () => {
    expect(
      satelliteProductForObservation(
        normalizeSatelliteObservations({ observations: { a: observation() } })[0],
      )?.id,
    ).toBe('himawari-ir')
    expect(
      satelliteProductForObservation(
        normalizeSatelliteObservations({
          observations: { a: observation({ source: 'GOES-19 ABI' }) },
        })[0],
      )?.id,
    ).toBe('goes-east-ir')
  })
})
