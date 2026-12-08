/**
 * Streamlines of the steering flow, drawn the way an ocean current chart is drawn.
 *
 * ## Why this replaced contours
 *
 * A contour is an isoline of *height*, and the wind drawn along it was a different quantity
 * altogether: the steering mean over 850-500 hPa, with the cyclone's own circulation taken out.
 * Those are two fields. The geostrophic argument -- wind runs parallel to height contours -- is
 * true for the wind at one level, and this layer is a mean over two or three of them, so the two
 * do not in general agree, and where they disagreed the line was drawn from one field and the
 * dashes travelling along it from another. The band a line was coloured by came from a single
 * midpoint vertex, so a contour crossing a jet edge could be labelled by a wind that does not run
 * along it anywhere else on its length.
 *
 * A streamline has no such gap. The geometry, the colour and the direction of travel are all read
 * from the same field at the same places, so the picture cannot contradict itself.
 *
 * ## What the old attempt got wrong, and what is kept
 *
 * Streamlines were here before and were removed in 8846801 because they were re-traced on every
 * `moveend`, so the picture changed under the reader as they panned. That is the one thing not to
 * bring back: the seed lattice here is anchored to the world, not to the viewport, so panning
 * re-races nothing at all. Only a change of zoom, which changes the seed spacing, costs anything.
 *
 * The arithmetic is carried over from that version (`git show 8846801^:src/lib/steeringFlow.ts`),
 * which was RK4 on the unit direction, integrated both ways from each seed.
 */

import { KM_PER_DEGREE, greatCircleKm, speedBand, type SteeringGrid } from './steeringFlow'
import { MERCATOR_LIMIT } from './viewport'

/**
 * The projection's edge, and the reason tracing stops short of it.
 *
 * `latitudeToWorld` clamps here, because Mercator diverges at the pole. A streamline run into
 * that clamp has its last few points flattened onto one latitude and is drawn as a straight line
 * across the top or bottom of the map -- the same failure the contour tracer had, arrived at from
 * the other direction. Nothing is traced past this, and nothing is emitted at it.
 */
const TRACE_LIMIT_DEGREES = MERCATOR_LIMIT - 1

/** The gap between samples along a line, in kilometres. */
export const DEFAULT_STEP_KM = 50

/**
 * The most samples one half-line may take, which is what actually bounds the work.
 *
 * A half-length over a step is the natural bound; this is the backstop for a field that curls,
 * where the same ground can be covered in far more steps than distance alone suggests.
 */
export const MAX_HALF_POINTS = 48

/**
 * Lines shorter than this are dropped.
 *
 * This is the single biggest lever on how the layer reads, and it is the one that stops the picture
 * looking like a grid of pins. A seed in weak or turning flow produces a stub a few tens of
 * kilometres long, and a few hundred of those at once read as noise rather than as flow. What
 * survives the filter is the part of the field that has a direction worth drawing.
 */
export const DEFAULT_MIN_LENGTH_KM = 140

/**
 * Seeds are not placed in wind slower than this, in metres per second.
 *
 * A second reason to drop a seed before it costs anything. Calm air has no direction worth
 * drawing: the line it makes is short, it is slow, and it lands in the slowest speed band where it
 * is least wanted. The steering field's weakest band is already the largest single bucket of
 * cells, so seeding on speed rather than on position keeps the quiet parts of the map quiet.
 */
export const DEFAULT_CALM_FLOOR_MS = 1.5

/**
 * The hard ceiling on seeds for one pass.
 *
 * A backstop rather than a design target: if a caller asks for a spacing the world cannot honour,
 * the lattice coarsens rather than the frame hanging. The spacing actually used is returned so the
 * caller can see what it got.
 */
export const MAX_SEEDS = 16000

/**
 * One line's worth of geometry at each zoom: how dense the seeds are, how far a line runs, and
 * how finely it is sampled.
 *
 * All three move together and none of them can be chosen alone. Doubling the density without
 * shortening the sample step doubles the work and buys nothing a reader can see, because the extra
 * points land inside a pixel; lengthening a line without shortening it costs more for a longer
 * squiggle. They were measured together on the real Ragasa field, where the first cut of this
 * ladder -- one spacing per zoom, one fixed 16 km step, 750 km half-lengths -- spent 973 ms and
 * 640,000 points tracing a layer nobody had looked at yet.
 *
 * The step lengthens as the view pulls back for the same reason the spacing coarsens: at zoom 2 a
 * 40 km step is about a pixel, so spending four field reads on it draws nothing extra.
 */
interface FlowDensity {
  spacingDegrees: number
  stepKm: number
  halfLengthKm: number
}

/** Indexed from `ZOOM_COARSEST`, and held flat at both ends. */
const FLOW_DENSITY: FlowDensity[] = [
  { spacingDegrees: 5.0, stepKm: 46, halfLengthKm: 340 },
  { spacingDegrees: 4.0, stepKm: 38, halfLengthKm: 345 },
  { spacingDegrees: 3.2, stepKm: 30, halfLengthKm: 350 },
  { spacingDegrees: 2.6, stepKm: 24, halfLengthKm: 360 },
]

/** The zoom the coarsest rung of the ladder is for. */
const ZOOM_COARSEST = 2

const densityAt = (zoom: number): FlowDensity => {
  const index = Math.round(zoom) - ZOOM_COARSEST
  if (index <= 0) return FLOW_DENSITY[0]
  if (index >= FLOW_DENSITY.length - 1) return FLOW_DENSITY[FLOW_DENSITY.length - 1]
  return FLOW_DENSITY[index]
}

/**
 * The wind speed a line is drawn at full length, in metres per second.
 *
 * Line length is an encoding, on top of the width and the dash density that already carry speed.
 * It has to be one: without it every line runs to the same cap, the whole population sits inside
 * 614-662 km, and the shortest-line filter has nothing to filter -- the numbers were 5,795 lines at
 * a 0 km threshold and 5,394 at 500 km, which is a control that looks broken because it is.
 *
 * A current chart already reads this way: short strokes in slack water, long sweeps in the fast
 * stream. It is a choice about the drawing and not a claim about where the flow ends, so it is
 * stated as one -- the line does not stop where the wind gives up, it is drawn shorter there.
 */
export const FULL_LENGTH_SPEED_MS = 12

/** The shortest a line is ever drawn, as a fraction of its full length. */
export const SHORTEST_RATIO = 0.22

/** The seed spacing this zoom gets. Exposed so the tests can hold the ladder's ordering. */
export const seedSpacingDegrees = (zoom: number): number => densityAt(zoom).spacingDegrees

/** How far each half of a line may run from its seed, in kilometres, at this zoom. */
export const defaultHalfLengthKm = (zoom: number): number => densityAt(zoom).halfLengthKm

/** The gap between samples along a line, in kilometres, at this zoom. */
export const defaultStepKm = (zoom: number): number => densityAt(zoom).stepKm

/**
 * The disc of denser seeds drawn around the selected cyclone.
 *
 * The global lattice is deliberately coarse at the zooms the layer opens at -- 5 to 3.2
 * degrees -- because a seed lattice that fine over the whole world would be thousands of
 * lines and millimetres of work for a region the reader is not looking at. Around a storm
 * that same spacing is too coarse to show the circulation: a 4-degree cell puts at most one
 * seed inside a 350 km radius, so the outflow channels and the low-level inflow ring are
 * crossed by only a handful of lines.
 *
 * These seeds are not a second, smaller lattice on top of the global one. They replace the
 * global seeds inside the disc and are traced first, so the storm gets the fine coverage
 * without doubling the line density there. The radius is fixed rather than fitted to each
 * storm's wind, so two storms -- and two hours of the same storm -- can be compared without
 * the seeding itself changing scale.
 */
export const STORM_FOCUS_RADIUS_KM = 750

/** Seeds in the storm disc at zoom 2, and the extra rungs as the reader zooms in. */
export const STORM_FOCUS_SEEDS_AT_ZOOM_TWO = 24
export const STORM_FOCUS_SEEDS_PER_ZOOM = 12
export const STORM_FOCUS_MAX_SEEDS = 64

/**
 * The denser inner disc.
 *
 * A sunflower places seeds evenly by area, so a 750 km disc puts only about one ninth of its
 * seeds inside 250 km: the eyewall and the first few hundred kilometres of outflow, which are
 * exactly where the reader looks for the "leaving the centre" pattern, are the thinnest part of
 * the picture. This inner disc is a second, smaller sunflower, and the outer disc does not
 * repeat seeds inside it. It is the core that gets the extra lines, not the whole map.
 *
 * Three hundred kilometres is the inner edge of the advisory's upper annulus, so the dense
 * part of the drawing ends where the metric begins rather than somewhere arbitrary.
 */
export const STORM_CORE_RADIUS_KM = 300
export const STORM_CORE_SEEDS_AT_ZOOM_TWO = 8
export const STORM_CORE_SEEDS_PER_ZOOM = 4
export const STORM_CORE_MAX_SEEDS = 20

/** How many seeds the outer storm disc gets at this zoom. Exposed so the ladder can be tested. */
export const stormFocusSeedCount = (zoom: number): number => {
  const rung = Math.max(0, Math.round(zoom) - ZOOM_COARSEST)
  return Math.min(
    STORM_FOCUS_MAX_SEEDS,
    STORM_FOCUS_SEEDS_AT_ZOOM_TWO + STORM_FOCUS_SEEDS_PER_ZOOM * rung,
  )
}

/** How many seeds the inner, storm-centred disc gets at this zoom. */
export const stormCoreSeedCount = (zoom: number): number => {
  const rung = Math.max(0, Math.round(zoom) - ZOOM_COARSEST)
  return Math.min(
    STORM_CORE_MAX_SEEDS,
    STORM_CORE_SEEDS_AT_ZOOM_TWO + STORM_CORE_SEEDS_PER_ZOOM * rung,
  )
}

export interface StreamlineFocus {
  longitude: number
  latitude: number
  radiusKm: number
  seedCount: number
  /** An inner disc of denser seeds, centred on the same point. */
  coreRadiusKm?: number
  coreSeedCount?: number
}

/**
 * One sunflower disc: equal-area seeds, wrapped and clipped to the projectable world.
 *
 * A latitude/longitude grid would bunch towards the pole and leave the disc's corners empty.
 * The sunflower places one seed per equal area of the disc, so every bearing gets a similar
 * chance of a line. It is deterministic: the same storm at the same hour produces the same
 * seeds, and panning or stepping back to an hour does not reshuffle the picture.
 *
 * Longitudes are wrapped back into [-180, 180) because the rest of the tracer carries them
 * continuously across the seam; a seed at 181E and one at -179E are the same place, and the
 * renderer should not be handed both. Seeds that would land past the projection's edge are
 * skipped rather than clamped onto it, because a clamp would stack several seeds on one
 * latitude and draw a line across the top of the map.
 */
const sunflowerDisc = (
  centreLatitudeDegrees: number,
  centreLongitudeDegrees: number,
  radiusKm: number,
  count: number,
): number[][] => {
  if (!(radiusKm > 0) || count <= 0) return []
  const seeds: number[][] = []
  const goldenAngle = Math.PI * (3 - Math.sqrt(5))
  const angularRadius = radiusKm / 6371
  const centreLatitude = (centreLatitudeDegrees * Math.PI) / 180
  const centreLongitude = (centreLongitudeDegrees * Math.PI) / 180
  const sinCentre = Math.sin(centreLatitude)
  const cosCentre = Math.cos(centreLatitude)
  for (let index = 0; index < count; index += 1) {
    // The +0.5 keeps the first seed off the exact centre, where a calm eye would drop it.
    const distance = angularRadius * Math.sqrt((index + 0.5) / count)
    const bearing = index * goldenAngle
    const sinDistance = Math.sin(distance)
    const cosDistance = Math.cos(distance)
    // Destination point on a sphere, rather than a flat east/north offset. A flat
    // offset is a few percent long at 750 km, which puts the far seeds outside the
    // radius the caller asked for and would make the disc's edge ragged.
    const latitude = Math.asin(
      sinCentre * cosDistance + cosCentre * sinDistance * Math.cos(bearing),
    )
    const longitude =
      centreLongitude +
      Math.atan2(
        Math.sin(bearing) * sinDistance * cosCentre,
        cosDistance - sinCentre * Math.sin(latitude),
      )
    const latitudeDegrees = (latitude * 180) / Math.PI
    if (Math.abs(latitudeDegrees) >= TRACE_LIMIT_DEGREES) continue
    const longitudeDegrees = ((((longitude * 180) / Math.PI + 180) % 360) + 360) % 360 - 180
    seeds.push([longitudeDegrees, latitudeDegrees])
  }
  return seeds
}

/**
 * Evenly spaced seeds inside a storm-centred disc, by the golden-angle method.
 *
 * With a `core` the inner disc is generated first and the outer sunflower skips the ground it
 * already covers. The core comes first because `streamlineBands` traces the focus seeds in the
 * order they arrive, and the centre is the part of the picture that should exist even if a later
 * cap or filter has to drop something.
 */
export const focusSeedDisc = (focus: StreamlineFocus): number[][] => {
  const count = Math.floor(focus.seedCount)
  if (!(focus.radiusKm > 0) || count <= 0) return []
  const coreRadius = Math.min(
    focus.radiusKm,
    Math.max(0, focus.coreRadiusKm ?? 0),
  )
  const coreCount = Math.floor(focus.coreSeedCount ?? 0)
  const core = sunflowerDisc(
    focus.latitude,
    focus.longitude,
    coreRadius,
    coreCount,
  )
  const outer = sunflowerDisc(
    focus.latitude,
    focus.longitude,
    focus.radiusKm,
    count,
  )
  if (core.length === 0) return outer
  return [
    ...core,
    ...outer.filter(([longitude, latitude]) =>
      greatCircleKm(latitude, longitude, focus.latitude, focus.longitude) > coreRadius,
    ),
  ]
}

export interface StreamlineOptions {
  /** Degrees between seeds. Coarsened if the world cannot hold `maxSeeds` of them. */
  spacingDegrees: number
  /** Minimum total line length, in kilometres, for a line to be drawn at all. */
  minLengthKm: number
  /** How far each half of a line may run from its seed, in kilometres. */
  halfLengthKm: number
  /** Gap between samples, in kilometres. */
  stepKm: number
  /** Seeds are not placed in wind slower than this, in metres per second. */
  calmFloorMs: number
  /** A point to seed around: lines are not started within its radius. */
  avoid?: { longitude: number; latitude: number; radiusKm: number } | null
  /**
   * A storm-centred disc of denser seeds.
   *
   * The seeds inside this disc come from `focusSeedDisc` and are traced before the global
   * lattice. Global seeds that fall inside the disc are skipped, so this adds resolution
   * around the subject rather than doubling the lines already there.
   */
  focus?: StreamlineFocus | null
  /** The seed lattice's visible band. Defaults to the whole projectable world. */
  bounds?: { west?: number; east?: number; south: number; north: number }
}

export const defaultStreamlineOptions = (
  zoom: number,
  overrides: Partial<StreamlineOptions> = {},
): StreamlineOptions => ({
  ...densityAt(zoom),
  minLengthKm: DEFAULT_MIN_LENGTH_KM,
  calmFloorMs: DEFAULT_CALM_FLOOR_MS,
  avoid: null,
  focus: null,
  bounds: {
    west: -180,
    east: 180,
    south: -TRACE_LIMIT_DEGREES,
    north: TRACE_LIMIT_DEGREES,
  },
  ...overrides,
})

/**
 * One step of unit direction, as a longitude/latitude delta of `stepKm`.
 *
 * The zonal part is stretched by `1/cos(latitude)` so that a step is the same *distance* everywhere
 * rather than the same number of degrees. Without it the lines bunch towards the poles and spread
 * at the equator, which on a Mercator map is the opposite of what the eye reads as even spacing --
 * Mercator already stretches the poles, and this is the correction for that, not a second one.
 *
 /**
 * Both wind components at a point, blended once.
 *
 * `sampleGrid` is the right general reader and is not used here because it is the wrong shape for
 * the innermost loop. It blends u and v in two separate passes over four corners each, and this
 * runs four times per RK4 step on every seed in the world: on the real Ragasa field that was about
 * five million double-blends for one frame of the coarsest zoom. Blending the two components
 * together reads the same eight numbers once and costs about half as much, which is what pays for
 * the extra lines the layer needed.
 *
 * Same corners, same weights, same wrap as `sampleGrid`; it is the arithmetic, not the answer.
 * Returns null where the grid has nothing, which is how a line ends.
 */
const windAt = (grid: SteeringGrid, longitude: number, latitude: number): [number, number] | null => {
  const stepX = 360 / grid.width
  const stepY = 180 / grid.height
  // One modulo rather than the pair `sampleGrid` needs, because the walk keeps its own longitude
  // folded and this only has to bring a value that may have run past the seam back inside.
  let columnF = (longitude + 180) / stepX % grid.width
  if (columnF < 0) columnF += grid.width
  const rowF = (90 - latitude) / stepY
  if (!(rowF >= 0) || !(rowF <= grid.height - 1)) return null

  const column0 = Math.floor(columnF)
  const row0 = Math.floor(rowF)
  const fx = columnF - column0
  const fy = rowF - row0
  const column1 = column0 + 1 === grid.width ? 0 : column0 + 1
  const row = row0 * grid.width
  const row1 = (row0 + 1) * grid.width

  const u00 = grid.u[row + column0]
  const u10 = grid.u[row + column1]
  const u01 = grid.u[row1 + column0]
  const u11 = grid.u[row1 + column1]
  const v00 = grid.v[row + column0]
  const v10 = grid.v[row + column1]
  const v01 = grid.v[row1 + column0]
  const v11 = grid.v[row1 + column1]
  if (Number.isNaN(u00) || Number.isNaN(u10) || Number.isNaN(u01) || Number.isNaN(u11)) return null
  if (Number.isNaN(v00) || Number.isNaN(v10) || Number.isNaN(v01) || Number.isNaN(v11)) return null

  const topU = u00 + (u10 - u00) * fx
  const bottomU = u01 + (u11 - u01) * fx
  const topV = v00 + (v10 - v00) * fx
  const bottomV = v01 + (v11 - v01) * fx
  return [topU + (bottomU - topU) * fy, topV + (bottomV - topV) * fy]
}

/**
 * One step of unit direction, as a longitude/latitude delta of `stepKm`.
 *
 * The zonal part is stretched by `1/cos(latitude)` so that a step is the same *distance* everywhere
 * rather than the same number of degrees. Without it the lines bunch towards the poles and spread
 * at the equator, which on a Mercator map is the opposite of what the eye reads as even spacing --
 * Mercator already stretches the poles, and this is the correction for that, not a second one.
 *
 * Returns null where the field has no usable direction: outside the grid, in a hole, or in calm
 * air. Null is how a line ends.
 */
const directionAt = (
  grid: SteeringGrid,
  longitude: number,
  latitude: number,
  stepKm: number,
): [number, number] | null => {
  const wind = windAt(grid, longitude, latitude)
  if (!wind) return null
  const speed = Math.hypot(wind[0], wind[1])
  if (speed < 1e-9) return null
  const stretch = Math.max(0.2, Math.cos((latitude * Math.PI) / 180))
  return [
    ((wind[0] / speed) * stepKm) / (KM_PER_DEGREE * stretch),
    ((wind[1] / speed) * stepKm) / KM_PER_DEGREE,
  ]
}

/** One classical RK4 step of the unit direction. Four field reads, and worth them: the crude one. */
const rk4Step = (
  grid: SteeringGrid,
  longitude: number,
  latitude: number,
  stepKm: number,
): [number, number] | null => {
  const k1 = directionAt(grid, longitude, latitude, stepKm)
  if (!k1) return null
  const k2 = directionAt(grid, longitude + k1[0] / 2, latitude + k1[1] / 2, stepKm)
  if (!k2) return null
  const k3 = directionAt(grid, longitude + k2[0] / 2, latitude + k2[1] / 2, stepKm)
  if (!k3) return null
  const k4 = directionAt(grid, longitude + k3[0], latitude + k3[1], stepKm)
  if (!k4) return null
  return [
    (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]) / 6,
    (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]) / 6,
  ]
}

/**
 * Speed at a point, for the band's colouring. Zero where there is no wind, which is never reached
 * by a point on a line because a line cannot be drawn there in the first place.
 */
const speedAt = (grid: SteeringGrid, longitude: number, latitude: number): number => {
  const wind = windAt(grid, longitude, latitude)
  return wind ? Math.hypot(wind[0], wind[1]) : 0
}

/** One half of a line, walked from the seed outwards in one direction. */
const walk = (
  grid: SteeringGrid,
  longitude: number,
  latitude: number,
  towards: 1 | -1,
  options: StreamlineOptions,
  limit: number,
): number[] => {
  const points: number[] = []
  // Longitude is deliberately never wrapped here. `sampleGrid` wraps internally when it reads, so
  // the field is still the field, while the position we carry on with keeps running past 180 --
  // which is what stops a line crossing the antimeridian being torn in half at the seam. The
  // renderer undoes this once per line, as a whole, rather than per vertex.
  let lon = longitude
  let lat = latitude
  let travelled = 0
  while (points.length / 2 < limit) {
    const step = rk4Step(grid, lon, lat, options.stepKm * towards)
    if (!step) break
    const nextLon = lon + step[0]
    const nextLat = lat + step[1]
    if (!Number.isFinite(nextLon) || !Number.isFinite(nextLat)) break
    // Short of the projection's edge. There is no matching bound on longitude and it is not
    // needed: the distance cap already stops a line after a few hundred kilometres, which at any
    // latitude the projection reaches is a small fraction of the way round.
    if (Math.abs(nextLat) >= TRACE_LIMIT_DEGREES) break
    lon = nextLon
    lat = nextLat
    travelled += options.stepKm
    if (travelled > options.halfLengthKm) break
    points.push(lon, lat)
  }
  return points
}

export interface Streamline {
  /** A flat run of [longitude, latitude, ...], continuous across the antimeridian. */
  points: number[]
  /** Length in kilometres, so a line can be thrown out for being too short to read. */
  lengthKm: number
  /** The speed the whole line carries, in metres per second. */
  meanSpeed: number
}

/**
 * Trace one line through a seed, in both directions from it.
 *
 * Both ways is not a detail. Integrating only forwards puts every seed at the head of its own
 * line, so the ends of the picture are all seed points and the layer reads as a field of arrows
 * rather than of current. Integrating both ways makes the seed land in the middle of a line, which
 * is what makes it read as one.
 */
export const traceStreamline = (
  grid: SteeringGrid,
  longitude: number,
  latitude: number,
  options: StreamlineOptions,
): Streamline | null => {
  // Length scaled by the wind at the seed. The field is smooth enough over the length of a line
  // that the seed's speed stands for the line's, and reading the whole line first would mean
  // tracing it twice.
  const seedSpeed = speedAt(grid, longitude, latitude)
  const ratio = seedSpeed <= 0
    ? 1
    : Math.max(SHORTEST_RATIO, Math.min(1, seedSpeed / FULL_LENGTH_SPEED_MS))
  const scaled: StreamlineOptions = {
    ...options,
    halfLengthKm: options.halfLengthKm * ratio,
  }
  const backward = walk(grid, longitude, latitude, -1, scaled, MAX_HALF_POINTS)
  const forward = walk(grid, longitude, latitude, 1, scaled, MAX_HALF_POINTS)
  if (backward.length === 0 && forward.length === 0) return null

  // The seed goes *between* the two halves, not before them: the line runs from the far end of the
  // backwards walk, through the seed, to the far end of the forwards one. Putting the seed first
  // and appending both halves after it draws a line that starts at the seed, runs one way, jumps
  // back to the seed, and runs the other way -- two arms joined at the wrong end.
  const points: number[] = []
  for (let index = backward.length - 2; index >= 0; index -= 2) {
    points.push(backward[index], backward[index + 1])
  }
  points.push(longitude, latitude)
  for (let index = 0; index < forward.length; index += 2) {
    points.push(forward[index], forward[index + 1])
  }
  if (points.length / 2 < 2) return null

  let lengthKm = 0
  let speedSum = 0
  for (let index = 0; index + 3 < points.length; index += 2) {
    lengthKm += greatCircleKm(
      points[index + 1],
      points[index],
      points[index + 3],
      points[index + 2],
    )
    speedSum += speedAt(grid, points[index], points[index + 1])
  }
  const count = points.length / 2
  return { points, lengthKm, meanSpeed: speedSum / count }
}

/**
 * The seed lattice: evenly spaced, anchored to the world, and the same whatever is on screen.
 *
 * Anchored to the world rather than to the viewport on purpose. A viewport lattice has to be
 * rebuilt every time the reader moves, which is what made this layer unusable before, and it also
 * makes a line start or end at the edge of the screen for no reason a reader could give.
 *
 * Returns the spacing actually used as well as the seeds, because when the ceiling below bites the
 * caller has to be able to see that it did.
 */
export const seedLattice = (
  grid: SteeringGrid,
  options: StreamlineOptions,
  maxSeeds = MAX_SEEDS,
): { seeds: number[][]; spacingDegrees: number } => {
  const south = options.bounds?.south ?? -TRACE_LIMIT_DEGREES
  const north = options.bounds?.north ?? TRACE_LIMIT_DEGREES
  // Never finer than one grid cell, which is where this stops being a density control and starts
  // being a duplication control. The field is bilinear over a 180x90 grid, so two seeds half a cell
  // apart read almost the same wind and trace almost the same line: the picture gets heavier and
  // says nothing new. It is also why a density slider that went below this used to look broken --
  // not because nothing happened, but because the extra seeds were removed again on the way in.
  let spacing = Math.max(options.spacingDegrees, grid.resolutionDegrees)
  // Grown until the world can hold `maxSeeds`, and bounded by the world rather than by a fixed
  // number of attempts: at a spacing small enough to need real coarsening, a fixed budget of 1.12x
  // steps does not get there, and the caller is handed an oversized lattice believing it was
  // capped. One degree of latitude is the floor below which more seeds buy no more resolution.
  for (;;) {
    const columns = Math.floor(360 / spacing) + 1
    const rows = Math.floor((north - south) / spacing) + 1
    if (columns * rows <= maxSeeds) break
    if (spacing >= 180) break
    spacing = Math.min(180, spacing * 1.25)
  }
  const seeds: number[][] = []
  // Started on the lattice rather than offset by half a spacing, so that the same seed world is the
  // same seed at every zoom and the picture does not breathe when the spacing changes.
  const firstLongitude = -180
  const firstLatitude = Math.ceil(south / spacing) * spacing
  for (let latitude = firstLatitude; latitude <= north; latitude += spacing) {
    for (let longitude = firstLongitude; longitude < 180; longitude += spacing) {
      seeds.push([longitude, latitude])
    }
  }
  return { seeds, spacingDegrees: spacing }
}

export interface StreamlineBand {
  band: number
  runs: number[][]
}

/**
 * Every line worth drawing on this band of the steering field, grouped by speed.
 *
 * The speed a line is coloured by is the mean along its whole length, not a reading at one point.
 * That is a change from the contour layer, and it is the point of the change: a line that crosses
 * a jet edge carries two different speeds, and one arbitrary sample of it says nothing true about
 * either half.
 */
export const streamlineBands = (
  grid: SteeringGrid,
  options: StreamlineOptions,
  maxSeeds = MAX_SEEDS,
): StreamlineBand[] => {
  const { seeds, spacingDegrees } = seedLattice(grid, options, maxSeeds)
  const used: StreamlineOptions = { ...options, spacingDegrees }
  const byBand = new Map<number, number[][]>()
  const avoid = options.avoid
  const focus =
    options.focus && options.focus.seedCount > 0 && options.focus.radiusKm > 0
      ? options.focus
      : null

  const addLine = (longitude: number, latitude: number): void => {
    if (speedAt(grid, longitude, latitude) < options.calmFloorMs) return
    if (
      avoid &&
      greatCircleKm(latitude, longitude, avoid.latitude, avoid.longitude) < avoid.radiusKm
    ) {
      return
    }
    const line = traceStreamline(grid, longitude, latitude, used)
    if (!line || line.lengthKm < options.minLengthKm) return
    const index = speedBand(line.meanSpeed)
    const existing = byBand.get(index)
    if (existing) existing.push(line.points)
    else byBand.set(index, [line.points])
  }

  // The storm disc first. Nothing here competes with the lattice for a seed position, because
  // the lattice is skipped inside the same radius below; the order is what would give the
  // storm priority if a separation pass were ever added, and it keeps the reader's subject
  // at the front of the band's insertion order.
  if (focus) {
    for (const [longitude, latitude] of focusSeedDisc(focus)) addLine(longitude, latitude)
  }
  for (const [longitude, latitude] of seeds) {
    if (options.bounds) {
      const { west = -180, east = 180, south, north } = options.bounds
      if (latitude < south || latitude > north) continue
      // A seam-crossing camera is expressed as, say, 170..190. Normalise the
      // seed into that representation before comparing it.
      let comparisonLongitude = longitude
      if (east > 180 && comparisonLongitude < 0) comparisonLongitude += 360
      else if (west < -180 && comparisonLongitude > 0) comparisonLongitude -= 360
      // East/west may wrap at the seam; in that case a seed is inside when it is
      // east of the western edge or west of the eastern one.
      if (east >= west) {
        if (comparisonLongitude < west || comparisonLongitude > east) continue
      } else if (comparisonLongitude < west && comparisonLongitude > east) {
        continue
      }
    }
    if (
      focus &&
      greatCircleKm(latitude, longitude, focus.latitude, focus.longitude) <= focus.radiusKm
    ) {
      continue
    }
    addLine(longitude, latitude)
  }
  return [...byBand.entries()]
    .sort(([left], [right]) => left - right)
    .map(([band, runs]) => ({ band, runs }))
}