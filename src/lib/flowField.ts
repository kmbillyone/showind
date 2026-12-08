import type { SteeringGrid } from './steeringFlow'

/**
 * The outflow/inflow vector field, decoded in the browser.
 *
 * One file per level and lead time carries u and v at half a degree as int8,
 * differenced with a 2-D gradient predictor and gzipped on the wire. The reader
 * keeps the published frames as quantised bytes rather than inflating a whole run
 * to Float32 arrays: a 25-step run of one level is about 13 MB in this form,
 * against 52 MB after the conversion. An in-between field is built on demand by
 * blending the two surrounding frames in metres per second, so the layer can
 * follow the playhead without a six-hour jump. The divergence shading and the
 * streamlines are both computed from that one field, so a streamline cannot run
 * through a colour that describes a different wind.
 */

const HEADER_BYTES = 16
const MAGIC = 'WFL1'
const VERSION = 1
const FILTER_GRADIENT = 1
const COMPONENTS = 2

/**
 * How finely the flow layer follows the playhead.
 *
 * The published wind is six-hourly, but the timeline moves in tenths of an hour and the
 * 10 m wind follows it continuously. The layer therefore advances on the timeline's own
 * step, blending the two surrounding published fields: the colours and the streamlines
 * cannot lag a playhead that has already moved. The viewport sampler is cached per
 * published endpoint, so an in-between step only re-blends values rather than resampling
 * the field.
 */
export const FLOW_INTERPOLATION_STEP_HOURS = 0.1

/** The timeline clock the flow layer draws at. */
export const flowOffsetForTimeline = (offsetHours: number): number => {
  if (!Number.isFinite(offsetHours)) return offsetHours
  return (
    Math.max(
      0,
      Math.round(offsetHours / FLOW_INTERPOLATION_STEP_HOURS) *
        FLOW_INTERPOLATION_STEP_HOURS,
    )
  )
}

/** The two published steps around a timeline offset, and where between them it sits. */
export interface FlowTimePair {
  lower: number
  upper: number
  alpha: number
}

/**
 * Bracket an offset between the published flow steps.
 *
 * The steps are not assumed to be evenly spaced: the document says where they are. Before
 * the first and after the last the pair collapses onto the end step, so a playhead at the
 * edge of the run draws the nearest real field rather than nothing.
 */
export const flowTimePair = (
  offsets: readonly number[],
  offsetHours: number,
): FlowTimePair | null => {
  if (!Number.isFinite(offsetHours)) return null
  const steps = offsets.filter((value) => Number.isFinite(value)).slice().sort((a, b) => a - b)
  if (steps.length === 0) return null
  const first = steps[0]
  const last = steps[steps.length - 1]
  if (offsetHours <= first) return { lower: first, upper: first, alpha: 0 }
  if (offsetHours >= last) return { lower: last, upper: last, alpha: 0 }
  let index = 1
  while (index < steps.length && steps[index] < offsetHours) index += 1
  const lower = steps[index - 1]
  const upper = steps[index]
  const span = upper - lower
  const alpha = span > 0 ? (offsetHours - lower) / span : 0
  // A playhead exactly on a published step is that step, not the end of a blend. Keeping
  // the pair collapsed means every consumer can treat alpha 0 as "one field" without a
  // special case for which endpoint alpha 1 would have meant.
  if (alpha >= 1) return { lower: upper, upper, alpha: 0 }
  return { lower, upper, alpha }
}

export interface FlowDocument {
  runTime?: string
  grid?: {
    width: number
    height: number
    resolutionDegrees: number
    bounds?: { west: number; south: number; east: number; north: number }
  }
  /** Metres per second per int8 count. */
  scale?: number
  fieldEncoding?: {
    type?: string
    bytesPerValue?: number
    filter?: string
    order?: string[]
    gapValue?: number
  }
  levels?: number[]
  offsets?: number[]
  leadTimes?: {
    offsetHours: number
    validTime?: string
    files?: Record<string, string>
  }[]
}

export interface FlowGrid {
  width: number
  height: number
  resolutionDegrees: number
  /**
   * Quantised counts for a published frame, or metres per second for an in-between
   * field. The latter carries `scale: 1` and `missing: NaN`; the rest of the reader
   * treats both the same way.
   */
  u: Int8Array | Float32Array
  v: Int8Array | Float32Array
  scale: number
  missing: number
}

const decodeComponent = (
  payload: Uint8Array,
  offset: number,
  width: number,
  height: number,
): Int8Array => {
  const values = new Int8Array(width * height)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const index = row * width + column
      let predictor = 0
      if (row > 0 && column > 0) {
        predictor =
          values[index - 1] + values[index - width] - values[index - width - 1]
      } else if (column > 0) {
        predictor = values[index - 1]
      } else if (row > 0) {
        predictor = values[index - width]
      }
      const raw = (payload[offset + index] + predictor) & 0xff
      values[index] = raw > 127 ? raw - 256 : raw
    }
  }
  return values
}

/**
 * Decode one lead time's file.
 *
 * The document states the grid and the scale, but the file repeats them in its
 * header. A reader that decoded the wrong width would draw a plausible field on
 * the wrong geometry; comparing the two is what turns that into a failed decode
 * instead.
 */
export const decodeFlowFields = (
  buffer: ArrayBuffer,
  document: FlowDocument | null,
): FlowGrid | null => {
  const grid = document?.grid
  if (!grid || !Number.isInteger(grid.width) || !Number.isInteger(grid.height)) return null
  if (!(grid.width > 0) || !(grid.height > 0)) return null
  if (typeof grid.resolutionDegrees !== 'number' || !(grid.resolutionDegrees > 0)) return null
  const encoding = document?.fieldEncoding
  if (!encoding || encoding.type !== 'int8' || encoding.filter !== 'gradient8') return null
  if (encoding.bytesPerValue !== 1) return null
  if (
    !Array.isArray(encoding.order) ||
    encoding.order[0] !== 'u' ||
    encoding.order[1] !== 'v'
  ) {
    return null
  }
  if (buffer.byteLength < HEADER_BYTES) return null

  const view = new DataView(buffer)
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  )
  if (magic !== MAGIC) return null
  if (view.getUint8(4) !== VERSION) return null
  if (view.getUint8(5) !== FILTER_GRADIENT) return null
  if (view.getUint8(6) !== COMPONENTS) return null
  const width = view.getUint16(8, true)
  const height = view.getUint16(10, true)
  const scale = view.getFloat32(12, true)
  if (width !== grid.width || height !== grid.height) return null
  if (!(scale > 0)) return null
  const documentScale =
    typeof document?.scale === 'number' && document.scale > 0 ? document.scale : scale
  if (Math.abs(documentScale - scale) > 1e-6) return null

  const count = width * height
  if (buffer.byteLength !== HEADER_BYTES + count * 2) return null
  const payload = new Uint8Array(buffer, HEADER_BYTES)
  const missing =
    typeof encoding.gapValue === 'number' ? encoding.gapValue : -128
  return {
    width,
    height,
    resolutionDegrees: grid.resolutionDegrees,
    u: decodeComponent(payload, 0, width, height),
    v: decodeComponent(payload, count, width, height),
    scale,
    missing,
  }
}

const floatCache = new WeakMap<FlowGrid, SteeringGrid>()

/** The same field as Float32, for the streamline tracer which predates int8. */
export const flowGridToFloat = (grid: FlowGrid): SteeringGrid => {
  // An interpolated field is already in metres per second; handing the arrays through
  // rather than copying them keeps the frame's two consumers -- lines and shading --
  // reading the same numbers.
  if (grid.scale === 1 && grid.u instanceof Float32Array && grid.v instanceof Float32Array) {
    return {
      width: grid.width,
      height: grid.height,
      resolutionDegrees: grid.resolutionDegrees,
      u: grid.u,
      v: grid.v,
    }
  }
  const cached = floatCache.get(grid)
  if (cached) return cached
  const count = grid.width * grid.height
  const u = new Float32Array(count)
  const v = new Float32Array(count)
  const missing = (raw: number) => raw === grid.missing || Number.isNaN(raw)
  for (let index = 0; index < count; index += 1) {
    const rawU = grid.u[index]
    const rawV = grid.v[index]
    u[index] = missing(rawU) ? Number.NaN : rawU * grid.scale
    v[index] = missing(rawV) ? Number.NaN : rawV * grid.scale
  }
  const floatGrid = {
    width: grid.width,
    height: grid.height,
    resolutionDegrees: grid.resolutionDegrees,
    u,
    v,
  }
  floatCache.set(grid, floatGrid)
  return floatGrid
}

/**
 * Blend two published fields into the field at `alpha` of the way from one to the next.
 *
 * The wind is interpolated in metres per second, not in int8 counts, so the result has
 * no second quantisation step. A cell that is missing in one frame takes the other
 * frame's value rather than becoming a hole; only a cell missing from both stays missing.
 * That keeps a small data gap from turning into a hard-edged blank that travels as the
 * timeline moves.
 */
export const blendFlowGrids = (
  lower: FlowGrid,
  upper: FlowGrid,
  alpha: number,
): FlowGrid | null => {
  if (lower.width !== upper.width || lower.height !== upper.height) return null
  if (lower.resolutionDegrees !== upper.resolutionDegrees) return null
  const t = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 0))
  if (t <= 0) return lower
  if (t >= 1) return upper
  const a = flowGridToFloat(lower)
  const b = flowGridToFloat(upper)
  const count = a.u.length
  const u = new Float32Array(count)
  const v = new Float32Array(count)
  for (let index = 0; index < count; index += 1) {
    const au = a.u[index]
    const bu = b.u[index]
    const av = a.v[index]
    const bv = b.v[index]
    u[index] = Number.isFinite(au) && Number.isFinite(bu)
      ? au + (bu - au) * t
      : Number.isFinite(au) ? au : bu
    v[index] = Number.isFinite(av) && Number.isFinite(bv)
      ? av + (bv - av) * t
      : Number.isFinite(av) ? av : bv
  }
  return {
    width: a.width,
    height: a.height,
    resolutionDegrees: a.resolutionDegrees,
    u,
    v,
    scale: 1,
    missing: Number.NaN,
  }
}

const EARTH_RADIUS_M = 6_371_000
const DEG_TO_RAD = Math.PI / 180

/**
 * The smoothed wind field used for divergence, cached for the few frames the
 * map can show at once.
 *
 * The visible field is sampled analytically at each screen pixel, so there is
 * no intermediate divergence raster to leave a half-degree grid on the shading.
 * The wind itself is still smoothed once: the bytes are quantised to 1 m/s, and
 * differentiating them directly amplifies the quantisation more than it adds
 * signal. The streamlines keep the unsmoothed wind.
 */
const SMOOTHED_FLOW_CACHE_SIZE = 3
const smoothedFlowFields = new Map<FlowGrid, SteeringGrid>()

/**
 * Catmull-Rom weights for one axis.
 *
 * Bicubic rather than bilinear: bilinear is only C0, so its gradient jumps at
 * each cell edge. The cubic is C1, which is what lets the divergence be read as
 * a derivative rather than as a difference between four flat cells.
 */
const cubic = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3
  const b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3
  const c = -0.5 * p0 + 0.5 * p2
  return ((a * t + b) * t + c) * t + p1
}

/** The derivative of the same cubic, in grid cells. */
const cubicDerivative = (
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number,
): number => {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3
  const b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3
  const c = -0.5 * p0 + 0.5 * p2
  return (3 * a * t + 2 * b) * t + c
}

/**
 * Scratch space for one component sample.
 *
 * The viewport sampler calls this about a million times for one frame. Allocating a
 * four-element array per call was measurable on its own, so the stencil and the
 * row values are reused. The sampler is synchronous, which is what makes one
 * buffer safe.
 */
const componentRows = new Int32Array(4)
const componentColumns = new Int32Array(4)
const componentValues = new Float64Array(4)
const componentDerivatives = new Float64Array(4)
let componentValue = Number.NaN
let componentDx = Number.NaN
let componentDy = Number.NaN

/**
 * One bicubic sample of a component, plus the derivative the divergence needs.
 *
 * `axis` is 'x' for u (a zonal derivative) and 'y' for v (a meridional one).
 * The 4x4 stencil is read once; missing cells make the whole sample missing, so
 * a genuine data gap stays a gap instead of becoming a halo.
 */
const sampleComponent = (
  values: Float32Array,
  width: number,
  height: number,
  columnF: number,
  rowF: number,
  axis: 'x' | 'y',
): void => {
  const column0 = Math.floor(columnF)
  const row0 = Math.floor(rowF)
  const fx = columnF - column0
  const fy = rowF - row0
  const wrap = (column: number) => ((column % width) + width) % width
  const clampRow = (row: number) => Math.min(height - 1, Math.max(0, row))
  componentColumns[0] = wrap(column0 - 1)
  componentColumns[1] = wrap(column0)
  componentColumns[2] = wrap(column0 + 1)
  componentColumns[3] = wrap(column0 + 2)
  componentRows[0] = clampRow(row0 - 1)
  componentRows[1] = row0
  componentRows[2] = clampRow(row0 + 1)
  componentRows[3] = clampRow(row0 + 2)

  for (let index = 0; index < 4; index += 1) {
    const base = componentRows[index] * width
    const p0 = values[base + componentColumns[0]]
    const p1 = values[base + componentColumns[1]]
    const p2 = values[base + componentColumns[2]]
    const p3 = values[base + componentColumns[3]]
    if (
      !Number.isFinite(p0) ||
      !Number.isFinite(p1) ||
      !Number.isFinite(p2) ||
      !Number.isFinite(p3)
    ) {
      componentValue = Number.NaN
      componentDx = Number.NaN
      componentDy = Number.NaN
      return
    }
    componentValues[index] = cubic(p0, p1, p2, p3, fx)
    if (axis === 'x') {
      componentDerivatives[index] = cubicDerivative(p0, p1, p2, p3, fx)
    }
  }
  componentValue = cubic(
    componentValues[0],
    componentValues[1],
    componentValues[2],
    componentValues[3],
    fy,
  )
  if (axis === 'x') {
    componentDx = cubic(
      componentDerivatives[0],
      componentDerivatives[1],
      componentDerivatives[2],
      componentDerivatives[3],
      fy,
    )
    componentDy = Number.NaN
  } else {
    componentDx = Number.NaN
    componentDy = cubicDerivative(
      componentValues[0],
      componentValues[1],
      componentValues[2],
      componentValues[3],
      fy,
    )
  }
}

/**
 * Divergence at one point, in 10^-6 s^-1, from the bicubic wind field.
 *
 * Spherical divergence of the interpolated u/v, not a difference of four
 * quantised bytes. The poles are masked because `1 / cos(latitude)` diverges
 * there and nothing the layer is for lives above 84 degrees.
 */
const divergenceAt = (
  field: SteeringGrid,
  longitude: number,
  latitude: number,
): number => {
  if (Math.abs(latitude) > 84) return Number.NaN
  const { width, height } = field
  const stepX = 360 / width
  const stepY = 180 / height
  const columnF = ((((longitude + 180) % 360) + 360) % 360) / stepX
  const rowF = (90 - latitude) / stepY
  if (!(rowF >= 0) || rowF > height - 1) return Number.NaN

  sampleComponent(field.u, width, height, columnF, rowF, 'x')
  const uValue = componentValue
  const duDx = componentDx
  sampleComponent(field.v, width, height, columnF, rowF, 'y')
  const vValue = componentValue
  const dvDy = componentDy
  if (
    !Number.isFinite(uValue) ||
    !Number.isFinite(duDx) ||
    !Number.isFinite(vValue) ||
    !Number.isFinite(dvDy)
  ) {
    return Number.NaN
  }

  const phi = latitude * DEG_TO_RAD
  const cosLat = Math.cos(phi)
  if (!(cosLat > 1e-6)) return Number.NaN
  const duDlon = duDx / stepX / DEG_TO_RAD
  // Row index grows southward, so a positive d(v)/d(row) is a negative d(v)/dlat.
  const dvDlat = -dvDy / stepY / DEG_TO_RAD
  return (
    ((duDlon + cosLat * dvDlat - vValue * Math.sin(phi)) /
      (EARTH_RADIUS_M * cosLat)) *
    1e6
  )
}

/**
 * An isotropic Gaussian pass over one wind component.
 *
 * The bytes are quantised to 1 m/s. Differentiating that is noisier than the
 * divergence signal itself, so the wind is smoothed before the derivative.
 * A separable 3x3 binomial was tried first; its square support left a faint
 * axis-aligned footprint that the derivative turned into short stair steps at
 * the edge of a divergence patch. A radial Gaussian has no preferred axis. The
 * streamlines keep the unsmoothed wind, because the direction and speed of the
 * published (or blended) wind are what they are meant to show.
 */
const GAUSSIAN_RADIUS = 4
const GAUSSIAN_SIGMA = 2
const GAUSSIAN_KERNEL: number[] = (() => {
  const kernel: number[] = []
  let total = 0
  for (let offset = -GAUSSIAN_RADIUS; offset <= GAUSSIAN_RADIUS; offset += 1) {
    const weight = Math.exp(-(offset * offset) / (2 * GAUSSIAN_SIGMA * GAUSSIAN_SIGMA))
    kernel.push(weight)
    total += weight
  }
  return kernel.map((weight) => weight / total)
})()

const smoothComponent = (
  values: Float32Array,
  width: number,
  height: number,
): Float32Array => {
  // A Gaussian is separable, so the 9x9 kernel is two 9-tap passes rather than
  // eighty-one lookups per cell.
  const horizontal = new Float32Array(values.length)
  for (let row = 0; row < height; row += 1) {
    const start = row * width
    for (let column = 0; column < width; column += 1) {
      let total = 0
      let weight = 0
      for (let offset = -GAUSSIAN_RADIUS; offset <= GAUSSIAN_RADIUS; offset += 1) {
        const sourceColumn = ((column + offset) % width + width) % width
        const value = values[start + sourceColumn]
        if (!Number.isFinite(value)) continue
        const tap = GAUSSIAN_KERNEL[offset + GAUSSIAN_RADIUS]
        total += value * tap
        weight += tap
      }
      horizontal[start + column] = weight ? total / weight : Number.NaN
    }
  }
  const smoothed = new Float32Array(values.length)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      let total = 0
      let weight = 0
      for (let offset = -GAUSSIAN_RADIUS; offset <= GAUSSIAN_RADIUS; offset += 1) {
        const sourceRow = Math.min(height - 1, Math.max(0, row + offset))
        const value = horizontal[sourceRow * width + column]
        if (!Number.isFinite(value)) continue
        const tap = GAUSSIAN_KERNEL[offset + GAUSSIAN_RADIUS]
        total += value * tap
        weight += tap
      }
      smoothed[row * width + column] = weight ? total / weight : Number.NaN
    }
  }
  return smoothed
}

/**
 * The smoothed wind field a divergence sample is read from.
 *
 * Built once per published step and cached for the few frames the map can show
 * at once. It is only the shading's wind: the streamlines keep the unsmoothed
 * field, so a line still points where the model's wind points. Smoothing one
 * copy before differentiating it is what stops quantisation steps becoming
 * visible grid squares; it does not move the line the reader sees.
 */
const divergenceWind = (grid: FlowGrid): SteeringGrid => {
  const cached = smoothedFlowFields.get(grid)
  if (cached) return cached

  const raw = flowGridToFloat(grid)
  const field: SteeringGrid = {
    width: raw.width,
    height: raw.height,
    resolutionDegrees: raw.resolutionDegrees,
    u: smoothComponent(raw.u, raw.width, raw.height),
    v: smoothComponent(raw.v, raw.width, raw.height),
  }
  smoothedFlowFields.set(grid, field)
  while (smoothedFlowFields.size > SMOOTHED_FLOW_CACHE_SIZE) {
    const oldest = smoothedFlowFields.keys().next().value as FlowGrid | undefined
    if (oldest === undefined) break
    smoothedFlowFields.delete(oldest)
  }
  return field
}

/**
 * Divergence at one point, in 10^-6 s^-1.
 *
 * This is the sampler the viewport shading and the probe both use. It reads the
 * bicubic wind field directly, so there is no divergence raster at a fixed
 * resolution to show its own grid when the reader zooms in.
 *
 * The last grid is held so a viewport's million samples do not each perform a
 * cache lookup; the caller paints one hour at a time.
 */
let sampledGrid: FlowGrid | null = null
let sampledField: SteeringGrid | null = null

export const sampleFlowDivergence = (
  grid: FlowGrid,
  longitude: number,
  latitude: number,
): number => {
  if (grid !== sampledGrid) {
    sampledGrid = grid
    sampledField = divergenceWind(grid)
  }
  return sampledField ? divergenceAt(sampledField, longitude, latitude) : Number.NaN
}

/**
 * Divergence at one point from the wind interpolated between two published steps.
 *
 * Divergence is linear in u and v, so the divergence of the blended wind is the blend of
 * the two divergences at the same point. Each endpoint is smoothed separately (the
 * smoothing is cached per published grid); blending the results avoids smoothing a new
 * grid on every playhead tick. A missing endpoint falls back to the other one.
 */
export const sampleFlowDivergenceBetween = (
  lower: FlowGrid,
  upper: FlowGrid,
  alpha: number,
  longitude: number,
  latitude: number,
): number => {
  const t = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 0))
  if (t <= 0) return sampleFlowDivergence(lower, longitude, latitude)
  const upperValue = sampleFlowDivergence(upper, longitude, latitude)
  if (t >= 1) return upperValue
  const lowerValue = sampleFlowDivergence(lower, longitude, latitude)
  if (Number.isFinite(lowerValue) && Number.isFinite(upperValue)) {
    return lowerValue + (upperValue - lowerValue) * t
  }
  return Number.isFinite(lowerValue) ? lowerValue : upperValue
}


/** The half-degree grid a document describes, for tests and callers without a file. */
export const flowGridShape = (
  document: FlowDocument | null,
): { width: number; height: number; resolutionDegrees: number } | null => {
  const grid = document?.grid
  if (!grid) return null
  if (!Number.isInteger(grid.width) || !Number.isInteger(grid.height)) return null
  if (!(grid.width > 0) || !(grid.height > 0)) return null
  if (!(grid.resolutionDegrees > 0)) return null
  return {
    width: grid.width,
    height: grid.height,
    resolutionDegrees: grid.resolutionDegrees,
  }
}


