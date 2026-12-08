import { describe, expect, it } from 'vitest'

import {
  buildSatelliteFrameSet,
  buildSatelliteRange,
  compactSatelliteTime,
  defaultSatelliteSpanHours,
  gibsTileUrl,
  nearestSatelliteFrameOffset,
  gibsTime,
  nextSatelliteOffset,
  parseSatelliteTimes,
  satelliteFrameAtOffset,
  satelliteFrameIndexAtOffset,
  satelliteLongitudeIntervals,
  satelliteProduct,
  satelliteProductCoversBounds,
  satelliteProducts,
  satelliteTimeFromCompact,
  tileRangeForBounds,
} from './satellite'

const domain = (body: string) =>
  `<Domains><SpaceDomain/><DimensionDomain><ows:Identifier>time</ows:Identifier>` +
  `<Domain>${body}</Domain><Size>1</Size></DimensionDomain></Domains>`

describe('satellite time domains', () => {
  it('expands several periods and keeps the gaps between them', () => {
    const times = parseSatelliteTimes(
      domain(
        '2026-10-25/2026-10-25T00:20:00Z/PT10M,' +
          '2026-10-25T00:50:00Z/2026-10-25T01:00:00Z/PT10M',
      ),
    )
    expect(times).toEqual([
      '2026-10-25T00:00:00Z',
      '2026-10-25T00:10:00Z',
      '2026-10-25T00:20:00Z',
      '2026-10-25T00:50:00Z',
      '2026-10-25T01:00:00Z',
    ])
  })

  it('handles a single timestamp and a daily period', () => {
    expect(
      parseSatelliteTimes(domain('2026-10-25T00:20:00Z/2026-10-25T00:20:00Z/PT10M')),
    ).toEqual(['2026-10-25T00:20:00Z'])
    expect(parseSatelliteTimes(domain('2026-10-20/2026-10-22/P1D'))).toEqual([
      '2026-10-20T00:00:00Z',
      '2026-10-21T00:00:00Z',
      '2026-10-22T00:00:00Z',
    ])
  })

  it('returns nothing for an empty or malformed response', () => {
    expect(parseSatelliteTimes('<Domains/>')).toEqual([])
    expect(parseSatelliteTimes(domain('not-a-date/also-not/P1D'))).toEqual([])
  })
})

describe('satellite frame selection', () => {
  const times = [
    '2026-10-25T00:00:00Z',
    '2026-10-25T00:10:00Z',
    '2026-10-25T00:30:00Z',
    '2026-10-25T01:00:00Z',
    '2026-10-25T02:00:00Z',
  ]

  it('decimates onto the requested interval and keeps real observations', () => {
    const set = buildSatelliteFrameSet(times, {
      startMs: Date.parse('2026-10-25T00:00:00Z'),
      endMs: Date.parse('2026-10-25T02:00:00Z'),
      stepMinutes: 60,
      nativeStepMinutes: 10,
    })
    expect(set.frames.map((frame) => frame.validTime)).toEqual([
      '2026-10-25T00:00:00Z',
      '2026-10-25T01:00:00Z',
      '2026-10-25T02:00:00Z',
    ])
    expect(set.frames[0].offsetHours).toBe(0)
    expect(set.frames[1].offsetHours).toBe(1)
  })

  it('raises the interval until the frame cap is met', () => {
    const minuteTimes = Array.from({ length: 25 }, (_, index) =>
      new Date(Date.parse('2026-10-25T00:00:00Z') + index * 60_000).toISOString().replace('.000Z', 'Z'),
    )
    const set = buildSatelliteFrameSet(minuteTimes, {
      startMs: Date.parse('2026-10-25T00:00:00Z'),
      endMs: Date.parse('2026-10-25T00:24:00Z'),
      stepMinutes: 1,
      nativeStepMinutes: 1,
      maxFrames: 6,
    })
    expect(set.frames.length).toBeLessThanOrEqual(6)
    expect(set.stepMinutes).toBeGreaterThan(1)
  })

  it('keeps the full range for the timeline and a stepped subset for playback', () => {
    const set = buildSatelliteRange(times, {
      startMs: Date.parse('2026-10-25T00:00:00Z'),
      endMs: Date.parse('2026-10-25T02:00:00Z'),
      playbackStartMs: Date.parse('2026-10-25T01:00:00Z'),
      stepMinutes: 60,
      nativeStepMinutes: 10,
    })
    expect(set.timelineFrames.map((frame) => frame.validTime)).toEqual(times)
    expect(set.timelineFrames.map((frame) => frame.offsetHours)).toEqual([0, 1 / 6, 0.5, 1, 2])
    expect(set.playbackFrames.map((frame) => frame.validTime)).toEqual([
      '2026-10-25T01:00:00Z',
      '2026-10-25T02:00:00Z',
    ])
    expect(set.playbackFrames[0].offsetHours).toBe(1)
    expect(set.spanHours).toBe(2)
  })

  it('chooses the nearest frame to a continuous playhead and stops at the end', () => {
    const set = buildSatelliteFrameSet(times, {
      startMs: Date.parse('2026-10-25T00:00:00Z'),
      endMs: Date.parse('2026-10-25T02:00:00Z'),
      stepMinutes: 30,
      nativeStepMinutes: 10,
    })
    expect(satelliteFrameAtOffset(set.frames, 0.6)?.validTime).toBe(
      '2026-10-25T00:30:00Z',
    )
    expect(satelliteFrameIndexAtOffset(set.frames, 0.6)).toBe(1)
    expect(nextSatelliteOffset(set.frames, 0)).toBe(0.5)
    expect(nextSatelliteOffset(set.frames, set.frames[set.frames.length - 1].offsetHours)).toBeNull()
  })

  it('finds the frame nearest an observation instant', () => {
    const set = buildSatelliteFrameSet(times, {
      startMs: Date.parse('2026-10-25T00:00:00Z'),
      endMs: Date.parse('2026-10-25T02:00:00Z'),
      stepMinutes: 30,
      nativeStepMinutes: 10,
    })
    // 00:50 is ten minutes from 01:00 and twenty from 00:30.
    expect(nearestSatelliteFrameOffset(set.frames, '2026-10-25T00:50:00Z')).toBe(1)
    // 00:20 is ten minutes from 00:30 and ten from 00:10; the later frame wins by order.
    expect(nearestSatelliteFrameOffset(set.frames, '2026-10-25T00:20:00Z')).toBe(0.5)
    expect(nearestSatelliteFrameOffset(set.frames, 'not a time')).toBeNull()
    expect(nearestSatelliteFrameOffset([], '2026-10-25T00:50:00Z')).toBeNull()
  })
})

describe('GIBS product registry and URLs', () => {
  it('has unique products with a positive native resolution and cadence', () => {
    const products = satelliteProducts()
    expect(new Set(products.map((product) => product.id)).size).toBe(products.length)
    for (const product of products) {
      expect(product.nativeResolutionKm).toBeGreaterThan(0)
      expect(product.cadenceMinutes).toBeGreaterThan(0)
      expect(product.maxZoom).toBeGreaterThan(0)
    }
    expect(satelliteProduct('himawari-ir')?.layer).toBe('Himawari_AHI_Band13_Clean_Infrared')
    expect(satelliteProduct('nope')).toBeNull()
  })

  it('opens playback on the recent part of the archive', () => {
    const geostationary = satelliteProduct('himawari-ir')
    const daily = satelliteProduct('modis-terra-truecolor')
    expect(geostationary).not.toBeNull()
    expect(daily).not.toBeNull()
    expect(defaultSatelliteSpanHours(geostationary!)).toBe(24)
    // A single day of a daily product is two frames; three days is a loop with context.
    expect(defaultSatelliteSpanHours(daily!)).toBe(72)
  })

  it('builds a WMTS tile URL in row/column order', () => {
    const product = satelliteProduct('himawari-ir')
    expect(product).not.toBeNull()
    expect(gibsTileUrl(product!, '2026-10-25T05:40:00Z', 6, 54, 12)).toBe(
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' +
        'Himawari_AHI_Band13_Clean_Infrared/default/2026-10-25T05:40:00Z/' +
        'GoogleMapsCompatible_Level6/6/12/54.png',
    )
  })

  it('uses a date for daily products and a full instant otherwise', () => {
    const daily = satelliteProduct('modis-terra-truecolor')
    const subdaily = satelliteProduct('himawari-ir')
    expect(daily).not.toBeNull()
    expect(subdaily).not.toBeNull()
    expect(gibsTime(daily!, '2026-10-25T00:00:00Z')).toBe('2026-10-25')
    expect(gibsTime(subdaily!, '2026-10-25T05:40:00Z')).toBe('2026-10-25T05:40:00Z')
  })

  it('round-trips the compact time carried by the tile protocol', () => {
    const subdaily = satelliteProduct('himawari-ir')!
    const daily = satelliteProduct('modis-terra-truecolor')!
    const compact = compactSatelliteTime(subdaily, '2026-10-25T05:40:00Z')
    expect(compact).toBe('20261025T054000Z')
    expect(satelliteTimeFromCompact(subdaily, compact)).toBe('2026-10-25T05:40:00Z')
    const day = compactSatelliteTime(daily, '2026-10-25T00:00:00Z')
    expect(day).toBe('20261025')
    expect(satelliteTimeFromCompact(daily, day)).toBe('2026-10-25T00:00:00Z')
  })
})

describe('viewport tile prefetch range', () => {
  it('covers a northwest Pacific viewport at the native IR zoom', () => {
    const tiles = tileRangeForBounds(
      { west: 120, south: 10, east: 150, north: 25 },
      6,
    )
    expect(tiles.length).toBeGreaterThan(0)
    for (const tile of tiles) {
      expect(tile.z).toBe(6)
      expect(tile.x).toBeGreaterThanOrEqual(0)
      expect(tile.x).toBeLessThan(2 ** 6)
      expect(tile.y).toBeGreaterThanOrEqual(0)
      expect(tile.y).toBeLessThan(2 ** 6)
    }
  })

  it('wraps a viewport across the antimeridian and honours the cap', () => {
    const tiles = tileRangeForBounds({ west: 175, south: -5, east: -175, north: 5 }, 4, {
      limit: 3,
    })
    expect(tiles.length).toBeLessThanOrEqual(3)
    for (const tile of tiles) {
      expect(tile.x).toBeGreaterThanOrEqual(0)
      expect(tile.x).toBeLessThan(16)
    }
  })
})

describe('product coverage', () => {
  const himawari = satelliteProduct('himawari-ir')!
  const goesEast = satelliteProduct('goes-east-geocolor')!
  const goesWest = satelliteProduct('goes-west-geocolor')!
  const modis = satelliteProduct('modis-terra-truecolor')!

  it('splits a range that crosses the antimeridian into two intervals', () => {
    expect(satelliteLongitudeIntervals({ west: 170, east: -170 })).toEqual([
      [170, 180],
      [-180, -170],
    ])
    expect(satelliteLongitudeIntervals({ west: -200, east: -160 })).toEqual([
      [160, 180],
      [-180, -160],
    ])
    expect(satelliteLongitudeIntervals({ west: -180, east: 180 })).toEqual([[-180, 180]])
  })

  it('enables a product with partial coverage and rejects one wholly outside', () => {
    const nwPacific = { west: 120, south: 5, east: 150, north: 25 }
    expect(satelliteProductCoversBounds(himawari, nwPacific)).toBe(true)
    // GOES-West reaches 142E-56W, so this viewport clips its western edge.
    expect(satelliteProductCoversBounds(goesWest, nwPacific)).toBe(true)
    expect(satelliteProductCoversBounds(goesEast, nwPacific)).toBe(false)

    const indianOcean = { west: 70, south: -20, east: 90, north: 0 }
    expect(satelliteProductCoversBounds(himawari, indianOcean)).toBe(true)
    expect(satelliteProductCoversBounds(goesEast, indianOcean)).toBe(false)
    expect(satelliteProductCoversBounds(goesWest, indianOcean)).toBe(false)
  })

  it('does not disable a product for a viewport crossing the antimeridian', () => {
    const dateline = { west: 170, south: -5, east: -170, north: 5 }
    expect(satelliteProductCoversBounds(himawari, dateline)).toBe(true)
    expect(satelliteProductCoversBounds(goesWest, dateline)).toBe(true)
  })

  it('keeps the global polar product available everywhere inside its latitude band', () => {
    const europe = { west: 10, south: 40, east: 30, north: 50 }
    expect(satelliteProductCoversBounds(himawari, europe)).toBe(false)
    expect(satelliteProductCoversBounds(goesEast, europe)).toBe(false)
    expect(satelliteProductCoversBounds(goesWest, europe)).toBe(false)
    expect(satelliteProductCoversBounds(modis, europe)).toBe(true)
  })

  it('rejects a viewport north of the geostationary coverage but keeps the polar product', () => {
    const arctic = { west: -10, south: 80, east: 10, north: 84 }
    expect(satelliteProductCoversBounds(himawari, arctic)).toBe(false)
    expect(satelliteProductCoversBounds(modis, arctic)).toBe(true)
  })
})
