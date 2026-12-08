import { describe, expect, it } from 'vitest'

import {
  fitVortex,
  greatCircleKm,
  rankineWindAt,
  sampleGrid,
  decodeSteeringFields,
  steeringGridAt,
  steeringLevelsFor,
  SPEED_BANDS_MS,
  speedBand,
  steeringVorticesAt,
  subtractVortices,
  subtractVortex,
  type SteeringGrid,
  type SteeringVortexLevel,
  type Vortex,
  exclusionCentreAt,
} from './steeringFlow'
import type { SteeringDocument } from './forecast'

/**
 * A uniform zonal flow on a coarse grid.
 *
 * The same shape the pipeline publishes: 180 by 90 at two degrees, row-major from the
 * north-west. Built here rather than decoded from a fixture so a test that gets the decode
 * wrong cannot hide behind a document that happens to agree.
 */
const uniformGrid = (
  u: number,
  v: number,
  width = 12,
  height = 6,
  resolutionDegrees = 30,
): SteeringGrid => ({
  width,
  height,
  resolutionDegrees,
  u: new Float32Array(width * height).fill(u),
  v: new Float32Array(width * height).fill(v),
})

const setCell = (
  grid: SteeringGrid,
  row: number,
  column: number,
  u: number,
  v: number,
): void => {
  const wrapped = ((column % grid.width) + grid.width) % grid.width
  if (row < 0 || row >= grid.height || wrapped < 0 || wrapped >= grid.width) return
  grid.u[row * grid.width + wrapped] = u
  grid.v[row * grid.width + wrapped] = v
}

const latitudeOf = (grid: SteeringGrid, row: number) => 90 - row * (180 / grid.height)
const longitudeOf = (grid: SteeringGrid, column: number) => -180 + column * (360 / grid.width)

const KM_PER_DEGREE = (Math.PI * 6371.0) / 180.0

describe('decodeSteeringFields', () => {
  /**
   * The binary form: one int16 file per lead time, every band in it.
   *
   * Built the way the pipeline writes it -- the document's own `fieldEncoding.order`, u
   * before v, a sentinel for a gap -- so a reader that read the order differently would fail
   * here rather than quietly draw one band in another's place.
   */
  const COUNT = 6
  const GAP = -32768
  const encode = (components: [string, string, number[]][]): ArrayBuffer => {
    const values = new Int16Array(components.length * COUNT)
    components.forEach(([, , numbers], index) => {
      values.set(numbers, index * COUNT)
    })
    return values.buffer
  }

  const document: SteeringDocument = {
    scale: 100,
    grid: { width: 3, height: 2, resolutionDegrees: 90 },
    fieldEncoding: {
      type: 'int16le',
      bytesPerValue: 2,
      order: [
        ['deep', 'u'],
        ['deep', 'v'],
        ['lo', 'u'],
        ['lo', 'v'],
      ],
      gapValue: GAP,
    },
    leadTimes: [{ offsetHours: 0, field: 'steering/000h.bin' }],
  }

  it('reads the band the caller asked for out of the order the document states', () => {
    const buffer = encode([
      ['deep', 'u', [100, 200, 300, 400, 500, 600]],
      ['deep', 'v', [1, 2, 3, 4, 5, 6]],
      ['lo', 'u', [700, 800, 900, 1000, 1100, 1200]],
      ['lo', 'v', [10, 20, 30, 40, 50, 60]],
    ])
    const fields = decodeSteeringFields(buffer, document, 'lo')!
    expect(fields.bands.lo.u[0]).toBeCloseTo(7, 6)
    expect(fields.bands.lo.u[5]).toBeCloseTo(12, 6)
    expect(fields.bands.lo.v[2]).toBeCloseTo(0.3, 6)
  })

  it('turns the gap sentinel into a gap rather than a wind of -327 m/s', () => {
    // All four components the document declares, because a file of a different length is
    // refused outright rather than read up to where it stops.
    const buffer = encode([
      ['deep', 'u', [0, 0, 0, 0, 0, 0]],
      ['deep', 'v', [0, 0, 0, 0, 0, 0]],
      ['lo', 'u', [500, GAP, 700, 800, 900, 1000]],
      ['lo', 'v', [0, 0, 0, 0, 0, 0]],
    ])
    const grid = steeringGridAt(document, 0, 'lo', decodeSteeringFields(buffer, document, 'lo'))
    expect(grid).not.toBeNull()
    expect(grid!.u[0]).toBeCloseTo(5, 6)
    expect(Number.isNaN(grid!.u[1])).toBe(true)
  })

  it('refuses a file whose length is not the whole number of components it declares', () => {
    // A truncated download read as if it were a grid gives a field that is quietly wrong in
    // its last rows rather than one that is obviously absent.
    const short = new Int16Array(5).buffer
    expect(decodeSteeringFields(short, document, 'lo')).toBeNull()
    expect(decodeSteeringFields(short, document, 'lo')).not.toBe(undefined)
  })

  it('refuses a band the document does not name', () => {
    const buffer = encode([
      ['deep', 'u', [0, 0, 0, 0, 0, 0]],
      ['deep', 'v', [0, 0, 0, 0, 0, 0]],
      ['lo', 'u', [1, 2, 3, 4, 5, 6]],
      ['lo', 'v', [1, 2, 3, 4, 5, 6]],
    ])
    expect(decodeSteeringFields(buffer, document, 'mid')).toBeNull()
  })

  it('refuses a document that does not describe the file at all', () => {
    const buffer = encode([
      ['deep', 'u', [0, 0, 0, 0, 0, 0]],
      ['deep', 'v', [0, 0, 0, 0, 0, 0]],
      ['lo', 'u', [1, 2, 3, 4, 5, 6]],
      ['lo', 'v', [1, 2, 3, 4, 5, 6]],
    ])
    expect(decodeSteeringFields(buffer, { ...document, fieldEncoding: undefined }, 'lo')).toBeNull()
    expect(decodeSteeringFields(buffer, null, 'lo')).toBeNull()
  })

  it('has no grid for a lead time whose file has not arrived', () => {
    // What the flow layer draws while it waits: nothing, rather than the wrong hour.
    expect(steeringGridAt(document, 0, 'lo')).toBeNull()
    expect(steeringGridAt(document, 0, 'lo', null)).toBeNull()
  })
})

describe('steeringLevelsFor', () => {
  const levels = [
    { level: 850, latitude: 30, longitude: 148, peakWindMs: 40, radiusPeakKm: 200, cyclonic: true },
  ]
  const document: SteeringDocument = {
    scale: 100,
    grid: { width: 4, height: 3, resolutionDegrees: 90 },
    leadTimes: [{ offsetHours: 0 }],
    vortices: [{ stormId: 'h7', offsetHours: 0, levels }],
  }

  it('returns the fitted levels for the selected storm', () => {
    expect(steeringLevelsFor(document, 0, 'h7')).toHaveLength(1)
  })

  it('returns nothing when the bands are already clean', () => {
    // The pipeline removed every fitted circulation before writing the bands, so there is
    // nothing left to subtract -- and running the subtraction again would carve an
    // anticyclone where each cyclone was.
    const clean = { ...document, vorticesRemoved: true }
    expect(steeringLevelsFor(clean, 0, 'h7')).toEqual([])
  })

  it('returns nothing with no storm selected, flagged or not', () => {
    expect(steeringLevelsFor(document, 0, null)).toEqual([])
    expect(steeringLevelsFor({ ...document, vorticesRemoved: true }, 0, null)).toEqual([])
  })
})

describe('steeringGridAt', () => {
  const document: SteeringDocument = {
    scale: 100,
    grid: {
      width: 4,
      height: 3,
      resolutionDegrees: 90,
      bounds: { west: -180, south: -90, east: 180, north: 90 },
    },
    leadTimes: [
      {
        offsetHours: 0,
        bands: {
          mid: { u: [500, null, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600], v: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
        },
      },
    ],
  }

  it('scales the integers back to metres per second', () => {
    const grid = steeringGridAt(document, 0, 'mid')
    expect(grid).not.toBeNull()
    expect(grid!.u[0]).toBeCloseTo(5, 6)
    expect(grid!.u[3]).toBeCloseTo(8, 6)
  })

  it('turns a null into a gap rather than a zero', () => {
    // A steering mean of zero and no steering mean at all are different statements, and a
    // gap drawn as calm would be a line through a place the model never reported.
    const grid = steeringGridAt(document, 0, 'mid')!
    expect(Number.isNaN(grid.u[1])).toBe(true)
  })

  it('returns null for a lead time or band the run does not have', () => {
    expect(steeringGridAt(document, 24, 'mid')).toBeNull()
    expect(steeringGridAt(document, 0, 'deep')).toBeNull()
    expect(steeringGridAt(null, 0, 'mid')).toBeNull()
  })

  it('refuses a document whose arrays do not match the grid it declares', () => {
    // A short array read as if it were a grid produces a field that is quietly wrong in
    // its last rows rather than one that is obviously absent.
    const broken: SteeringDocument = {
      scale: 100,
      grid: { width: 4, height: 3, resolutionDegrees: 90 },
      leadTimes: [{ offsetHours: 0, bands: { mid: { u: [1, 2], v: [1, 2] } } }],
    }
    expect(steeringGridAt(broken, 0, 'mid')).toBeNull()
  })

  it('refuses a grid with no usable resolution', () => {
    const broken: SteeringDocument = {
      grid: { width: 4, height: 3, resolutionDegrees: 0 },
      leadTimes: [{ offsetHours: 0, bands: { mid: { u: [], v: [] } } }],
    }
    expect(steeringGridAt(broken, 0, 'mid')).toBeNull()
  })
})

describe('sampleGrid', () => {
  it('reads a cell exactly at its centre', () => {
    const grid = uniformGrid(0, 0, 4, 4, 45)
    setCell(grid, 2, 1, 7, -3)
    expect(sampleGrid(grid, 'u', -90, 0)).toBeCloseTo(7, 6)
    expect(sampleGrid(grid, 'v', -90, 0)).toBeCloseTo(-3, 6)
  })

  it('interpolates between cells', () => {
    // The reason for bilinear rather than nearest-neighbour: a line integrated through
    // nearest-neighbour reads walks along cell boundaries instead of through the field.
    const grid = uniformGrid(0, 0, 4, 4, 45)
    setCell(grid, 2, 1, 0, 0)
    setCell(grid, 2, 2, 10, 0)
    expect(sampleGrid(grid, 'u', -45, 0)).toBeCloseTo(5, 6)
  })

  it('is NaN when any corner of the cell is a gap', () => {
    const grid = uniformGrid(4, 0, 4, 4, 45)
    grid.u[2 * 4 + 2] = Number.NaN
    expect(Number.isNaN(sampleGrid(grid, 'u', -45, 0))).toBe(true)
  })

  it('is NaN off the top and bottom of the grid', () => {
    const grid = uniformGrid(4, 0, 4, 4, 45)
    expect(Number.isNaN(sampleGrid(grid, 'u', 0, 91))).toBe(true)
    expect(Number.isNaN(sampleGrid(grid, 'u', 0, -91))).toBe(true)
  })

  it('wraps across the antimeridian instead of returning a gap', () => {
    // A line that stops at 180 east has a visible seam down the middle of the Pacific, and
    // the seam moves as the map is panned. The last cell shares its edge with the first.
    const grid = uniformGrid(0, 0, 4, 4, 45)
    setCell(grid, 2, 0, 11, 0)
    setCell(grid, 2, 3, 3, 0)
    // Halfway between the last column and the first, which are neighbours across the seam.
    expect(sampleGrid(grid, 'u', 135, 0)).toBeCloseTo(7, 6)
    expect(sampleGrid(grid, 'u', -180, 0)).toBeCloseTo(11, 6)
  })
})

describe('fitVortex', () => {
  it('finds the peak wind and the radius it peaks at', () => {
    // One degree, so the 50-to-300 km ring the profile is fitted over spans a dozen cells
    // rather than one. This is the same regime the published grid is coarse for, which is
    // covered by its own test below.
    const grid = uniformGrid(0, 0, 360, 180, 1)
    // A Rankine profile about the grid's centre, so the fit has something real to find.
    // The vortex sits at the grid's own centre, which is where the fit is taken -- the first
    // version of this test placed it at row 3 and fitted row 90, so the ring was sampled in
    // open ocean and found nothing.
    const vortex: Vortex = {
      latitude: latitudeOf(grid, 90),
      longitude: longitudeOf(grid, 180),
      peakWindMs: 30,
      radiusPeakKm: 150,
      cyclonic: true,
    }
    for (let row = 0; row < grid.height; row += 1) {
      for (let column = 0; column < grid.width; column += 1) {
        const [u, v] = rankineWindAt(
          vortex,
          latitudeOf(grid, row),
          longitudeOf(grid, column),
        )
        setCell(grid, row, column, u, v)
      }
    }
    const fitted = fitVortex(grid, 90, 180)
    expect(fitted).not.toBeNull()
    expect(fitted!.peakWindMs).toBeGreaterThan(0)
    expect(fitted!.radiusPeakKm).toBeGreaterThan(50)
    expect(fitted!.radiusPeakKm).toBeLessThan(300)
    expect(fitted!.cyclonic).toBe(true)
  })

  it('reports no vortex where the wind does not circulate', () => {
    // A steady westerly has a tangential component of nearly zero at every radius, so
    // there is no cyclone to take out and the field must be left alone.
    const grid = uniformGrid(12, 0)
    expect(fitVortex(grid, 3, 6)).toBeNull()
  })

  it('reports no vortex where there is no data', () => {
    const grid = uniformGrid(0, 0)
    grid.u.fill(Number.NaN)
    grid.v.fill(Number.NaN)
    expect(fitVortex(grid, 3, 6)).toBeNull()
  })
})

describe('greatCircleKm', () => {
  it('measures a quarter of the way round the equator', () => {
    expect(greatCircleKm(0, 0, 0, 90)).toBeCloseTo(10007.5, 1)
  })

  it('is zero at a point', () => {
    expect(greatCircleKm(20, 30, 20, 30)).toBeCloseTo(0, 6)
  })
})

describe('rankineWindAt', () => {
  const vortex: Vortex = {
    latitude: 20,
    longitude: 0,
    peakWindMs: 40,
    radiusPeakKm: 100,
    cyclonic: true,
  }

  it('blows anticlockwise around a northern cyclone', () => {
    // North of the centre, anticlockwise means westward: the circulation that makes the low.
    // The first version of this test asserted eastward, which is the clockwise case and the
    // direction a Southern Hemisphere cyclone actually blows in this hemisphere.
    const [u, v] = rankineWindAt(vortex, 21, 0)
    expect(u).toBeLessThan(0)
    expect(Math.abs(v)).toBeLessThan(1e-6)
  })

  it('blows the other way south of the equator', () => {
    const southern: Vortex = { ...vortex, latitude: -20, cyclonic: false }
    const [u] = rankineWindAt(southern, -21, 0)
    expect(u).toBeLessThan(0)
  })

  it('falls off as one over r outside the peak radius', () => {
    // Longitude degrees are not kilometres, so the test picks the offsets from
    // greatCircleKm rather than assuming them. Treating 150 as a distance put the point
    // 5,200 km out, where the profile is nearly zero and the assertion passed for the
    // wrong reason.
    const at = (distanceKm: number): number => {
      const step = distanceKm / (KM_PER_DEGREE * Math.cos((20 * Math.PI) / 180))
      return Math.hypot(...rankineWindAt(vortex, 20, step))
    }
    expect(at(100)).toBeCloseTo(40, 0)
    expect(at(200)).toBeCloseTo(20, 0)
    expect(at(400)).toBeCloseTo(10, 0)
  })

  it('grows linearly in towards the peak', () => {
    const step = (50 / (KM_PER_DEGREE * Math.cos((20 * Math.PI) / 180)))
    expect(Math.hypot(...rankineWindAt(vortex, 20, step))).toBeCloseTo(20, 0)
  })

  it('is still zero at its own centre', () => {
    expect(rankineWindAt(vortex, 20, 0)).toEqual([0, 0])
  })
})

describe('subtractVortex', () => {
  const vortexField = (): SteeringGrid => {
    const grid = uniformGrid(0, 0, 12, 6, 30)
    const vortex: Vortex = {
      latitude: latitudeOf(grid, 3),
      longitude: longitudeOf(grid, 6),
      peakWindMs: 30,
      radiusPeakKm: 150,
      cyclonic: true,
    }
    for (let row = 0; row < grid.height; row += 1) {
      for (let column = 0; column < grid.width; column += 1) {
        const [u, v] = rankineWindAt(
          vortex,
          latitudeOf(grid, row),
          longitudeOf(grid, column),
        )
        setCell(grid, row, column, u, v)
      }
    }
    return grid
  }

  it('takes the circulation out of the field', () => {
    const grid = vortexField()
    const fitted = fitVortex(grid, 3, 6)!
    const cleaned = subtractVortex(grid, fitted)
    // A uniform background added back in, so the test asks whether the *swirl* is gone and
    // not whether the field is empty.
    for (let row = 0; row < grid.height; row += 1) {
      for (let column = 0; column < grid.width; column += 1) {
        setCell(cleaned, row, column, cleaned.u[row * grid.width + column] + 8, cleaned.v[row * grid.width + column])
      }
    }
    const refit = fitVortex(cleaned, 3, 6)
    // No circulation means no tangential maximum to find.
    expect(refit === null || refit.peakWindMs < fitted.peakWindMs * 0.5).toBe(true)
  })

  it('leaves the field alone when there is no vortex to remove', () => {
    const grid = uniformGrid(9, 2)
    expect(subtractVortex(grid, null)).toBe(grid)
  })

  it('keeps a gap a gap', () => {
    const grid = vortexField()
    grid.u[3 * 12 + 6] = Number.NaN
    const cleaned = subtractVortex(grid, {
      latitude: latitudeOf(grid, 3),
      longitude: longitudeOf(grid, 6),
      peakWindMs: 30,
      radiusPeakKm: 150,
      cyclonic: true,
    })
    expect(Number.isNaN(cleaned.u[3 * 12 + 6])).toBe(true)
    expect(Number.isNaN(cleaned.v[3 * 12 + 6])).toBe(true)
  })
})/**
 * Speed bands, which is how the contours say how fast the flow they are drawn on is going.
 *
 * The encoding is quantised because the material takes one dash pattern per draw call. What has
 * to be true of a quantised encoding is that a band means the same thing on every run -- bands
 * derived from the field would always fill the available range, and the same band would then
 * mean a different speed on the next hour, so a reader comparing two times would be comparing
 * two encodings.
 */
describe('speed bands', () => {
  it('puts each speed in the band its threshold names', () => {
    expect(speedBand(0)).toBe(0)
    expect(speedBand(6.9)).toBe(0)
    expect(speedBand(7)).toBe(1)
    expect(speedBand(12.9)).toBe(1)
    expect(speedBand(13)).toBe(2)
    expect(speedBand(19)).toBe(3)
    expect(speedBand(80)).toBe(3)
  })

  it('treats the thresholds as inclusive, so a speed on a boundary does not drift', () => {
    // A strict comparison would put 13 m/s in the band below, and a field sitting exactly on a
    // threshold would change band with the last decimal of an interpolation.
    for (const threshold of SPEED_BANDS_MS) {
      expect(speedBand(threshold)).toBe(SPEED_BANDS_MS.indexOf(threshold) + 1)
    }
  })

  it('has one band below the first threshold and one above the last', () => {
    // Both ends have to exist: a field quieter than the first threshold or stronger than the
    // last is normal, and a band with nothing in it is a band that can never be drawn.
    expect(speedBand(-5)).toBe(0)
    expect(speedBand(1e6)).toBe(SPEED_BANDS_MS.length)
  })
})


describe('steeringVorticesAt', () => {
  const document: SteeringDocument = {
    vortices: [
      {
        stormId: 'h7',
        offsetHours: 24,
        levels: [
          { level: 850, latitude: 18, longitude: 132, peakWindMs: 35, radiusPeakKm: 120, cyclonic: true },
          { level: 500, latitude: 18, longitude: 132, peakWindMs: 20, radiusPeakKm: 150, cyclonic: true },
        ],
      },
      {
        stormId: 'h9',
        offsetHours: 24,
        levels: [{ level: 850, latitude: 5, longitude: 150, peakWindMs: 12, radiusPeakKm: 90, cyclonic: true }],
      },
    ],
  }

  it('returns the levels fitted for that storm at that hour', () => {
    const levels = steeringVorticesAt(document, 24, 'h7')
    expect(levels.map((level) => level.level)).toEqual([850, 500])
  })

  it('returns nothing for a storm it did not fit', () => {
    expect(steeringVorticesAt(document, 24, 'nobody')).toEqual([])
    expect(steeringVorticesAt(document, 12, 'h7')).toEqual([])
    expect(steeringVorticesAt(null, 24, 'h7')).toEqual([])
  })

  it('drops a level missing the numbers a subtraction needs', () => {
    const broken: SteeringDocument = {
      vortices: [
        {
          stormId: 'h7',
          offsetHours: 0,
          levels: [
            { level: 850, latitude: 18, peakWindMs: 10, radiusPeakKm: 80 } as never,
            { level: 700, latitude: 18, longitude: 132, peakWindMs: 10, radiusPeakKm: 80, cyclonic: true },
          ],
        },
      ],
    }
    expect(steeringVorticesAt(broken, 0, 'h7').map((l) => l.level)).toEqual([700])
  })
})

describe('subtractVortices', () => {
  const vortex = (level: number, peakWindMs: number) => ({
    level,
    latitude: 0,
    longitude: 0,
    peakWindMs,
    radiusPeakKm: 150,
    cyclonic: true,
  })

  it('leaves the field alone when the storm has no fitted circulation', () => {
    // The two cases mean different things: nothing was fitted is not the same as a fitted
    // zero, and a layer that drew something in the second case would be inventing a storm.
    const grid = uniformGrid(6, 2)
    expect(subtractVortices(grid, [850, 700], [])).toBe(grid)
  })

  it('removes the circulation it is given', () => {
    // One degree, so a cell is 111 km and the vortex's 300 km reach is three cells across.
    // On the suite's usual 30-degree grid a cell is 3330 km, so the only cell inside the
    // circulation was the one at its centre -- where the Rankine wind is zero by definition,
    // and nothing was subtracted anywhere the test could see.
    const grid = uniformGrid(6, 2, 360, 180, 1)
    const cleaned = subtractVortices(grid, [850], [vortex(850, 30)])
    // Which way the number moves depends on where the point is relative to the centre: north
    // of a northern cyclone the flow runs westward, so subtracting it raises u. Asserting the
    // magnitude rather than a direction is what keeps the test from being wrong about which
    // way round the hemisphere turns.
    const before = sampleGrid(grid, 'u', 0, 2.7)
    const after = sampleGrid(cleaned, 'u', 0, 2.7)
    expect(Math.abs(after - before)).toBeGreaterThan(0.5)
    expect(Math.abs(sampleGrid(grid, 'v', 0, 2.7) - sampleGrid(cleaned, 'v', 0, 2.7)))
      .toBeLessThan(0.01)
  })

  it('averages the levels of the band, which is the same as subtracting each and averaging', () => {
    // The identity the whole design rests on: the browser never sees the level winds, only
    // their mean and the fitted parameters, and the two orders agree exactly.
    const grid = uniformGrid(9, 0)
    const one = subtractVortices(grid, [850], [vortex(850, 20)])
    const two = subtractVortices(grid, [850, 700], [vortex(850, 20), vortex(700, 20)])
    // Both levels identical, so averaging them is the same as subtracting one.
    expect(sampleGrid(two, 'u', 30, 10)).toBeCloseTo(sampleGrid(one, 'u', 30, 10), 5)
  })

  it('averages the band\'s levels into one subtraction', () => {
    // Two levels with different peaks average to the one in between, so this is the same
    // result as being handed a single vortex of the mean peak -- which is exactly what the
    // commutation says the browser's arithmetic should amount to.
    const grid = uniformGrid(5, 0)
    const averaged = subtractVortices(grid, [850, 700], [vortex(850, 20), vortex(700, 40)])
    const asOne = subtractVortices(grid, [850], [vortex(850, 30)])
    expect(sampleGrid(averaged, 'u', 40, 15)).toBeCloseTo(sampleGrid(asOne, 'u', 40, 15), 5)
    expect(sampleGrid(averaged, 'v', 40, 15)).toBeCloseTo(sampleGrid(asOne, 'v', 40, 15), 5)
  })

  it('a level with no fitted vortex contributes nothing rather than not counting', () => {
    // The deep band names three levels and a run can fit none of them. The divisor is still
    // three: the fitter found no circulation at 200 hPa, so that level's wind goes into the
    // mean unaltered, exactly as the pipeline's per-level residual leaves it. Dividing by
    // the fitted count instead would multiply every fitted level's subtraction by the number
    // that went missing.
    const grid = uniformGrid(5, 0, 360, 180, 1)
    const one = subtractVortices(grid, [850, 200], [vortex(850, 20)])
    const alone = subtractVortices(grid, [850], [vortex(850, 20)])
    const u = sampleGrid(one, 'u', 20, 10)
    const v = sampleGrid(alone, 'u', 20, 10)
    // The band names two levels, so its subtraction is half what the single-level band does.
    expect(v - u).toBeCloseTo((v - sampleGrid(grid, 'u', 20, 10)) / 2, 4)
  })

  it('subtracts only the levels the band names', () => {
    // A circulation from a level the band does not name belongs to a different part of the
    // atmosphere and has no business in this residual. Adding a very strong 200 hPa vortex
    // must change nothing at all for the low band.
    const grid = uniformGrid(5, 0)
    const low = subtractVortices(grid, [850, 700], [vortex(850, 20), vortex(700, 40)])
    const lowWithStranger = subtractVortices(grid, [850, 700], [
      vortex(850, 20),
      vortex(700, 40),
      vortex(200, 120),
    ])
    expect(sampleGrid(lowWithStranger, 'u', 40, 15)).toBeCloseTo(sampleGrid(low, 'u', 40, 15), 5)
  })

  it('keeps a gap a gap', () => {
    const grid = uniformGrid(0, 0)
    grid.u[0] = Number.NaN
    const cleaned = subtractVortices(grid, [850], [vortex(850, 30)])
    expect(Number.isNaN(cleaned.u[0])).toBe(true)
    expect(Number.isNaN(cleaned.v[0])).toBe(true)
  })

  it('does not mutate the grid it was given', () => {
    const grid = uniformGrid(4, 4)
    subtractVortices(grid, [850], [vortex(850, 30)])
    expect(grid.u[0]).toBe(4)
  })
})

/**
 * Speed bands, which is how the steering lines say how fast the flow they are drawing goes.
 *
 * The encoding is quantised because the material that draws a fat line takes one dash pattern
 * per draw call, so a continuous width would mean a custom shader. What has to be true of a
 * quantised encoding is that the band means the same thing on every run -- otherwise a reader
 * comparing two hours is comparing two encodings.
 */

/**
 * The hole in the layer has to follow the storm.
 *
 * It was `stormPointAtOffset(storm, 0)` -- the storm's position at the start of its track, a point
 * that never moves. Ragasa walks 118.5E 20.0N to 114.0E 21.5N across six steps, so the exclusion
 * sat 497 km from the storm at +24 h and 390 km from it at +30 h, and a reader comparing the layer
 * with the 10 m animation saw the flow's centre and the storm's centre in different places.
 *
 * The thing that was actually subtracted moves, so that is what the hole is measured from.
 */
describe('where the layer refuses to draw', () => {
  const level = (over: Partial<SteeringVortexLevel>): SteeringVortexLevel => ({
    cyclonic: true, latitude: 21.5, level: 500, longitude: 114,
    peakWindMs: 44, radiusPeakKm: 73, ...over,
  })

  it('follows the fitted vortex for this step', () => {
    const early = exclusionCentreAt([level({ longitude: 118.5, latitude: 20.0 })], null)
    const late = exclusionCentreAt([level({ longitude: 114.0, latitude: 21.5 })], null)
    expect(early).toEqual({ longitude: 118.5, latitude: 20.0 })
    expect(late).toEqual({ longitude: 114.0, latitude: 21.5 })
    // The whole point: not the same answer twice.
    expect(late).not.toEqual(early)
  })

  it('takes the centre of the widest level, because that profile reaches furthest', () => {
    const centre = exclusionCentreAt([
      level({ level: 500, radiusPeakKm: 73, longitude: 114.0, latitude: 21.5 }),
      level({ level: 850, radiusPeakKm: 118, longitude: 113.6, latitude: 21.9 }),
    ], null)
    expect(centre).toEqual({ longitude: 113.6, latitude: 21.9 })
  })

  it('falls back to the track point for this step when the fit is missing', () => {
    const fallback = { longitude: 112.0, latitude: 23.0 }
    expect(exclusionCentreAt([], fallback)).toEqual(fallback)
  })

  it('ignores a level the fit could not place', () => {
    const centre = exclusionCentreAt([
      level({ latitude: Number.NaN, radiusPeakKm: 500 }),
      level({ level: 500, radiusPeakKm: 73, longitude: 114.0, latitude: 21.5 }),
    ], { longitude: 0, latitude: 0 })
    expect(centre).toEqual({ longitude: 114.0, latitude: 21.5 })
  })

  it('has no centre at all when there is neither a fit nor a storm', () => {
    expect(exclusionCentreAt([], null)).toBeNull()
  })
})
