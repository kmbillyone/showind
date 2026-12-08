import * as THREE from 'three/webgpu'
import type { BackendMode, MapViewport, ParticleStats, WindVector } from '../types/weather'
import { SteeringLines } from './steeringLines'
import type { ContourBand } from './steeringLines'

export interface WindParticleRendererOptions {
  canvas: HTMLCanvasElement
  maxParticles: number
  sampleWind: (longitude: number, latitude: number, offsetHours: number) => WindVector
  getForecastOffset: () => number
  forceWebGL?: boolean
  forceWebGPU?: boolean
  frameOffsets?: number[]
  onStats?: (stats: ParticleStats) => void
  onError?: (message: string) => void
}

const ACTIVE = 0
const RETIRING = 1
const DORMANT = 2
const TAU = Math.PI * 2
const MIN_PARTICLES = 1000
const MAX_PARTICLES = 24000
// Target particle count at 100%. Absolute rather than derived from screen area
// or the backend ceiling, so the field looks the same on WebGPU and WebGL2.
// Override for tuning with ?density=<count>, mirroring ?renderer=<backend>.
const DEFAULT_PARTICLE_COUNT = 5000
// A world area below this means the camera had not settled when the viewport
// was first measured; treating it as the zoom reference would make every later
// zoom-out retirement wildly wrong.
const MIN_REFERENCE_WORLD_AREA = 0.0001
const FADE_SECONDS = 0.65
const DEFAULT_PARTICLE_LIFETIME_SECONDS = 18
const MINIMUM_PARTICLE_LIFETIME_SECONDS = 1
const MAXIMUM_PARTICLE_LIFETIME_SECONDS = 30
const KMH_PER_METER_PER_SECOND = 3.6
const SPEED_FADE_FULL_KMH = 63
const MINIMUM_SPEED_ALPHA = 0
const MAXIMUM_CALM_THRESHOLD_KMH = 40
const SPEED_ALPHA_SMOOTHING_SECONDS = 0.2
const PARTICLE_MOTION_SCALE = 0.00012
const MAX_FRAME_DELTA_SECONDS = 0.25
const DEFAULT_TRAIL_SAMPLE_SECONDS = 0.05
// Length and smoothness are separate axes. Trail length is
// TRAIL_SEGMENTS * trailSampleSeconds, so length is bought by adding segments
// rather than by stretching the sampling interval: a long interval makes each
// segment a long straight chord, which shows up as visible facets wherever the
// flow curves tightly, i.e. right at a cyclone centre. Sixteen short segments
// keep the trail long while each chord stays around a pixel at zoom 3.
export const MIN_TRAIL_SAMPLE_SECONDS = 0.02
export const MAX_TRAIL_SAMPLE_SECONDS = 0.12
export const MIN_TRAIL_FALLOFF = 1
export const MAX_TRAIL_FALLOFF = 4
export const DEFAULT_TRAIL_FALLOFF = 2
const TRAIL_POINTS = 17
const TRAIL_SEGMENTS = TRAIL_POINTS - 1
export const TRAIL_SEGMENT_COUNT = TRAIL_SEGMENTS
// Trail width in screen pixels. Lines are one pixel everywhere WebGL and WebGPU run --
// wide lines are ignored -- so width comes from ribbon triangles, not from a line width.
// Two pixels reads as a trail rather than a hairline without turning the field to felt;
// override for tuning with ?trailwidth=<pixels>, mirroring ?density=<count>.
export const DEFAULT_TRAIL_WIDTH_PX = 2
export const MIN_TRAIL_WIDTH_PX = 1
export const MAX_TRAIL_WIDTH_PX = 8

/**
 * Screen pixels to world units on each axis, from the orthographic frustum.
 *
 * Absolute values: the frustum is Y-inverted here (world y=0 is north, so north comes
 * out numerically below south), and a signed height would go through max() as ~zero --
 * which is precisely a bug that was shipped: vertical offsets collapsed, so horizontal
 * trails rendered hairline-thin while vertical ones were correct. Sign is orientation,
 * not size.
 */
export function frustumWorldPerPixel(
  left: number,
  right: number,
  top: number,
  bottom: number,
  cssWidthPx: number,
  cssHeightPx: number,
): { x: number; y: number } {
  return {
    x: Math.abs(right - left) / Math.max(1, cssWidthPx),
    y: Math.abs(top - bottom) / Math.max(1, cssHeightPx),
  }
}

/**
 * A trail centreline point, longitudes already unwrapped along the strip.
 */
export interface RibbonCenterPoint {
  x: number
  y: number
}

/**
 * Index buffer for ribbon strips: two triangles per segment, one strip per particle.
 *
 * Static for the life of the geometry: particle slots never move, so the index never
 * changes and only positions and colors upload per frame. Winding is consistent so a
 * single-sided material would do, but DoubleSide is used anyway because a degenerate
 * segment can momentarily flip a triangle and a missing triangle reads as a hole.
 */
export function buildRibbonIndices(particleSlots: number, segments: number): Uint32Array {
  const indices = new Uint32Array(particleSlots * segments * 6)
  for (let slot = 0; slot < particleSlots; slot += 1) {
    const first = slot * (segments + 1) * 2
    const at = slot * segments * 6
    for (let segment = 0; segment < segments; segment += 1) {
      const a = first + segment * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      indices[at + segment * 6] = a
      indices[at + segment * 6 + 1] = b
      indices[at + segment * 6 + 2] = c
      indices[at + segment * 6 + 3] = b
      indices[at + segment * 6 + 4] = d
      indices[at + segment * 6 + 5] = c
    }
  }
  return indices
}

/**
 * Emit one particle's ribbon: two vertices per centreline point, averaged joint normals.
 *
 * Directions are averaged across each joint rather than taken per segment, so consecutive
 * quads share their edge vertices exactly and the strip is watertight with no notches.
 * The normals are unit bevel normals -- constant offset, never a miter length -- so the
 * width cannot spike on a hairpin no matter what the flow does. A zero-length direction
 * (a particle that has not moved yet) falls back to horizontal rather than NaN.
 *
 * Width is in screen pixels via world-per-pixel on each axis, so the trail reads the same
 * thickness on hidpi as on 1x and at any zoom. Colors carry the per-point alpha; the
 * caller owns the fade ramp.
 */
export function emitTrailRibbon(
  points: ReadonlyArray<RibbonCenterPoint>,
  widthPx: number,
  worldPerPixelX: number,
  worldPerPixelY: number,
  positions: Float32Array,
  colors: Float32Array,
  vertexBase: number,
  color: { r: number; g: number; b: number },
  alphas: ArrayLike<number>,
): void {
  const count = points.length
  const half = Math.max(0, widthPx) / 2
  let previousNX = 1
  let previousNY = 0
  for (let index = 0; index < count; index += 1) {
    const before = points[Math.max(0, index - 1)]
    const after = points[Math.min(count - 1, index + 1)]
    const dx = (after.x - before.x) / Math.max(1e-9, worldPerPixelX)
    const dy = (after.y - before.y) / Math.max(1e-9, worldPerPixelY)
    const length = Math.hypot(dx, dy)
    let nx: number
    let ny: number
    if (length > 1e-9) {
      nx = -dy / length
      ny = dx / length
      previousNX = nx
      previousNY = ny
    } else {
      nx = previousNX
      ny = previousNY
    }
    const point = points[index]
    const alpha = alphas[index] ?? 0
    const vertex = vertexBase + index * 2
    const px = vertex * 3
    const ox = nx * half * worldPerPixelX
    const oy = ny * half * worldPerPixelY
    positions[px] = point.x - ox
    positions[px + 1] = point.y - oy
    positions[px + 2] = 0
    positions[px + 3] = point.x + ox
    positions[px + 4] = point.y + oy
    positions[px + 5] = 0
    const cx = vertex * 3
    colors[cx] = color.r * alpha
    colors[cx + 1] = color.g * alpha
    colors[cx + 2] = color.b * alpha
    colors[cx + 3] = color.r * alpha
    colors[cx + 4] = color.g * alpha
    colors[cx + 5] = color.b * alpha
  }
}

const clampNumber = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value))

/**
 * The trail width to open at, from the URL or from the default.
 *
 * An absent parameter is a default and not a number. `Number(null)` is 0 and
 * `Number.isFinite(0)` is true, so asking `params.get` and testing the result gave an
 * absent parameter the *narrowest* width the renderer allows rather than the chosen one:
 * every reader without `?trailwidth=` in the URL got a one-pixel hairline, and the default
 * of two applied to nobody. A width is also not a zero, so a value of zero is a mistake
 * rather than a request for no trail at all.
 */
export const trailWidthFromParams = (params: URLSearchParams): number => {
  const requested = params.get('trailwidth')
  if (requested === null) return DEFAULT_TRAIL_WIDTH_PX
  const pixels = Number(requested)
  if (!Number.isFinite(pixels) || pixels <= 0) return DEFAULT_TRAIL_WIDTH_PX
  return clampNumber(pixels, MIN_TRAIL_WIDTH_PX, MAX_TRAIL_WIDTH_PX)
}

/**
 * Fold a longitude into the world copy the reader is looking at.
 *
 * Wrapping into [0,1] is what a particle wants when the camera is looking at [0,1] and
 * exactly wrong when it is not: the camera window is `longitudeToWorld` of the map bounds,
 * so it runs from `west` to `west + span` with `west` in [0,1) and an east edge that may sit
 * past 1, and a particle folded back into [0,1] is teleported off the left of a viewport
 * that is showing 180E and beyond. That is the half of the map east of the antimeridian
 * where the wind animation stops, and it comes back when the reader pans far enough east
 * for the camera to land inside [0,1) again.
 *
 * Wrapping into the copy the viewport occupies keeps every particle inside the window no
 * matter which one that is, which is the only place a particle can usefully be.
 */
export const wrapIntoWorldCopy = (x: number, west: number): number => {
  const offset = x - west
  return offset - Math.floor(offset) + west
}

const seededRandom = (seed: number) => {
  let value = seed >>> 0
  return () => {
    value += 0x6d2b79f5
    let result = value
    result = Math.imul(result ^ (result >>> 15), result | 1)
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61)
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296
  }
}

// The signed difference between two world x values, taking the short way round the
// world. A plain subtraction is wrong across the seam: two samples either side of the
// antimeridian differ by nearly 1 rather than by the few thousandths the particle
// actually moved, so anything that interpolates between them has to unwrap first.
//
// Every place that compares or blends two world x values goes through this, rather
// than repeating a 0.5 test, because the interpolation and the per-vertex unwrap have
// to agree. When they disagreed the interpolated point landed mid-map while the
// particle stayed at the seam, and the segment between them was drawn as a
// 179-degree line straight across the map.
//
// The 0.5 is not a tuned constant. It is the point past which a displacement is
// shorter the other way round, and a trail sample cannot travel half the world: at
// the fastest wind and the largest sample interval one sample moves about 0.004 of
// the world, so the two cases are never in danger of being confused.
const shortestWrapDelta = (delta: number) => {
  let wrapped = delta
  if (wrapped > 0.5) wrapped -= 1
  if (wrapped < -0.5) wrapped += 1
  return wrapped
}

// A point partway along the trail between two recorded samples, taking the short way
// round. A particle that has just crossed the antimeridian has a newest sample near 0
// and an older one near 1; blending those the long way spends the whole interval
// crossing the map rather than the seam, which is what drew a bright horizontal line
// across the view every time one particle did.
export const interpolateTrailPoint = (
  older: { x: number; y: number },
  newer: { x: number; y: number },
  fraction: number,
) => ({
  x: older.x + shortestWrapDelta(newer.x - older.x) * fraction,
  y: older.y + (newer.y - older.y) * fraction,
})

// Where to draw the far end of a segment, given where the near end is. This is the
// same rule as the interpolation, kept as a separate function so the two can be
// checked against each other: if they ever disagree the same artefact comes back.
export const trailSegmentX = (firstX: number, secondX: number) =>
  firstX + shortestWrapDelta(secondX - firstX)

// Whether a wind sample is usable. A frame with holes makes the sampler return NaN
// rather than zero, and integrating that would put NaN into the position buffer and
// from there into the whole trail history. What a NaN vertex draws is undefined and
// differs between the WebGPU and WebGL2 backends, so the sample is refused here
// instead of being carried forward.
export const isFiniteWind = (wind: { u: number; v: number }) =>
  Number.isFinite(wind.u) && Number.isFinite(wind.v)

const worldToLongitude = (world: number) => world * 360 - 180
const worldToLatitude = (world: number) => {
  const normalized = clampNumber(world, 0.0001, 0.9999)
  const mercator = TAU * (0.5 - normalized)
  return (180 / Math.PI) * Math.atan(Math.sinh(mercator))
}

const hasWebGPU = async () => {
  const gpu = (navigator as Navigator & {
    gpu?: {
      requestAdapter: (options?: unknown) => Promise<{
        isFallbackAdapter?: boolean
        info?: {
          vendor?: string
          architecture?: string
          device?: string
          description?: string
        }
      } | null>
    }
  }).gpu
  if (!gpu) return false
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) return false
    const description = [
      adapter.info?.vendor,
      adapter.info?.architecture,
      adapter.info?.device,
      adapter.info?.description,
    ].filter(Boolean).join(' ')
    const fallbackAdapter = (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter === true
    return !fallbackAdapter && !/swiftshader|llvmpipe|lavapipe|software/i.test(description)
  } catch {
    return false
  }
}

const TRAIL_COLOR = { r: 1, g: 1, b: 1 }
// Comet ramp along each trail, where t is 0 at the leading vertex and 1 at the
// tail. The head is pushed above 1 so additive blending saturates it to a solid
// white core: at the default 0.82 opacity the material alpha is 0.656, so 1.5
// lands the head at roughly full opacity while still responding to the opacity
// control.
//
// The ramp is a mix of two profiles. The head profile is the steep, user-adjustable
// part: it drops quickly just behind the particle. The linear tail profile is fixed,
// so moving the falloff slider changes how fast the head gives way, not how long the
// comet is. A single exponent made the whole trail shrink as the control rose, which
// made a high falloff look like a short stub rather than a bright head with a long
// transparent wake.
// Precomputed into a ramp table because it is read twice per segment per particle
// every frame.
const TRAIL_HEAD_BOOST = 1.5
// The head is a power falloff, then a fixed linear tail carries the wake to zero.
// The two URL parameters below expose the two parts of that curve for visual tuning.
export const MIN_TRAIL_HEAD_GAIN = 1
export const MAX_TRAIL_HEAD_GAIN = 12
export const DEFAULT_TRAIL_HEAD_GAIN = 4
export const MIN_TRAIL_TAIL_SHARE = 0
export const MAX_TRAIL_TAIL_SHARE = 0.5
export const DEFAULT_TRAIL_TAIL_SHARE = 0.12
export const buildTrailRamp = (
  falloff: number,
  headGain: number = DEFAULT_TRAIL_HEAD_GAIN,
  tailShare: number = DEFAULT_TRAIL_TAIL_SHARE,
) => {
  const ramp = new Float32Array(TRAIL_SEGMENTS + 1)
  const exponent = falloff * headGain
  for (let index = 0; index <= TRAIL_SEGMENTS; index += 1) {
    const t = index / TRAIL_SEGMENTS
    const head = Math.pow(1 - t, exponent)
    const tail = 1 - t
    ramp[index] = TRAIL_HEAD_BOOST * ((1 - tailShare) * head + tailShare * tail)
  }
  return ramp
}

/**
 * Curve-shape overrides for trying a trail in the browser.
 *
 * `trailhead` multiplies the falloff exponent: higher values make the bright head
 * give way sooner. `trailtail` is the share carried by the linear tail; lower values
 * make the whole wake fainter, but it still reaches zero at the same point.
 */
export const trailCurveFromParams = (params: URLSearchParams) => {
  const read = (name: string, fallback: number) => {
    const raw = params.get(name)
    if (raw === null || raw.trim() === '') return fallback
    const value = Number(raw)
    return Number.isFinite(value) ? value : fallback
  }
  const headGain = read('trailhead', DEFAULT_TRAIL_HEAD_GAIN)
  const tailShare = read('trailtail', DEFAULT_TRAIL_TAIL_SHARE)
  return {
    headGain:
      headGain > 0 ? clampNumber(headGain, MIN_TRAIL_HEAD_GAIN, MAX_TRAIL_HEAD_GAIN) : DEFAULT_TRAIL_HEAD_GAIN,
    tailShare:
      tailShare >= 0 ? clampNumber(tailShare, MIN_TRAIL_TAIL_SHARE, MAX_TRAIL_TAIL_SHARE) : DEFAULT_TRAIL_TAIL_SHARE,
  }
}

export class WindParticleRenderer {
  private readonly canvas: HTMLCanvasElement
  private readonly maxParticles: number
  private readonly sampleWind: WindParticleRendererOptions['sampleWind']
  private readonly getForecastOffset: WindParticleRendererOptions['getForecastOffset']
  private readonly forceWebGL: boolean
  private readonly forceWebGPU: boolean
  private readonly onStats?: WindParticleRendererOptions['onStats']
  private readonly onError?: WindParticleRendererOptions['onError']
  private readonly positions: Float32Array
  private readonly history: Float32Array
  private readonly ages: Float32Array
  private readonly life: Float32Array
  private readonly states: Uint8Array
  private readonly retireAge: Float32Array
  private readonly trailTimers: Float32Array
  private trailSampleSeconds = DEFAULT_TRAIL_SAMPLE_SECONDS
  private trailFalloff = DEFAULT_TRAIL_FALLOFF
  private trailHeadGain = DEFAULT_TRAIL_HEAD_GAIN
  private trailTailShare = DEFAULT_TRAIL_TAIL_SHARE
  private trailRamp: Float32Array = buildTrailRamp(DEFAULT_TRAIL_FALLOFF)
  private readonly speedAlpha: Float32Array
  private readonly trailPositions: Float32Array
  private readonly trailColors: Float32Array
  private readonly random = seededRandom(0x7a31c9)
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(0, 1, 0, 1, -1, 1)
  /**
   * The steering lines, owned here rather than handed the scene.
   *
   * The scene, the frame loop and the disposal path are all this class's, and a steering layer
   * that outlived its renderer would keep drawing into a canvas nobody is presenting -- or leak
   * WebGL objects with nothing left to free them. Keeping it inside means closing the overlay
   * closes the lines with it, which is the only way that is true by construction.
   */
  private readonly steeringLines = new SteeringLines({ scene: this.scene })
  private renderer: THREE.WebGPURenderer | null = null
  private mesh: THREE.Mesh | null = null
  private geometry: THREE.BufferGeometry | null = null
  private material: THREE.Material | null = null
  private positionAttribute: THREE.BufferAttribute | null = null
  private colorAttribute: THREE.BufferAttribute | null = null
  // Reused every frame by the ribbon emit: a particle's unwrapped centreline and its
  // per-point alphas. Module-level temporaries would read as shared mutable state across
  // instances; instance scratch is allocated once and never grows.
  private readonly scratchCenterline: Array<{ x: number; y: number }> = Array.from(
    { length: TRAIL_POINTS }, () => ({ x: 0, y: 0 }),
  )
  private readonly scratchAlphas = new Float32Array(TRAIL_POINTS)
  private mode: BackendMode = 'unavailable'
  private viewport: MapViewport = {
    west: 0,
    south: 0,
    east: 1,
    north: 1,
    width: 1,
    height: 1,
    zoom: 0,
  }
  private previousViewport: MapViewport | null = null
  private baseWorldArea = 0
  private particleTarget = DEFAULT_PARTICLE_COUNT
  private trailWidthPx = DEFAULT_TRAIL_WIDTH_PX
  private lastWorldPerPixelX = 0
  private lastWorldPerPixelY = 0
  private targetParticleCount = MIN_PARTICLES
  private drawParticleCount = 0
  private particleLimit = MAX_PARTICLES
  private windScale = 1
  private opacity = 0.82
  private particlesVisible = true
  private particleDensityScale = 1
  private calmThresholdKmh = 5
  private lifetimeSeconds = DEFAULT_PARTICLE_LIFETIME_SECONDS
  private lastTimestamp = 0
  private retiringCount = 0
  private lastWidth = 0
  private lastHeight = 0
  private lastPixelRatio = 0
  private frameCounter = 0
  private fps = 0
  private lastStatsTimestamp = 0
  private renderErrorReported = false
  private disposed = false

  /**
   * The overlay's scene, published only when the URL asks for it.
   *
   * For the same reason the map handle is: the overlay is a canvas, so a test cannot otherwise
   * see what was drawn into it. Reading the geometry rather than comparing screenshots is the
   * difference between catching "the contours moved when the map panned" and catching "the
   * basemap finished loading".
   */
  private publishSceneForTests(): void {
    if (typeof window === 'undefined') return
    if (!new URLSearchParams(window.location.search).has('probe')) return
    ;(window as unknown as { __knowind?: THREE.Scene }).__knowind = this.scene
    // Trail width for the thickness test: same session, two widths, seconds apart, so
    // tiles, animation phase and background are as close to held constant as a live
    // map gets. Reloading between widths re-rolls all three and buries the signal.
    ;(
      window as unknown as {
        __knowindParticles?: {
          setTrailWidthPx: (pixels: number) => void
          debugScales: () => {
            trailWidthPx: number
            trailFalloff: number
            trailHeadGain: number
            trailTailShare: number
            worldPerPixelX: number
            worldPerPixelY: number
            frustum: number[]
            canvasCss: number[]
          }
        }
      }
    ).__knowindParticles = {
      setTrailWidthPx: (pixels: number) => this.setTrailWidthPx(pixels),
      debugScales: () => ({
        trailWidthPx: this.trailWidthPx,
        trailFalloff: this.trailFalloff,
        trailHeadGain: this.trailHeadGain,
        trailTailShare: this.trailTailShare,
        worldPerPixelX: this.lastWorldPerPixelX,
        worldPerPixelY: this.lastWorldPerPixelY,
        frustum: [this.camera.left, this.camera.right, this.camera.top, this.camera.bottom],
        canvasCss: [this.renderer?.domElement.clientWidth ?? 0, this.renderer?.domElement.clientHeight ?? 0],
      }),
    }
  }

  private constructor(options: WindParticleRendererOptions) {
    this.canvas = options.canvas
    this.maxParticles = clampNumber(Math.floor(options.maxParticles), MIN_PARTICLES, MAX_PARTICLES)
    this.positions = new Float32Array(this.maxParticles * 2)
    this.history = new Float32Array(this.maxParticles * TRAIL_POINTS * 2)
    this.ages = new Float32Array(this.maxParticles)
    this.life = new Float32Array(this.maxParticles)
    this.states = new Uint8Array(this.maxParticles)
    this.retireAge = new Float32Array(this.maxParticles)
    this.trailTimers = new Float32Array(this.maxParticles)
    this.speedAlpha = new Float32Array(this.maxParticles)
    this.trailPositions = new Float32Array(this.maxParticles * (TRAIL_SEGMENTS + 1) * 2 * 3)
    this.trailColors = new Float32Array(this.maxParticles * (TRAIL_SEGMENTS + 1) * 2 * 3)
    this.sampleWind = options.sampleWind
    this.getForecastOffset = options.getForecastOffset
    const params = new URLSearchParams(window.location.search)
    const rendererMode = params.get('renderer')
    this.forceWebGL = options.forceWebGL ?? rendererMode === 'webgl2'
    this.forceWebGPU = options.forceWebGPU ?? rendererMode === 'webgpu'
    const densityParam = Number(params.get('density'))
    this.particleTarget = Number.isFinite(densityParam) && densityParam > 0
      ? densityParam
      : DEFAULT_PARTICLE_COUNT
    this.trailWidthPx = trailWidthFromParams(params)
    const trailCurve = trailCurveFromParams(params)
    this.trailHeadGain = trailCurve.headGain
    this.trailTailShare = trailCurve.tailShare
    this.trailRamp = buildTrailRamp(this.trailFalloff, this.trailHeadGain, this.trailTailShare)
    this.onStats = options.onStats
    this.onError = options.onError
    this.initializeBuffers()
  }

  static async create(options: WindParticleRendererOptions) {
    const instance = new WindParticleRenderer(options)
    await instance.initialize()
    return instance
  }

  get backend(): BackendMode {
    return this.mode
  }

  get activeCount() {
    let count = 0
    for (let index = 0; index < this.maxParticles; index += 1) {
      if (this.states[index] === ACTIVE) count += 1
    }
    return count
  }

  get targetCount() {
    return this.targetParticleCount
  }

  /**
   * Target particle count for the current viewport.
   *
   * Derived from an absolute target rather than from screen area, a percentage,
   * or a fraction of the backend ceiling, so the same ?density= looks identical
   * on WebGPU and WebGL2 and cannot be pinned at the ceiling.
   *
   * Zoom is only ever allowed to thin the field, never inflate it. An unbounded
   * zoom term multiplied against a stale reference viewport is what previously
   * drove the target past the ceiling and froze the count there.
   */
  private updateTargetCount() {
    const worldArea = Math.max(
      0.000001,
      Math.abs((this.viewport.east - this.viewport.west) * (this.viewport.south - this.viewport.north)),
    )
    if (this.baseWorldArea === 0 && worldArea >= MIN_REFERENCE_WORLD_AREA) {
      this.baseWorldArea = worldArea
    }
    const zoomRetirement = this.baseWorldArea > 0
      ? clampNumber(this.baseWorldArea / worldArea, 0, 1)
      : 1
    this.targetParticleCount = clampNumber(
      Math.round(this.particleTarget * this.particleDensityScale * zoomRetirement),
      MIN_PARTICLES,
      this.particleLimit,
    )
  }

  async initialize() {
    const webgpuAvailable = this.forceWebGPU || await hasWebGPU()
    const renderer = new THREE.WebGPURenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      forceWebGL: this.forceWebGL || (!webgpuAvailable && !this.forceWebGPU),
      powerPreference: 'high-performance',
    })
    renderer.onError = (errorMessage: string) => {
      if (errorMessage) this.onError?.(errorMessage)
    }
    renderer.onDeviceLost = (info: { message?: string }) => {
      if (info.message) this.onError?.(info.message)
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setClearColor(0x000000, 0)
    await renderer.init()
    this.renderer = renderer
    this.mode =
      'isWebGPUBackend' in renderer.backend && renderer.backend.isWebGPUBackend === true
        ? 'webgpu'
        : 'webgl2'
    this.particleLimit = this.mode === 'webgl2' ? 10000 : Math.min(this.maxParticles, 18000)
    this.setupTrailMesh()
    this.publishSceneForTests()
    this.resize()
  }

  /**
   * Replace the steering lines, or pass an empty set to draw none.
   *
   * Routed through here so the map never touches the scene directly: the lines live in the
   * same canvas as the particles and so have to follow their projection, and that projection
   * is this class's private business.
   */
  setSteeringContours(
    bands: ContourBand[],
    options: {
      track?: boolean
      dashPeriodPx?: number
      dashDuty?: number
      arrows?: boolean
      zoom?: number
    } = {},
  ): void {
    if (bands.length === 0) this.steeringLines.clear()
    else this.steeringLines.setContours(bands, options)
  }

  /**
   * Show or hide the wind particles without touching the streamlines.
   *
   * A flow layer draws its own streamlines; the particles are a second picture
   * of the same wind underneath them, and they cost a full particle integration
   * every frame. Hiding them while a streamline layer is active keeps the drag
   * gesture light and leaves the layer's own flow as the only moving marks.
   */
  setParticlesVisible(visible: boolean): void {
    this.particlesVisible = visible
    if (this.mesh) this.mesh.visible = visible
  }

  /**
   * A multiplier on the viewport's particle target.
   *
   * Flow layers keep a sparse particle field for depth while their streamlines
   * carry the main flow. Fewer seeds means less integration and fewer trail
   * vertices every frame, without touching the wind layer's density.
   */
  setParticleDensityScale(scale: number): void {
    this.particleDensityScale = clampNumber(scale, 0.1, 2)
    this.updateTargetCount()
    this.reconcileDensity()
  }

  setViewport(viewport: MapViewport) {
    this.viewport = viewport
    this.camera.left = viewport.west
    this.camera.right = viewport.east
    this.camera.top = viewport.north
    this.camera.bottom = viewport.south
    this.camera.updateProjectionMatrix()
    this.updateTargetCount()
    this.reconcileDensity()
    this.seedPanningRegion()
    this.previousViewport = { ...viewport }
    this.updateDrawCount()
    this.emitStats()
  }

  /**
   * Trail width in screen pixels, effective on the next frame.
   *
   * No rebuild: width is read where each ribbon is emitted, so this is a field store
   * rather than a geometry operation. The URL parameter sets the opening value; this
   * exists so a reader (or a test) can change it without reloading the run.
   */
  setTrailWidthPx(pixels: number): void {
    this.trailWidthPx = clampNumber(pixels, MIN_TRAIL_WIDTH_PX, MAX_TRAIL_WIDTH_PX)
  }

  setWindOptions(options: {
    windScale?: number
    opacity?: number
    calmThresholdKmh?: number
    lifetimeSeconds?: number
  }) {
    if (options.windScale !== undefined) this.windScale = clampNumber(options.windScale, 0.2, 2.5)
    if (options.opacity !== undefined) this.opacity = clampNumber(options.opacity, 0.15, 1)
    if (options.calmThresholdKmh !== undefined) {
      this.calmThresholdKmh = clampNumber(options.calmThresholdKmh, 0, MAXIMUM_CALM_THRESHOLD_KMH)
    }
    if (options.lifetimeSeconds !== undefined) {
      this.lifetimeSeconds = clampNumber(
        options.lifetimeSeconds,
        MINIMUM_PARTICLE_LIFETIME_SECONDS,
        MAXIMUM_PARTICLE_LIFETIME_SECONDS,
      )
    }
    if (this.material) this.material.opacity = this.opacity * 0.8
  }

  setTrailOptions(options: {
    trailSampleSeconds?: number
    trailFalloff?: number
    trailHeadGain?: number
    trailTailShare?: number
  }) {
    if (options.trailSampleSeconds !== undefined) {
      this.trailSampleSeconds = clampNumber(
        options.trailSampleSeconds,
        MIN_TRAIL_SAMPLE_SECONDS,
        MAX_TRAIL_SAMPLE_SECONDS,
      )
    }
    if (options.trailFalloff !== undefined) {
      this.trailFalloff = clampNumber(options.trailFalloff, MIN_TRAIL_FALLOFF, MAX_TRAIL_FALLOFF)
    }
    if (options.trailHeadGain !== undefined) {
      this.trailHeadGain = clampNumber(options.trailHeadGain, MIN_TRAIL_HEAD_GAIN, MAX_TRAIL_HEAD_GAIN)
    }
    if (options.trailTailShare !== undefined) {
      this.trailTailShare = clampNumber(options.trailTailShare, MIN_TRAIL_TAIL_SHARE, MAX_TRAIL_TAIL_SHARE)
    }
    this.trailRamp = buildTrailRamp(this.trailFalloff, this.trailHeadGain, this.trailTailShare)
  }

  resize() {
    if (!this.renderer) return
    const width = Math.max(1, this.canvas.clientWidth || this.canvas.parentElement?.clientWidth || 1)
    const height = Math.max(1, this.canvas.clientHeight || this.canvas.parentElement?.clientHeight || 1)
    const pixelRatio = Math.min(window.devicePixelRatio, 2)
    if (width === this.lastWidth && height === this.lastHeight && pixelRatio === this.lastPixelRatio) return
    this.lastWidth = width
    this.lastHeight = height
    this.lastPixelRatio = pixelRatio
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
  }

  renderFrame(timestamp: number) {
    if (!this.renderer || this.disposed) return
    try {
      const elapsed = this.lastTimestamp === 0 ? 0 : (timestamp - this.lastTimestamp) / 1000
      const delta = clampNumber(elapsed, 0, MAX_FRAME_DELTA_SECONDS)
      this.lastTimestamp = timestamp
      this.frameCounter += 1
      if (this.particlesVisible) {
        this.updateFades(delta)
        this.updateParticles(delta)
      }
      // Put back anything retired over a hole in the data. The retirement above is
      // right -- integrating a NaN would poison the position buffer and from there the
      // trail history -- but it used to leave re-seeding to the next `setViewport`,
      // and a playhead seek does not move the map. Scrubbing to a step whose frame was
      // still in flight therefore retired the entire field and nothing brought it back,
      // which is why the map went blank and stayed blank after a timeline click.
this.reconcileDensity()
        // Before the draw, and from the same delta the particles integrated with, so the two
        // move together rather than at whatever rate their own clocks happen to run.
        this.steeringLines.update(delta)
        this.renderer.render(this.scene, this.camera)
      if (timestamp - this.lastStatsTimestamp > 350) {
        this.fps = Math.round(
          this.frameCounter /
            Math.max(0.001, (timestamp - (this.lastStatsTimestamp || timestamp - 350)) / 1000),
        )
        this.frameCounter = 0
        this.lastStatsTimestamp = timestamp
        this.emitStats()
      }
    } catch (error) {
      if (this.renderErrorReported) return
      this.renderErrorReported = true
      const message = error instanceof Error ? error.message : 'Wind renderer failed while drawing'
      this.onError?.(message)
    }
  }

  dispose() {
    this.steeringLines.dispose()
    this.disposed = true
    this.geometry?.dispose()
    this.material?.dispose()
    this.mesh = null
    this.geometry = null
    this.material = null
    this.renderer?.dispose()
    this.renderer = null
  }

  private initializeBuffers() {
    for (let index = 0; index < this.maxParticles; index += 1) {
      this.states[index] = DORMANT
      this.ages[index] = this.random() * this.lifetimeSeconds
      this.life[index] = 0
      this.retireAge[index] = 0
      this.trailTimers[index] = this.random() * this.trailSampleSeconds
      this.speedAlpha[index] = 0
      this.positions[index * 2] = this.random()
      this.positions[index * 2 + 1] = this.random()
      for (let point = 0; point < TRAIL_POINTS; point += 1) {
        this.setHistoryPoint(index, point, this.positions[index * 2], this.positions[index * 2 + 1])
      }
    }
  }

  private setupTrailMesh() {
    const geometry = new THREE.BufferGeometry()
    const positionAttribute = new THREE.BufferAttribute(this.trailPositions, 3)
    const colorAttribute = new THREE.BufferAttribute(this.trailColors, 3)
    positionAttribute.setUsage(THREE.DynamicDrawUsage)
    colorAttribute.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('position', positionAttribute)
    geometry.setAttribute('color', colorAttribute)
    // Static for the geometry's life: slots never move, so per-frame uploads touch only
    // positions and colors. Lines cannot do this at all -- a line width above one pixel
    // is ignored everywhere WebGL and WebGPU actually run -- which is why the trail is a
    // ribbon of triangles rather than a line list.
    geometry.setIndex(new THREE.BufferAttribute(buildRibbonIndices(this.maxParticles, TRAIL_SEGMENTS), 1))
    geometry.setDrawRange(0, 0)
    const material = this.mode === 'webgpu'
      ? new THREE.MeshBasicNodeMaterial({
          transparent: true,
          opacity: this.opacity * 0.8,
          vertexColors: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: this.opacity * 0.8,
          vertexColors: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 10
    mesh.visible = this.particlesVisible
    this.scene.add(mesh)
    this.geometry = geometry
    this.material = material
    this.mesh = mesh
    this.positionAttribute = positionAttribute
    this.colorAttribute = colorAttribute
  }

  private updateParticles(delta: number) {
    if (!this.mesh) return
    const forecastOffset = this.getForecastOffset()
    const canvasWidth = this.renderer?.domElement.clientWidth || 1
    const canvasHeight = this.renderer?.domElement.clientHeight || 1
    const { x: worldPerPixelX, y: worldPerPixelY } = frustumWorldPerPixel(
      this.camera.left,
      this.camera.right,
      this.camera.top,
      this.camera.bottom,
      canvasWidth,
      canvasHeight,
    )
    this.lastWorldPerPixelX = worldPerPixelX
    this.lastWorldPerPixelY = worldPerPixelY
    const count = Math.max(0, this.drawParticleCount)
    for (let index = 0; index < count; index += 1) {
      if (this.states[index] === DORMANT) {
        this.hideSegments(index)
        continue
      }
      this.ages[index] += delta
      // End of life retires rather than teleports: the trail fades where it is instead
      // of vanishing in one frame, and the slot is re-seeded through the normal dormant
      // path once the fade completes. Guarded to ACTIVE so a particle already fading out
      // is not restarted by its own age.
      if (this.ages[index] >= this.lifetimeSeconds && this.states[index] === ACTIVE) {
        this.states[index] = RETIRING
        this.retireAge[index] = 0
        this.retiringCount += 1
      }
      let x = this.positions[index * 2]
      let y = this.positions[index * 2 + 1]
      let sampledSpeedKmh = -1
      let remaining = delta
      while (remaining > 0.00001) {
        const untilSample = this.trailSampleSeconds - this.trailTimers[index]
        const step = Math.min(remaining, untilSample)
        const wind = this.sampleWind(worldToLongitude(x), worldToLatitude(y), forecastOffset)
        // A hole in the data is not a calm patch, it is an absence of reading, and
        // integrating it would put NaN into the position buffer and from there into
        // the trail history, where it persists long after the hole has passed. Retire
        // the particle and let the normal re-seeding put it somewhere readable.
        if (!isFiniteWind(wind)) {
          // Same fade as expiry, for the same reason: a hole is not a calm patch, but
          // vanishing in one frame reads as a glitch either way. Guarded so a particle
          // already retiring keeps its fade rather than restarting it every frame it
          // spends inside the hole -- and hideSegments stays out of it, because zeroing
          // the colors now would kill the very fade this exists for.
          if (this.states[index] === ACTIVE) {
            this.states[index] = RETIRING
            this.retireAge[index] = 0
            this.retiringCount += 1
          }
          break
        }
        sampledSpeedKmh = Math.hypot(wind.u, wind.v) * KMH_PER_METER_PER_SECOND
        const motion = step * this.windScale * PARTICLE_MOTION_SCALE
        x += wind.u * motion
        y -= wind.v * motion
        x = wrapIntoWorldCopy(x, this.viewport.west)
        y = clampNumber(y, 0.001, 0.999)
        this.positions[index * 2] = x
        this.positions[index * 2 + 1] = y
        this.trailTimers[index] += step
        remaining -= step
        if (this.trailTimers[index] >= this.trailSampleSeconds - 0.00001) {
          this.shiftHistory(index)
          this.setHistoryPoint(index, 0, x, y)
          this.trailTimers[index] = 0
        }
      }
      const color = TRAIL_COLOR
      // Fresh seeds fade in over the same interval retirements fade out over, so neither
      // appearance nor disappearance pops. Steady particles sit at exactly 1, which this
      // clamps rather than approaches, so the common case costs a comparison and nothing
      // else; retirements keep the value updateFades wrote for them this frame.
      if (this.states[index] === ACTIVE && this.life[index] < 1) {
        this.life[index] = Math.min(1, this.life[index] + delta / FADE_SECONDS)
      }
      const life = this.life[index]
      this.updateSpeedAlpha(index, sampledSpeedKmh, delta)
      const fade = life * this.speedAlpha[index]
      // Fraction of the way from the last history sample to the next one. Sliding
      // the tail along the history by this fraction makes the whole trail advance
      // every frame instead of stepping once per trailSampleSeconds, which is
      // what made long trails stutter. At f -> 1 the tail sits one sample ahead of
      // where the pending sample will land, so the shift is continuous.
      const f = this.trailSampleSeconds > 0 ? clampNumber(this.trailTimers[index] / this.trailSampleSeconds, 0, 1) : 0
      // The centreline, unwrapped point to point the same way the interpolation was, so
      // a crossing is drawn as the short hop it is rather than stretched across the world.
      // One strip per particle rather than one quad per segment: consecutive quads share
      // their edge vertices exactly, so joints cannot notch.
      const centerline = this.scratchCenterline
      const alphas = this.scratchAlphas
      const head = this.getDrawnTrailPoint(index, 0, f)
      centerline[0].x = head.x
      centerline[0].y = head.y
      alphas[0] = fade * this.trailRamp[0]
      for (let point = 1; point <= TRAIL_SEGMENTS; point += 1) {
        const current = this.getDrawnTrailPoint(index, point, f)
        const previous = centerline[point - 1]
        centerline[point].x = trailSegmentX(previous.x, current.x)
        centerline[point].y = current.y
        alphas[point] = fade * this.trailRamp[point]
      }
      emitTrailRibbon(
        centerline,
        this.trailWidthPx,
        worldPerPixelX,
        worldPerPixelY,
        this.trailPositions,
        this.trailColors,
        index * (TRAIL_SEGMENTS + 1) * 2,
        color,
        alphas,
      )
    }
    // Only the segments actually drawn get uploaded. The backing arrays are
    // sized for maxParticles, so flagging the whole attribute would push the
    // entire buffer every frame regardless of how few particles are active.
    const usedVertices = this.drawParticleCount * (TRAIL_SEGMENTS + 1) * 2
    if (this.positionAttribute) {
      this.positionAttribute.clearUpdateRanges()
      if (usedVertices > 0) this.positionAttribute.addUpdateRange(0, usedVertices * 3)
      this.positionAttribute.needsUpdate = true
    }
    if (this.colorAttribute) {
      this.colorAttribute.clearUpdateRanges()
      if (usedVertices > 0) this.colorAttribute.addUpdateRange(0, usedVertices * 3)
      this.colorAttribute.needsUpdate = true
    }
  }

  private updateSpeedAlpha(index: number, speedKmh: number, delta: number) {
    if (speedKmh < 0) return
    const span = Math.max(0.001, SPEED_FADE_FULL_KMH - this.calmThresholdKmh)
    const targetAlpha = clampNumber(
      (speedKmh - this.calmThresholdKmh) / span,
      MINIMUM_SPEED_ALPHA,
      1,
    )
    const smoothing = delta > 0 ? 1 - Math.exp(-delta / SPEED_ALPHA_SMOOTHING_SECONDS) : 1
    this.speedAlpha[index] += (targetAlpha - this.speedAlpha[index]) * smoothing
  }

  private hideSegments(index: number) {
    const first = index * (TRAIL_SEGMENTS + 1) * 2 * 3
    for (let component = 0; component < (TRAIL_SEGMENTS + 1) * 2 * 3; component += 1) {
      this.trailColors[first + component] = 0
    }
  }

  private updateFades(delta: number) {
    if (this.retiringCount === 0) return
    let completed = false
    for (let index = 0; index < this.maxParticles; index += 1) {
      if (this.states[index] !== RETIRING) continue
      this.retireAge[index] += delta
      const progress = clampNumber(this.retireAge[index] / FADE_SECONDS, 0, 1)
      this.life[index] = 1 - progress
      if (progress >= 1) {
        this.states[index] = DORMANT
        this.life[index] = 0
        this.retiringCount = Math.max(0, this.retiringCount - 1)
        completed = true
      }
    }
    if (completed) this.reconcileDensity()
  }

  private reconcileDensity() {
    let active = 0
    let retiring = 0
    for (let index = 0; index < this.maxParticles; index += 1) {
      if (this.states[index] === ACTIVE) active += 1
      if (this.states[index] === RETIRING) retiring += 1
    }
    const occupied = active + retiring
    if (occupied < this.targetParticleCount) {
      let needed = this.targetParticleCount - occupied
      for (let index = 0; index < this.maxParticles && needed > 0; index += 1) {
        if (this.states[index] !== DORMANT) continue
        this.seedSlot(index)
        needed -= 1
      }
    } else if (active > this.targetParticleCount) {
      let excess = active - this.targetParticleCount
      for (let index = this.maxParticles - 1; index >= 0 && excess > 0; index -= 1) {
        if (this.states[index] !== ACTIVE) continue
        this.states[index] = RETIRING
        this.retireAge[index] = 0
        this.retiringCount += 1
        excess -= 1
      }
    }
    this.updateDrawCount()
  }

  private seedPanningRegion() {
    if (!this.previousViewport) return
    const previousCenterX = (this.previousViewport.west + this.previousViewport.east) / 2
    const currentCenterX = (this.viewport.west + this.viewport.east) / 2
    const previousCenterY = (this.previousViewport.north + this.previousViewport.south) / 2
    const currentCenterY = (this.viewport.north + this.viewport.south) / 2
    const viewportWidth = Math.abs(this.viewport.east - this.viewport.west)
    const viewportHeight = Math.abs(this.viewport.south - this.viewport.north)
    if (
      Math.abs(currentCenterX - previousCenterX) < viewportWidth * 0.01 &&
      Math.abs(currentCenterY - previousCenterY) < viewportHeight * 0.01
    ) return
    let dormant = 0
    for (let index = 0; index < this.maxParticles; index += 1) {
      if (this.states[index] === DORMANT) dormant += 1
    }
    const seedCount = Math.min(dormant, Math.max(24, Math.round(this.targetParticleCount * 0.06)))
    let seeded = 0
    for (let index = 0; index < this.maxParticles && seeded < seedCount; index += 1) {
      if (this.states[index] !== DORMANT) continue
      this.seedSlot(index)
      seeded += 1
    }
  }

  private resetParticlePosition(index: number) {
    const x = this.viewport.west + this.random() * Math.abs(this.viewport.east - this.viewport.west)
    const y = this.viewport.north + this.random() * Math.abs(this.viewport.south - this.viewport.north)
    this.positions[index * 2] = x
    this.positions[index * 2 + 1] = y
    this.ages[index] = this.random() * this.lifetimeSeconds
    this.trailTimers[index] = this.random() * this.trailSampleSeconds
    for (let point = 0; point < TRAIL_POINTS; point += 1) this.setHistoryPoint(index, point, x, y)
  }

  private seedSlot(index: number) {
    this.resetParticlePosition(index)
    // From zero, not one: the ramp above fades every fresh seed in over FADE_SECONDS,
    // including the opening field, which arrives as a fade rather than a pop.
    this.life[index] = 0
    this.states[index] = ACTIVE
    this.retireAge[index] = 0
  }

  private shiftHistory(index: number) {
    for (let point = TRAIL_POINTS - 1; point > 0; point -= 1) {
      const target = (index * TRAIL_POINTS + point) * 2
      const source = target - 2
      this.history[target] = this.history[source]
      this.history[target + 1] = this.history[source + 1]
    }
  }

  private setHistoryPoint(index: number, point: number, x: number, y: number) {
    const offset = (index * TRAIL_POINTS + point) * 2
    this.history[offset] = x
    this.history[offset + 1] = y
  }

  private getHistoryPoint(index: number, point: number) {
    const offset = (index * TRAIL_POINTS + point) * 2
    return { x: this.history[offset], y: this.history[offset + 1] }
  }

  // Point on the drawn trail `age` samples behind the particle, where age 0 is
  // the particle itself. Ages 1..TRAIL_SEGMENTS interpolate between the two
  // history samples that bracket that age, so the tail creeps forward rather
  // than jumping when a new sample is recorded.
  private getDrawnTrailPoint(index: number, age: number, fraction: number) {
    if (age === 0) return { x: this.positions[index * 2], y: this.positions[index * 2 + 1] }
    const older = this.getHistoryPoint(index, age)
    const newer = this.getHistoryPoint(index, age - 1)
    return interpolateTrailPoint(older, newer, fraction)
  }

  private updateDrawCount() {
    let highestVisibleSlot = -1
    for (let index = 0; index < this.maxParticles; index += 1) {
      if (this.states[index] !== DORMANT) highestVisibleSlot = index
    }
    this.drawParticleCount = Math.min(highestVisibleSlot + 1, this.particleLimit)
    if (this.geometry) this.geometry.setDrawRange(0, this.drawParticleCount * TRAIL_SEGMENTS * 6)
  }

  private emitStats() {
    this.onStats?.({
      backend: this.mode,
      activeParticles: this.activeCount,
      targetParticles: this.targetParticleCount,
      fps: this.fps,
    })
  }
}
