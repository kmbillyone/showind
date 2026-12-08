import { describe, expect, it } from 'vitest'

import { formatUpdateBasisTime, formatUpdateDateTime } from './updateTime'

describe('the data-updates table times', () => {
  it('writes dates as dd/mm in Hong Kong time', () => {
    expect(formatUpdateDateTime('2026-11-09T00:17:00Z')).toBe('09/11 08:17')
    expect(formatUpdateDateTime('2026-11-08T18:00:00Z')).toBe('09/11 02:00')
  })

  it('writes the run or observation basis as HH:mm', () => {
    expect(formatUpdateBasisTime('2026-11-08T18:00:00Z')).toBe('02:00')
    expect(formatUpdateBasisTime('2026-11-09T00:17:00Z')).toBe('08:17')
  })

  it('uses a dash for a missing or invalid time', () => {
    expect(formatUpdateDateTime(undefined)).toBe('—')
    expect(formatUpdateDateTime('not-a-time')).toBe('—')
    expect(formatUpdateBasisTime(undefined)).toBe('—')
  })
})
