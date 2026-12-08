import {
  ensembleLongitudeShift,
  shiftEnsembleLongitude,
  type EnsemblePoint,
  type EnsembleStorm,
} from './ensemble'

/**
 * The strike probability of one storm: the share of the ensemble that brings its
 * centre within a radius of a place, at any lead time between the analysis and the
 * storm's last step.
 *
 * Cumulative on purpose. "Where might this storm go" is the question the layer
 * answers, and a per-step probability answers "where is it at +72h" instead -- a
 * different map, and one that hides the divergence the ensemble exists to show.
 *
 * This module produces values, not colours. The probability is a field like any other
 * and is painted by the heatmap renderer from the palette registered for it, so the
 * colours in the map and the colours in the legend come from one place. A single-hue
 * wash on top of another field's ramp was the first attempt and it was unreadable:
 * two colour scales cannot describe two quantities on the same pixels.
 */

export const STRIKE_RADIUS_KM = 100

const EARTH_KM_PER_DEGREE_LATITUDE = 110.574
const EARTH_KM_PER_DEGREE_LONGITUDE = 111.32
// Hourly is finer than the raster needs and cheaper than it sounds: the stamping loop
// is the cost, and a six-hour gap at ninety kilometres an hour would leave holes a
// hundred-kilometre radius is meant to cover.
const HOURS_PER_SAMPLE = 1
const MINIMUM_RESOLUTION_DEGREES = 0.02
const MAXIMUM_RESOLUTION_DEGREES = 0.15
const DEFAULT_MAXIMUM_SIDE = 1400
// Mercator's own limit, and the point beyond which a circle in degrees is no longer a
// circle on the screen. No tropical cyclone track reaches it, but a one-degree padding
// at the edge of the frame must not produce a raster that MapLibre refuses.
const MAXIMUM_LATITUDE = 85
/**
 * How far behind the analysed position the footprint is still allowed to reach.
 *
 * A circle drawn at the analysis has no direction, so a hundred-kilometre radius around
 * the storm's current position paints almost as much water behind it as ahead, and the
 * map reads as "it might go back the way it came". It cannot: the analysis is where the
 * storm is, and the question is where it goes next. The footprint is therefore cut on a
 * straight line through the analysed position, square to the ensemble's first motion,
 * which is how a forecast cone starts as well. A short allowance keeps the cut from
 * shaving the edge of the current position itself.
 */
const BASE_CLIP_ALLOWANCE_FRACTION = 0.08

export interface StrikeProbabilityBounds {
  west: number
  south: number
  east: number
  north: number
}

export interface StrikeProbabilityField {
  width: number
  height: number
  bounds: StrikeProbabilityBounds
  /** The probability [0, 1] at one cell. Zero outside the raster. */
  probabilityAt: (column: number, row: number) => number
  /** The probability [0, 1] at a longitude and latitude, for the map's sampler. */
  probabilityAtLonLat: (longitude: number, latitude: number) => number
}

export interface StrikeProbabilityOptions {
  radiusKm?: number
  /** Longest side of the raster, in cells. */
  maximumSide?: number
}

/**
 * The probability field for one storm, or null when it has no positions to draw.
 *
 * `ensembleSize` is the whole ensemble, not the storm's member count: a system that
 * only four members develop is possible in four members out of fifty-two, not
 * certain in four out of four.
 *
 * Computed once per storm object. Selecting the same storm again, switching a layer,
 * or repainting for any other reason would otherwise redo the whole sweep -- the stamp
 * loop is the expensive part, and nothing about it changes between those events. A new
 * run's document is new objects, so a published update is never served from this cache.
 */
const fieldCache = new WeakMap<
  EnsembleStorm,
  { ensembleSize: number; key: string; field: StrikeProbabilityField | null }
>()

export const strikeProbabilityField = (
  storm: EnsembleStorm,
  ensembleSize: number,
  options: StrikeProbabilityOptions = {},
): StrikeProbabilityField | null => {
  const key = `${options.radiusKm ?? STRIKE_RADIUS_KM}:${options.maximumSide ?? DEFAULT_MAXIMUM_SIDE}`
  const cached = fieldCache.get(storm)
  if (cached && cached.ensembleSize === ensembleSize && cached.key === key) return cached.field
  const field = computeStrikeProbabilityField(storm, ensembleSize, options)
  fieldCache.set(storm, { ensembleSize, key, field })
  return field
}

const computeStrikeProbabilityField = (
  storm: EnsembleStorm,
  ensembleSize: number,
  options: StrikeProbabilityOptions,
): StrikeProbabilityField | null => {
  const radiusKm = options.radiusKm ?? STRIKE_RADIUS_KM
  const maximumSide = options.maximumSide ?? DEFAULT_MAXIMUM_SIDE
  const members = storm.members.filter((member) => member.points.length > 0)
  if (members.length === 0 || ensembleSize <= 0 || radiusKm <= 0) return null

  const points = members.flatMap((member) => member.points)
  // A storm crossing the antimeridian is written as 179 and then -179: a two-degree
  // step, not a three-hundred-and-fifty-eight degree one. Shifting the western half
  // into the same window gives the raster one continuous domain, and the image is
  // placed beyond 180 where that is where the storm went. The member lines use the
  // same shift, so the raster and the spaghetti agree about the world copy.
  const shift = ensembleLongitudeShift(storm)
  const unwrap = (longitude: number) => shiftEnsembleLongitude(longitude, shift)

  let west = Number.POSITIVE_INFINITY
  let east = Number.NEGATIVE_INFINITY
  let south = Number.POSITIVE_INFINITY
  let north = Number.NEGATIVE_INFINITY
  for (const [, longitude, latitude] of points) {
    const placed = unwrap(longitude)
    west = Math.min(west, placed)
    east = Math.max(east, placed)
    south = Math.min(south, latitude)
    north = Math.max(north, latitude)
  }

  // Padded by the radius, so a track along the edge of the frame still has its whole
  // circle inside the raster instead of a straight cut at the frame.
  const latitudePadding = radiusKm / EARTH_KM_PER_DEGREE_LATITUDE + 0.25
  south = Math.max(-MAXIMUM_LATITUDE, south - latitudePadding)
  north = Math.min(MAXIMUM_LATITUDE, north + latitudePadding)
  const highestLatitude = Math.max(Math.abs(south), Math.abs(north))
  const longitudePadding =
    radiusKm /
      (EARTH_KM_PER_DEGREE_LONGITUDE *
        Math.max(0.15, Math.cos((highestLatitude * Math.PI) / 180))) +
    0.25
  west -= longitudePadding
  east += longitudePadding

  const spanX = Math.max(0.5, east - west)
  const spanY = Math.max(0.5, north - south)
  const resolution = Math.min(
    MAXIMUM_RESOLUTION_DEGREES,
    Math.max(MINIMUM_RESOLUTION_DEGREES, Math.max(spanX, spanY) / maximumSide),
  )
  const width = Math.max(1, Math.ceil(spanX / resolution))
  const height = Math.max(1, Math.ceil(spanY / resolution))
  // The raster covers exactly the cells it has, rather than the floating-point span it
  // was rounded from: the sampler maps a longitude onto a cell, so the corners and the
  // cell grid have to describe the same rectangle.
  east = west + width * resolution
  south = north - height * resolution

  const counts = new Uint16Array(width * height)
  const seen = new Uint8Array(width * height)
  const kilometresPerLongitudeCell = new Float64Array(height)
  for (let row = 0; row < height; row += 1) {
    const latitude = north - (row + 0.5) * resolution
    kilometresPerLongitudeCell[row] =
      EARTH_KM_PER_DEGREE_LONGITUDE *
      Math.max(0.15, Math.cos((latitude * Math.PI) / 180)) *
      resolution
  }
  const latitudeRadiusCells = Math.ceil(
    radiusKm / (EARTH_KM_PER_DEGREE_LATITUDE * resolution),
  )
  const radiusSquared = radiusKm * radiusKm

  /**
   * Mark the cells one sampled position can strike.
   *
   * `seen` is per member, so a member that stalls over a place counts as one forecast
   * rather than as however many hours it lingered; `counts` is per member too, because
   * the answer is the share of members, not the share of member-hours. The row loop is
   * where the earth's curvature enters: a degree of longitude is narrower towards the
   * poles, so a hundred kilometres is more cells there, and a circle drawn in cells
   * would be an ellipse on the map.
   */
  const stamp = (longitude: number, latitude: number) => {
    const column = Math.floor((longitude - west) / resolution)
    const row = Math.floor((north - latitude) / resolution)
    if (column < 0 || column >= width || row < 0 || row >= height) return
    for (
      let rowOffset = -latitudeRadiusCells;
      rowOffset <= latitudeRadiusCells;
      rowOffset += 1
    ) {
      const targetRow = row + rowOffset
      if (targetRow < 0 || targetRow >= height) continue
      const northSouthKm = rowOffset * resolution * EARTH_KM_PER_DEGREE_LATITUDE
      const remaining = radiusSquared - northSouthKm * northSouthKm
      if (remaining <= 0) continue
      const halfWidth = Math.floor(
        Math.sqrt(remaining) / kilometresPerLongitudeCell[targetRow],
      )
      const from = Math.max(-halfWidth, -column)
      const to = Math.min(halfWidth, width - 1 - column)
      const base = targetRow * width + column
      for (let offset = from; offset <= to; offset += 1) {
        const index = base + offset
        if (seen[index]) continue
        seen[index] = 1
        counts[index] += 1
      }
    }
  }

  for (const member of members) {
    seen.fill(0)
    sampleTrack(member.points, unwrap, stamp)
  }

  clipBehindTheAnalysis(counts, {
    members,
    unwrap,
    west,
    north,
    width,
    height,
    resolution,
    radiusKm,
  })

  const denominator = Math.max(1, ensembleSize)
  const probabilityAt = (column: number, row: number) => {
    if (column < 0 || column >= width || row < 0 || row >= height) return 0
    return counts[row * width + column] / denominator
  }

  return {
    width,
    height,
    bounds: { west, south, east, north },
    probabilityAt,
    probabilityAtLonLat: (longitude: number, latitude: number) => {
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return 0
      // A query from the other side of the antimeridian is the same place as the raster's
      // shifted longitude, so fold it in before indexing rather than returning zero.
      let placed = longitude
      if (placed < west && placed + 360 <= east) placed += 360
      else if (placed > east && placed - 360 >= west) placed -= 360
      const column = Math.floor((placed - west) / resolution)
      const row = Math.floor((north - latitude) / resolution)
      return probabilityAt(column, row)
    },
  }
}

interface ClipInput {
  members: { points: EnsemblePoint[] }[]
  unwrap: (longitude: number) => number
  west: number
  north: number
  width: number
  height: number
  resolution: number
  radiusKm: number
}

/**
 * Clears the footprint behind the analysed position.
 *
 * The analysis is where the storm is now, and every member's circle around it is
 * symmetric, so without this the wash extends a hundred kilometres behind the storm and
 * reads as a chance of it reversing. It is cut on a line through the mean analysed
 * position, square to the direction the storm leaves it in.
 *
 * The bearing is taken a day out rather than from the first step. A storm can spend its
 * first six hours drifting a few kilometres -- In-fa's ensemble mean moved nine -- and a
 * bearing from that is mostly analysis noise: cutting square to it leaves the wash
 * extending as far "back" as before, just in a less predictable direction. Twenty-four
 * hours is beyond the initial wobble and still describes how the storm leaves its
 * starting position, including the ones that recurve later.
 */
const clipBehindTheAnalysis = (
  counts: Uint16Array,
  { members, unwrap, west, north, width, height, resolution, radiusKm }: ClipInput,
) => {
  const baseOffset = Math.min(...members.map((member) => member.points[0][0]))
  let originLongitude = 0
  let originLatitude = 0
  let headingEast = 0
  let headingNorth = 0
  let contributors = 0
  for (const member of members) {
    const start = member.points.find((point) => point[0] === baseOffset)
    if (!start) continue
    const target =
      member.points.find((point) => point[0] >= baseOffset + 24) ??
      member.points[member.points.length - 1]
    if (!target || target[0] <= baseOffset) continue
    const startLongitude = unwrap(start[1])
    let targetLongitude = unwrap(target[1])
    if (targetLongitude - startLongitude > 180) targetLongitude -= 360
    else if (startLongitude - targetLongitude > 180) targetLongitude += 360
    const eastKm =
      (targetLongitude - startLongitude) *
      EARTH_KM_PER_DEGREE_LONGITUDE *
      Math.cos((start[2] * Math.PI) / 180)
    const northKm = (target[2] - start[2]) * EARTH_KM_PER_DEGREE_LATITUDE
    const length = Math.hypot(eastKm, northKm)
    if (length < 1e-6) continue
    originLongitude += startLongitude
    originLatitude += start[2]
    headingEast += eastKm / length
    headingNorth += northKm / length
    contributors += 1
  }
  if (contributors === 0) return
  const originLon = originLongitude / contributors
  const originLat = originLatitude / contributors
  const length = Math.hypot(headingEast, headingNorth)
  if (length < 1e-6) return
  const directionEast = headingEast / length
  const directionNorth = headingNorth / length
  const allowanceKm = radiusKm * BASE_CLIP_ALLOWANCE_FRACTION
  for (let row = 0; row < height; row += 1) {
    const latitude = north - (row + 0.5) * resolution
    const cosLat = Math.cos((latitude * Math.PI) / 180)
    for (let column = 0; column < width; column += 1) {
      const index = row * width + column
      if (counts[index] === 0) continue
      const longitude = west + (column + 0.5) * resolution
      const eastKm =
        (longitude - originLon) * EARTH_KM_PER_DEGREE_LONGITUDE * cosLat
      const northKm = (latitude - originLat) * EARTH_KM_PER_DEGREE_LATITUDE
      if (eastKm * directionEast + northKm * directionNorth < -allowanceKm) {
        counts[index] = 0
      }
    }
  }
}

/**
 * Walk a member's track at one sample per hour, in the same longitude window.
 *
 * A six-hourly series stamped as it stands would draw a ring at each published
 * position and leave the hundreds of kilometres between them empty -- a forecast
 * track is continuous weather, and the gaps are the interpolation.
 */
const sampleTrack = (
  points: EnsemblePoint[],
  unwrap: (longitude: number) => number,
  emit: (longitude: number, latitude: number) => void,
) => {
  for (let index = 0; index < points.length - 1; index += 1) {
    const [start, startLongitude, startLatitude] = points[index]
    const [end, endLongitudeRaw, endLatitude] = points[index + 1]
    if (end <= start) continue
    const startLon = unwrap(startLongitude)
    let endLon = unwrap(endLongitudeRaw)
    // Already in one window after `unwrap`; this is the last guard against a segment
    // that would otherwise sweep the long way round the planet.
    if (endLon - startLon > 180) endLon -= 360
    else if (startLon - endLon > 180) endLon += 360
    const samples = Math.max(1, Math.round((end - start) / HOURS_PER_SAMPLE))
    for (let sample = 0; sample < samples; sample += 1) {
      const fraction = sample / samples
      emit(
        startLon + (endLon - startLon) * fraction,
        startLatitude + (endLatitude - startLatitude) * fraction,
      )
    }
  }
  const last = points[points.length - 1]
  if (last) emit(unwrap(last[1]), last[2])
}
