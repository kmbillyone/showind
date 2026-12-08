import { describe, expect, it } from 'vitest'

import {
  columnLongitude,
  heightGridFrom,
  rowLatitude,
  smoothHeightGrid,
  type HeightGrid,
} from './heightGrid'

/**
 * The grid shared by the pressure-centre scan and the map's field sampler.
 *
 * These are written against fields whose answer is known, so a change to the lattice or the
 * low-pass is visible rather than showing up as a centre that has drifted.
 */

const grid = (width: number, height: number, fill: (column: number, row: number) => number): HeightGrid => ({
  width,
  height,
  resolutionDegrees: 360 / width,
  metres: Float32Array.from({ length: width * height }, (_, index) =>
    fill(index % width, Math.floor(index / width)),
  ),
})

describe('the height lattice', () => {
  it('places cells where the field sampler already places them', () => {
    // The pressure-centre scan and the map's sampler have to agree about where a cell is;
    // two lattices would put a centre somewhere the field is not.
    expect(columnLongitude(0, 2)).toBeCloseTo(-179, 6)
    expect(columnLongitude(90, 2)).toBeCloseTo(1, 6)
    expect(rowLatitude(0, 2)).toBeCloseTo(89, 6)
    expect(rowLatitude(44, 2)).toBeCloseTo(1, 6)
  })

  it('samples the field it is given, once per cell', () => {
    const calls: string[] = []
    const sampled = heightGridFrom((longitude, latitude) => {
      calls.push(`${longitude.toFixed(0)}/${latitude.toFixed(0)}`)
      return 5500
    }, 4, 3, 90, 0)
    expect(calls).toHaveLength(12)
    expect(sampled.metres.every((value) => value === 5500)).toBe(true)
  })

  it('samples at the step it is given rather than the first one', () => {
    const offsets: number[] = []
    heightGridFrom((_longitude, _latitude, offset) => {
      offsets.push(offset)
      return 5500
    }, 2, 2, 180, 72)
    expect(new Set(offsets)).toEqual(new Set([72]))
  })
})

describe('the field smoothing', () => {
  it('removes small-scale noise while keeping the broad gradient', () => {
    const noisy = grid(16, 8, (column, row) => 5500 + row * 10 + (column % 2 === 0 ? 4 : -4))
    const smoothed = smoothHeightGrid(noisy, 3)
    expect(Math.abs(smoothed.metres[1] - smoothed.metres[0])).toBeLessThan(
      Math.abs(noisy.metres[1] - noisy.metres[0]),
    )
    // The north-south rise is the synoptic signal and must survive the low-pass. The
    // east-west edge is deliberately not used: the grid wraps in longitude, so a linear
    // east-west gradient is discontinuous at the seam.
    expect(smoothed.metres[7 * 16] - smoothed.metres[0]).toBeGreaterThan(40)
  })

  it('leaves a missing cell missing rather than filling it from its neighbours', () => {
    const field = grid(16, 8, (column) => 5500 + column * 10)
    field.metres[5 * 16 + 8] = Number.NaN
    const smoothed = smoothHeightGrid(field, 2)
    expect(Number.isNaN(smoothed.metres[5 * 16 + 8])).toBe(true)
  })
})
