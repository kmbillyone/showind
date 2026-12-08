import { describe, expect, it } from 'vitest'

import { satelliteProduct } from './satellite'
import {
  satelliteWindow,
  satelliteWindowLonLat,
  satelliteWindowPixel,
  stormCentreAtTime,
  stormSatelliteWindow,
  stormSatelliteWindowForStorm,
} from './satelliteWindow'
import type { TropicalStorm } from '../types/weather'

const ir = satelliteProduct('himawari-ir')!
const frame = {
  offsetHours: 0,
  validTime: '2026-10-25T05:40:00Z',
  time: '2026-10-25T05:40:00Z',
}

describe('storm satellite windows', () => {
  it('centres a 12 degree window on the storm and requests a fixed image size', () => {
    const window = stormSatelliteWindow({
      product: ir,
      frame,
      centre: { longitude: 135, latitude: 18 },
      spanDegrees: 12,
      sizePx: 1024,
    })
    expect(window.bounds.west).toBe(129)
    expect(window.bounds.east).toBe(141)
    expect(window.bounds.south).toBe(12)
    expect(window.bounds.north).toBe(24)
    expect(window.width).toBe(1024)
    expect(window.height).toBe(1024)
    expect(window.kmPerPixelX).toBeGreaterThan(1)
    expect(window.kmPerPixelY).toBeGreaterThan(1)
  })

  it('clamps a window near the pole so it does not run past the projection', () => {
    const window = stormSatelliteWindow({
      product: ir,
      frame,
      centre: { longitude: 0, latitude: 86 },
      spanDegrees: 12,
    })
    expect(window.bounds.north).toBeLessThanOrEqual(85)
    expect(window.bounds.south).toBeGreaterThanOrEqual(-85)
  })

  it('builds a WMS URL with longitude/latitude order and the exact time', () => {
    const window = satelliteWindow({
      product: ir,
      frame,
      bounds: { west: 120, south: 5, east: 150, north: 25 },
      width: 512,
      height: 512,
    })
    expect(window.url).toContain('LAYERS=Himawari_AHI_Band13_Clean_Infrared')
    expect(window.url).toContain('SRS=EPSG:4326')
    expect(window.url).toContain('BBOX=120,5,150,25')
    expect(window.url).toContain('WIDTH=512&HEIGHT=512')
    expect(window.url).toContain('TIME=2026-10-25T05%3A40%3A00Z')
  })

  it('round-trips a storm centre through its pixel transform', () => {
    const window = stormSatelliteWindow({
      product: ir,
      frame,
      centre: { longitude: 135, latitude: 18 },
      spanDegrees: 12,
      sizePx: 1024,
    })
    const pixel = satelliteWindowPixel(window, 135, 18)
    expect(pixel.x).toBeCloseTo(512, 6)
    expect(pixel.y).toBeCloseTo(512, 6)
    const point = satelliteWindowLonLat(window, pixel.x, pixel.y)
    expect(point.longitude).toBeCloseTo(135, 6)
    expect(point.latitude).toBeCloseTo(18, 6)
  })

  it('scales kilometres per pixel with latitude', () => {
    const equator = stormSatelliteWindow({
      product: ir,
      frame,
      centre: { longitude: 150, latitude: 0 },
      spanDegrees: 10,
      sizePx: 1000,
    })
    const high = stormSatelliteWindow({
      product: ir,
      frame,
      centre: { longitude: 150, latitude: 40 },
      spanDegrees: 10,
      sizePx: 1000,
    })
    expect(high.kmPerPixelX).toBeLessThan(equator.kmPerPixelX)
    expect(high.kmPerPixelY).toBeCloseTo(equator.kmPerPixelY, 2)
  })
})

describe('observed storm centre and analysis window', () => {
  const storm = {
    id: 'TEST',
    name: 'Test',
    basin: 'West Pacific',
    status: 'active',
    source: 'test',
    centreSource: 'agency',
    points: [],
    observed: [
      {
        offsetHours: 0,
        time: '2026-10-25T04:00:00Z',
        validTime: '2026-10-25T04:00:00Z',
        longitude: 140,
        latitude: 14,
        kind: 'observed',
      },
      {
        offsetHours: 0,
        time: '2026-10-25T06:40:00Z',
        validTime: '2026-10-25T06:40:00Z',
        longitude: 142,
        latitude: 16,
        kind: 'observed',
      },
    ],
  } as unknown as TropicalStorm

  it('interpolates the observed track to the satellite frame time', () => {
    const centre = stormCentreAtTime(storm, '2026-10-25T05:40:00Z')
    expect(centre?.longitude).toBeCloseTo(141.25, 5)
    expect(centre?.latitude).toBeCloseTo(15.25, 5)
  })

  it('takes the nearest observed end outside the fix times', () => {
    expect(stormCentreAtTime(storm, '2026-10-25T00:00:00Z')?.longitude).toBe(140)
    expect(stormCentreAtTime(storm, '2026-10-25T12:00:00Z')?.longitude).toBe(142)
  })

  it('builds a storm window from the observed centre, not the forecast points', () => {
    const window = stormSatelliteWindowForStorm({
      product: ir,
      frame: { ...frame, validTime: '2026-10-25T05:40:00Z', time: '2026-10-25T05:40:00Z' },
      storm,
      spanDegrees: 10,
      sizePx: 512,
    })
    expect(window).not.toBeNull()
    expect((window!.bounds.west + window!.bounds.east) / 2).toBeCloseTo(141.25, 5)
    expect((window!.bounds.south + window!.bounds.north) / 2).toBeCloseTo(15.25, 5)
  })

  it('returns no window for a storm with no observed track', () => {
    expect(stormCentreAtTime({ ...storm, observed: [], observedCurrent: undefined }, frame.validTime)).toBeNull()
    expect(stormSatelliteWindowForStorm({ product: ir, frame, storm: null })).toBeNull()
  })
})
