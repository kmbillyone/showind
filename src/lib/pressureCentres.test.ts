import { describe, expect, it } from 'vitest'

import { pressureCentresFromGrid } from './pressureCentres'
import type { HeightGrid } from './heightGrid'

const grid = (width: number, height: number, fill: (column: number, row: number) => number): HeightGrid => ({
  width,
  height,
  resolutionDegrees: 360 / width,
  metres: Float32Array.from({ length: width * height }, (_, index) =>
    fill(index % width, Math.floor(index / width)),
  ),
})

describe('pressure centres', () => {
  it('finds a low and a high and reports their pressures', () => {
    const field = grid(32, 16, (column, row) => {
      const low = 20 * Math.exp(-(((column - 16) ** 2) + ((row - 8) ** 2)) / 20)
      const high = 10 * Math.exp(-(((column - 4) ** 2) + ((row - 4) ** 2)) / 20)
      return 1005 - low + high
    })
    const centres = pressureCentresFromGrid(field, { radiusDegrees: 10, minProminence: 1.5 })
    const low = centres.find((centre) => centre.kind === 'low')
    const high = centres.find((centre) => centre.kind === 'high')
    expect(low).toBeDefined()
    expect(high).toBeDefined()
    expect(low!.pressure).toBeLessThan(995)
    expect(high!.pressure).toBeGreaterThan(1010)
    expect(low!.longitude).toBeCloseTo(5.625, 1)
    expect(low!.latitude).toBeCloseTo(-5.625, 1)
  })

  it('ignores a bump that is smaller than the prominence floor', () => {
    const field = grid(32, 16, (column, row) => {
      const bump = 0.5 * Math.exp(-(((column - 8) ** 2) + ((row - 8) ** 2)) / 20)
      return 1005 + bump
    })
    expect(pressureCentresFromGrid(field, { radiusDegrees: 10, minProminence: 1.5 })).toEqual([])
  })

  it('thins a broad feature instead of labelling every plateau cell', () => {
    const field = grid(32, 16, (column, row) => {
      const low = 30 * Math.exp(-(((column - 16) ** 2) + ((row - 8) ** 2)) / 40)
      return 1005 - low
    })
    const centres = pressureCentresFromGrid(field, {
      radiusDegrees: 10,
      minProminence: 1.5,
      limit: 1,
    })
    expect(centres.filter((centre) => centre.kind === 'low')).toHaveLength(1)
  })

  it('does not invent a centre over missing data', () => {
    const field = grid(32, 16, (column, row) => 1005 - column * 0.1 - row * 0.1)
    field.metres.fill(Number.NaN)
    expect(pressureCentresFromGrid(field)).toEqual([])
  })
})
