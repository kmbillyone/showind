import { describe, expect, it } from 'vitest'

import { buildHeightPalette, HEIGHT_LEVELS } from './heightLayers'

/**
 * The height layers' fixed anomaly scales.
 *
 * The point of these tests is not that a number appears in a palette; it is that the
 * numbers cannot move. An animation compares one step with the next, and a scale that
 * rescaled itself around the hour's own minimum would make the same ridge change colour
 * for no meteorological reason.
 */
describe('the height levels', () => {
  it('fixes an anomaly scale around zero on every level', () => {
    for (const spec of Object.values(HEIGHT_LEVELS)) {
      // The trough side is deliberately wider: a trough is usually deeper than a ridge
      // is high, and a symmetric scale flattened the deep blue half of the map.
      expect(spec.anomaly.min).toBeLessThan(0)
      expect(spec.anomaly.max).toBeGreaterThan(0)
      expect(spec.anomaly.min).toBeLessThan(-spec.anomaly.max)
      expect(spec.anomaly.neutral).toBeGreaterThan(0)
      expect(spec.anomaly.fadeLow).toBeGreaterThan(spec.anomaly.neutral)
      expect(spec.anomaly.fadeHigh).toBeGreaterThan(spec.anomaly.neutral)
      expect(spec.anomaly.ticks).toContain(0)
      expect(spec.anomaly.ticks).toEqual([...spec.anomaly.ticks].sort((a, b) => a - b))
    }
  })

})

describe('the height palette', () => {
  it('colours the anomaly range on a graded teal-to-red diverging ramp', () => {
    const spec = HEIGHT_LEVELS.gh500
    const palette = buildHeightPalette('gh500', spec)
    expect(palette.min).toBe(-300)
    expect(palette.max).toBe(120)
    expect(palette.units).toBe('gpm')
    expect(palette.legendUnits).toBe('Δgpm')
    expect(palette.source).toBe('height')
    expect(palette.rampKey).toBe('height-anomaly')
    expect(palette.stops.map((stop) => stop.value)).toEqual([
      -300, -240, -180, -120, -60, 0, 24, 48, 72, 96, 120,
    ])
    expect(palette.stops[0].color).toEqual([0, 80, 95])
    expect(palette.stops[5].color).toEqual([247, 247, 247])
    expect(palette.stops[10].color).toEqual([110, 10, 25])
  })

  it('is transparent at the zonal mean rather than at the bottom of the field', () => {
    const palette = buildHeightPalette('gh500', HEIGHT_LEVELS.gh500)
    expect(palette.maskBelow).toBeNull()
    expect(palette.transparentBelow).toBeNull()
    expect(palette.solidColor).toBeNull()
    expect(palette.alphaCenter).toBe(0)
    expect(palette.alphaInner).toBe(HEIGHT_LEVELS.gh500.anomaly.neutral)
    expect(palette.alphaFadeLow).toBe(HEIGHT_LEVELS.gh500.anomaly.fadeLow)
    expect(palette.alphaFadeHigh).toBe(HEIGHT_LEVELS.gh500.anomaly.fadeHigh)
  })

  it('is byte-for-byte the same scale from one call to the next', () => {
    const first = buildHeightPalette('gh300', HEIGHT_LEVELS.gh300)
    const second = buildHeightPalette('gh300', HEIGHT_LEVELS.gh300)
    expect(second).toEqual(first)
  })

  it('prints the anomaly ticks it was given', () => {
    expect(buildHeightPalette('gh500', HEIGHT_LEVELS.gh500).ticks).toEqual([
      -300, -150, 0, 60, 120,
    ])
    expect(buildHeightPalette('gh850', HEIGHT_LEVELS.gh850).ticks).toEqual([
      -220, -110, 0, 60, 120,
    ])
  })
})
