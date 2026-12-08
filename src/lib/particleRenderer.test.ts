import { describe, expect, it } from 'vitest'
import {
  buildTrailRamp,
  DEFAULT_TRAIL_HEAD_GAIN,
  DEFAULT_TRAIL_TAIL_SHARE,
  DEFAULT_TRAIL_WIDTH_PX,
  interpolateTrailPoint,
  isFiniteWind,
  MAX_TRAIL_FALLOFF,
  MAX_TRAIL_HEAD_GAIN,
  MAX_TRAIL_TAIL_SHARE,
  MAX_TRAIL_WIDTH_PX,
  MIN_TRAIL_FALLOFF,
  MIN_TRAIL_HEAD_GAIN,
  MIN_TRAIL_TAIL_SHARE,
  trailCurveFromParams,
  trailSegmentX,
  trailWidthFromParams,
  wrapIntoWorldCopy,
} from './particleRenderer'

// The wind grid is the whole world, so particles cross the antimeridian and the
// trail has to follow them round rather than across. A world x is 0 at 180W and 1 at
// 180E, which means the seam is where a world x is near 0 or near 1, and a particle
// that has just crossed has a newest sample near 0 and an older one near 1.
const SEAM_OLDER = { x: 0.998, y: 0.5 }
const SEAM_NEWER = { x: 0.002, y: 0.5002 }
const SEAM_PARTICLE_X = 0.0022

// How the renderer turns a pair of trail points into a drawn segment: blend, then
// unwrap the far end relative to the near end. The tests below drive the real
// functions in that same order rather than restating the formula, so a change that
// reintroduces the bug has to reintroduce it in the code under test.
const drawnSpan = (firstX: number, older: { x: number; y: number }, newer: { x: number; y: number }, fraction: number) =>
  Math.abs(trailSegmentX(firstX, interpolateTrailPoint(older, newer, fraction).x) - firstX)

const degrees = (worldSpan: number) => worldSpan * 360

describe('a trail that crosses the antimeridian', () => {
  it('does not draw a line across the map', () => {
    // The bug this pins: blending 0.998 into 0.002 the long way puts the tail at the
    // far side of the world, and the segment from the particle to it is a bright
    // horizontal line straight across the view. At fraction 0.5 it reached x = 0.5,
    // which is 179 degrees of longitude from where the particle actually was.
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const point = interpolateTrailPoint(SEAM_OLDER, SEAM_NEWER, fraction)
      expect(point.x).not.toBeCloseTo(0.5, 3)
      expect(point.x).toBeGreaterThan(0.99)
      expect(point.x).toBeLessThan(1.01)
    }
  })

  it('keeps the drawn segment to the particles own motion', () => {
    // One trail sample moves at most about 0.004 of the world, so a drawn segment
    // spanning anything like that is the real displacement and nothing more.
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const span = drawnSpan(SEAM_PARTICLE_X, SEAM_OLDER, SEAM_NEWER, fraction)
      expect(degrees(span)).toBeLessThan(5)
    }
  })

  it('crosses the seam in the same direction throughout', () => {
    // The blend advances monotonically along the arc. If it ever doubled back, the
    // tail would fold over the head instead of trailing it.
    const xs = [0, 0.25, 0.5, 0.75, 1].map(
      (fraction) => interpolateTrailPoint(SEAM_OLDER, SEAM_NEWER, fraction).x,
    )
    for (let index = 1; index < xs.length; index += 1) {
      expect(xs[index]).toBeGreaterThanOrEqual(xs[index - 1])
    }
  })

  it('interpolates latitude normally, since it does not wrap', () => {
    const point = interpolateTrailPoint(SEAM_OLDER, SEAM_NEWER, 0.5)
    expect(point.y).toBeCloseTo(0.5001, 6)
  })
})

describe('a trail away from the seam', () => {
  it('is unchanged by the wrap handling', () => {
    // The overwhelming majority of particles never touch the seam. They must land on
    // exactly the same numbers as a plain blend, or the fix has changed the look of
    // the field to fix an edge case.
    const older = { x: 0.3, y: 0.4 }
    const newer = { x: 0.35, y: 0.41 }
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const point = interpolateTrailPoint(older, newer, fraction)
      expect(point.x).toBe(older.x + (newer.x - older.x) * fraction)
      expect(point.y).toBe(older.y + (newer.y - older.y) * fraction)
    }
  })

  it('handles a pair that is close to half a world apart either way', () => {
    // Exactly half is the ambiguous case. Either answer is defensible, but the drawn
    // segment must stay bounded so it cannot become a full world sweep.
    const point = interpolateTrailPoint({ x: 0.1, y: 0.5 }, { x: 0.6, y: 0.5 }, 0.5)
    expect(Math.abs(point.x - 0.1)).toBeLessThanOrEqual(0.5)
  })
})

describe('the two seam rules agree', () => {
  it('leaves an ordinary segment untouched', () => {
    // The invariant the original bug slipped through: the segment unwrap must be a
    // no-op for geometry that did not actually cross anything, otherwise the tail is
    // drawn somewhere other than where it was interpolated to.
    for (const firstX of [0.05, 0.3, 0.5, 0.72, 0.9]) {
      for (const offset of [-0.4, -0.1, 0.05, 0.2, 0.45]) {
        const secondX = firstX + offset
        expect(trailSegmentX(firstX, secondX)).toBeCloseTo(secondX, 12)
      }
    }
  })

  it('draws a seam crossing as the short hop', () => {
    expect(trailSegmentX(0.002, 1.002)).toBeCloseTo(0.002, 12)
    expect(trailSegmentX(0.998, -0.002)).toBeCloseTo(0.998, 12)
  })

  it('always takes the short arc, for every pair and every fraction', () => {
    // A blend may never sit further from its own starting sample than half the world,
    // whatever the pair is. That is the whole definition of going the short way round,
    // and it is the property the old blend violated: it produced a point up to 0.996
    // from where it started, which is what became the line across the map.
    for (let olderX = 0; olderX < 1; olderX += 0.05) {
      for (let newerX = 0; newerX < 1; newerX += 0.05) {
        for (const fraction of [0.25, 0.5, 0.75]) {
          const older = { x: olderX, y: 0.5 }
          const newer = { x: newerX, y: 0.5 }
          const point = interpolateTrailPoint(older, newer, fraction)
          expect(Number.isFinite(point.x)).toBe(true)
          expect(Math.abs(point.x - olderX)).toBeLessThanOrEqual(0.5 + 1e-9)
          // And the particle it trails must be no further from it than half a world.
          expect(drawnSpan(olderX, older, newer, fraction)).toBeLessThanOrEqual(0.5 + 1e-9)
        }
      }
    }
  })
})

describe('a wind sample with no data behind it', () => {
  it('is refused rather than integrated', () => {
    // A frame with holes makes the sampler return NaN. Integrating that would put
    // NaN into the position buffer and from there into the whole trail history,
    // where it outlives the hole, and what a NaN vertex draws is undefined and
    // differs between the WebGPU and WebGL2 backends.
    expect(isFiniteWind({ u: NaN, v: 1 })).toBe(false)
    expect(isFiniteWind({ u: 1, v: NaN })).toBe(false)
    expect(isFiniteWind({ u: NaN, v: NaN })).toBe(false)
  })

  it('refuses an infinite component, not just a missing one', () => {
    expect(isFiniteWind({ u: Infinity, v: 1 })).toBe(false)
    expect(isFiniteWind({ u: -Infinity, v: 0 })).toBe(false)
    expect(isFiniteWind({ u: 1, v: Infinity })).toBe(false)
  })

  it('accepts ordinary wind, including a dead calm', () => {
    expect(isFiniteWind({ u: 0, v: 0 })).toBe(true)
    expect(isFiniteWind({ u: -12.5, v: 4.25 })).toBe(true)
  })
})

describe('the world copy a particle lives in', () => {
  it('keeps a particle inside the camera window when that window is past the antimeridian', () => {
    // The camera window runs from `west`, which is folded into [0,1), eastwards by at most a
    // world. Wrapping into [0,1] instead put every particle off the left of a viewport showing
    // 180E and past, which is why the wind animation stopped there and returned when the reader
    // panned far enough east for the camera to fall back inside [0,1).
    const west = 0.94
    for (const x of [0.95, 1.02, 1.11, 1.94, -0.05, 0.02, 2.3]) {
      const wrapped = wrapIntoWorldCopy(x, west)
      expect(wrapped).toBeGreaterThanOrEqual(west)
      expect(wrapped).toBeLessThan(west + 1)
    }
  })

  it('leaves a particle that is already in the camera copy exactly where it is', () => {
    // The ordinary case must be untouched, or every existing view would change. Note that
    // "in the copy" is not "in [0,1)": a camera at west = 0.5 is looking at [0.5, 1.5), and a
    // particle at 1.2 is already in front of it.
    for (const west of [0, 0.25, 0.5, 0.75]) {
      for (const x of [west + 0.01, west + 0.4, west + 0.99]) {
        expect(wrapIntoWorldCopy(x, west)).toBeCloseTo(x, 9)
      }
    }
  })

  it('wraps the same longitude to different places in different world copies', () => {
    // 0.05 is 18 degrees east of the antimeridian. Looking at the first world it stays at
    // 0.05; looking at the copy east of the seam it has to be at 1.05 to be on screen.
    expect(wrapIntoWorldCopy(0.05, 0)).toBeCloseTo(0.05, 9)
    expect(wrapIntoWorldCopy(0.05, 1)).toBeCloseTo(1.05, 9)
  })
})

/**
 * The width the field opens at, which is a default unless a reader asks for another.
 *
 * The default is the whole point of this and it did not apply: `params.get` returns null
 * for an absent parameter, `Number(null)` is 0, and `Number.isFinite(0)` is true, so the
 * renderer treated "no parameter" as "zero pixels" and clamped it up to the narrowest
 * width it has. Every reader without `?trailwidth=` in the URL got a hairline, and the
 * two-pixel default reached nobody.
 */
describe('the trail width the field opens at', () => {
  it('is the default when the URL says nothing about it', () => {
    expect(DEFAULT_TRAIL_WIDTH_PX).toBe(2)
    expect(trailWidthFromParams(new URLSearchParams(''))).toBe(DEFAULT_TRAIL_WIDTH_PX)
    // With other parameters present, which is the normal case: they are not the width.
    expect(trailWidthFromParams(new URLSearchParams('probe=1&density=5000'))).toBe(
      DEFAULT_TRAIL_WIDTH_PX,
    )
  })

  it('honours a width the reader asked for', () => {
    expect(trailWidthFromParams(new URLSearchParams('trailwidth=5'))).toBe(5)
  })

  it('clamps a width that is absurd rather than obeying it', () => {
    // A hundred-pixel ribbon is not a trail, it is a smear that hides the field.
    expect(trailWidthFromParams(new URLSearchParams('trailwidth=100'))).toBe(MAX_TRAIL_WIDTH_PX)
    expect(trailWidthFromParams(new URLSearchParams('trailwidth=0.2'))).toBe(1)
  })

  it('falls back to the default for a width that is not one', () => {
    // Zero is a mistake rather than a request for no trail at all, and neither of these
    // is a number at all.
    expect(trailWidthFromParams(new URLSearchParams('trailwidth=0'))).toBe(DEFAULT_TRAIL_WIDTH_PX)
    expect(trailWidthFromParams(new URLSearchParams('trailwidth='))).toBe(DEFAULT_TRAIL_WIDTH_PX)
    expect(trailWidthFromParams(new URLSearchParams('trailwidth=abc'))).toBe(DEFAULT_TRAIL_WIDTH_PX)
  })
})

describe('the comet rendered behind each particle', () => {
  it('drops quickly behind a bright head, then leaves a long fading tail', () => {
    const ramp = buildTrailRamp(MAX_TRAIL_FALLOFF)
    const quarter = Math.round((ramp.length - 1) / 4)
    const halfway = Math.floor((ramp.length - 1) / 2)
    const threeQuarters = Math.round(((ramp.length - 1) * 3) / 4)
    expect(ramp[0]).toBeCloseTo(1.5, 6)
    expect(ramp[quarter]).toBeLessThan(0.25)
    expect(ramp[halfway]).toBeLessThan(ramp[quarter])
    // The tail does not disappear when the head falloff is raised: it remains a
    // faint, slowly fading line all the way to the true zero at the end.
    expect(ramp[threeQuarters]).toBeGreaterThan(0.02)
    expect(ramp[ramp.length - 1]).toBe(0)
  })

  it('does not shorten the tail when the head falloff is raised', () => {
    const gentle = buildTrailRamp(MIN_TRAIL_FALLOFF)
    const steep = buildTrailRamp(MAX_TRAIL_FALLOFF)
    const threeQuarters = Math.round(((gentle.length - 1) * 3) / 4)
    const halfway = Math.floor((gentle.length - 1) / 2)
    // The fixed linear tail is present at the same point on both curves.
    expect(gentle[threeQuarters]).toBeGreaterThan(0.02)
    expect(steep[threeQuarters]).toBeGreaterThan(0.02)
    // The control changes the bright head, not the tail.
    expect(gentle[halfway]).toBeGreaterThan(steep[halfway] * 1.5)
    for (let index = 1; index < gentle.length; index += 1) {
      expect(gentle[index]).toBeLessThanOrEqual(gentle[index - 1])
    }
  })
})

describe('trail curve controls', () => {
  it('opens on the tuned defaults when the URL says nothing', () => {
    expect(trailCurveFromParams(new URLSearchParams(''))).toEqual({
      headGain: DEFAULT_TRAIL_HEAD_GAIN,
      tailShare: DEFAULT_TRAIL_TAIL_SHARE,
    })
    expect(trailCurveFromParams(new URLSearchParams('probe=1&trailwidth=2'))).toEqual({
      headGain: DEFAULT_TRAIL_HEAD_GAIN,
      tailShare: DEFAULT_TRAIL_TAIL_SHARE,
    })
  })

  it('reads both head and tail overrides', () => {
    expect(trailCurveFromParams(new URLSearchParams('trailhead=8&trailtail=0.05'))).toEqual({
      headGain: 8,
      tailShare: 0.05,
    })
  })

  it('clamps out-of-range values and falls back for nonsense', () => {
    expect(trailCurveFromParams(new URLSearchParams('trailhead=100&trailtail=1'))).toEqual({
      headGain: MAX_TRAIL_HEAD_GAIN,
      tailShare: MAX_TRAIL_TAIL_SHARE,
    })
    expect(trailCurveFromParams(new URLSearchParams('trailhead=abc&trailtail=-1'))).toEqual({
      headGain: DEFAULT_TRAIL_HEAD_GAIN,
      tailShare: DEFAULT_TRAIL_TAIL_SHARE,
    })
    expect(trailCurveFromParams(new URLSearchParams('trailhead=0&trailtail='))).toEqual({
      headGain: DEFAULT_TRAIL_HEAD_GAIN,
      tailShare: DEFAULT_TRAIL_TAIL_SHARE,
    })
  })

  it('keeps the exported range sensible for the debug sliders', () => {
    expect(MIN_TRAIL_HEAD_GAIN).toBeLessThan(DEFAULT_TRAIL_HEAD_GAIN)
    expect(MAX_TRAIL_HEAD_GAIN).toBeGreaterThan(DEFAULT_TRAIL_HEAD_GAIN)
    expect(MIN_TRAIL_TAIL_SHARE).toBeLessThan(DEFAULT_TRAIL_TAIL_SHARE)
    expect(MAX_TRAIL_TAIL_SHARE).toBeGreaterThan(DEFAULT_TRAIL_TAIL_SHARE)
  })
})
