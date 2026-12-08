import { describe, expect, it } from 'vitest'

import { advisoryCurrentFix, withAdvisoryObserved } from './advisoryTrack'
import { advisoryMatchesTrack } from './storms'
import type { Advisory, AdvisoryRendered } from './advisory'
import type { TropicalStorm } from '../types/weather'

const report = (text: string, issuedIso: string): AdvisoryRendered => ({
  locale: 'zh-Hant',
  issuedLocal: '2026-10-26 08:00',
  issuedIso,
  text,
  drivers: {},
  slots: [],
  suppressed: [],
  sections: [{ id: 'current', text, parts: [], sources: ['JMA'] }],
})

const advisory = (overrides: Partial<Advisory> = {}): Advisory => ({
  status: 'ok',
  locales: ['zh-Hant', 'en'],
  source: 'jma',
  storm: {
    id: '37W',
    nameEn: 'In-fa',
    nameZh: '煙花',
    internationalNumber: '2631',
    nearestKm: 52,
    matched: true,
  },
  observationErrors: [],
  report: {
    'zh-Hant': report(
      '煙花於香港時間10月26日 8:00集結在北緯13.9度、東經163.3度。中心附近持續風速為每小時108公里，中心氣壓992百帕。',
      '2026-10-26T08:00:00+08:00',
    ),
  },
  ...overrides,
})

const storm = (overrides: Partial<TropicalStorm> = {}): TropicalStorm => ({
  id: '37W',
  name: 'In-fa',
  internationalNumber: '2631',
  basin: 'W',
  status: 'Forecast',
  source: 'AIFS',
  centreSource: 'agency',
  points: [{
    offsetHours: 0,
    time: '2026-10-25T18:00:00Z',
    longitude: 164.6,
    latitude: 13.6,
    kind: 'forecast',
  }],
  observed: [],
  observedCurrent: {
    time: '2026-10-25T18:00:00Z',
    latitude: 13.6,
    longitude: 164.6,
    windKmh: 108,
    pressureHpa: 992,
    source: 'jma',
  },
  ...overrides,
})

describe('the advisory current fix', () => {
  it('parses the position, wind and pressure from the prose report', () => {
    const fix = advisoryCurrentFix(advisory(), 'zh-Hant')
    expect(fix).not.toBeNull()
    expect(fix!.time).toBe('2026-10-26T08:00:00+08:00')
    expect(fix!.latitude).toBeCloseTo(13.9)
    expect(fix!.longitude).toBeCloseTo(163.3)
    expect(fix!.windKmh).toBe(108)
    expect(fix!.pressure).toBe(992)
  })

  it('prefers the structured current block when the pipeline publishes one', () => {
    const fix = advisoryCurrentFix(advisory({
      current: {
        time: '2026-10-26T00:00:00Z',
        latitude: 14.1,
        longitude: 163.8,
        windKmh: 111,
        pressureHpa: 990,
        source: 'jma',
      },
    }), 'zh-Hant')
    expect(fix?.latitude).toBe(14.1)
    expect(fix?.longitude).toBeCloseTo(163.8)
    expect(fix?.windKmh).toBe(111)
  })

  it('returns nothing when the report has no current position', () => {
    expect(advisoryCurrentFix(advisory({
      report: { 'zh-Hant': report('No position here.', '2026-10-26T08:00:00+08:00') },
    }), 'zh-Hant')).toBeNull()
  })
})

describe('the observed track extension', () => {
  it('extends the black past line to the advisory current fix', () => {
    const tracked = withAdvisoryObserved(storm(), advisory(), 'zh-Hant')
    expect(tracked).not.toBeNull()
    expect(tracked!.observed).toHaveLength(2)
    expect(tracked!.observed![0].time).toBe('2026-10-25T18:00:00Z')
    expect(tracked!.observed![1].time).toBe('2026-10-26T08:00:00+08:00')
    expect(tracked!.observedCurrent?.time).toBe('2026-10-26T08:00:00+08:00')
  })

  it('keeps an existing observation at the same hour instead of duplicating it', () => {
    const existing = {
      offsetHours: 0,
      time: '2026-10-26T08:00:00+08:00',
      longitude: 163.3,
      latitude: 13.9,
      kind: 'observed' as const,
    }
    const tracked = withAdvisoryObserved(storm({ observed: [existing] }), advisory(), 'zh-Hant')
    expect(tracked!.observed).toHaveLength(2)
    expect(tracked!.observed!.filter((point) => point.time === existing.time)).toHaveLength(1)
  })

  it('leaves a storm with no advisory unchanged', () => {
    const original = storm()
    expect(withAdvisoryObserved(original, null, 'zh-Hant')).toBe(original)
  })
})

describe('advisory matching with conflicting track ids', () => {
  it('uses the international number when the advisory carries the wrong tracker id', () => {
    const infa = storm()
    const champi = storm({ id: '29W', name: 'CHAMPI', internationalNumber: '2630' })
    const bulletin = advisory({ storm: { ...advisory().storm, id: '29W' } })
    expect(advisoryMatchesTrack(infa, bulletin)).toBe(true)
    expect(advisoryMatchesTrack(champi, bulletin)).toBe(false)
  })
})
