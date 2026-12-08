import { describe, expect, it } from 'vitest'
import { compassName, formatTourHeroTime } from './format'

describe('tour hero time', () => {
  const now = new Date('2026-10-31T00:00:00Z')

  it('uses relative day words in Hong Kong time', () => {
    expect(formatTourHeroTime('2026-10-31T12:00:00Z', 'zh-Hant', now)).toEqual({
      day: '今日',
      clock: '20:00',
      zone: 'HKT',
    })
    expect(formatTourHeroTime('2026-11-01T00:00:00Z', 'zh-Hant', now).day).toBe('明日')
    expect(formatTourHeroTime('2026-11-02T00:00:00Z', 'zh-Hant', now).day).toBe('後日')
  })

  it('falls back to a date outside the relative window', () => {
    const later = formatTourHeroTime('2026-11-10T00:00:00Z', 'zh-Hant', now)
    expect(later.day).toContain('月')
    expect(later.day).toContain('日')
    expect(formatTourHeroTime('2026-11-01T00:00:00Z', 'en', now).day).toBe('Tomorrow')
  })
})

describe('tour compass names', () => {
  it('uses the same sixteen-point convention as the advisory', () => {
    expect(compassName(22.5, 'zh-Hant')).toBe('東北偏北')
    expect(compassName(292.5, 'zh-Hant')).toBe('西北偏西')
    expect(compassName(22.5, 'en')).toBe('NNE')
  })
})
