import { describe, expect, it } from 'vitest'
import { INITIAL_CENTRE, initialBoundsFor, isNarrow } from './viewport'

/** The inverse of the module under test, used to check what the reader actually sees. */
const mercatorY = (latitude: number) =>
  (1 - Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360)) / Math.PI) / 2
const latitudeAt = (y: number) => (Math.atan(Math.exp((1 - 2 * y) * Math.PI)) * 360) / Math.PI - 90

/** What the projection puts at the screen edges for a rectangle fitted to a window. */
const screenEdges = (width: number, height: number) => {
  const bounds = initialBoundsFor(width, height)
  const [west, south] = bounds[0]
  const [east, north] = bounds[1]
  const worldWidth = (east - west) / 360
  const worldHeight = mercatorY(south) - mercatorY(north)
  const scale = Math.min(width / worldWidth, height / worldHeight)
  const centreY = (mercatorY(south) + mercatorY(north)) / 2
  return {
    west,
    east,
    north,
    south,
    top: latitudeAt(centreY - height / 2 / scale),
    bottom: latitudeAt(centreY + height / 2 / scale),
  }
}

describe('the opening view', () => {
  it('has its left edge on 105.0999E, from 30.0715N to 8.3333N, on a wide screen', () => {
    const edges = screenEdges(1440, 900)
    expect(edges.west).toBe(105.0999)
    expect(edges.north).toBeCloseTo(30.0715, 4)
    expect(edges.south).toBeCloseTo(8.3333, 4)
  })

  it('lands those latitudes on the top and bottom edges, not inside them', () => {
    // The failure this guards against is a rectangle with a fixed east edge: on a wide
    // window the longitude binds, the latitude is left with slack, and the map opens
    // showing roughly three times the band that was asked for.
    for (const [width, height] of [
      [1440, 900],
      [1920, 1080],
      [1280, 1024],
    ]) {
      const edges = screenEdges(width, height)
      expect(edges.top).toBeCloseTo(30.0715, 4)
      expect(edges.bottom).toBeCloseTo(8.3333, 4)
    }
  })

  it('frames a phone on Hong Kong and the reference point, and nothing moves it', () => {
    // The whole point of removing the storm-driven re-frame: the opening view is a
    // constant, so it cannot depend on which system the run happened to contain. The
    // longitude span is now wider than the two anchors, because both are given a
    // margin, so this asserts the span is fixed rather than the edges.
    const spans = [[390, 844], [360, 780], [430, 932]].map(([w, h]) => {
      const edges = screenEdges(w, h)
      return (edges.east - edges.west).toFixed(6)
    })
    expect(new Set(spans).size).toBe(1)
  })

  it('keeps the same longitude on a phone however tall it is', () => {
    // Only the latitude band is derived. A taller phone must not zoom out in longitude
    // or Hong Kong slides off the left edge, and it must not zoom in either or the
    // storm leaves the right.
    const tall = initialBoundsFor(390, 1200)
    const short = initialBoundsFor(390, 700)
    expect(tall[0][0]).toBeCloseTo(short[0][0], 9)
    expect(tall[1][0]).toBeCloseTo(short[1][0], 9)
    // And the taller phone shows more of the band, which is the point of deriving it.
    expect(tall[0][1]).toBeLessThan(short[0][1])
  })

  it('holds the whole western North Pacific on a desktop', () => {
    const edges = screenEdges(1440, 900)
    expect(edges.west).toBeLessThan(115)
    expect(edges.east).toBeGreaterThan(138)
  })

  it('chooses the close view only when the screen is taller than it is wide', () => {
    expect(isNarrow(390, 844)).toBe(true)
    expect(isNarrow(1440, 900)).toBe(false)
    expect(isNarrow(760, 760)).toBe(false)
  })

  it('never produces an inverted rectangle', () => {
    // MapLibre does not throw on an inverted fit; it silently fits the wrong thing.
    for (const [width, height] of [
      [320, 480],
      [1440, 900],
      [3840, 2160],
      [1, 4000],
    ]) {
      const bounds = initialBoundsFor(width, height)
      expect(bounds[1][0]).toBeGreaterThan(bounds[0][0])
      expect(bounds[1][1]).toBeGreaterThan(bounds[0][1])
      expect(Number.isFinite(bounds[0][1])).toBe(true)
    }
  })

  it('seeds the constructor between the two framings rather than on a restated number', () => {
    // Only decides the first painted frame; the exact fit follows immediately.
    expect(INITIAL_CENTRE[1]).toBeCloseTo((8.3333 + 30.0715) / 2, 6)
    // Between the two framings' longitudes, so the first painted frame is not
    // somewhere neither of them opens on.
    expect(INITIAL_CENTRE[0]).toBeGreaterThan(114.1694)
    expect(INITIAL_CENTRE[0]).toBeLessThan(142)
  })
})

describe('the close view leaves the named places inside the frame', () => {
  const HK = 114.1694
  const STORM = 133.7

  /** Where a longitude lands across the screen, in screen pixels. */
  const xOf = (bounds: [[number, number], [number, number]], width: number, longitude: number) => {
    const [west] = bounds[0]
    const [east] = bounds[1]
    return ((longitude - west) / (east - west)) * width
  }

  it('puts Hong Kong a margin in from the left, not on it', () => {
    for (const [width, height] of [
      [390, 844],
      [360, 780],
      [430, 932],
      [320, 700],
    ]) {
      const bounds = initialBoundsFor(width, height)
      const x = xOf(bounds, width, HK)
      expect(x).toBeGreaterThan(width * 0.04)
      expect(x).toBeLessThan(width * 0.12)
    }
  })

  it('still holds the reference point, with a margin at the right too', () => {
    for (const [width, height] of [
      [390, 844],
      [430, 932],
    ]) {
      const bounds = initialBoundsFor(width, height)
      const x = xOf(bounds, width, STORM)
      expect(x).toBeLessThan(width * 0.98)
      expect(x).toBeGreaterThan(width * 0.9)
    }
  })

  it('widens the view rather than narrowing the content', () => {
    // The margin has to come from outside the two anchors, not from inside them:
    // zooming in to keep 32W where it was would push Hong Kong further off.
    const bounds = initialBoundsFor(390, 844)
    const [west, east] = [bounds[0][0], bounds[1][0]]
    expect(east - west).toBeGreaterThan(STORM - HK)
    expect(west).toBeLessThan(HK)
    expect(east).toBeGreaterThan(STORM)
  })
})
