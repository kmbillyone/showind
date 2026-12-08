// Legend labels, which is where a field's published precision meets a bar of pixels.
import { describe, expect, it } from 'vitest'
import { formatTick } from './timeline'

describe('legend labels', () => {
  it('keeps a wide field to whole units', () => {
    expect(formatTick(0)).toBe('0')
    expect(formatTick(213)).toBe('213')
    expect(formatTick(1000)).toBe('1000')
  })

  it('gives a small field one decimal rather than none', () => {
    expect(formatTick(3.82)).toBe('3.8')
    expect(formatTick(-1.06)).toBe('-1.1')
  })

  it('keeps a sub-100 fractional tick exact', () => {
    // The deep environmental shear scale marks the Dvorak category at 25.7 m/s.
    // Rounding every value at or above 10 to a whole number displayed 26 and put
    // the legend out of step with the article and the published metadata.
    expect(formatTick(25.7)).toBe('25.7')
    expect(formatTick(41)).toBe('41')
    expect(formatTick(118)).toBe('118')
  })

  it('keeps a field narrower than a unit to a readable width', () => {
    // These are the values 500 hPa humidity published before this existed, and they
    // overlapped into a smear: thirty characters each on a 175-pixel bar.
    const low = 0.00001272784821127884
    const high = 0.005716436076909304
    for (const value of [low, high]) {
      expect(formatTick(value).length).toBeLessThanOrEqual(10)
    }
    // Five significant figures: short, and still enough to place a value on the bar.
    expect(formatTick(high)).toBe('0.0057164')
  })

  it('says a near-zero value as a power of ten rather than a row of zeros', () => {
    expect(formatTick(0.0000127)).toBe('1.3\u00d710^-5')
  })

  it('does not round a value away to nothing', () => {
    // A label of "0" on a field whose values are 0.0000127 is a lie about the data.
    expect(formatTick(0.0001)).not.toBe('0')
  })

  it('is honest about a value it cannot read', () => {
    expect(formatTick(Number.NaN)).toBe('-')
  })

  it('gives values the same label when they agree at the precision shown', () => {
    // Rounding to significant figures means two values the bar cannot tell apart get the
    // same label, which is the point. A test demanding they differ would be demanding
    // the overlap this exists to remove.
    expect(formatTick(0.005716436076909304)).toBe(formatTick(0.0057164))
  })

  it('still separates values that differ beyond the precision shown', () => {
    expect(formatTick(0.0057164)).not.toBe(formatTick(0.0087164))
  })
})
