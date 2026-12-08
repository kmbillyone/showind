import type { SteeringBand, SteeringDocument } from './forecast'

/**
 * The steering field, read and drawn in the browser.
 *
 * The pipeline publishes the mean wind over each band and stops there. Everything in this
 * file happens on the reader's machine: removing the cyclone's own circulation, and drawing
 * the lines through the result.
 *
 * Both steps are here for the same reason. A vortex subtraction needs a centre, and a run
 * has several storms on it -- the one to subtract is whichever the reader is looking at, and
 * the pipeline cannot know that. Tracing is here because a field is a megabyte and its
 * streamlines are gigabytes; drawing them from a 180 by 90 grid costs a few milliseconds,
 * which is less than one frame of the particle animation already on screen.
 *
 * This is a port of `pipeline/steering.py`, and the two are held to the same tests. The
 * pipeline's version works on the full-resolution grid; this one works on the coarse grid
 * the document actually carries, so the grid is a parameter here rather than a constant.
 */

/** A mean wind field on a regular grid, decoded from the document. */
export interface SteeringGrid {
  width: number
  height: number
  resolutionDegrees: number
  /** Metres per second, row-major from the north-west, NaN where there is no data. */
  u: Float32Array
  v: Float32Array
}

/**
 * The bands decoded out of one lead time's binary file, keyed by band.
 *
 * Held per lead time rather than merged into the document, because the file is what the
 * reader fetches when it needs that hour and the document is a few kilobytes it needs once.
 */
export interface SteeringFields {
  bands: Record<string, { u: Float32Array; v: Float32Array }>
}

export interface Vortex {
  latitude: number
  longitude: number
  peakWindMs: number
  radiusPeakKm: number
  cyclonic: boolean
}
export const KM_PER_DEGREE = (Math.PI * 6371.0) / 180.0
const EARTH_RADIUS_KM = 6371.0

/** The ring a cyclone's own circulation occupies. */
const VORTEX_RADIUS_KM = 300.0
const VORTEX_INNER_KM = 50.0
const PROFILE_RADII = 12
const PROFILE_DIRECTIONS = 24
export const steeringGridAt = (
  document: SteeringDocument | null,
  offsetHours: number,
  band: string,
  decoded?: SteeringFields | null,
): SteeringGrid | null => {
  const grid = document?.grid
  if (!grid || typeof grid.width !== 'number' || typeof grid.height !== 'number') return null
  if (typeof grid.resolutionDegrees !== 'number' || !(grid.resolutionDegrees > 0)) return null

  const leadTimes = document.leadTimes
  if (!Array.isArray(leadTimes)) return null
  const lead = leadTimes.find((step) => step?.offsetHours === offsetHours)
  if (!lead) return null

  const scale = typeof document.scale === 'number' && document.scale > 0 ? document.scale : 100
  const count = grid.width * grid.height
  const shape = {
    width: grid.width,
    height: grid.height,
    resolutionDegrees: grid.resolutionDegrees,
  }

  // The binary form, which is what a run published since the fields stopped riding along
  // with the document. Read first, because a lead time that names a file has no arrays to
  // fall back to and returning null here is what makes the caller fetch it.
  if (decoded) {
    const fields = decoded.bands?.[band]
    if (!fields) return null
    return { ...shape, u: fields.u, v: fields.v }
  }

  const pair: SteeringBand | undefined = lead.bands?.[band]
  if (!pair || !Array.isArray(pair.u) || !Array.isArray(pair.v)) return null
  if (pair.u.length !== count || pair.v.length !== count) return null

  const u = new Float32Array(count)
  const v = new Float32Array(count)
  for (let index = 0; index < count; index += 1) {
    const uRaw = pair.u[index]
    const vRaw = pair.v[index]
    u[index] = typeof uRaw === 'number' ? uRaw / scale : Number.NaN
    v[index] = typeof vRaw === 'number' ? vRaw / scale : Number.NaN
  }

  return {
    width: grid.width,
    height: grid.height,
    resolutionDegrees: grid.resolutionDegrees,
    u,
    v,
  }
}

/**
 * Decode one lead time's bands from the int16 file the pipeline wrote for it.
 *
 * The order is read from the document rather than assumed, because a reader that guessed it
 * wrong would draw one band in another's place and nothing would say so. A short file, a
 * length that is not a whole number of components, or a component the document does not name
 * all return null: a steering layer that is missing is a state the map paints around, and one
 * that is misaligned is not.
 */
export const decodeSteeringFields = (
  buffer: ArrayBuffer,
  document: SteeringDocument | null,
  band: string,
): SteeringFields | null => {
  const grid = document?.grid
  const encoding = document?.fieldEncoding
  if (!grid || !encoding || encoding.type !== 'int16le' || encoding.bytesPerValue !== 2) {
    return null
  }
  if (typeof grid.width !== 'number' || typeof grid.height !== 'number') return null
  const order = encoding.order
  if (!Array.isArray(order) || order.length === 0) return null
  const count = grid.width * grid.height
  if (!Number.isInteger(count) || count <= 0) return null
  const gap = typeof encoding.gapValue === 'number' ? encoding.gapValue : -32768
  const scale = typeof document.scale === 'number' && document.scale > 0 ? document.scale : 100
  if (buffer.byteLength !== order.length * count * 2) return null

  const values = new Int16Array(buffer)
  const wanted = order.findIndex((entry) => Array.isArray(entry) && entry[0] === band && entry[1] === 'u')
  const wantedV = order.findIndex((entry) => Array.isArray(entry) && entry[0] === band && entry[1] === 'v')
  if (wanted < 0 || wantedV < 0) return null

  const u = new Float32Array(count)
  const v = new Float32Array(count)
  const uStart = wanted * count
  const vStart = wantedV * count
  for (let index = 0; index < count; index += 1) {
    const uRaw = values[uStart + index]
    const vRaw = values[vStart + index]
    u[index] = uRaw === gap ? Number.NaN : uRaw / scale
    v[index] = vRaw === gap ? Number.NaN : vRaw / scale
  }
  return { bands: { [band]: { u, v } } }
}

const longitudeAt = (grid: SteeringGrid, column: number) =>
  -180 + column * (360 / grid.width)

const latitudeAt = (grid: SteeringGrid, row: number) => 90 - row * (180 / grid.height)

/** Nearest-neighbour read. Returns NaN outside the grid or in a gap. */
const readAt = (values: Float32Array, grid: SteeringGrid, row: number, column: number) => {
  if (row < 0 || column < 0 || row >= grid.height || column >= grid.width) return Number.NaN
  return values[row * grid.width + column]
}

/**
 * Bilinear read, which matters here in a way it does not for a heatmap.
 *
 * A streamline is integrated through neighbouring cells, so a nearest-neighbour read turns
 * every grid step into a discontinuity and the line walks along cell boundaries instead of
 * through the field. The wrapped longitudes let a line cross the antimeridian.
 */
export const sampleGrid = (
  grid: SteeringGrid,
  component: 'u' | 'v',
  longitude: number,
  latitude: number,
): number => {
  const values = component === 'u' ? grid.u : grid.v
  const stepX = 360 / grid.width
  const stepY = 180 / grid.height
  // The coarse grid runs from -180 to 180 inclusive, so the last cell shares its edge with
  // the first. Wrapping the column past the last one is what keeps a line continuous across
  // the antimeridian instead of jumping the width of the map.
  const columnF = (((longitude + 180) % 360) + 360) % 360 / stepX
  const rowF = (90 - latitude) / stepY
  if (rowF < 0 || rowF > grid.height - 1) return Number.NaN

  const column0 = Math.floor(columnF)
  const row0 = Math.floor(rowF)
  const fx = columnF - column0
  const fy = rowF - row0
  const wrap = (column: number) => ((column % grid.width) + grid.width) % grid.width

  const c00 = column0 % grid.width
  const c10 = wrap(column0 + 1)
  const v00 = readAt(values, grid, row0, c00)
  const v10 = readAt(values, grid, row0, c10)
  const v01 = readAt(values, grid, row0 + 1, c00)
  const v11 = readAt(values, grid, row0 + 1, c10)

  if (Number.isNaN(v00) || Number.isNaN(v10) || Number.isNaN(v01) || Number.isNaN(v11)) {
    return Number.NaN
  }
  const top = v00 * (1 - fx) + v10 * fx
  const bottom = v01 * (1 - fx) + v11 * fx
  return top * (1 - fy) + bottom * fy
}

/**
 * Points around a centre as [latitude, longitude, distance km, offset east, offset north].
 *
 * Sampled bilinearly rather than by cell, which is not a detail here. On the two-degree grid
 * the document carries, one cell is 222 km, so the 50-to-300 km ring this profile is fitted
 * over spans about one cell: read cell by cell every sample lands on the same centre cell,
 * where the fitted wind is zero, and no vortex is ever found. Interpolating across the cells
 * makes the ring continuous at that resolution.
 *
 * The offsets are in cells and only their ratio is used, so the latitude stretch does not
 * have to be undone for them.
 */
const sampleRing = (
  grid: SteeringGrid,
  row: number,
  column: number,
  innerKm: number,
  outerKm: number,
  radii: number,
  directions: number,
): number[][] => {
  const samples: number[][] = []
  const centreLatitude = latitudeAt(grid, row)
  // Longitude degrees shrink towards the poles; without this the ring is a circle on the
  // grid and a stretched oval on the globe.
  const stretch = Math.max(0.2, Math.cos((centreLatitude * Math.PI) / 180))
  const stepKm = grid.resolutionDegrees * KM_PER_DEGREE
  for (let index = 0; index < radii; index += 1) {
    const distance = innerKm + ((outerKm - innerKm) * index) / Math.max(1, radii - 1)
    const span = distance / stepKm
    for (let step = 0; step < directions; step += 1) {
      const bearing = (2.0 * Math.PI * step) / directions
      const north = span * Math.cos(bearing)
      const east = (span * Math.sin(bearing)) / stretch
      const sampleRow = row + north
      const sampleColumn = column + east
      const latitude = 90 - sampleRow * (180 / grid.height)
      const longitude = -180 + sampleColumn * (360 / grid.width)
      samples.push([latitude, longitude, distance, east, north])
    }
  }
  return samples
}

/**
 * Fit a circulation to the wind around a centre.
 *
 * A ring is sampled and the strongest cyclonic ring gives the peak and the radius it peaks
 * at. Sampling rather than fitting a model to the whole disc keeps this honest about what
 * the data can support -- a two-degree grid describes a broad wind maximum, not the
 * structure of an eye, and pretending otherwise would put a false precision on the storm's
 * inner core.
 *
 * The ring also has to agree with itself. A steady background flow has a tangential
 * component that peaks somewhere around the circle and reverses on the far side, so taking
 * the largest of it would read any westerly at a point south of the flow axis as a weak
 * cyclone and then subtract it -- drawing the very circulation this is meant to remove. A
 * real vortex turns the same way all the way round, so the samples sharing the peak's sign
 * is what separates the two.
 */
export const fitVortex = (
  grid: SteeringGrid,
  row: number,
  column: number,
  hemisphere = 1,
  minAgreement = 0.6,
): Vortex | null => {
  let peak = 0.0
  let peakRadius = Number.NaN
  const tangentials: number[] = []
  for (const [latitude, longitude, distance, east, north] of sampleRing(
    grid,
    row,
    column,
    VORTEX_INNER_KM,
    VORTEX_RADIUS_KM,
    PROFILE_RADII,
    PROFILE_DIRECTIONS,
  )) {
    const u = sampleGrid(grid, 'u', longitude, latitude)
    const v = sampleGrid(grid, 'v', longitude, latitude)
    if (Number.isNaN(u) || Number.isNaN(v)) continue

    // The tangential component: the radial direction `(east, north)` turned a quarter turn
    // anticlockwise is `(north, east)`, and the wind along it is `u * north + v * east`.
    // Note `north` is a *southward* cell offset -- row indices grow southward -- so the two
    // terms carry opposite signs, which is what makes this easy to get wrong.
    //
    // Counter-clockwise in the north, clockwise in the south, so the tangential direction is
    // the radial one turned a quarter turn the right way for the hemisphere.
    const length = Math.max(1e-9, Math.hypot(east, north))
    const tangential = (hemisphere * (u * north + v * east)) / length
    tangentials.push(tangential)
    if (tangential > peak) {
      peak = tangential
      peakRadius = distance
    }
  }
  if (!Number.isFinite(peakRadius) || peak <= 0.0) return null

  const agreeing = tangentials.filter((value) => value > 0).length
  if (tangentials.length < 4 || agreeing / tangentials.length < minAgreement) return null

  return {
    latitude: latitudeAt(grid, row),
    longitude: longitudeAt(grid, column),
    peakWindMs: peak,
    radiusPeakKm: peakRadius,
    cyclonic: hemisphere > 0,
  }
}

/** Great-circle distance in kilometres, by haversine. */
export const greatCircleKm = (
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
): number => {
  const phiA = (latitudeA * Math.PI) / 180
  const phiB = (latitudeB * Math.PI) / 180
  const deltaPhi = ((latitudeB - latitudeA) * Math.PI) / 180
  const deltaLambda = ((longitudeB - longitudeA) * Math.PI) / 180
  const a =
    Math.sin(deltaPhi / 2) ** 2 +
    Math.cos(phiA) * Math.cos(phiB) * Math.sin(deltaLambda / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))))
}

/**
 * The wind a Rankine vortex would give at a point, as [u, v].
 *
 * Inside the peak radius the wind grows linearly to the peak and outside it falls off as
 * 1/r, which is the simplest profile that matches what a tropical cyclone actually does far
 * from its eye. The vortex is turned off inside a kilometre of its own centre, where the
 * direction is undefined and a line there would point anywhere.
 */
export const rankineWindAt = (
  vortex: Vortex,
  latitude: number,
  longitude: number,
): [number, number] => {
  const radius = greatCircleKm(
    vortex.latitude,
    vortex.longitude,
    latitude,
    longitude,
  )
  if (radius < 1e-6 || vortex.radiusPeakKm <= 0.0) return [0, 0]
  const peak = vortex.radiusPeakKm
  const speed =
    radius <= peak ? (vortex.peakWindMs * radius) / peak : (vortex.peakWindMs * peak) / radius

  // Unit vector from the centre towards the point, then a quarter turn anticlockwise.
  const dy = (latitude - vortex.latitude) * KM_PER_DEGREE
  const dx =
    (longitude - vortex.longitude) *
    KM_PER_DEGREE *
    Math.cos((((latitude + vortex.latitude) / 2) * Math.PI) / 180)
  const length = Math.hypot(dx, dy)
  if (length < 1e-9) return [0, 0]
  let east = -dy / length
  let north = dx / length
  if (!vortex.cyclonic) {
    east = -east
    north = -north
  }
  return [speed * east, speed * north]
}

/**
 * The field with the cyclone's own circulation taken out.
 *
 * The vortex is evaluated at every grid point and subtracted before anything is drawn,
 * because the steering flow is what is *outside* the circulation. Leaving it in is the
 * mistake that makes a storm's own spin look like the thing pushing it along -- and it
 * shows up as a closed circulation drawn where the map is supposed to be showing the
 * current.
 *
 * Gaps stay gaps: a point with no wind has no wind after a subtraction either.
 */
export const subtractVortex = (
  grid: SteeringGrid,
  vortex: Vortex | null,
): SteeringGrid => {
  if (!vortex) return grid
  const { width, height } = grid
  const u = new Float32Array(width * height)
  const v = new Float32Array(width * height)
  for (let row = 0; row < height; row += 1) {
    const latitude = latitudeAt(grid, row)
    for (let column = 0; column < width; column += 1) {
      const index = row * width + column
      const rawU = grid.u[index]
      const rawV = grid.v[index]
      if (Number.isNaN(rawU) || Number.isNaN(rawV)) {
        u[index] = Number.NaN
        v[index] = Number.NaN
        continue
      }
      const [vortexU, vortexV] = rankineWindAt(vortex, latitude, longitudeAt(grid, column))
      u[index] = rawU - vortexU
      v[index] = rawV - vortexV
    }
  }
  return { ...grid, u, v }
}
export interface SteeringVortexLevel {
  level: number
  latitude: number
  longitude: number
  peakWindMs: number
  radiusPeakKm: number
  cyclonic: boolean
}

/** Every level fitted for one storm at one hour. */
/**
 * Where the layer refuses to draw anything, for one step.
 *
 * This has to be the centre of the circulation that was *actually removed at this step* -- the
 * fitted vortex for this step -- and not the storm's position at the start of its track, which is a
 * point that never moves. It was that, and Ragasa walks from 118.5E 20.0N to 114.0E 21.5N over its
 * six steps, so the hole in the layer sat 497 km from the storm at +24 h and 390 km from it at
 * +30 h: pinned to where the storm used to be while the 10 m animation walked away from it. A
 * reader comparing the two pictures sees the flow's centre and the storm's centre in different
 * places, which is not a thing either of them is doing.
 *
 * The widest level's centre, because the widest level has the profile that reaches furthest and so
 * the one the hole has to clear. `fallback` is the track point for this step, used only when the
 * fit is missing for it.
 */
export const exclusionCentreAt = (
  levels: SteeringVortexLevel[],
  fallback: { longitude: number; latitude: number } | null,
): { longitude: number; latitude: number } | null => {
  let widest: SteeringVortexLevel | null = null
  for (const level of levels) {
    if (!Number.isFinite(level.latitude) || !Number.isFinite(level.longitude)) continue
    if (!widest || level.radiusPeakKm > widest.radiusPeakKm) widest = level
  }
  return widest ? { longitude: widest.longitude, latitude: widest.latitude } : fallback
}

export interface SteeringVortex {
  stormId: string
  offsetHours: number
  levels: SteeringVortexLevel[]
}

/**
 * The vortices the pipeline fitted for one storm at one hour.
 *
 * Null when the run fitted none for that storm, which is the honest answer when a storm has
 * no circulation to find -- and it must stay distinguishable from an empty list, because the
 * two mean different things: "nothing was fitted" leaves the field alone, while "fitted but
 * nothing to subtract" cannot happen and would be a bug.
 */
/**
 * The fitted circulations to take out of a band, for one storm at one hour.
 *
 * Empty when the document's bands are already clean -- the pipeline removed every fitted
 * circulation before writing them, so there is nothing left to subtract and running the
 * subtraction again would carve an anticyclone where each cyclone was. Also empty when no
 * storm is selected, which is the same thing it always meant: nothing chosen, nothing taken.
 */
export const steeringLevelsFor = (
  document: SteeringDocument | null,
  offsetHours: number,
  stormId: string | null,
): SteeringVortexLevel[] => {
  if (!stormId || document?.vorticesRemoved) return []
  return steeringVorticesAt(document, offsetHours, stormId)
}

export const steeringVorticesAt = (
  document: SteeringDocument | null,
  offsetHours: number,
  stormId: string,
): SteeringVortexLevel[] => {
  const vortices = document?.vortices
  if (!Array.isArray(vortices)) return []
  const entry = vortices.find(
    (candidate) =>
      candidate?.stormId === stormId && candidate?.offsetHours === offsetHours,
  )
  const levels = entry?.levels
  if (!Array.isArray(levels)) return []
  return levels.filter(
    (level): level is SteeringVortexLevel =>
      typeof level?.level === 'number' &&
      typeof level.latitude === 'number' &&
      typeof level.longitude === 'number' &&
      typeof level.peakWindMs === 'number' &&
      typeof level.radiusPeakKm === 'number',
  )
}

/**
 * Take one storm's circulation out of a band, using the parameters the pipeline fitted.
 *
 * The pipeline fits at quarter degree and ships five numbers per level per storm. This is
 * why: on the two-degree band mean the circulation is not separable from a uniform background
 * -- measured on the real Ragasa field, the ring agreed in sign 59% of the time for the
 * 850-500 band and 37% for 850-200, against 49% for a uniform flow with no cyclone in it at
 * all. A fit made here would come back null on two bands of three and quietly leave the
 * cyclone's own spin in the picture.
 *
 * Subtracting the *mean* of the band's per-level Rankine fields is not an approximation of
 * subtracting each level and averaging. The two are the same expression: subtraction and
 * averaging commute. That is the whole reason five numbers travel instead of eight fields,
 * and there is a test in the pipeline asserting the two orders agree exactly, including
 * after the int16 quantisation the document actually uses.
 *
 * Only the levels the band is made of are subtracted. Using a level the band does not name
 * would put a circulation from a different part of the atmosphere into the residual.
 */
export const subtractVortices = (
  grid: SteeringGrid,
  bandLevels: readonly number[],
  vortices: SteeringVortexLevel[],
): SteeringGrid => {
  const relevant = vortices.filter((vortex) => bandLevels.includes(vortex.level))
  if (relevant.length === 0) return grid

  const { width, height } = grid
  const u = new Float32Array(width * height)
  const v = new Float32Array(width * height)
  for (let row = 0; row < height; row += 1) {
    const latitude = 90 - row * (180 / height)
    for (let column = 0; column < width; column += 1) {
      const index = row * width + column
      const rawU = grid.u[index]
      const rawV = grid.v[index]
      if (Number.isNaN(rawU) || Number.isNaN(rawV)) {
        u[index] = Number.NaN
        v[index] = Number.NaN
        continue
      }
      const longitude = -180 + column * (360 / width)
      let totalU = 0
      let totalV = 0
      for (const vortex of relevant) {
        const [vortexU, vortexV] = rankineWindAt(vortex, latitude, longitude)
        totalU += vortexU
        totalV += vortexV
      }
      // Divided by every level the band names, not by the levels that happened to come back
      // with a fit. A level the fitter could not see a cyclone in contributes its raw wind
      // and subtracts nothing, exactly as the pipeline's own per-level residual does, so
      // dividing by the fitted count would over-subtract every other level in proportion to
      // how many went missing.
      u[index] = rawU - totalU / bandLevels.length
      v[index] = rawV - totalV / bandLevels.length
    }
  }
  return { ...grid, u, v }
}

/**
 * The speed bands the steering lines are drawn in, in metres per second.
 *
 * Fixed rather than derived from the field. Quantile bands would always fill the available
 * range, which sounds helpful and is not: the same band would mean a different speed on the
 * next frame, so a reader comparing two hours would be comparing two encodings, and the
 * layer's whole purpose is that comparison. These numbers are where the steering flow around
 * a cyclone actually sits, so the bands mean the same thing on every run.
 *
 * A band rather than a continuous width because the material that draws a fat line takes one
 * width and one dash pattern for every line in the draw call, and this is the only way to get
 * more than one without a custom shader. It is stated in the layer's caption so the reader
 * knows the encoding is quantised.
 */
export const SPEED_BANDS_MS = [7, 13, 19] as const

/** Which band a speed falls in, as an index into one entry per band. */
export const speedBand = (metresPerSecond: number): number => {
  let band = 0
  while (band < SPEED_BANDS_MS.length && metresPerSecond >= SPEED_BANDS_MS[band]) band += 1
  return band
}