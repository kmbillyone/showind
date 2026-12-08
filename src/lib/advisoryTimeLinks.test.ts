import { describe, expect, it } from 'vitest'
import {
  advisoryBaseOffsetHours,
  splitAdvisoryTimeLinks,
  type AdvisoryTimeSegment,
} from './advisoryTimeLinks'

const links = (segments: AdvisoryTimeSegment[]) =>
  segments.filter((segment) => segment.offsetHours !== undefined)

const rebuilt = (segments: AdvisoryTimeSegment[]) =>
  segments.map((segment) => segment.text).join('')

describe('advisory time links', () => {
  it('finds a Chinese lead time and keeps every character around it', () => {
    const text = '預料海面溫度於約3小時後維持偏涼，'
    const segments = splitAdvisoryTimeLinks(text)

    expect(rebuilt(segments)).toBe(text)
    expect(links(segments)).toEqual([{ text: '約3小時後', offsetHours: 3 }])
    expect(segments[0]).toEqual({ text: '預料海面溫度於' })
    expect(segments.at(-1)).toEqual({ text: '維持偏涼，' })
  })

  it('finds every point in a clause, not just the first', () => {
    const text = '於約21小時後增強，其後於約30小時後轉向。'
    const segments = splitAdvisoryTimeLinks(text)

    expect(links(segments).map((segment) => segment.offsetHours)).toEqual([21, 30])
    expect(rebuilt(segments)).toBe(text)
  })

  it('allows spacing and an optional approximation marker', () => {
    const text = '約 12 小時後，以及再過 3.5 小時後'
    const segments = splitAdvisoryTimeLinks(text)

    expect(links(segments).map((segment) => segment.offsetHours)).toEqual([12, 3.5])
  })

  it('finds the English lead-time forms the pipeline writes', () => {
    const text =
      'It remains cool by about +3 h, then turns by about +21 hours. It reaches land in about 36 hours. The ridge retreats 6 hours later.'
    const segments = splitAdvisoryTimeLinks(text)

    expect(links(segments).map((segment) => segment.text)).toEqual([
      '+3 h',
      '+21 hours',
      'in about 36 hours',
      '6 hours later',
    ])
    expect(links(segments).map((segment) => segment.offsetHours)).toEqual([3, 21, 36, 6])
    expect(rebuilt(segments)).toBe(text)
  })

  it('links a fixture-style sentence without swallowing the punctuation', () => {
    const text = 'In 6 hours, at 14:00 Hong Kong time, TEST is expected near Hong Kong.'
    const segments = splitAdvisoryTimeLinks(text)

    expect(links(segments)).toEqual([{ text: 'In 6 hours', offsetHours: 6 }])
    expect(rebuilt(segments)).toBe(text)
  })

  it('leaves durations, speeds and past windows alone', () => {
    const text =
      'Sustained winds are 90 km/h. It weakened over the past 12 hours. It holds this heading over the next 27 hours at about 22 km/h.'
    const segments = splitAdvisoryTimeLinks(text)

    expect(links(segments)).toHaveLength(0)
    expect(segments).toEqual([{ text }])

    const chinese = '過去12小時減弱，未來27小時維持，每小時22公里。'
    expect(links(splitAdvisoryTimeLinks(chinese))).toHaveLength(0)
  })

  it('returns the prose unchanged when there is no time phrase', () => {
    expect(splitAdvisoryTimeLinks('沒有時間的句子。')).toEqual([
      { text: '沒有時間的句子。' },
    ])
  })

  it('measures the advisory base against the model run', () => {
    // The live packet that motivated this: a 06Z run quoting a 23:00 HKT analysis.
    expect(
      advisoryBaseOffsetHours('2026-10-24T23:00:00+08:00', '2026-10-24T06:00:00Z'),
    ).toBe(9)
    expect(advisoryBaseOffsetHours(undefined, '2026-10-24T06:00:00Z')).toBe(0)
    expect(advisoryBaseOffsetHours('not a date', '2026-10-24T06:00:00Z')).toBe(0)
    expect(advisoryBaseOffsetHours('2026-10-24T23:00:00+08:00', null)).toBe(0)
  })
})
