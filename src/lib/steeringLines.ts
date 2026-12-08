import * as THREE from 'three/webgpu'
import { LineSegments2 } from 'three/addons/lines/webgpu/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'

import { latitudeToWorld } from './viewport'

/**
 * The steering flow, drawn as contours with the wind travelling along them.
 *
 * This is in the renderer's scene rather than a MapLibre layer for one reason: a line layer's
 * dash pattern cross-fades between two textures instead of marching, so no configuration of one
 * can move. Here the dash offset is a uniform, advanced once per frame, and the dashes run.
 *
 * Two passes over the same geometry, because the contour answers two questions. The thin solid
 * line is the height pattern: where the levels are, and how tightly they are packed. The dashes
 * on it are the flow: which way along the level it is going, and how fast. They travel *along*
 * the contour, which is where the geostrophic wind is -- a jet follows the ridge line for exactly
 * this reason. What runs across the contours is the pressure gradient force, and that is not
 * what the wind is doing.
 *
 * Speed is carried twice more besides. Contour spacing is the height gradient, and the
 * geostrophic wind is that gradient over the Coriolis parameter, so tight contours are fast
 * flow with nothing extra drawn for it. The dash rate repeats it as motion, which is the reading
 * that survives being zoomed out until the spacing is hard to judge.
 */

/**
 * The contour itself: the line, always visible.
 *
 * Heavier than it was. At 1px and a third opacity the contour was effectively invisible, so what
 * reached the screen was the dash fragments alone -- a scatter of short strokes that reads as
 * noise rather than as a height map, which is what this layer was built to replace. A contour
 * that is not visible is not a contour, whatever the dashes are doing on top of it.
 */
const TRACK_WIDTH_PX = 1.4
const TRACK_OPACITY = 0.72

/** The flow marks riding on it. */
const BAND_WIDTH_PX = [2, 2.4, 2.9, 3.5] as const
const BAND_OPACITY = 0.92

/**
 * Dash period in *pixels*, per speed band.
 *
 * Halving band to band, so density is linear in speed rather than merely ordered by it: a reader
 * comparing two lines sees twice the dashes for twice the wind.
 *
 * Pixels, and converted to world units per zoom, because `Line2NodeMaterial` measures its dash
 * against geometry scaled by the camera -- so a dash length given in world units is a *screen*
 * length that changes with the zoom whether it was asked to or not. The first version of this
 * used world units and read as a handful of enormous dashes: at the zoom the app opens at, one
 * period was several hundred pixels, and the contours were unrecognisable as contours. The
 * physical spacing between contours, which is the other speed encoding, is untouched by this
 * and stays a property of the field.
 */
const BAND_DASH_PERIOD_PX = [46, 37, 30, 24]

/** The Mercator world's edge in pixels at zoom zero times the tile size. */
const TILE_SIZE = 512

/**
 * The fraction of each period drawn, rather than left as a gap.
 *
 * Well over half, so the marks read as a line with a travelling break in it rather than as a
 * dotted trail. At half the contour was only half present, which put twice as much gap on the
 * map as line -- and a row of short dashes is indistinguishable from a row of short zigzags,
 * which is the failure this whole layer is meant to avoid.
 */
/** What a contour wants: more line than gap, because it is read as a curve. */
const CONTOUR_DASH_FRACTION = 0.76

/**
 * What a streamline wants: more gap than line.
 *
 * A streamline is short -- a few hundred kilometres, not the thousands a contour runs -- so at the
 * contour's duty the dashes meet end to end and the layer comes out looking like solid curves with
 * a nick in them, which is precisely the contour picture this layer is moving away from. Opening
 * the gap is what makes it read as a set of moving marks rather than as lines.
 */
const STREAMLINE_DASH_FRACTION = 0.58

/**
 * The fixed direction mark: a small arrow lying on the line.
 *
 * The dashes carry direction only while they move, so a still frame -- a screenshot, a printed
 * map, a reader who has asked for reduced motion -- freezes the one cue that says which way the
 * wind is going. The arrow does not move and does not depend on the dash phase: its shape has a
 * front and a back, and that survives the frame.
 *
 * Screen pixels, like the dash period, so the mark stays a mark rather than growing into a
 * banner as the reader zooms in. One arrow is placed on every run long enough to carry one,
 * with more added along a long run so a line crossing the whole viewport still has a direction
 * mark in sight.
 */
const ARROW_SPACING_PX = 180
const ARROW_SHAFT_PX = 9
const ARROW_BARB_PX = 5
const ARROW_BARB_RAD = Math.PI / 5
const ARROW_WIDTH_PX = 2.2
const ARROW_MAX_PER_RUN = 3
/** Runs shorter than this are not given an arrow; the glyph would be most of the line. */
const ARROW_MIN_RUN_PX = 16

/**
 * How fast the dashes travel, in world units per second.
 *
 * Exaggerated, and necessarily so. The steering flow runs at 10-25 m/s over contours hundreds of
 * kilometres long, which takes a minute or more to cross -- a march that slow reads as a
 * rendering fault rather than as direction. Multiplying by this keeps the *ratios* between bands
 * honest, which is the part a reader can compare, and the caption says the rate is not to scale.
 */
const DASH_RATE = 0.0038

/** Where the contours sit relative to the particles, which use 10. */
const RENDER_ORDER = 2

const COLOUR = 0x7dd3fc

/**
 * Whether the reader has asked for less motion.
 *
 * Read on every frame rather than sampled once, so turning it on mid-session takes effect
 * immediately, and read here rather than left to the stylesheet because a stylesheet cannot
 * reach into a canvas.
 */
const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Contours belonging to one speed band, each a flat run of [longitude, latitude, ...]. */
export interface ContourBand {
  band: number
  contours: number[][]
}

/** World-unit sizes for one arrow glyph, derived from the current zoom. */
interface ArrowScale {
  spacing: number
  shaft: number
  barb: number
  minimumRun: number
}

export interface SteeringLineOptions {
  scene: THREE.Scene
  reducedMotion?: () => boolean
  /**
   * The map's current zoom, read rather than passed.
   *
   * Only the dash *length* depends on it. The physical spacing between contours, which is the
   * other speed encoding, is a property of the field and does not move when the map does.
   */
  zoom?: () => number
}

export class SteeringLines {
  private readonly scene: THREE.Scene
  private readonly reducedMotion: () => boolean
  private readonly zoom: () => number
  /** Per band: the quiet contour and the marks travelling along it. */
  private readonly tracks = new Map<number, LineSegments2>()
  private readonly flows = new Map<number, LineSegments2>()
  /** Per band: the fixed arrows that keep direction readable without motion. */
  private readonly arrows = new Map<number, LineSegments2>()
  private elapsed = 0
  private disposed = false
    /**
     * Whether these are contours (drawn with a continuous hairline under them and a long duty) or
     * streamlines (no hairline, and a gap between marks that reads as motion).
     *
     * One flag rather than two because they are one decision: a reader either asked for the shape
     * of the height field or for the flow itself, and neither wants half of the other.
     */
    private track = true
    /** Debug-drawer overrides for the dash, null when the layer's own table is in force. */
    private dashPeriodPx: number | null = null
    private dashDuty: number | null = null
  /**
   * Whether anything has been drawn since the last clear.
   *
   * Tracked rather than inferred from the meshes, because the meshes outlive a clear by design
   * -- they are kept so a material is not rebuilt every hour -- and an inference from their
   * existence would bring back lines the reader closed the layer to hide, one frame later.
   */
  private populated = false

  constructor(options: SteeringLineOptions) {
    this.scene = options.scene
    this.reducedMotion = options.reducedMotion ?? prefersReducedMotion
    this.zoom = options.zoom ?? (() => 2)
  }

  /** World units per screen pixel at the current zoom, for a screen-space dash length. */
  private worldPerPixel(): number {
    return 1 / (TILE_SIZE * 2 ** this.zoom())
  }

  /**
   * Replace the drawn contours.
   *
   * A band with nothing in it keeps both its meshes and is left empty, because rebuilding a
   * material is the expensive part and the band set is fixed. Geometry is written in place,
   * which is what `setPositions` is for.
   */
  /**
   * `track` draws the continuous hairline underneath the travelling dashes.
   *
   * It earns its place on a contour: the dashes are sparse along a line that runs for thousands of
   * kilometres, and without something continuous the reader sees a row of disconnected marks with
   * no curve joining them. On a streamline it does the opposite -- the hairline sits exactly under
   * the dash and shows through every gap, so a dashed line comes out looking solid. That is why
   * this is a choice rather than a constant: the two kinds of line want different things.
   */
  setContours(
    bands: ContourBand[],
    options: {
      track?: boolean
      dashPeriodPx?: number
      dashDuty?: number
      /** Draw the fixed direction arrows. Off unless the caller asks for them. */
      arrows?: boolean
      /**
       * The map zoom the arrows are sized against.
       *
       * Arrow spacing and size are screen measurements, so they need the same zoom the dashes
       * already use. Passed per draw because the zoom changes while the layer stays open.
       */
      zoom?: number
    } = {},
  ): void {
    if (this.disposed) return
    this.populated = true
    const withTrack = options.track ?? true
    const withArrows = options.arrows ?? false
    const period = options.dashPeriodPx ?? null
    const duty = options.dashDuty ?? null
    // Only when the dashes themselves changed. The dash materials are cached per band, so this is
    // the same guard as below and for the same reason: this runs on every timeline step.
    const dashesChanged = this.dashPeriodPx !== period || this.dashDuty !== duty
    this.dashPeriodPx = period
    this.dashDuty = duty
    // `track` doubles as the "this is a contour, not a streamline" flag, because it already has to
    // be told and because the two want different dashes as well as different underlay. The dash
    // material is cached per band, so a change means rebuilding it -- which is worth guarding,
    // because this runs on every step and the flag is not expected to change between them.
    if (this.track !== withTrack || dashesChanged) {
      this.track = withTrack
      for (const [band, flow] of this.flows) this.retuneFlow(band, flow)
    }
    // Resolved once per draw. The arrows are a screen-space mark, so their world size has to be
    // chosen against the zoom the reader is looking at, not against a fixed field distance.
    const arrowScale: ArrowScale | null = withArrows
      ? arrowScaleFor(options.zoom ?? this.zoom())
      : null
    const drawn = new Set<number>()
    for (const entry of bands) {
      drawn.add(entry.band)
      const { positions, distances } = buildGeometry(entry.contours)
      const track = this.trackFor(entry.band)
      const flow = this.flowFor(entry.band)
      track.geometry.setPositions(positions)
      flow.geometry.setPositions(positions)
      applyDistances(track, distances)
      applyDistances(flow, distances)
      track.visible = withTrack
      flow.visible = true
      const arrow = withArrows ? this.arrowFor(entry.band) : this.arrows.get(entry.band)
      if (arrow) {
        if (arrowScale) {
          const arrowPositions = buildArrowGeometry(entry.contours, arrowScale)
          arrow.geometry.setPositions(arrowPositions)
          arrow.visible = arrowPositions.length > 0
        } else {
          arrow.geometry.setPositions([])
          arrow.visible = false
        }
      }
    }
    // A band with no lines in the new field must not keep the previous field's geometry.
    // 200 hPa fills the fast bands; 850 hPa often has none, and the cached meshes would
    // otherwise draw the old level on top of the new one until some later zoom happened
    // to write into them again. `clear` empties every band; this empties the ones the
    // newest field did not mention.
    for (const [band, mesh] of [...this.tracks, ...this.flows, ...this.arrows]) {
      if (drawn.has(band)) continue
      mesh.geometry.setPositions([])
      mesh.visible = false
    }
  }

  /** Draw nothing at all, for a layer the reader has closed or a run with no steering in it. */
  clear(): void {
    if (this.disposed) return
    this.populated = false
    for (const mesh of [...this.tracks.values(), ...this.flows.values(), ...this.arrows.values()]) {
      mesh.geometry.setPositions([])
      mesh.visible = false
    }
  }

  /**
   * Advance the dashes.
   *
   * Driven from the renderer's own frame loop rather than a timer of its own: the contours and
   * the particles are one picture, and two clocks would drift apart within seconds in a way
   * nobody could name and everybody would see.
   *
   * `deltaSeconds` rather than a timestamp, so the phase comes from elapsed time and a dropped
   * frame changes nothing about how fast the wind appears to be going.
   */
  update(deltaSeconds: number): void {
    if (this.disposed || !this.populated || this.flows.size === 0) return
    this.elapsed += deltaSeconds
    const still = this.reducedMotion()
    for (const [band, mesh] of this.flows) {
      // Visibility is never set here. A band that has been cleared must stay hidden, and this
      // runs every frame whether or not there is anything to show.
      // NEGATIVE, and the sign is the whole trick. Read the shader:
      //
      //   lineDist = distanceStart (or distanceEnd) * dashScale + dashOffset
      //   fragment discards where  lineDist mod (dashSize + gapSize) > dashSize
      //
      // The dash is therefore on wherever `distance + dashOffset` is inside the first part of the
      // period, so a GROWING offset moves the on-region toward SMALLER distance -- which is toward
      // the first vertex of the line. A run is stored from its upwind end, through the seed, to its
      // downwind end, so a growing offset walks the marks backwards: upwind. The eye reads every
      // circulation in the layer off by that, and reads it off exactly reversed.
      //
      // At 29.3N 135.1E, on the 5946 gpm ridge at +42 h, all three bands circulate clockwise --
      // negative on the integral, at every radius from 400 to 1000 km -- and the layer showed them
      // anticlockwise, because the marks were travelling against the flow that draws them.
      mesh.material.dashOffset = still ? 0 : -this.elapsed * DASH_RATE * (1 + band * 0.6)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const mesh of [...this.tracks.values(), ...this.flows.values(), ...this.arrows.values()]) {
      this.scene.remove(mesh)
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.dispose()
    }
    this.tracks.clear()
    this.flows.clear()
    this.arrows.clear()
  }

  private trackFor(band: number): LineSegments2 {
    const existing = this.tracks.get(band)
    if (existing) return existing
    const mesh = new LineSegments2(new LineSegmentsGeometry(), solidMaterial(TRACK_WIDTH_PX, TRACK_OPACITY))
    this.adopt(mesh)
    this.tracks.set(band, mesh)
    return mesh
  }

  /**
   * Re-point an existing dash material at the current period and duty.
   *
   * The uniforms are updated rather than the material replaced, so the geometry -- and the dash
   * phase along it -- survives. Rebuilding the material would reset every dash to the start of its
   * line, which on a layer that redraws on every timeline step would make the whole picture pulse.
   */
  private retuneFlow(band: number, mesh: LineSegments2): void {
    const material = mesh.material as THREE.Line2NodeMaterial
    const { dashSize, gapSize } = this.dashFor(band)
    // Plain numbers, not uniforms. `dashOffset` is the odd one out on this material and does need
    // `.value`; reading the other two as uniforms throws rather than silently doing nothing, which
    // is how this was found.
    material.dashSize = dashSize
    material.gapSize = gapSize
  }

  private flowFor(band: number): LineSegments2 {
    const existing = this.flows.get(band)
    if (existing) return existing
    const material = new THREE.Line2NodeMaterial({
      color: COLOUR,
      linewidth: BAND_WIDTH_PX[band] ?? BAND_WIDTH_PX[BAND_WIDTH_PX.length - 1],
      // Screen pixels, not world units: the contours are a read of the shape of the flow, and a
      // world-unit line thins to nothing as the reader zooms away from it.
      worldUnits: false,
      transparent: true,
      opacity: BAND_OPACITY,
      depthTest: false,
      depthWrite: false,
      // Without this the material ignores its dash settings entirely and draws a solid line.
      dashed: true,
      ...this.dashFor(band),
      // Non-zero on purpose, and negative for the reason set out in `advance`. The node graph
      // resolves a falsy offset to a literal zero in place of a uniform, so a material first
      // rendered at offset 0 has no offset uniform to move and every later value is silently
      // dropped -- the marks would sit still for ever with nothing logged.
      dashOffset: -0.0001,
    })
    const mesh = new LineSegments2(new LineSegmentsGeometry(), material)
    this.adopt(mesh)
    this.flows.set(band, mesh)
    return mesh
  }

  /**
   * The fixed arrows for a band.
   *
   * A separate mesh from the dashes for two reasons. The dash material discards fragments by
   * distance, which would cut the arrow into the gaps it is meant to survive; and the arrows do
   * not move, so they must not inherit the dash offset the frame loop advances.
   */
  private arrowFor(band: number): LineSegments2 {
    const existing = this.arrows.get(band)
    if (existing) return existing
    const mesh = new LineSegments2(
      new LineSegmentsGeometry(),
      solidMaterial(ARROW_WIDTH_PX, 1),
    )
    mesh.name = 'flow-arrows'
    this.adopt(mesh)
    // Above the dashes, so a mark that falls in a gap still reads as an arrow rather than as a
    // break in the line.
    mesh.renderOrder = RENDER_ORDER + 1
    this.arrows.set(band, mesh)
    return mesh
  }

  /**
   * The dash pattern for a band, in world units, at the current zoom.
   *
   * Returned as an object rather than set once at construction because the zoom moves: a dash
   * sized in world units is a screen length, so a fixed value would grow with the map and the
   * contours would go from dashes to a single unbroken stroke.
   */
  private dashFor(band: number): { dashSize: number; gapSize: number } {
    // The per-band table is a ratio, not four unrelated numbers: each band is the one below it
    // packed tighter, so a reader comparing two lines is comparing speed and not length. An
    // override replaces the whole table with one period, which is what a control in the debug
    // drawer needs to be able to say "show me this exact dash".
    const override = this.dashPeriodPx
    const pixels = override ?? (
      BAND_DASH_PERIOD_PX[band] ?? BAND_DASH_PERIOD_PX[BAND_DASH_PERIOD_PX.length - 1]
    )
    const period = pixels * this.worldPerPixel()
    const fraction = this.dashDuty ?? (this.track ? CONTOUR_DASH_FRACTION : STREAMLINE_DASH_FRACTION)
    return { dashSize: period * fraction, gapSize: period * (1 - fraction) }
  }

  private adopt(mesh: LineSegments2): void {
    mesh.frustumCulled = false
    mesh.renderOrder = RENDER_ORDER
    // Hidden until something is put in it, so "there is nothing here" is true in one place.
    mesh.visible = false
    this.scene.add(mesh)
  }
}

const solidMaterial = (width: number, opacity: number): THREE.Line2NodeMaterial => {
  const material = new THREE.Line2NodeMaterial({
    color: COLOUR,
    linewidth: width,
    worldUnits: false,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
    dashed: false,
  })
  return material
}

/**
 * Turn contours into the vertices a fat line is built from, and the distances along them.
 *
 * Two things worth stating, because the first version of this had both wrong.
 *
 * Each pair of points becomes one segment, and the segments of separate contours are packed into
 * one buffer. A renderer reading that buffer cannot know where one contour ended, so the pairing
 * is what keeps them apart -- packing whole polylines as runs of points instead draws a chord
 * across every gap between them, which looks like structure in the atmosphere and is not.
 *
 * And the distances are accumulated per contour rather than across the whole buffer.
 * `LineSegments2.computeLineDistances()` runs the accumulation straight through, so every contour
 * after the first began at whatever phase the one before it happened to end on: each one drew its
 * dashes out of step with its neighbours, which on a field of short contours is most of the
 * picture breaking phase. A dash is a thing that runs *along* a line, and a line starts at zero.
 */
/**
 * The whole number of worlds to shift one run by, chosen so the run sits in view.
 *
 * A run's longitudes are already continuous, so they can sit outside [-180,180]: the run may
 * cross the antimeridian, and that is the entire reason it is continuous. The offset is a single
 * integer for the whole run precisely because a per-vertex one is what tore it in half.
 *
 * The midpoint decides rather than the first vertex, so a long run reaching past an edge is still
 * centred on the map instead of hanging off it. A run wider than a world -- a contour that
 * encircles the globe, which the subtropics genuinely have -- keeps its width, because that
 * really is a line the length of the planet, and no shift can make it shorter than that.
 */
/**
 * Longitude to world x *without* folding, for a run of points rather than a single point.
 *
 * `longitudeToWorld` is right for a particle and wrong for a line, because a particle is one
 * place and a line is a sequence: folding each vertex independently is what turns a contour that
 * crosses the antimeridian into a chord across the map. This leaves the value unwrapped so the
 * sequence stays a sequence; `worldOffsetFor` then moves the run as a whole.
 */
const longitudeToWorldContinuous = (longitude: number): number => (longitude + 180) / 360

/**
 * How many copies of the world the steering geometry holds.
 *
 * Two, and it is not a tuning value: `longitudeToWorld` folds a longitude into [0,1) and
 * `toViewport` lets the map's east edge sit past 1 so the overlay lines up with a basemap
 * that draws its own world copies, which puts the camera window inside [0,2) at all times.
 * A copy at 0 and one at 1 covers that range, so every longitude the map can show has
 * geometry in front of the camera whatever the reader has panned to.
 */
const WORLD_COPIES = 2

export const worldOffsetFor = (run: number[]): number => {
  const points = run.length / 2
  if (points === 0) return 0
  let lowest = Infinity
  let highest = -Infinity
  for (let index = 0; index < points; index += 1) {
    // Unwrapped, deliberately: the offset is about where the run is, not where each vertex
    // happens to fold to.
    const world = (run[index * 2] + 180) / 360
    if (world < lowest) lowest = world
    if (world > highest) highest = world
  }
  const midpoint = (lowest + highest) / 2
  if (midpoint > 0 && midpoint < 1) return 0
  return -Math.round(midpoint)
}

/** World-unit sizes for the arrow glyph at one zoom. */
const arrowScaleFor = (zoom: number): ArrowScale => {
  const worldPerPixel = 1 / (TILE_SIZE * 2 ** zoom)
  return {
    spacing: ARROW_SPACING_PX * worldPerPixel,
    shaft: ARROW_SHAFT_PX * worldPerPixel,
    barb: ARROW_BARB_PX * worldPerPixel,
    minimumRun: ARROW_MIN_RUN_PX * worldPerPixel,
  }
}

/**
 * The fixed arrows, as fat-line segments.
 *
 * Each arrow is three segments: a short shaft from tail to tip, and two barbs running back from
 * the tip. The tip is placed toward increasing distance along the run, which is downstream --
 * the same end the dashes travel toward. Both world copies are emitted, for the same reason the
 * lines emit both: the camera window can sit past the antimeridian.
 *
 * The arrows are placed by fraction of the run rather than by a fixed number of field samples.
 * A run is sampled every 24-46 km but drawn at a different size at every zoom, so a sample-based
 * period would make the marks crowd or vanish as the reader zoomed.
 */
const buildArrowGeometry = (
  contours: number[][],
  scale: ArrowScale,
): Float32Array => {
  const positions: number[] = []
  const cos = Math.cos(ARROW_BARB_RAD)
  const sin = Math.sin(ARROW_BARB_RAD)
  for (const contour of contours) {
    const points = contour.length / 2
    if (points < 2) continue
    const base = worldOffsetFor(contour)
    for (let copy = 0; copy < WORLD_COPIES; copy += 1) {
      const offset = base + copy
      const run = new Float32Array(points * 2)
      for (let index = 0; index < points; index += 1) {
        run[index * 2] = longitudeToWorldContinuous(contour[index * 2]) + offset
        run[index * 2 + 1] = latitudeToWorld(contour[index * 2 + 1])
      }
      const distances = new Float32Array(points)
      let total = 0
      for (let index = 1; index < points; index += 1) {
        total += Math.hypot(
          run[index * 2] - run[(index - 1) * 2],
          run[index * 2 + 1] - run[(index - 1) * 2 + 1],
        )
        distances[index] = total
      }
      if (total <= 0 || total < scale.minimumRun) continue
      const count = Math.max(
        1,
        Math.min(ARROW_MAX_PER_RUN, Math.round(total / scale.spacing)),
      )
      for (let arrow = 0; arrow < count; arrow += 1) {
        const target = (total * (arrow + 1)) / (count + 1)
        let segment = 1
        while (segment < points - 1 && distances[segment] < target) segment += 1
        const start = distances[segment - 1]
        const span = distances[segment] - start
        const fraction = span > 0 ? (target - start) / span : 0
        const ax = run[(segment - 1) * 2]
        const ay = run[(segment - 1) * 2 + 1]
        const bx = run[segment * 2]
        const by = run[segment * 2 + 1]
        const dx = bx - ax
        const dy = by - ay
        const length = Math.hypot(dx, dy)
        if (length <= 0) continue
        const tx = dx / length
        const ty = dy / length
        // Screen-space perpendicular. Mercator is conformal, so this is the screen perpendicular
        // as well as the world one.
        const px = -ty
        const py = tx
        const centreX = ax + dx * fraction
        const centreY = ay + dy * fraction
        const half = scale.shaft / 2
        const tipX = centreX + tx * half
        const tipY = centreY + ty * half
        const tailX = centreX - tx * half
        const tailY = centreY - ty * half
        const backX = tipX - tx * scale.barb * cos
        const backY = tipY - ty * scale.barb * cos
        const sideX = px * scale.barb * sin
        const sideY = py * scale.barb * sin
        positions.push(
          tailX, tailY, 0, tipX, tipY, 0,
          tipX, tipY, 0, backX + sideX, backY + sideY, 0,
          tipX, tipY, 0, backX - sideX, backY - sideY, 0,
        )
      }
    }
  }
  return new Float32Array(positions)
}

const buildGeometry = (
  contours: number[][],
): { positions: Float32Array; distances: Float32Array } => {
  // Two copies of every run. The camera window is `longitudeToWorld` of the map bounds,
  // which folds the west edge into [0,1) and then allows the east edge past 1, so it always
  // lies inside [0,2) -- but the geometry only ever existed in [0,1]. Everything east of the
  // antimeridian was therefore blank in the steering layer, the wind trails and the heatmap
  // alike, and it came back on its own as soon as the reader panned far enough east for the
  // camera to land inside [0,1) again. Emitting the run at its own offset and one integer
  // east of it covers [0,2) exactly, which is the whole range the camera can ask for.
  //
  // A copy rather than a wrap because this has to hold without knowing the viewport: the
  // geometry is built once per field and reused as the reader pans, which is what keeps a pan
  // from re-tracing thirteen thousand lines. `worldCopies` is the constant because the bound
  // it covers is a property of the projection, not of this run.
  const segmentsPerCopy = () => {
    let total = 0
    for (const contour of contours) {
      const points = contour.length / 2
      if (points >= 2) total += points - 1
    }
    return total
  }
  const segments = segmentsPerCopy() * WORLD_COPIES

  const positions = new Float32Array(segments * 6)
  const distances = new Float32Array(segments * 2)
  let cursor = 0
  // Carried across the copies of a run, declared without a value because the first thing
  // every iteration of either loop does is set it.
  let travelled: number
  let previous: [number, number] | null

  for (const contour of contours) {
    const points = contour.length / 2
    // The whole run is placed by one offset rather than each vertex being wrapped on its own.
    //
    // A run's longitudes are already continuous, so consecutive vertices are always less than half
    // a world apart, which is what lets a contour that crosses the antimeridian stay one line.
    // `longitudeToWorld` then folds every longitude back into [0,1] -- correct for a point, and
    // wrong for a polyline: a vertex at -180.25 becomes 0.999 while the one before it at -179.75
    // is 0.001, and the segment between them is drawn as a chord right across the map.
    //
    // On the real Ragasa run that put 99 segments like that on screen, each one a bright
    // horizontal line across latitudes where the field has no level at all, crossing contours
    // that cannot cross anything. They moved when the reader changed step because each hour
    // crosses the seam differently. Folding the run as a whole by the one integer that brings
    // it back into view keeps the line continuous and draws the part past the seam where it
    // belongs, just the other side of the edge.
    const base = worldOffsetFor(contour)
    for (let copy = 0; copy < WORLD_COPIES; copy += 1) {
      const offset = base + copy
      travelled = 0
      previous = null
      for (let index = 0; index < points; index += 1) {
        const point: [number, number] = [
          longitudeToWorldContinuous(contour[index * 2]) + offset,
          latitudeToWorld(contour[index * 2 + 1]),
        ]
        if (previous === null) {
          previous = point
          continue
        }
        const leg = Math.hypot(point[0] - previous[0], point[1] - previous[1])
        positions[cursor] = previous[0]
        positions[cursor + 1] = previous[1]
        positions[cursor + 2] = 0
        positions[cursor + 3] = point[0]
        positions[cursor + 4] = point[1]
        positions[cursor + 5] = 0
        distances[cursor / 3] = travelled
        travelled += leg
        distances[cursor / 3 + 1] = travelled
        cursor += 6
        previous = point
      }
    }
  }
  return { positions, distances }
}

/** Attach the per-segment distances the dash pattern is measured against. */
const applyDistances = (mesh: LineSegments2, distances: Float32Array): void => {
  const buffer = new THREE.InstancedInterleavedBuffer(distances, 2, 1)
  mesh.geometry.setAttribute(
    'instanceDistanceStart',
    new THREE.InterleavedBufferAttribute(buffer, 1, 0),
  )
  mesh.geometry.setAttribute(
    'instanceDistanceEnd',
    new THREE.InterleavedBufferAttribute(buffer, 1, 1),
  )
}
