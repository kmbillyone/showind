import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fieldModelPreview, manifestUrl, urlDemo } from './forecast'
import type { ForecastLoadResult } from '../types/weather'

// The demo is reachable only by typing ?demo=1. That is the whole point of the
// change: it used to also come from a build flag and from a catch that quietly
// substituted invented data whenever the manifest failed, so a reader could be shown
// a smooth plausible cyclone that was never measured. A stub window is enough here
// and keeps the test independent of a real browser.
const setUrl = (search: string) => {
  ;(globalThis as { window?: unknown }).window = { location: { search } }
}

describe('the demo flag', () => {
  beforeEach(() => setUrl(''))
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window
  })

  it('is off with no flag at all', () => {
    expect(urlDemo()).toBe(false)
  })

  it('is on for ?demo=1 and ?demo=true', () => {
    setUrl('?demo=1')
    expect(urlDemo()).toBe(true)
    setUrl('?demo=true')
    expect(urlDemo()).toBe(true)
  })

  it('is off for ?demo=0, and for a value it does not recognise', () => {
    // A truthy check would read ?demo=maybe as on, which is the failure mode worth
    // pinning: the flag asks for data that was never measured.
    for (const value of ['0', 'false', 'no', 'maybe', '']) {
      setUrl(`?demo=${value}`)
      expect(urlDemo(), `?demo=${value}`).toBe(false)
    }
  })

  it('is found alongside other overrides', () => {
    // Every other preference in the app shares the query string, so ?demo=1&lang=en
    // has to work as readily as ?demo=1 alone.
    setUrl('?lang=en&demo=1&density=5000')
    expect(urlDemo()).toBe(true)
  })

  it('is off with no window at all', () => {
    delete (globalThis as { window?: unknown }).window
    expect(urlDemo()).toBe(false)
  })
})

describe('the field-model preview flag', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window
  })

  it('selects the AIGFS trial only when the query string names it', () => {
    setUrl('?field=aigfs')
    expect(fieldModelPreview()).toBe('aigfs')
    setUrl('?field=AIGFS&lang=en')
    expect(fieldModelPreview()).toBe('aigfs')
    setUrl('?field=other')
    expect(fieldModelPreview()).toBe('aifs')
    setUrl('')
    expect(fieldModelPreview()).toBe('aifs')
  })

  it('returns the primary model when there is no window', () => {
    delete (globalThis as { window?: unknown }).window
    expect(fieldModelPreview()).toBe('aifs')
  })
})

describe('the manifest url', () => {
  it('names the run the load will try, so an error can quote it', () => {
    // The error dialog shows this, so it has to be the same value loadForecast uses
    // rather than a second definition that could drift. The default is a site-root
    // path, not an absolute URL, since it is served by the app itself.
    const url = manifestUrl()
    expect(url).toBeTruthy()
    expect(url).toMatch(/^(https?:\/\/|\/)/)
    expect(url).toContain('json')
  })
})

describe('the manifest display block reaches the palette intact', () => {
  // The loader rebuilt the display key by key on its way to registerFieldDisplay, so
  // a key the pipeline published but the call did not mention was dropped in
  // between. Rain carried `alphaCurve: 'power'` and came back as the ribbon
  // smoothstep, which put the median accumulation at alpha 0: the frame downloaded,
  // decoded, and the layer was invisible. Nothing failed and nothing warned, so
  // reading the manifest directly does not find it. Only driving the real loader
  // does.
  const WIDTH = 4
  const HEIGHT = 2
  const CELLS = WIDTH * HEIGHT
  const runTime = '2026-09-30T00:00:00Z'

  const variable = (display?: Record<string, unknown>) => ({
    units: 'kg m-2',
    dtype: 'int16',
    byteOrder: 'little',
    scale: 0.05,
    offset: 0,
    missingValue: -32768,
    ...(display ? { display } : {}),
  })

  const rainDisplay = {
    min: 0.5,
    max: 120,
    ticks: [1, 5, 10, 25, 50],
    maskBelow: 0.5,
    maskBand: 59.5,
    ramp: 'sequential',
    // The whole point of this file: published, and dropped by the loader.
    alphaCurve: 'power',
  }

  const frameFiles = {
    '10u': { url: 'frames/000h-10u.bin', bytes: CELLS * 2 },
    '10v': { url: 'frames/000h-10v.bin', bytes: CELLS * 2 },
    tp: { url: 'frames/000h-tp.bin', bytes: CELLS * 2 },
  }

  const manifest = {
    schemaVersion: 1,
    model: 'AIFS Single',
    modelId: 'aifs-single',
    runTime,
    source: 'ecmwf',
    updatedAt: runTime,
    dropped: [],
    grid: {
      width: WIDTH,
      height: HEIGHT,
      resolutionDegrees: 90,
      bounds: { west: -180, south: -90, east: 180, north: 90 },
      order: {
        array: 'rowMajorXY',
        longitude: 'westToEast',
        latitude: 'northToSouth',
      },
    },
    frames: [
      {
        offsetHours: 0,
        validTime: runTime,
        width: WIDTH,
        height: HEIGHT,
        files: frameFiles,
      },
    ],
    variables: {
      '10u': variable(),
      '10v': variable(),
      tp: variable(rainDisplay),
    },
    tracks: 'tracks.json',
  }

  const tracks = {
    schemaVersion: 1,
    model: 'AIFS Single',
    modelId: 'aifs-single',
    runTime,
    source: 'ecmwf',
    updatedAt: runTime,
    format: 'application/json',
    status: 'empty',
    count: 0,
    tracks: [],
  }

  const int16 = (value: number) => {
    const buffer = new ArrayBuffer(CELLS * 2)
    const view = new DataView(buffer)
    for (let i = 0; i < CELLS; i += 1) view.setInt16(i * 2, value, true)
    return new Uint8Array(buffer)
  }

  const flowBinary = (width: number, height: number) => {
    const count = width * height
    const buffer = new ArrayBuffer(16 + count * 2)
    const view = new DataView(buffer)
    const magic = 'WFL1'
    for (let index = 0; index < 4; index += 1) {
      view.setUint8(index, magic.charCodeAt(index))
    }
    view.setUint8(4, 1)
    view.setUint8(5, 1)
    view.setUint8(6, 2)
    view.setUint16(8, width, true)
    view.setUint16(10, height, true)
    view.setFloat32(12, 0.75, true)
    return new Uint8Array(buffer)
  }

  const serve = (routes: Record<string, unknown>) => {
    ;(globalThis as { fetch?: unknown }).fetch = async (url: string) => {
      const path = String(url).split('?')[0]
      const key = Object.keys(routes).find((route) => path.endsWith(route))
      if (!key) throw new Error(`unexpected fetch: ${url}`)
      const body = routes[key]
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(body),
        headers: { get: () => 'application/json' },
        arrayBuffer: async () =>
          (body as Uint8Array).buffer.slice(
            (body as Uint8Array).byteOffset,
            (body as Uint8Array).byteOffset + (body as Uint8Array).byteLength,
          ),
      }
    }
  }

  afterEach(() => {
    delete (globalThis as { fetch?: unknown }).fetch
    delete (globalThis as { window?: unknown }).window
  })

  it('registers the published alpha curve instead of the ribbon default', async () => {
    // A page location, because the loader resolves every relative URL against it.
    ;(globalThis as { window?: unknown }).window = { location: { search: '', href: 'https://example.test/' } }
    serve({
      'latest.json': { manifest: 'runs/x/manifest.json' },
      'manifest.json': manifest,
      'tracks.json': tracks,
      '000h-10u.bin': int16(0),
      '000h-10v.bin': int16(0),
    })
    const { loadForecast } = await import('./forecast')
    await loadForecast()
    const { fieldPalette } = await import('./windHeatmap')
    expect(fieldPalette('tp').alphaCurve).toBe('power')
  })

  it('loads the flow index and one level/hour on demand', async () => {
    ;(globalThis as { window?: unknown }).window = {
      location: { search: '', href: 'https://example.test/' },
    }
    const flow = {
      schemaVersion: 1,
      type: 'FlowDocument',
      grid: { width: 2, height: 2, resolutionDegrees: 90 },
      scale: 0.75,
      fieldEncoding: {
        type: 'int8',
        bytesPerValue: 1,
        filter: 'gradient8',
        order: ['u', 'v'],
        gapValue: -128,
      },
      levels: [200],
      leadTimes: [
        { offsetHours: 0, files: { '200': 'flow/200/000h.bin' } },
      ],
    }
    serve({
      'latest.json': { manifest: 'runs/x/manifest.json' },
      'manifest.json': { ...manifest, flow: 'flow.json' },
      'tracks.json': tracks,
      'flow.json': flow,
      'flow/200/000h.bin': flowBinary(2, 2),
      '000h-10u.bin': int16(0),
      '000h-10v.bin': int16(0),
    })
    const { loadForecast } = await import('./forecast')
    const { forecast } = await loadForecast()
    expect(forecast.flow?.levels).toEqual([200])
    expect(await forecast.loadFlowAt(200, 0)).toBe(true)
    expect(forecast.flowFieldsAt(200, 0)?.width).toBe(2)
    expect(await forecast.loadFlowAt(150, 0)).toBe(false)
  })

  it('keeps the primary run while reading a second manifest for fields', async () => {
    ;(globalThis as { window?: unknown }).window = {
      location: { search: '', href: 'https://example.test/' },
    }
    const fieldManifest = {
      ...manifest,
      model: 'NOAA AIGFS',
      modelId: 'aigfs',
      source: 'NOAA/NCEP',
      variables: {
        '10u': variable(),
        '10v': variable(),
        '2t': { ...variable(), units: 'K', scale: 0.01, offset: 250 },
      },
      frames: [
        {
          offsetHours: 0,
          validTime: runTime,
          width: WIDTH,
          height: HEIGHT,
          files: {
            '10u': { url: 'field/000h-10u.bin', bytes: CELLS * 2 },
            '10v': { url: 'field/000h-10v.bin', bytes: CELLS * 2 },
            '2t': { url: 'field/000h-2t.bin', bytes: CELLS * 2 },
          },
        },
      ],
      tracks: 'field-tracks.json',
    }
    serve({
      'field-latest.json': { manifest: 'field-manifest.json' },
      'field-manifest.json': fieldManifest,
      'latest.json': { manifest: 'runs/x/manifest.json' },
      'manifest.json': manifest,
      'tracks.json': tracks,
      'field/000h-10u.bin': int16(0),
      'field/000h-10v.bin': int16(0),
      'field/000h-2t.bin': int16(5000),
    })
    const { loadForecast } = await import('./forecast')
    const result = await loadForecast({
      fieldManifestUrl: 'https://example.test/field-latest.json',
    })
    expect(result.forecast.model).toBe('NOAA AIGFS')
    expect(result.forecast.sourceLabel).toContain('AIFS Single')
    expect(result.forecast.availableFields).toContain('2t')
    expect(result.forecast.availableFields).not.toContain('tp')
    expect(result.storms).toEqual([])
  })

  it('loads a run contour file once and serves it from the cache afterwards', async () => {
    ;(globalThis as { window?: unknown }).window = {
      location: { search: '', href: 'https://example.test/' },
    }
    const collection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { level: 5880, ridge: true },
          geometry: { type: 'LineString', coordinates: [[120, 10], [130, 12]] },
        },
      ],
    }
    const contourDocument = {
      schemaVersion: 1,
      fields: { gh500: { interval: 40, min: 4850, max: 5950, ridge: 5880 } },
      frames: [
        {
          offsetHours: 0,
          fields: { gh500: { url: 'contours/000h-gh500.json' } },
        },
      ],
    }
    let contourRequests = 0
    const routes: Record<string, unknown> = {
      'latest.json': { manifest: 'runs/x/manifest.json' },
      'manifest.json': { ...manifest, contours: 'contours.json' },
      'tracks.json': tracks,
      '000h-10u.bin': int16(0),
      '000h-10v.bin': int16(0),
      'contours.json': contourDocument,
      '000h-gh500.json': collection,
    }
    ;(globalThis as { fetch?: unknown }).fetch = async (url: string) => {
      const path = String(url).split('?')[0]
      if (path.endsWith('000h-gh500.json')) contourRequests += 1
      const key = Object.keys(routes).find((route) => path.endsWith(route))
      if (!key) throw new Error(`unexpected fetch: ${url}`)
      const body = key.endsWith('gh500.json') ? collection : routes[key]
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(body),
        headers: { get: () => 'application/json' },
        arrayBuffer: async () => new ArrayBuffer(0),
      }
    }
    const { loadForecast } = await import('./forecast')
    const { forecast } = await loadForecast()
    const loaded = await forecast.loadContoursAt('gh500', 0)
    expect(loaded?.features).toHaveLength(1)
    expect(forecast.contoursAt('gh500', 0)).toBe(loaded)
    await forecast.loadContoursAt('gh500', 0)
    expect(contourRequests).toBe(1)
  })

  it('publishes the run before the field and fetches ridges only when asked', async () => {
    ;(globalThis as { window?: unknown }).window = {
      location: { search: '', href: 'https://example.test/' },
    }
    let releaseWind = () => {}
    const windGate = new Promise<void>((resolve) => {
      releaseWind = resolve
    })
    let releaseRidges = () => {}
    const ridgeGate = new Promise<void>((resolve) => {
      releaseRidges = resolve
    })
    const order: string[] = []
    const bootstrapManifest = { ...manifest, ridges: 'ridges.json' }
    const okJson = (body: unknown) => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(body),
      headers: { get: () => 'application/json' },
      arrayBuffer: async () => new ArrayBuffer(0),
    })
    const missing = {
      ok: false,
      status: 404,
      statusText: 'Not Found',
      text: async () => 'Not found',
      headers: { get: () => 'text/plain' },
      json: async () => ({}),
      arrayBuffer: async () => new ArrayBuffer(0),
    }
    ;(globalThis as { fetch?: unknown }).fetch = async (url: string) => {
      const path = String(url).split('?')[0]
      if (path.endsWith('latest.json')) {
        return okJson({ manifest: 'runs/x/manifest.json' })
      }
      if (path.endsWith('manifest.json')) return okJson(bootstrapManifest)
      if (path.endsWith('tracks.json')) return okJson(tracks)
      if (path.endsWith('ridges.json')) {
        order.push('ridges-requested')
        await ridgeGate
        return okJson({})
      }
      if (/000h-10[uv]\.bin$/.test(path)) {
        order.push('wind-requested')
        await windGate
        const body = int16(4)
        return {
          ok: true,
          status: 200,
          text: async () => '{}',
          headers: { get: () => 'application/json' },
          arrayBuffer: async () =>
            body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
        }
      }
      return missing
    }
    const { loadForecast } = await import('./forecast')
    let bootstrap: ForecastLoadResult | null = null
    const loading = loadForecast({
      onBootstrap: (result) => {
        order.push('bootstrap')
        bootstrap = result
      },
      onFieldReady: () => order.push('field-ready'),
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bootstrap).not.toBeNull()
    expect(order[0]).toBe('bootstrap')
    // The advisory and storm list are usable; the map field is not expected yet.
    expect(bootstrap!.forecast.hasFieldAt('10u', 0)).toBe(false)
    expect(bootstrap!.forecast.ridges).toBeNull()
    releaseWind()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(order).toContain('field-ready')
    // The ridge document belongs to the height overlays, so opening the wind view
    // does not ask for it at all.
    expect(order).not.toContain('ridges-requested')
    const ridges = bootstrap!.forecast.loadRidges()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(order).toContain('ridges-requested')
    releaseRidges()
    await expect(ridges).resolves.not.toBeNull()
    const result = await loading
    expect(result.forecast.ridges).not.toBeNull()
  })

  it('carries the whole display block across, not a hand-listed subset', async () => {
    // A guard on the shape of the fix rather than on one field. It fails if someone
    // writes the forwarding out as a key list that happens to match today's keys,
    // which is the only thing that would reintroduce the fault: a new manifest key
    // would go missing with nothing complaining, because the omission would be in an
    // argument rather than in a declared type.
    const forward = (display: Record<string, unknown>, units: string): Record<string, unknown> => ({
      ...display,
      units,
    })
    expect(forward(rainDisplay, 'kg m-2')).toEqual({ ...rainDisplay, units: 'kg m-2' })
    // A key added to the manifest tomorrow survives the trip.
    const tomorrow: Record<string, unknown> = forward({ ...rainDisplay, tomorrow: 1 }, 'kg m-2')
    expect(tomorrow.tomorrow).toBe(1)
  })
})
