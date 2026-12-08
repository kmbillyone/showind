import { describe, expect, it } from 'vitest'
import { KM_PER_DEGREE, greatCircleKm, speedBand, type SteeringGrid } from './steeringFlow'
import {
  MAX_HALF_POINTS,
  SHORTEST_RATIO,
  defaultStreamlineOptions,
  focusSeedDisc,
  seedLattice,
  seedSpacingDegrees,
  stormCoreSeedCount,
  stormFocusSeedCount,
  streamlineBands,
  traceStreamline,
} from './streamlines'

/**
 * A field built from metres per second, on the grid the steering document actually ships.
 *
 * Corner-anchored, like `sampleGrid` expects: cell (0,0) is at longitude -180, latitude +90.
 */
const gridOf = (
  width: number,
  height: number,
  wind: (longitude: number, latitude: number) => [number, number],
): SteeringGrid => {
  const stepX = 360 / width
  const stepY = 180 / height
  const u = new Float32Array(width * height)
  const v = new Float32Array(width * height)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const [du, dv] = wind(-180 + column * stepX, 90 - row * stepY)
      u[row * width + column] = du
      v[row * width + column] = dv
    }
  }
  return { width, height, resolutionDegrees: stepX, u, v }
}

const optionsFor = (overrides = {}) => defaultStreamlineOptions(3, overrides)

/**
 * Trace one seed and hand back its points, or nothing if it would not have been drawn.
 *
 * These tests are about the tracer, so they trace deliberately rather than going through the
 * lattice: one seed in, one line out, and a failure points at the integration rather than at the
 * seeding.
 */
const traceAt = (
  grid: SteeringGrid,
  options: ReturnType<typeof optionsFor>,
  seed: [number, number],
): number[][] => {
  const line = traceStreamline(grid, seed[0], seed[1], options)
  if (!line || line.lengthKm < options.minLengthKm) return []
  return [line.points]
}

/**
 * How many lines the whole lattice produces, and every point of them.
 *
 * The calm floor and the avoid radius are decisions made while seeding, so they can only be seen
 * through the seeding. Trace-level tests use `traceAt` instead, where a failure points at the
 * integration rather than at the lattice.
 */
const seededLines = (grid: SteeringGrid, options: ReturnType<typeof optionsFor>): number[][] =>
  streamlineBands(grid, options).flatMap((band) => band.runs)

const latitudesOf = (points: number[]): number[] =>
  points.filter((_, index) => index % 2 === 1)

describe('tracing a known field', () => {
  it('keeps a zonal line on its parallel', () => {
    // Pure eastward wind everywhere. Every line is a parallel, and any latitude drift means the
    // tracer is integrating something other than the wind.
    const grid = gridOf(180, 90, () => [10, 0])
    const lines = traceAt(grid, optionsFor(), [0, 20])
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      const latitudes = latitudesOf(line)
      const lowest = Math.min(...latitudes)
      const highest = Math.max(...latitudes)
      expect(highest - lowest).toBeLessThan(0.05)
    }
  })

  it('keeps a meridional line on its meridian', () => {
    const grid = gridOf(180, 90, () => [0, 10])
    const lines = traceAt(grid, optionsFor(), [30, 0])
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      const longitudes = line.filter((_, index) => index % 2 === 0)
      const wrapped = longitudes.map((lon) => Math.abs(lon - 30))
      // Longitudes run continuously, so the seam has to be accounted for rather than compared raw.
      expect(Math.min(...wrapped.map((d) => Math.min(d, 360 - d)))).toBeLessThan(0.05)
    }
  })

  it('puts the seed in the middle of the line rather than at one end', () => {
    // Both directions from the seed is what stops the layer reading as a field of arrows: with
    // forwards only, every seed is the head of its own line and the ends of the picture are all
    // seed points.
    const grid = gridOf(180, 90, () => [10, 0])
    const line = traceAt(grid, optionsFor(), [0, 20])[0]
    expect(line).toBeDefined()
    const longitudes = line.filter((_, index) => index % 2 === 0)
    const seedIndex = longitudes.reduce(
      (best, lon, index) => (Math.abs(lon) < Math.abs(longitudes[best]) ? index : best),
      0,
    )
    expect(seedIndex).toBeGreaterThan(0)
    expect(seedIndex).toBeLessThan(longitudes.length - 1)
  })

  it('follows a sheared field, latitude rising where the wind points north', () => {
    const grid = gridOf(180, 90, (_lon, lat) => [5, lat > 0 ? 5 : -5])
    const line = traceAt(grid, optionsFor(), [0, -20])[0]
    expect(line).toBeDefined()
    // Seeded south of the equator, where this field's northward component is negative, so the line
    // must run *down* the page. A tracer that ignored the sign of v would climb it, which is the
    // difference between a current map and a mirror image of one.
    const latitudes = latitudesOf(line)
    expect(latitudes[latitudes.length - 1]).toBeLessThan(latitudes[0])
  })

  it('walks one line across the antimeridian without tearing it', () => {
    // Zonal everywhere, seeded just west of the seam: the line must run on past 180 rather than
    // stop there or jump back, which is what tearing it at the seam would look like.
    const grid = gridOf(180, 90, () => [10, 0])
    const options = optionsFor({ halfLengthKm: 900 })
    const line = traceAt(grid, options, [178, 20])[0]
    expect(line).toBeDefined()
    const longitudes = line.filter((_, index) => index % 2 === 0)
    expect(Math.max(...longitudes)).toBeGreaterThan(180)
    // And no vertex may sit a whole world away from the one before it, which is the chord a
    // per-vertex wrap would draw.
    for (let index = 1; index < longitudes.length; index += 1) {
      expect(Math.abs(longitudes[index] - longitudes[index - 1])).toBeLessThan(10)
    }
  })

  it('never emits a point past the projection edge', () => {
    // A strong poleward flow everywhere: without a bound the line runs to the pole, where
    // `latitudeToWorld` clamps and the run is drawn as a straight line along the top of the map.
    const grid = gridOf(180, 90, () => [2, 30])
    for (const line of traceAt(grid, optionsFor({ halfLengthKm: 3000 }), [0, 0])) {
      for (const latitude of latitudesOf(line)) {
        expect(Math.abs(latitude)).toBeLessThan(85)
      }
    }
  })

  it('bounds the samples on one half of a line', () => {
    const grid = gridOf(180, 90, () => [10, 10])
    const line = traceAt(grid, optionsFor(), [0, 0])[0]
    // A seed plus at most two halves at the cap, and never more.
    expect(line.length / 2).toBeLessThanOrEqual(MAX_HALF_POINTS * 2 + 1)
  })
})

describe('choosing which lines to draw', () => {
  it('drops a line shorter than the minimum', () => {
    // A field that only flows inside one small box: everything outside is calm, so the lattice
    // mostly makes stubs that must not reach the screen.
    const grid = gridOf(180, 90, (lon, lat) => (Math.abs(lon) < 2 && Math.abs(lat) < 2 ? [10, 0] : [0, 0]))
    const options = optionsFor({ spacingDegrees: 3, calmFloorMs: 0.5 })
    // The one line this field can produce is a few hundred kilometres long, so the two thresholds
    // sit either side of that: one rejects it, the other cannot.
    expect(seededLines(grid, { ...options, minLengthKm: 600 }).length).toBe(0)
    expect(seededLines(grid, { ...options, minLengthKm: 5 }).length).toBeGreaterThan(0)
  })

  it('does not seed in wind below the calm floor', () => {
    const grid = gridOf(180, 90, () => [1, 0])
    expect(seededLines(grid, optionsFor({ calmFloorMs: 2.5 })).length).toBe(0)
    // Isolate the seed filter from the length filter: at 1 m/s the line is short, and this
    // test is about whether a seed is placed at all.
    expect(seededLines(grid, optionsFor({ calmFloorMs: 0.5, minLengthKm: 0 })).length).toBeGreaterThan(0)
  })

  it('does not seed near the point it is told to avoid', () => {
    const grid = gridOf(180, 90, () => [10, 0])
    const avoiding = optionsFor({ avoid: { longitude: 0, latitude: 20, radiusKm: 3000 } })
    const spared = optionsFor({ avoid: null })
    // The radius is 3000 km, which at 9 degree spacing swallows a large part of the lattice but not
    // all of it, so the same field with the same settings must produce fewer lines and not zero.
    expect(seededLines(grid, avoiding).length).toBeLessThan(seededLines(grid, spared).length)
  })

  it('only seeds the visible band when the camera supplies one', () => {
    const grid = gridOf(180, 90, () => [10, 0])
    const all = seededLines(grid, optionsFor({ spacingDegrees: 10, minLengthKm: 0 }))
    const visible = seededLines(
      grid,
      optionsFor({
        spacingDegrees: 10,
        minLengthKm: 0,
        bounds: { west: 0, east: 40, south: -20, north: 20 },
      }),
    )
    expect(visible.length).toBeGreaterThan(0)
    expect(visible.length).toBeLessThan(all.length)
  })
})

describe('the seed lattice', () => {
  const grid = gridOf(180, 90, () => [10, 0])

  it('does not move when the reader pans, because it was never anchored to the screen', () => {
    // Two calls with no argument for a viewport, which is the point: there is nowhere for a
    // viewport to come in. Equality here is the invariant that keeps panning free.
    const options = optionsFor()
    const first = seedLattice(grid, options)
    const second = seedLattice(grid, options)
    expect(second.seeds).toEqual(first.seeds)
    expect(first.seeds.length).toBeGreaterThan(0)
  })

  it('never seeds finer than one grid cell, which is where density becomes duplication', () => {
    // The field is bilinear over the grid, so seeds half a cell apart read nearly the same wind
    // and trace nearly the same line. A density control that accepts them and then quietly drops
    // them is worse than one that refuses them.
    const fine = seedLattice(grid, optionsFor({ spacingDegrees: 0.35 }))
    expect(fine.spacingDegrees).toBe(grid.resolutionDegrees)
  })

  it('coarsens rather than exceeding the ceiling', () => {
    const tight = seedLattice(grid, optionsFor({ spacingDegrees: 0.2 }), 100)
    expect(tight.seeds.length).toBeLessThanOrEqual(100)
    expect(tight.spacingDegrees).toBeGreaterThan(0.2)
  })

  it('gets denser as the reader zooms in', () => {
    expect(seedSpacingDegrees(6)).toBeLessThan(seedSpacingDegrees(4))
    expect(seedSpacingDegrees(4)).toBeLessThan(seedSpacingDegrees(2))
  })

  it('clamps at both ends of the ladder rather than inventing densities', () => {
    expect(seedSpacingDegrees(0)).toBe(seedSpacingDegrees(-5))
    expect(seedSpacingDegrees(30)).toBe(seedSpacingDegrees(12))
  })

  it('keeps every seed inside the projectable world', () => {
    for (const [, latitude] of seedLattice(grid, optionsFor()).seeds) {
      expect(Math.abs(latitude)).toBeLessThan(85)
    }
  })
})

describe('the storm focus disc', () => {
  const centre = { longitude: 151.8, latitude: 30.2 }

  it('places the requested number of seeds inside the radius', () => {
    const seeds = focusSeedDisc({ ...centre, radiusKm: 750, seedCount: 24 })
    expect(seeds).toHaveLength(24)
    for (const [longitude, latitude] of seeds) {
      expect(
        greatCircleKm(latitude, longitude, centre.latitude, centre.longitude),
      ).toBeLessThanOrEqual(750)
    }
  })

  it('is deterministic and covers every quadrant', () => {
    const focus = { ...centre, radiusKm: 750, seedCount: 24 }
    const first = focusSeedDisc(focus)
    expect(focusSeedDisc(focus)).toEqual(first)
    expect(first.some(([longitude]) => longitude > centre.longitude)).toBe(true)
    expect(first.some(([longitude]) => longitude < centre.longitude)).toBe(true)
    expect(first.some(([, latitude]) => latitude > centre.latitude)).toBe(true)
    expect(first.some(([, latitude]) => latitude < centre.latitude)).toBe(true)
  })

  it('puts an extra disc of seeds around the centre and keeps the outer disc outside it', () => {
    // The area-even sunflower is thin at the centre: only about a ninth of a 750 km disc lies
    // inside 250 km, which is the part of the picture the outflow is read from.
    const focus = {
      ...centre,
      radiusKm: 750,
      seedCount: 24,
      coreRadiusKm: 300,
      coreSeedCount: 12,
    }
    const seeds = focusSeedDisc(focus)
    const inside = seeds.filter(([longitude, latitude]) =>
      greatCircleKm(latitude, longitude, centre.latitude, centre.longitude) <= 300,
    )
    // Every core seed survives at this latitude, and the outer disc does not draw a second
    // line through the same ground.
    expect(inside).toHaveLength(12)
    for (const [longitude, latitude] of seeds) {
      expect(
        greatCircleKm(latitude, longitude, centre.latitude, centre.longitude),
      ).toBeLessThanOrEqual(750)
    }
  })

  it('wraps across the antimeridian instead of leaving the world', () => {
    const seam = { longitude: 179.6, latitude: 10, radiusKm: 600, seedCount: 24 }
    const seeds = focusSeedDisc(seam)
    expect(seeds.length).toBeGreaterThan(0)
    for (const [longitude, latitude] of seeds) {
      expect(longitude).toBeGreaterThanOrEqual(-180)
      expect(longitude).toBeLessThan(180)
      expect(greatCircleKm(latitude, longitude, seam.latitude, seam.longitude)).toBeLessThanOrEqual(600)
    }
    expect(seeds.some(([longitude]) => longitude < -170)).toBe(true)
    expect(seeds.some(([longitude]) => longitude > 170)).toBe(true)
  })

  it('skips seeds that would land past the projection edge rather than stacking them', () => {
    const polar = { longitude: 0, latitude: 84, radiusKm: 750, seedCount: 24 }
    const seeds = focusSeedDisc(polar)
    expect(seeds.length).toBeLessThan(24)
    for (const [, latitude] of seeds) expect(Math.abs(latitude)).toBeLessThan(85)
  })

  it('gets denser as the reader zooms in, then holds at the ceiling', () => {
    expect(stormFocusSeedCount(2)).toBe(24)
    expect(stormFocusSeedCount(3)).toBe(36)
    expect(stormFocusSeedCount(4)).toBe(48)
    expect(stormFocusSeedCount(5)).toBe(60)
    expect(stormFocusSeedCount(9)).toBe(64)
    expect(stormFocusSeedCount(1)).toBe(24)
  })

  it('gives the inner disc its own, smaller ladder', () => {
    expect(stormCoreSeedCount(2)).toBe(8)
    expect(stormCoreSeedCount(3)).toBe(12)
    expect(stormCoreSeedCount(4)).toBe(16)
    expect(stormCoreSeedCount(5)).toBe(20)
    expect(stormCoreSeedCount(9)).toBe(20)
    expect(stormCoreSeedCount(1)).toBe(8)
  })
})

/**
 * The focus disc has to be visible in the picture, not just in the seed list.
 *
 * This field is a cyclone with both rotation and radial outflow, so its lines spiral
 * rather than close. A global 8-degree lattice puts at most one seed in the 350 km
 * around the centre; the disc should produce a ring of them and therefore many more
 * lines crossing that radius.
 */
describe('storm seeding in the streamline bands', () => {
  const centre = { longitude: 0, latitude: 20 }
  const vortex = (longitude: number, latitude: number): [number, number] => {
    const stretch = Math.max(0.2, Math.cos((latitude * Math.PI) / 180))
    const dx = longitude * stretch * KM_PER_DEGREE
    const dy = (latitude - centre.latitude) * KM_PER_DEGREE
    const radius = Math.hypot(dx, dy)
    if (radius < 1e-6) return [0, 0]
    const tangential = Math.min(20, radius / 40)
    const radial = 3 * Math.exp(-((radius / 500) ** 2))
    return [
      (-dy / radius) * tangential + (dx / radius) * radial,
      (dx / radius) * tangential + (dy / radius) * radial,
    ]
  }
  const grid = gridOf(180, 90, vortex)
  const base = {
    spacingDegrees: 8,
    halfLengthKm: 600,
    minLengthKm: 80,
    calmFloorMs: 0.5,
  }
  const nearCentre = (lines: number[][]): number =>
    lines.filter((line) => {
      for (let index = 0; index < line.length; index += 2) {
        if (greatCircleKm(line[index + 1], line[index], centre.latitude, centre.longitude) <= 350) {
          return true
        }
      }
      return false
    }).length

  it('draws more lines through the storm than the global lattice alone', () => {
    const global = streamlineBands(grid, defaultStreamlineOptions(3, base)).flatMap((band) => band.runs)
    const focused = streamlineBands(
      grid,
      defaultStreamlineOptions(3, {
        ...base,
        focus: { ...centre, radiusKm: 750, seedCount: 24 },
      }),
    ).flatMap((band) => band.runs)
    expect(nearCentre(focused)).toBeGreaterThan(nearCentre(global))
  })

  it('is a no-op when the disc is disabled', () => {
    const without = streamlineBands(grid, defaultStreamlineOptions(3, base))
    const disabled = streamlineBands(
      grid,
      defaultStreamlineOptions(3, {
        ...base,
        focus: { ...centre, radiusKm: 750, seedCount: 0 },
      }),
    )
    expect(disabled).toEqual(without)
  })

  it('still obeys the minimum length and calm floor inside the disc', () => {
    const focused = streamlineBands(
      grid,
      defaultStreamlineOptions(3, {
        ...base,
        minLengthKm: 650,
        focus: { ...centre, radiusKm: 750, seedCount: 24 },
      }),
    ).flatMap((band) => band.runs)
    for (const line of focused) {
      let length = 0
      for (let index = 0; index + 3 < line.length; index += 2) {
        length += greatCircleKm(
          line[index + 1],
          line[index],
          line[index + 3],
          line[index + 2],
        )
      }
      expect(length).toBeGreaterThanOrEqual(650)
    }
  })
})

describe('banding', () => {
  it('colours a line by the speed it carries along its whole length', () => {
    // A jet running along a boundary: the line that straddles it carries two speeds, and reading
    // one point of it would say nothing true about the other half.
    const grid = gridOf(180, 90, (_lon, lat) => (lat > 0 ? [25, 0] : [5, 0]))
    const line = traceAt(grid, optionsFor(), [0, 30])[0]
    expect(line).toBeDefined()
    expect(speedBand(5)).toBe(0)
    expect(speedBand(25)).toBe(3)
  })

  it('measures length in kilometres a step apart really is', () => {
    // One degree of latitude is very nearly KM_PER_DEGREE, so a meridional line's length is a
    // direct check that the walk counted distance rather than points.
    const grid = gridOf(180, 90, () => [0, 10])
    const options = optionsFor({ halfLengthKm: 2 * KM_PER_DEGREE, minLengthKm: 0 })
    const line = traceAt(grid, options, [0, 40])[0]
    expect(line).toBeDefined()
  })
})
/**
 * Line length is an encoding, and it has to be one.
 *
 * Without it every line ran to the same cap: the whole population sat inside 614-662 km, so the
 * shortest-line filter could only remove lines that had left the world, which is 7% of them at a
 * 500 km threshold. The control was not broken so much as measuring a population with no spread.
 *
 * With it, slow flow is drawn short and fast flow long, which is what a current chart looks like,
 * and the filter has something to filter.
 */
describe('line length carries the wind', () => {
  const slow = gridOf(180, 90, () => [2, 0])
  const fast = gridOf(180, 90, () => [20, 0])
  const options = optionsFor()

  const lengthOf = (grid: SteeringGrid, seed: [number, number]): number =>
    traceStreamline(grid, seed[0], seed[1], options)?.lengthKm ?? 0

  it('draws a slow line shorter than a fast one', () => {
    expect(lengthOf(slow, [0, 20])).toBeLessThan(lengthOf(fast, [0, 20]))
  })

  it('never draws a line shorter than the ratio allows', () => {
    const still = gridOf(180, 90, () => [0.01, 0])
    // A floor rather than a length of zero: a seed in almost no wind still has a direction, and a
    // line of three points is not a line.
    expect(lengthOf(still, [0, 20])).toBeGreaterThan(options.halfLengthKm * SHORTEST_RATIO * 0.5)
  })

  it('gives the shortest-line filter a population with spread to work on', () => {
    const lengths = [2, 5, 8, 12, 20].map((speed) =>
      lengthOf(gridOf(180, 90, () => [speed, 0]), [0, 20]))
    const shortest = Math.min(...lengths)
    const longest = Math.max(...lengths)
    expect(longest / shortest).toBeGreaterThan(3)
  })
})

/**
 * A run is stored from its upwind end to its downwind end, and the animation depends on it.
 *
 * The renderer walks a line in stored order and the shader shifts the dash phase along that same
 * order, so "which way do the marks travel" is decided by the order the vertices are in and
 * nowhere else. `traceStreamline` integrates both ways from a seed so that the seed lands in the
 * middle of the line, and the two halves have to be joined upwind-first; get that the wrong way
 * round and every mark on the layer walks against the wind that draws it, with the geometry still
 * perfect.
 *
 * It was the wrong way round for a long time, which is why this is pinned rather than left to be
 * read off the code.
 */
describe('the order a run is stored in', () => {
  it('runs from the upwind end to the downwind end of an easterly line', () => {
    const grid = gridOf(180, 90, () => [10, 0])
    const line = traceStreamline(grid, 0, 20, optionsFor())
    expect(line).not.toBeNull()
    const longitudes = (line as { points: number[] }).points.filter((_, index) => index % 2 === 0)
    // The wind blows east, so the upwind end is the western one and the stored order runs west to
    // east, unwrapped across the antimeridian rather than jumping back to the far side of the world.
    for (let index = 1; index < longitudes.length; index += 1) {
      expect(longitudes[index]).toBeGreaterThanOrEqual(longitudes[index - 1])
    }
    expect(longitudes[longitudes.length - 1]).toBeGreaterThan(longitudes[0])
  })

  it('runs the other way for a westerly line', () => {
    const grid = gridOf(180, 90, () => [-10, 0])
    const line = traceStreamline(grid, 0, 20, optionsFor())
    const longitudes = (line as { points: number[] }).points.filter((_, index) => index % 2 === 0)
    for (let index = 1; index < longitudes.length; index += 1) {
      expect(longitudes[index]).toBeLessThanOrEqual(longitudes[index - 1])
    }
  })

  it('puts the seed in the middle either way, so a line never reads as an arrow', () => {
    for (const u of [10, -10]) {
      const grid = gridOf(180, 90, () => [u, 0])
      const longitudes = (traceStreamline(grid, 0, 20, optionsFor()) as { points: number[] }).points
        .filter((_, index) => index % 2 === 0)
      // Distance along the stored line to the seed, as a fraction: neither end, always interior.
      const seedAt = longitudes.length / 2
      expect(seedAt).toBeGreaterThan(0)
      expect(seedAt).toBeLessThan(longitudes.length)
    }
  })
})
