import { describe, expect, it } from 'vitest'
import { displayName, groupByRegion, regionOf } from './stormRegions'
import type { TropicalStorm } from '../types/weather'

const storm = (over: Partial<TropicalStorm>): TropicalStorm => ({
  id: 'x',
  name: 'TEST',
  basin: 'AIFS basin',
  status: 'forecast',
  source: 'aifs',
  centreSource: 'model',
  points: [{ offsetHours: 0, time: 't', kind: 'analysis' as const, latitude: 15, longitude: 130 }],
  ...over,
})

describe('display name', () => {
  it('falls back through Chinese, English and the identifier', () => {
    expect(
      displayName(storm({ nameZh: '測試', internationalNumber: '2518' }), 'zh-Hant'),
    ).toBe('測試 (T2518)')
    expect(displayName(storm({ internationalNumber: '2518' }), 'zh-Hant')).toBe('TEST (T2518)')
    // No official code, so the identifier stands in for one and is shown with the name.
    expect(displayName(storm({ id: 'h7' }), 'zh-Hant')).toBe('TEST (h7)')
    // No name at all, so the identifier is the whole label.
    expect(displayName(storm({ id: 'h7', name: '' }), 'en')).toBe('h7')
  })
})

describe('regions', () => {
  it('names the sea from the position, not from the basin field', () => {
    // basin is "AIFS basin" on every decoded track, so a grouping that trusted it would
    // put every storm in one bucket while looking like a grouping.
    expect(regionOf(storm({ points: [{ offsetHours: 0, time: 't', kind: 'analysis' as const, latitude: 15, longitude: 130 }] })).key).toBe('wp')
    expect(regionOf(storm({ points: [{ offsetHours: 0, time: 't', kind: 'analysis' as const, latitude: 15, longitude: 114 }] })).key).toBe('scs')
  })

  it('groups every storm exactly once', () => {
    const storms = [
      storm({ id: 'a', points: [{ offsetHours: 0, time: 't', kind: 'analysis' as const, latitude: 15, longitude: 130 }] }),
      storm({ id: 'b', points: [{ offsetHours: 0, time: 't', kind: 'analysis' as const, latitude: 15, longitude: 114 }] }),
      storm({ id: 'c', points: [{ offsetHours: 0, time: 't', kind: 'analysis' as const, latitude: 10, longitude: 160 }] }),
    ]
    const grouped = groupByRegion(storms)
    expect(grouped.flatMap((g) => g.storms.map((s) => s.id)).sort()).toEqual(['a', 'b', 'c'])
  })
})

describe('displayName designations', () => {
  const track = (id: string, extra: object = {}) => ({
    id, name: id, basin: 'WPAC', status: 'Forecast', source: 'test', points: [],
    centreSource: 'model' as const, ...extra,
  })

  it('shows the JMA number where bulletins use it', () => {
    const koguma = track('34W', { name: 'Koguma', nameZh: '小熊', internationalNumber: '2629' })
    expect(displayName(koguma, 'en')).toBe('Koguma (T2629)')
    expect(displayName(koguma, 'zh-Hant')).toBe('小熊 (T2629)')
  })

  it('reads a JTWC depression as its numbered code, not as a name', () => {
    // TWENTYNINE is the JTWC spelling of 29W. Showing it as a name beside the code it
    // decodes to would print "TWENTYNINE (29W)", which is one identity stated twice.
    const td = track('36W', { name: 'TWENTYNINE' })
    expect(displayName(td, 'en')).toBe('29W')
    expect(displayName(td, 'zh-Hant')).toBe('29W')
  })

  it('always shows the code beside a name', () => {
    // The east Pacific case: NHC and JTWC call the storm by its ATCF code 21E and the
    // model id is the same code, so it is shown. It used to render a bare "SIMON" -- a
    // name from a GDACS episode that had already ended -- with nothing to cross-check.
    const trudy = track('21E', { name: 'TRUDY' })
    expect(displayName(trudy, 'en')).toBe('TRUDY (21E)')
    expect(displayName({ ...trudy, nameZh: '特魯迪' }, 'zh-Hant')).toBe('特魯迪 (21E)')
  })

  it('shows the bare code when the name is only the identifier', () => {
    const unnamed = track('20E', { name: '20E' })
    expect(displayName(unnamed, 'en')).toBe('20E')
  })
})
