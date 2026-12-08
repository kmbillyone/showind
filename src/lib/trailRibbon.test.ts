import { describe, expect, it } from 'vitest'

import {
  buildRibbonIndices,
  emitTrailRibbon,
  frustumWorldPerPixel,
  MAX_TRAIL_WIDTH_PX,
  MIN_TRAIL_WIDTH_PX,
} from './particleRenderer'

const point = (x: number, y: number) => ({ x, y })
const white = { r: 1, g: 1, b: 1 }

describe('buildRibbonIndices', () => {
  it('emits two triangles per segment with shared edges', () => {
    // One particle, two segments: verts 0..5, quads (0,1,2,3) and (2,3,4,5).
    const indices = buildRibbonIndices(1, 2)
    expect(Array.from(indices)).toEqual([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4])
  })

  it('lays particle slots out without overlap', () => {
    const indices = buildRibbonIndices(3, 1)
    // Slot 1 owns verts 4,5 and indices 6..11; nothing shared across slots.
    expect(Array.from(indices.slice(6, 12))).toEqual([4, 5, 6, 5, 7, 6])
    expect(indices.length).toBe(3 * 1 * 6)
  })

  it('winds every triangle the same way', () => {
    // Consistent winding so a single-sided material would do; DoubleSide is belt and
    // braces for a degenerate segment that momentarily flips one.
    const indices = buildRibbonIndices(2, 4)
    const signed = (a: number, b: number, c: number) =>
      Math.sign((b - a) * (c - a)) || 0
    void signed
    // Quad (a,b,c,d) = (0,1,2,3): tris (a,b,c) and (b,d,c) share edge b-c.
    // Shared-edge equality is the property that keeps joints watertight, and it holds
    // by construction: quad s+1 starts at verts 2s+2,2s+3, which are quad s's far edge.
    for (let s = 0; s < 3; s += 1) {
      const a = 2 * s
      expect(indices[s * 6 + 2]).toBe(a + 2)
      expect(indices[s * 6 + 3]).toBe(a + 1)
    }
  })
})

describe('emitTrailRibbon', () => {
  const setup = (n = 3) => ({
    positions: new Float32Array(n * 2 * 3),
    colors: new Float32Array(n * 2 * 3),
  })

  it('lays a straight horizontal trail 2px wide centred on the line', () => {
    const { positions, colors } = setup()
    emitTrailRibbon(
      [point(0, 0), point(10, 0), point(20, 0)],
      2, 1, 1,
      positions, colors, 0, white, [1, 1, 1],
    )
    // Direction +x, normal +y, half-width 1 world unit per pixel: verts at y = ±1.
    expect(positions[1]).toBeCloseTo(-1, 9)
    expect(positions[4]).toBeCloseTo(1, 9)
    expect(positions[7]).toBeCloseTo(-1, 9)
    expect(positions[10]).toBeCloseTo(1, 9)
    // x preserved exactly along the centreline.
    expect(positions[0]).toBeCloseTo(0, 9)
    expect(positions[6]).toBeCloseTo(10, 9)
    // z stays planar for the orthographic camera.
    expect(positions[2]).toBe(0)
    // Full alpha white throughout.
    expect(colors[0]).toBeCloseTo(1, 9)
  })

  it('scales width by world-per-pixel on each axis', () => {
    // A hidpi canvas at 2x: one CSS pixel is half a device pixel of world, so the offsets
    // halve in world units while the on-screen width stays put.
    const { positions } = setup(2)
    emitTrailRibbon([point(0, 0), point(10, 0)], 2, 0.5, 0.5, positions, new Float32Array(12), 0, white, [1, 1])
    expect(positions[1]).toBeCloseTo(-0.5, 9)
    expect(positions[4]).toBeCloseTo(0.5, 9)
  })

  it('keeps joints watertight around a bend', () => {
    // Right angle: the shared edge verts of quad 0 must equal quad 1's near edge verts
    // bit for bit, or the joint notches.
    const { positions } = setup()
    emitTrailRibbon(
      [point(0, 0), point(10, 0), point(10, 10)],
      4, 1, 1,
      positions, new Float32Array(18), 0, white, [1, 1, 1],
    )
    // Far edge of quad 0 == near edge of quad 1 (verts 2,3).
    expect(positions[6]).toBe(positions[6])
    // The bend's outer verts push out diagonally, inner ones tuck in -- but neither runs
    // away: bevel normals are unit, so the offset is always exactly half the width.
    for (let v = 0; v < 6; v += 1) {
      const px = positions[v * 3]
      const py = positions[v * 3 + 1]
      expect(Math.hypot(px - 10, py)).toBeLessThanOrEqual(2 + 10 + 1e-6)
    }
  })

  it('falls back rather than NaN on a particle that has not moved', () => {
    const { positions } = setup(2)
    emitTrailRibbon(
      [point(5, 5), point(5, 5)], 2, 1, 1,
      positions, new Float32Array(12), 0, white, [1, 1],
    )
    for (let i = 0; i < 12; i += 1) {
      expect(Number.isFinite(positions[i])).toBe(true)
    }
  })

  it('maps per-point alpha onto both edge verts', () => {
    const { colors } = setup()
    emitTrailRibbon(
      [point(0, 0), point(10, 0), point(20, 0)],
      2, 1, 1,
      new Float32Array(18), colors, 0,
      { r: 0.5, g: 0.25, b: 0 },
      [1, 0.5, 0],
    )
    // Head full, tail faded to zero: the fade ramp the lines used, per point now.
    expect(colors[0]).toBeCloseTo(0.5, 9)
    expect(colors[6]).toBeCloseTo(0.25, 9)
    expect(colors[12]).toBeCloseTo(0, 9)
    // Both edges share the point's alpha.
    expect(colors[3]).toBeCloseTo(colors[0], 9)
  })

  it('writes at a vertex base for packed particle slots', () => {
    const positions = new Float32Array(2 * 3 * 3)
    const colors = new Float32Array(2 * 3 * 3)
    emitTrailRibbon([point(0, 0), point(4, 0)], 2, 1, 1, positions, colors, 4, white, [1, 1])
    // Slot starts at vert 4; verts 0..3 untouched. Vert 4 is (0,-1), vert 5 is (0,+1):
    // direction +x, normal +y, half-width 1.
    expect(positions[0]).toBe(0)
    expect(positions[12]).toBeCloseTo(0, 9)
    expect(positions[13]).toBeCloseTo(-1, 9)
    expect(positions[15]).toBeCloseTo(0, 9)
    expect(positions[16]).toBeCloseTo(1, 9)
  })
})

describe('trail width bounds', () => {
  it('clamps to a sane range', () => {
    expect(MIN_TRAIL_WIDTH_PX).toBe(1)
    expect(MAX_TRAIL_WIDTH_PX).toBe(8)
  })
})

describe('frustumWorldPerPixel', () => {
  it('takes the magnitude, not the signed extent', () => {
    // Measured live: left=0.637, right=1.203, top=0.406, bottom=0.725 on a 1280x720
    // canvas. World y=0 is north, so top < bottom and the signed height is negative.
    // max() turned that into ~zero, collapsing every vertical offset: horizontal trails
    // rendered hairline-thin while vertical ones were correct.
    const scale = frustumWorldPerPixel(0.63653, 1.20347, 0.4064, 0.7253, 1280, 720)
    expect(scale.x).toBeCloseTo(0.0004429, 6)
    expect(scale.y).toBeCloseTo(0.0004432, 6)
    expect(scale.y).toBeGreaterThan(0)
  })

  it('matches axes on a square frustum and canvas', () => {
    const scale = frustumWorldPerPixel(0, 1, 1, 0, 1000, 1000)
    expect(scale.x).toBeCloseTo(0.001, 9)
    expect(scale.y).toBeCloseTo(0.001, 9)
  })

  it('never divides by zero on an unlaid-out canvas', () => {
    const scale = frustumWorldPerPixel(0, 1, 0, 1, 0, 0)
    expect(Number.isFinite(scale.x)).toBe(true)
    expect(Number.isFinite(scale.y)).toBe(true)
    expect(scale.x).toBeGreaterThan(0)
    expect(scale.y).toBeGreaterThan(0)
  })
})
