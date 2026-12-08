import * as THREE from 'three/webgpu'
import { beforeEach, describe, expect, it } from 'vitest'

import { SteeringLines } from './steeringLines'
import type { ContourBand } from './steeringLines'

/**
 * The steering contours, as drawn.
 *
 * Nothing here needs a GPU: the scene, the materials and the geometry are all built before a
 * renderer touches them, so the drawing logic can be asserted directly. What is *not* asserted
 * is that pixels appear -- that needs a context, and the one check that had a context confirmed
 * only that the underlying material applies and advances a dash pattern. Everything here is the
 * wiring around that material, and a change to the material's own behaviour would pass this file.
 */

/** A contour as flat [longitude, latitude] pairs, in world coordinates already projected. */
const contour = (points: number[][]): number[] => points.flat()

/** Everything the lines have put in the scene. The scene starts empty and only these arrive. */
const meshesIn = (scene: THREE.Scene): THREE.Object3D[] => scene.children

const materialOf = (mesh: THREE.Object3D): Record<string, unknown> =>
  (mesh as unknown as { material: Record<string, unknown> }).material

/**
 * How many segments a mesh's geometry holds.
 *
 * Read from the attribute's count rather than from the length of the array behind it: the
 * vertex buffer is interleaved, start and end xyz in one stride, so its length is twice what a
 * reader would count by hand and saying "8 vertices" would be quietly wrong.
 */
const segmentCount = (mesh: THREE.Object3D): number =>
  (mesh as unknown as {
    geometry: { attributes: { instanceStart?: { count: number } } }
  }).geometry.attributes.instanceStart?.count ?? 0

/** Where a mesh's geometry actually put its vertices. */
const positionsOf = (mesh: THREE.Object3D): Float32Array => {
  const attribute = (mesh as unknown as {
    geometry: { attributes: { instanceStart?: { data: { array: Float32Array } } } }
  }).geometry.attributes.instanceStart
  return attribute ? (attribute.data.array as Float32Array) : new Float32Array(0)
}

describe('the steering contours', () => {
  let scene: THREE.Scene
  let lines: SteeringLines

  beforeEach(() => {
    scene = new THREE.Scene()
    lines = new SteeringLines({ scene, reducedMotion: () => false })
  })

  it('draws nothing until it is given something to draw', () => {
    lines.setContours([])
    expect(meshesIn(scene)).toHaveLength(0)
  })

  it('draws a contour and its travelling marks as two passes over one geometry', () => {
    // One geometry, two readings: the thin line is the height pattern and the marks are the
    // flow. Drawing them from separate sources would let the two disagree about where a contour
    // is, which is the one thing they must not do.
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0], [2, 0]])] }])
    expect(meshesIn(scene)).toHaveLength(2)
    const [first, second] = meshesIn(scene)
    expect(positionsOf(first)).toHaveLength(positionsOf(second).length)
    expect(materialOf(first).dashed).toBe(false)
    expect(materialOf(second).dashed).toBe(true)
  })

  it('draws the contour itself, not only the marks riding on it', () => {
    // The regression this layer actually had. At 1px and a third opacity the contour was
    // invisible, so the only thing on screen was the dash fragments: a scatter of short strokes
    // that reads as noise rather than as a height map. The whole point of the change from
    // streamlines was that the picture is a field, and a field nobody can see is not one.
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0], [2, 0]])] }])
    const track = meshesIn(scene).find((mesh) => materialOf(mesh).dashed === false)
    const material = materialOf(track as THREE.Object3D)
    expect(Number(material.opacity)).toBeGreaterThanOrEqual(0.4)
    expect(Number(material.linewidth)).toBeGreaterThanOrEqual(1.2)
  })

  it('draws the marks as a line with a break in it, not a dotted trail', () => {
    // At half duty the contour was only half present, putting more gap on the map than line --
    // and a row of short dashes is indistinguishable from a row of short zigzags, which is the
    // failure the contour change was made to avoid.
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    const marks = meshesIn(scene).find((mesh) => materialOf(mesh).dashed === true)
    const material = materialOf(marks as THREE.Object3D)
    expect(Number(material.dashSize) / Number(material.gapSize)).toBeGreaterThan(2)
  })

  it('keeps the dash period in pixels, so it does not grow with the map', () => {
    // A dash length in world units is a screen length that changes with the zoom whether it was
    // asked to or not: the first version was several hundred pixels at the zoom the app opens at,
    // and the contours stopped being contours.
    const periodAt = (zoom: number): number => {
      const zoomScene = new THREE.Scene()
      const at = new SteeringLines({ scene: zoomScene, reducedMotion: () => false, zoom: () => zoom })
      at.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
      const marks = zoomScene.children.find((mesh) => materialOf(mesh).dashed === true)
      return Number(materialOf(marks as THREE.Object3D).dashSize) + Number(materialOf(marks as THREE.Object3D).gapSize)
    }
    // Twice the zoom is four times the world in view, so a screen-length period must quarter.
    expect(periodAt(4) / periodAt(2)).toBeCloseTo(0.25, 6)
  })

  it('reuses its meshes across redraws rather than building new materials', () => {
    lines.setContours([{ band: 1, contours: [contour([[0, 0], [1, 0]])] }])
    const before = meshesIn(scene).slice()
    lines.setContours([{ band: 1, contours: [contour([[5, 5], [6, 5]])] }])
    expect(meshesIn(scene)).toHaveLength(before.length)
    for (const [index, mesh] of meshesIn(scene).entries()) expect(mesh).toBe(before[index])
  })

  it('clears a band the new field does not contain', () => {
    // 200 hPa fills the fast bands; 850 hPa usually does not. The meshes are reused, so a
    // band missing from the new set must be emptied rather than left with the old level's
    // geometry -- otherwise switching level draws both fields at once.
    lines.setContours([
      { band: 0, contours: [contour([[0, 0], [1, 0]])] },
      { band: 3, contours: [contour([[0, 0], [1, 0]])] },
    ])
    lines.setContours([{ band: 0, contours: [contour([[2, 0], [3, 0]])] }])

    const drawn = meshesIn(scene).filter((mesh) => segmentCount(mesh) > 0)
    expect(drawn).toHaveLength(2) // band 0's hairline and its flow marks
    for (const mesh of meshesIn(scene)) {
      if (segmentCount(mesh) === 0) expect((mesh as THREE.Mesh).visible).toBe(false)
    }
  })

  it('gives the marks a non-zero dash offset to move from', () => {
    // A falsy offset resolves to a literal in the shader instead of a uniform, so a material
    // first drawn at zero has no offset to move and every later value is dropped without a
    // word logged. The marks would sit still for ever.
    //
    // Negative, not positive: the shader adds the offset to the distance along the line, so a
    // growing positive offset walks the marks toward the first vertex, which is the upwind end.
    // See `which way the marks travel` for the whole chain.
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    const marks = meshesIn(scene).find((mesh) => materialOf(mesh).dashed === true)
    expect(materialOf(marks as THREE.Object3D).dashOffset).toBeLessThan(0)
  })

  it('crowds the dashes together as the band gets faster', () => {
    // Density is one of the speed encodings, so it has to be ordered and legible: two bands with
    // the same period would draw the same picture and the reader would see a difference that is
    // not there.
    const periods: number[] = []
    for (const band of [0, 1, 2, 3]) {
      const bandScene = new THREE.Scene()
      new SteeringLines({ scene: bandScene, reducedMotion: () => false })
        .setContours([{ band, contours: [contour([[0, 0], [1, 0]])] }])
      const marks = bandScene.children.find((mesh) => materialOf(mesh).dashed === true)
      const material = materialOf(marks as THREE.Object3D)
      periods.push(Number(material.dashSize) + Number(material.gapSize))
    }
    for (let index = 1; index < periods.length; index += 1) {
      expect(periods[index]).toBeLessThan(periods[index - 1])
    }
  })

  it('moves the marks, and moves the faster ones faster', () => {
    lines.setContours([
      { band: 0, contours: [contour([[0, 0], [1, 0]])] },
      { band: 3, contours: [contour([[0, 0], [1, 0]])] },
    ])
    lines.update(1)
    const offsets = meshesIn(scene)
      .filter((mesh) => materialOf(mesh).dashed === true)
      .map((mesh) => Number(materialOf(mesh).dashOffset))
    expect(offsets).toHaveLength(2)
    // Negative, and the faster band further from zero: the offset grows downward because that is
    // the direction that walks the marks downwind. Compare magnitudes, not the signed values.
    expect(offsets[0]).toBeLessThan(0)
    expect(Math.abs(offsets[1])).toBeGreaterThan(Math.abs(offsets[0]))
  })

  it('advances by elapsed time rather than by frame, so a dropped frame changes nothing', () => {
    // A dash speed that depended on frame rate would be a claim about the map's performance
    // rather than about the wind. Two seconds delivered as one step must land in the same place
    // as two seconds delivered as four.
    const offsetAfter = (steps: number[]): number => {
      const stepsScene = new THREE.Scene()
      const stepped = new SteeringLines({ scene: stepsScene, reducedMotion: () => false })
      stepped.setContours([{ band: 1, contours: [contour([[0, 0], [1, 0]])] }])
      for (const step of steps) stepped.update(step)
      const marks = stepsScene.children.find((mesh) => materialOf(mesh).dashed === true)
      return Number(materialOf(marks as THREE.Object3D).dashOffset)
    }
    expect(offsetAfter([0.5, 0.5, 0.5, 0.5])).toBeCloseTo(offsetAfter([2]), 10)
  })

  it('holds the marks still for a reader who has asked for less motion', () => {
    // A still dashed line still carries its meaning: the gaps sit in one order along the path,
    // and the density still says how fast the flow is. What goes away is the movement.
    const quietScene = new THREE.Scene()
    const quiet = new SteeringLines({ scene: quietScene, reducedMotion: () => true })
    quiet.setContours([{ band: 2, contours: [contour([[0, 0], [1, 0]])] }])
    quiet.update(1)
    quiet.update(5)
    const marks = quietScene.children.find((mesh) => materialOf(mesh).dashed === true)
    expect(materialOf(marks as THREE.Object3D).dashOffset).toBe(0)
  })

  it('starts moving the moment reduced motion is switched off', () => {
    // Read per frame rather than sampled once, so a reader who turns it off mid-session sees
    // the marks start without reloading.
    let reduced = true
    const toggleScene = new THREE.Scene()
    const toggle = new SteeringLines({ scene: toggleScene, reducedMotion: () => reduced })
    toggle.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    const marks = toggleScene.children.find((mesh) => materialOf(mesh).dashed === true)
    const offset = () => Number(materialOf(marks as THREE.Object3D).dashOffset)

    toggle.update(1)
    expect(offset()).toBe(0)
    reduced = false
    toggle.update(1)
    // Downward, not upward: the marks travel downwind and the offset that does it decreases.
    expect(offset()).toBeLessThan(0)
  })

  it('stays cleared when a layer is closed, rather than coming back on the next frame', () => {
    // The meshes outlive a clear so a material is not rebuilt, which means a cleared layer still
    // has objects in the scene. An inference from their existence would bring the contours back
    // a frame later, for a layer the reader has closed.
    lines.setContours([
      { band: 0, contours: [contour([[0, 0], [1, 0]])] },
      { band: 1, contours: [contour([[0, 0], [1, 0]])] },
    ])
    lines.clear()
    lines.update(1)
    expect(meshesIn(scene).length).toBeGreaterThan(0)
    for (const mesh of meshesIn(scene)) {
      expect((mesh as THREE.Mesh).visible).toBe(false)
      expect(positionsOf(mesh)).toHaveLength(0)
    }
  })

  it('comes back when the layer is opened again', () => {
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    lines.clear()
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    for (const mesh of meshesIn(scene)) {
      expect((mesh as THREE.Mesh).visible).toBe(true)
      expect(positionsOf(mesh).length).toBeGreaterThan(0)
    }
  })

  it('places a vertex at the projected position, not its longitude and latitude', () => {
    // The contours live in the same normalised Mercator space as the particles. Drawn in
    // degrees they would sit in the wrong place and the wrong shape, wrong by an amount that
    // grows towards the poles.
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [0, 0]])] }])
    const positions = positionsOf(meshesIn(scene)[0])
    expect(positions[0]).toBeCloseTo(0.5, 6)
    expect(positions[1]).toBeCloseTo(0.5, 6)
  })

  it('gives every vertex a depth, because a line with no third coordinate is not a position', () => {
    lines.setContours([{ band: 0, contours: [contour([[10, 20], [11, 21]])] }])
    const positions = positionsOf(meshesIn(scene)[0])
    for (let index = 2; index < positions.length; index += 3) expect(positions[index]).toBe(0)
  })

  it('turns a contour into segments rather than chaining two contours together', () => {
    // A renderer reading a flat array cannot know where one contour ended, so packing them
    // together draws a chord across every gap between them -- a straight line across the field
    // that looks like structure in the atmosphere.
    lines.setContours([
      {
        band: 0,
        contours: [contour([[0, 0], [1, 0]]), contour([[80, -40], [81, -40]])],
      },
    ])
    // Two contours of two points are one segment each, and nothing joins them -- doubled by
    // the second world copy, which is the same two segments one world east.
    expect(segmentCount(meshesIn(scene)[0])).toBe(4)
  })

  it('skips a contour too short to be a line', () => {
    lines.setContours([{ band: 0, contours: [contour([[0, 0]]), contour([[0, 0], [1, 0]])] }])
    // The one-point contour is dropped in both copies, so only the two-point one survives,
    // twice over.
    expect(segmentCount(meshesIn(scene)[0])).toBe(2)
  })

  it('removes itself from the scene when disposed', () => {
    // A steering layer that outlived its renderer would keep drawing into a canvas nobody is
    // presenting, or leak WebGL objects with nothing left to free them.
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    lines.dispose()
    expect(meshesIn(scene)).toHaveLength(0)
    // And stays gone, rather than quietly adding itself back on the next frame.
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    lines.update(1)
    expect(meshesIn(scene)).toHaveLength(0)
  })

  it('takes the bands in whatever order they arrive', () => {
    // The renderer keys its meshes by band index, so a set built by iterating a map cannot
    // assume it was sorted -- and a band that silently went missing would be invisible.
    const bands: ContourBand[] = [
      { band: 3, contours: [contour([[0, 0], [1, 0]])] },
      { band: 0, contours: [contour([[0, 0], [1, 0]])] },
    ]
    lines.setContours(bands)
    expect(meshesIn(scene)).toHaveLength(4)
  })
})
/**
 * A contour that crosses the antimeridian must stay one line.
 *
 * A run's longitudes are already continuous, so consecutive vertices are always less than half a
 * world apart, which is the whole reason a contour crossing the antimeridian survives as a single
 * polyline instead of breaking at the seam. Rendering then folded every longitude back into
 * [0,1] individually -- right for a particle, which is one place, wrong for a line, which is a
 * sequence. A vertex at -180.25 came back as 0.999 and the one before it at -179.75 as 0.001, so
 * the segment between them was drawn as a chord right across the map.
 *
 * On the real Ragasa run that put 99 such segments on screen at once: bright horizontal lines
 * across latitudes where the field has no level at all, crossing contours that cannot cross
 * anything, and moving when the reader changed step because each hour crosses the seam
 * differently. Isolines of one field never intersect, which is what made them obviously not part
 * of the picture.
 */
describe('a contour crossing the antimeridian', () => {
  let scene: THREE.Scene
  let lines: SteeringLines

  beforeEach(() => {
    scene = new THREE.Scene()
    lines = new SteeringLines({ scene, reducedMotion: () => false })
  })

  it('draws no segment that jumps across the map', () => {
    // Unwrapped: 181 and 182 are what 179 and 178 become once the run continues over the seam.
    const run = contour([
      [177, 0], [178, 0], [179, 0], [181, 0], [182, 0], [183, 0],
    ])
    lines.setContours([{ band: 0, contours: [run] }])

    for (const mesh of meshesIn(scene)) {
      const positions = positionsOf(mesh)
      // Interleaved start xyz then end xyz, so a segment is two points six numbers apart.
      for (let index = 0; index + 5 < positions.length; index += 6) {
        const from = positions[index]
        const to = positions[index + 3]
        expect(Math.abs(to - from)).toBeLessThan(0.05)
      }
    }
  })

  it('draws the run straddling the edge rather than folded back onto one side', () => {
    const run = contour([[177, 0], [178, 0], [179, 0], [181, 0], [182, 0], [183, 0]])
    lines.setContours([{ band: 0, contours: [run] }])

    const xs: number[] = []
    for (const mesh of meshesIn(scene)) {
      const positions = positionsOf(mesh)
      // The first world copy only: the second is this run again a whole world east, and
      // folding both into one span would say the run had got longer.
      const firstCopy = positions.length / 2
      for (let index = 0; index + 5 < firstCopy; index += 6) {
        xs.push(positions[index], positions[index + 3])
      }
    }
    // 177..183 degrees east is 0.9917 through to 1.0083 of a world. Shifted as a whole by the
    // one integer that brings it into view, the run straddles the edge -- which is where a
    // contour crossing the dateline belongs -- instead of having its far end wrapped back on
    // top of its near end.
    expect(Math.min(...xs)).toBeLessThan(0)
    expect(Math.max(...xs)).toBeGreaterThan(0)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6 / 360, 4)
  })

  it('has geometry in front of a camera looking east of the antimeridian', () => {
    // The camera window is `longitudeToWorld` of the map bounds, so it runs from `west` in
    // [0,1) eastwards and its east edge can sit past 1. With the run only in [0,1], a reader
    // panned to show 180E and beyond got no steering layer at all there, and got it back on
    // their own as soon as the camera fell back inside [0,1). Both copies must be present for
    // every run, so this asks about the range [1, 2) rather than about a particular viewport.
    lines.setContours([{ band: 0, contours: [contour([[-175, 0], [-174, 0]])] }])
    const positions = positionsOf(meshesIn(scene)[0])
    const firstCopy: number[] = []
    const secondCopy: number[] = []
    for (let index = 0; index + 5 < positions.length; index += 6) {
      // Two segments here, and the second is the world-east copy, so the array splits in half.
      ;(index === 0 ? firstCopy : secondCopy).push(positions[index], positions[index + 3])
    }
    // -175 and -174 sit either side of zero in [0,1), a degree apart.
    expect(Math.max(...firstCopy) - Math.min(...firstCopy)).toBeCloseTo(1 / 360, 4)
    // The same two degrees, one world east: 185 and 186 are 1.0028 and 1.0056, so this is
    // what a camera sitting at 1.01 actually draws.
    expect(Math.min(...secondCopy)).toBeCloseTo(((-175 + 180) / 360) + 1, 4)
    expect(Math.max(...secondCopy)).toBeCloseTo(((-174 + 180) / 360) + 1, 4)
  })

  it('leaves an ordinary run where it was', () => {
    lines.setContours([{ band: 0, contours: [contour([[10, 20], [11, 20], [12, 20]])] }])
    const positions = positionsOf(meshesIn(scene)[0])
    const from = positions[0]
    const to = positions[positions.length - 3]
    expect(from).toBeCloseTo((10 + 180) / 360, 3)
    // The last segment is the second copy: this run again, one whole world east. It is there
    // so a camera looking past 180 has geometry in front of it, which is the whole reason the
    // copy exists -- without it, everything east of the antimeridian drew nothing.
    expect(to).toBeCloseTo((12 + 180) / 360 + 1, 3)
  })
})

/**
 * Contours and streamlines are one decision, not two.
 *
 * Both the hairline underneath and the length of the dash come from the same question -- is this
 * the shape of a height field, or the path of a wind -- so they are answered together and a
 * streamline cannot end up with a contour's underlay or a contour's duty. The underlay is the
 * one that would actually mislead: it sits in every gap, so a dashed line comes out solid.
 */
describe('the two kinds of line', () => {
  const dashRatioOf = (mesh: THREE.Object3D): number =>
    Number(materialOf(mesh).dashSize) / Number(materialOf(mesh).gapSize)

  const withLines = (track: boolean) => {
    const scene = new THREE.Scene()
    const lines = new SteeringLines({ scene, reducedMotion: () => false })
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }], { track })
    return { scene, lines }
  }

  it('gives a streamline no hairline, so its gaps stay gaps', () => {
    const { scene } = withLines(false)
    // The hairline mesh is built either way -- it is kept so a material is not rebuilt on every
    // step -- so what matters is that it is hidden rather than absent.
    const hairline = meshesIn(scene).find((mesh) => materialOf(mesh).dashed !== true)
    expect(hairline).toBeDefined()
    expect((hairline as THREE.Object3D).visible).toBe(false)
  })

  it('keeps the hairline under a contour, where it joins a sparse dash up into a curve', () => {
    const { scene } = withLines(true)
    const hairline = meshesIn(scene).find((mesh) => materialOf(mesh).dashed !== true)
    expect((hairline as THREE.Object3D).visible).toBe(true)
  })

  it('opens the gap on a streamline and not on a contour', () => {
    const dashed = (track: boolean): number =>
      dashRatioOf(meshesIn(withLines(track).scene).find((m) => materialOf(m).dashed === true) as THREE.Object3D)
    // More line than gap on a contour, as it was, and more gap than line on a streamline.
    expect(dashed(true)).toBeGreaterThan(2)
    expect(dashed(false)).toBeLessThan(1.6)
    expect(dashed(false)).toBeLessThan(dashed(true))
  })

  it('re-points the dash material when the kind changes, rather than only at first draw', () => {
    const scene = new THREE.Scene()
    const lines = new SteeringLines({ scene, reducedMotion: () => false })
    const dashes = (): number =>
      dashRatioOf(meshesIn(scene).find((m) => materialOf(m).dashed === true) as THREE.Object3D)

    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }], { track: true })
    const asContour = dashes()
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }], { track: false })
    expect(dashes()).toBeLessThan(asContour)
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }], { track: true })
    expect(dashes()).toBeCloseTo(asContour, 5)
  })
})

/**
 * The marks have to travel with the wind, and on this material that means a *negative* offset.
 *
 * The chain, because none of it is guessable from the call site:
 *
 *   lineDist = distance * dashScale + dashOffset      (Line2NodeMaterial)
 *   discard where lineDist mod (dashSize + gapSize) > dashSize
 *
 * The dash is on where `distance + dashOffset` is in the first part of the period, so growing the
 * offset moves it toward *smaller* distance -- toward the first vertex. `traceStreamline` stores a
 * run from its upwind end, through the seed, to its downwind end, so a positive offset walks the
 * marks upwind.
 *
 * The geometry was right and the animation was wrong, and the two are read as one thing. At
 * 29.3151N 135.0948E on the 5946 gpm ridge at +42 h, every band circulates clockwise -- negative on
 * the circulation integral at every radius from 400 to 1000 km -- and the layer showed them
 * anticlockwise.
 */
describe('which way the marks travel', () => {
  const dashedMesh = (scene: THREE.Scene): THREE.Object3D =>
    meshesIn(scene).find((mesh) => materialOf(mesh).dashed === true) as THREE.Object3D

  const offsetOf = (mesh: THREE.Object3D): number =>
    Number((materialOf(mesh) as { dashOffset: number }).dashOffset)

  it('decreases over time, because the shader adds the offset', () => {
    const scene = new THREE.Scene()
    const lines = new SteeringLines({ scene, reducedMotion: () => false })
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    const mesh = dashedMesh(scene)

    lines.update(1)
    const afterOneSecond = offsetOf(mesh)
    lines.update(1)
    const afterTwoSeconds = offsetOf(mesh)

    expect(afterTwoSeconds).toBeLessThan(afterOneSecond)
    expect(afterOneSecond).not.toBe(0)
  })

  it('starts from a non-zero offset, or there is no uniform to move', () => {
    const scene = new THREE.Scene()
    const lines = new SteeringLines({ scene, reducedMotion: () => false })
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    // A falsy offset is resolved to a literal zero and the uniform is never created, after which
    // every value is silently dropped and the marks sit still for ever with nothing logged.
    expect(offsetOf(dashedMesh(scene))).not.toBe(0)
  })

  it('is stationary when the reader has asked for less movement', () => {
    const scene = new THREE.Scene()
    const lines = new SteeringLines({ scene, reducedMotion: () => true })
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [1, 0]])] }])
    lines.update(3)
    expect(offsetOf(dashedMesh(scene))).toBe(0)
  })
})

/**
 * The fixed arrows are the direction cue that does not need the animation.
 *
 * A screenshot freezes the dash phase, and a reader who has asked for reduced motion never sees
 * the phase move at all. The arrows are geometry, so their meaning survives both. These tests
 * pin the parts that would silently make them useless: that they are drawn at all, that there is
 * one on a short run, that they point the way the run is stored, and that they do not survive a
 * band that has been cleared.
 */
describe('the fixed direction arrows', () => {
  let scene: THREE.Scene
  let lines: SteeringLines

  beforeEach(() => {
    scene = new THREE.Scene()
    lines = new SteeringLines({ scene, reducedMotion: () => false })
  })

  const arrowsIn = (target: THREE.Scene = scene): THREE.Object3D[] =>
    meshesIn(target).filter((mesh) => mesh.name === 'flow-arrows')

  const arrowMesh = (target: THREE.Scene = scene): THREE.Object3D => {
    const mesh = arrowsIn(target)[0]
    expect(mesh).toBeDefined()
    return mesh
  }

  /** Three segments per arrow, and the geometry holds both world copies. */
  const arrowsInMesh = (mesh: THREE.Object3D): number => segmentCount(mesh) / 6

  const draw = (lengthDegrees: number, zoom: number, target: THREE.Scene = scene): void => {
    const targetLines = target === scene
      ? lines
      : new SteeringLines({ scene: target, reducedMotion: () => false })
    targetLines.setContours(
      [{ band: 0, contours: [contour([[0, 0], [lengthDegrees, 0]])] }],
      { arrows: true, zoom },
    )
  }

  it('draws no arrows unless the caller asks for them', () => {
    lines.setContours([{ band: 0, contours: [contour([[0, 0], [5, 0]])] }])
    expect(arrowsIn()).toHaveLength(0)
  })

  it('puts one arrow on a short run and more along a long one', () => {
    const shortScene = new THREE.Scene()
    draw(1, 5, shortScene)
    const longScene = new THREE.Scene()
    draw(20, 5, longScene)

    expect(arrowsInMesh(arrowMesh(shortScene))).toBe(1)
    expect(arrowsInMesh(arrowMesh(longScene))).toBeGreaterThan(1)
  })

  it('points the arrow downstream, whichever way the run is stored', () => {
    // The shaft is the first segment: tail at 0..2, tip at 3..5. Eastward runs must point east,
    // and a run stored westward must point west. Drawing the same V on both would make the
    // arrow a decoration rather than a direction.
    draw(5, 5)
    const eastward = positionsOf(arrowMesh())
    expect(eastward[3]).toBeGreaterThan(eastward[0])

    const westScene = new THREE.Scene()
    const west = new SteeringLines({ scene: westScene, reducedMotion: () => false })
    west.setContours(
      [{ band: 0, contours: [contour([[5, 0], [0, 0]])] }],
      { arrows: true, zoom: 5 },
    )
    const westward = positionsOf(arrowMesh(westScene))
    expect(westward[3]).toBeLessThan(westward[0])
  })

  it('carries both world copies, like the lines it marks', () => {
    draw(1, 5)
    const positions = positionsOf(arrowMesh())
    // One arrow in each copy, three segments each, six vertices each.
    expect(positions).toHaveLength(36)
    expect(positions[18] - positions[0]).toBeCloseTo(1, 5)
  })

  it('keeps its screen size as the map zooms, by shrinking in world units', () => {
    // The glyph is a screen mark. If it kept a fixed world size it would grow into a banner at
    // zoom 7 and disappear at zoom 2.
    const shaftAt = (zoom: number): number => {
      const target = new THREE.Scene()
      draw(5, zoom, target)
      const positions = positionsOf(arrowMesh(target))
      return Math.hypot(positions[3] - positions[0], positions[4] - positions[1])
    }
    expect(shaftAt(2) / shaftAt(4)).toBeCloseTo(4, 4)
  })

  it('does not put a glyph on a line too short to carry one', () => {
    draw(0.05, 2)
    const mesh = arrowMesh()
    expect(segmentCount(mesh)).toBe(0)
    expect((mesh as THREE.Mesh).visible).toBe(false)
  })

  it('draws on a streamline as well as a contour', () => {
    lines.setContours(
      [{ band: 0, contours: [contour([[0, 0], [5, 0]])] }],
      { track: false, arrows: true, zoom: 5 },
    )
    expect((arrowMesh() as THREE.Mesh).visible).toBe(true)
    expect(segmentCount(arrowMesh())).toBeGreaterThan(0)
  })

  it('clears the arrows for a band the new field does not contain', () => {
    lines.setContours([
      { band: 0, contours: [contour([[0, 0], [5, 0]])] },
      { band: 3, contours: [contour([[0, 0], [5, 0]])] },
    ], { arrows: true, zoom: 5 })
    expect(arrowsIn()).toHaveLength(2)

    lines.setContours(
      [{ band: 0, contours: [contour([[1, 0], [6, 0]])] }],
      { arrows: true, zoom: 5 },
    )
    const drawn = arrowsIn().filter((mesh) => segmentCount(mesh) > 0)
    expect(drawn).toHaveLength(1)
    for (const mesh of arrowsIn()) {
      if (segmentCount(mesh) === 0) expect((mesh as THREE.Mesh).visible).toBe(false)
    }
  })

  it('clears with the layer, and stays cleared', () => {
    draw(5, 5)
    lines.clear()
    for (const mesh of arrowsIn()) {
      expect((mesh as THREE.Mesh).visible).toBe(false)
      expect(positionsOf(mesh)).toHaveLength(0)
    }
  })

  it('removes the arrows when a later draw does not ask for them', () => {
    draw(5, 5)
    const mesh = arrowMesh()
    lines.setContours(
      [{ band: 0, contours: [contour([[0, 0], [5, 0]])] }],
      { arrows: false, zoom: 5 },
    )
    expect((mesh as THREE.Mesh).visible).toBe(false)
    expect(segmentCount(mesh)).toBe(0)
  })

  it('stays put for a reader who has asked for less motion', () => {
    const quietScene = new THREE.Scene()
    const quiet = new SteeringLines({ scene: quietScene, reducedMotion: () => true })
    quiet.setContours(
      [{ band: 0, contours: [contour([[0, 0], [5, 0]])] }],
      { arrows: true, zoom: 5 },
    )
    const mesh = arrowMesh(quietScene)
    const before = positionsOf(mesh).slice()
    quiet.update(5)
    expect((mesh as THREE.Mesh).visible).toBe(true)
    expect(positionsOf(mesh)).toEqual(before)
  })

  it('is a solid mark, not another dash', () => {
    draw(5, 5)
    expect(materialOf(arrowMesh()).dashed).toBe(false)
  })

  it('removes its meshes when disposed', () => {
    draw(5, 5)
    expect(arrowsIn()).toHaveLength(1)
    lines.dispose()
    expect(arrowsIn()).toHaveLength(0)
  })
})
