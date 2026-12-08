import { describe, expect, it } from 'vitest'

import type { Advisory } from './advisory'
import { formatAdvisoryUpdateTime, latestAdvisoryTimestamp } from './advisoryMeta'

const advisory = (time: string, issuedIso: string): Advisory => ({
  status: 'ok',
  locales: ['zh-Hant'],
  current: { time, latitude: 18.3, longitude: 147.1 },
  storm: {
    nameEn: 'CHAMPI',
    nameZh: '薔琵',
    internationalNumber: null,
    nearestKm: 300,
    matched: true,
  },
  observationErrors: [],
  report: {
    'zh-Hant': {
      locale: 'zh-Hant',
      issuedLocal: '2026-11-07 14:00',
      issuedIso,
      text: '現況。',
      drivers: {},
      slots: [],
      suppressed: [],
    },
  },
})

describe('latestAdvisoryTimestamp', () => {
  it('takes the latest authority, satellite or model clock', () => {
    expect(
      latestAdvisoryTimestamp(
        advisory('2026-11-07T06:00:00Z', '2026-11-07T06:00:00+08:00'),
        '2026-11-07T08:10:00Z',
        '2026-11-07T07:00:00Z',
      ),
    ).toBe('2026-11-07T08:10:00Z')
  })

  it('falls back to the authority clock when nothing newer exists', () => {
    expect(
      latestAdvisoryTimestamp(
        advisory('2026-11-07T06:00:00Z', '2026-11-07T06:00:00+08:00'),
        null,
        undefined,
      ),
    ).toBe('2026-11-07T06:00:00Z')
  })

  it('ignores unreadable timestamps', () => {
    expect(
      latestAdvisoryTimestamp(
        advisory('2026-11-07T06:00:00Z', '2026-11-07T06:00:00+08:00'),
        'not a time',
        '2026-11-07T07:00:00Z',
      ),
    ).toBe('2026-11-07T07:00:00Z')
  })
})

describe('formatAdvisoryUpdateTime', () => {
  it('omits the date when the stamp is on the reader\'s Hong Kong day', () => {
    const now = new Date('2026-11-07T12:00:00Z')
    expect(formatAdvisoryUpdateTime('2026-11-07T06:00:00Z', 'zh-Hant', { now })).toBe('14:00')
    expect(formatAdvisoryUpdateTime('2026-11-07T06:00:00Z', 'en', { now })).toBe('14:00')
  })

  it('writes the date as day/month when the stamp is older', () => {
    const now = new Date('2026-11-08T12:00:00Z')
    expect(formatAdvisoryUpdateTime('2026-11-07T06:00:00Z', 'zh-Hant', { now })).toBe('7/11 14:00')
    expect(formatAdvisoryUpdateTime('2026-11-07T06:00:00Z', 'en', { now })).toBe('7 Nov 14:00')
  })

  it('always uses the clock alone when the date is excluded', () => {
    const now = new Date('2026-11-08T12:00:00Z')
    expect(formatAdvisoryUpdateTime('2026-11-07T06:00:00Z', 'zh-Hant', { now, includeDate: false })).toBe('14:00')
  })

  it('returns an empty string for a missing or invalid timestamp', () => {
    expect(formatAdvisoryUpdateTime(null, 'zh-Hant')).toBe('')
    expect(formatAdvisoryUpdateTime('nonsense', 'zh-Hant')).toBe('')
  })
})
