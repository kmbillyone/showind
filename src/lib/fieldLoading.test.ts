// Per-position loading, measured by counting the requests that actually go out.
//
// A layer is 2MB at a position and 50MB across a 25-frame run, so the difference between
// fetching one and fetching all of them is the difference between a map that opens at once
// and one that does not. These tests count requests rather than assert on internals,
// because the request count is the thing the change was for.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { loadForecast } from './forecast'

const RUN_TIME = '2026-09-30T06:00:00Z'
const OFFSETS = [0, 6, 12, 18, 24]
const WIDTH = 4
const HEIGHT = 2
const CELLS = WIDTH * HEIGHT
const VARIABLES = ['10u', '10v', 'tp', 'tcc']

const variable = (display?: Record<string, unknown>) => ({
  units: 'kg m-2',
  dtype: 'int16',
  byteOrder: 'little',
  scale: 0.05,
  offset: 0,
  missingValue: -32768,
  ...(display ? { display } : {}),
})

/** The real naming: one file per position per field, which is what makes counting work. */
const frameUrl = (name: string, offsetHours: number) =>
  `frames/${String(offsetHours).padStart(3, '0')}h-${name}.bin`

const frameFiles = (offsetHours: number) =>
  Object.fromEntries(
    VARIABLES.map((name) => [name, { url: frameUrl(name, offsetHours), bytes: CELLS * 2 }]),
  )

const manifest = {
  schemaVersion: 1,
  model: 'AIFS Single',
  modelId: 'aifs-single',
  runTime: RUN_TIME,
  source: 'ecmwf',
  updatedAt: RUN_TIME,
  dropped: [],
  grid: {
    width: WIDTH,
    height: HEIGHT,
    resolutionDegrees: 90,
    bounds: { west: -180, south: -90, east: 180, north: 90 },
    order: { array: 'rowMajorXY', longitude: 'westToEast', latitude: 'northToSouth' },
  },
  frames: OFFSETS.map((offsetHours) => ({
    offsetHours,
    validTime: RUN_TIME,
    width: WIDTH,
    height: HEIGHT,
    files: frameFiles(offsetHours),
  })),
  variables: Object.fromEntries(VARIABLES.map((name) => [name, variable()])),
  tracks: 'tracks.json',
}

const tracks = {
  schemaVersion: 1,
  model: 'AIFS Single',
  modelId: 'aifs-single',
  runTime: RUN_TIME,
  source: 'ecmwf',
  updatedAt: RUN_TIME,
  format: 'application/json',
  status: 'empty',
  count: 0,
  tracks: [],
}

/**
 * Every frame request that went out, as paths.
 *
 * The leading directories come from VITE_FORECAST_MANIFEST_URL, so assertions below
 * match on the file name rather than the whole path, or they would break the moment the
 * deployment moved.
 */
let requested: string[] = []

const int16Bytes = (value: number) => {
  const buffer = new ArrayBuffer(CELLS * 2)
  const view = new DataView(buffer)
  for (let i = 0; i < CELLS; i += 1) view.setInt16(i * 2, value, true)
  return new Uint8Array(buffer)
}

const setUrl = (search: string) => {
  ;(globalThis as { window?: unknown }).window = {
    location: { search, href: 'https://example.test/' },
  }
}

const installFetch = () => {
  ;(globalThis as { fetch?: unknown }).fetch = async (url: string) => {
    const path = String(url).replace('https://example.test/', '').split('?')[0]
    if (path.endsWith('latest.json')) return json({ manifest: 'runs/x/manifest.json' })
    if (path.endsWith('manifest.json')) return json(manifest)
    if (path.endsWith('tracks.json')) return json(tracks)
    // Every other request is a frame, and there are no advisory or ridge
    // documents, so a 404 for one of those is ordinary rather than a failure.
    if (!/\.bin$/.test(path)) {
      return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }
    }
    requested.push(path)
    const body = int16Bytes(4)
    return {
      ok: true,
      status: 200,
      json: async () => ({}),
      arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    }
  }
}

const json = (value: unknown) => ({
  ok: true,
  status: 200,
  json: async () => value,
  arrayBuffer: async () => new ArrayBuffer(0),
})

describe('per-position loading', () => {
  beforeEach(() => {
    requested = []
    setUrl('')
    installFetch()
  })

  afterEach(() => {
    delete (globalThis as { fetch?: unknown }).fetch
    delete (globalThis as { window?: unknown }).window
  })

  it('fetches one position of the wind on load, not the whole run', async () => {
    const { forecast } = await loadForecast()
    // Five positions, two wind fields. The old behaviour was ten requests; this is two.
    expect(requested).toHaveLength(2)
    // Both components, at the one position the opening fetch uses. The playhead opens at
    // the clock, and the first fetch lands on the last published step at or before now, so
    // this is not the first step of the run. Loading the first step anyway would fetch a
    // position nobody would ever see.
    const positions = requested.map((path) => path.match(/(\d{3})h/)?.[1])
    expect(new Set(positions).size).toBe(1)
    const offset = Number(positions[0])
    expect(forecast.hasFieldAt('10u', offset)).toBe(true)
    expect(forecast.hasFieldAt('10v', offset)).toBe(true)
  })

  it('fetches one position of a layer, not every position', async () => {
    const { forecast } = await loadForecast()
    requested = []
    await expect(forecast.loadFieldAt('tp', 12)).resolves.toBe(true)
    expect(requested).toHaveLength(1)
    expect(requested[0].endsWith(frameUrl('tp', 12))).toBe(true)
  })

  it('reports availability per position, not for the whole field', async () => {
    const { forecast } = await loadForecast()
    expect(forecast.hasFieldAt('tp', 0)).toBe(false)
    await forecast.loadFieldAt('tp', 0)
    expect(forecast.hasFieldAt('tp', 0)).toBe(true)
    // The point of the change: one position does not make the field present elsewhere.
    expect(forecast.hasFieldAt('tp', 6)).toBe(false)
  })

  it('does not refetch a position it already holds', async () => {
    const { forecast } = await loadForecast()
    await forecast.loadFieldAt('tp', 12)
    requested = []
    await forecast.loadFieldAt('tp', 12)
    expect(requested).toEqual([])
  })

  it('fetches every position only when the field is asked for in full', async () => {
    const { forecast } = await loadForecast()
    requested = []
    await expect(forecast.loadField('tp')).resolves.toBe(true)
    // tp has not been loaded at all, so the sweep is every position of it, and the two
    // wind components at position zero are not refetched.
    expect(requested).toHaveLength(OFFSETS.length)
    expect(requested.every((path) => path.includes('-tp.bin'))).toBe(true)
  })

  it('offers the offsets the run declares, for a prefetcher walking forward', async () => {
    const { forecast } = await loadForecast()
    expect(forecast.fieldOffsets).toEqual(OFFSETS)
  })

  it('samples a position that has been loaded and returns nothing for one that has not', async () => {
    const { forecast } = await loadForecast()
    await forecast.loadFieldAt('tp', 12)
    expect(Number.isFinite(forecast.sampleField('tp', 100, 20, 12))).toBe(true)
    // Not a throw and not a fabricated value: the frame genuinely is not here.
    expect(Number.isFinite(forecast.sampleField('tp', 100, 20, 24))).toBe(false)
  })

  it('refuses an offset the run does not publish', async () => {
    const { forecast } = await loadForecast()
    requested = []
    await expect(forecast.loadFieldAt('tp', 999)).resolves.toBe(false)
    expect(requested).toEqual([])
  })

  it('refuses a field the manifest does not carry', async () => {
    const { forecast } = await loadForecast()
    requested = []
    await expect(forecast.loadFieldAt('nonsense', 0)).resolves.toBe(false)
    expect(requested).toEqual([])
  })

  it('does not record a frame that fails to load', async () => {
    const { forecast } = await loadForecast()
    const original = globalThis.fetch
    ;(globalThis as { fetch?: unknown }).fetch = async (url: string) => {
      const path = String(url).split('?')[0]
      if (/\.bin$/.test(path) && path.includes('tcc')) {
        return { ok: false, status: 500, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }
      }
      return (original as typeof fetch)(url)
    }
    await expect(forecast.loadFieldAt('tcc', 0)).resolves.toBe(false)
    // A failed frame must read as absent, not as a truncated array, or the next paint
    // would render half a field as if it were the whole thing.
    expect(forecast.hasFieldAt('tcc', 0)).toBe(false)
  })

  it('serves both wind components at the position it loaded, and not at another', async () => {
    const { forecast } = await loadForecast()
    const position = Number(requested[0]?.match(/(\d{3})h/)?.[1])
    expect(forecast.hasFieldAt('10u', position)).toBe(true)
    expect(forecast.hasFieldAt('10v', position)).toBe(true)
    // The point of fetching one position rather than the run.
    const elsewhere = OFFSETS.find((offset) => offset !== position)
    if (elsewhere !== undefined) {
      expect(forecast.hasFieldAt('10u', elsewhere)).toBe(false)
    }
  })

  it('abandons a field it is told to cancel, leaving it absent rather than partial', async () => {
    const { forecast } = await loadForecast()
    const original = globalThis.fetch
    ;(globalThis as { fetch?: unknown }).fetch = async (url: string, init?: RequestInit) => {
      const path = String(url).split('?')[0]
      if (/\.bin$/.test(path) && path.includes('tcc')) {
        // Hold the response until the abort lands, which is when a superseded fetch
        // actually unwinds in the browser.
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        })
      }
      return (original as typeof fetch)(url)
    }
    const pending = forecast.loadFieldAt('tcc', 0)
    forecast.cancelField('tcc')
    await expect(pending).resolves.toBe(false)
    expect(forecast.hasFieldAt('tcc', 0)).toBe(false)
  })
})

describe('what a reader is told when a frame does not arrive', () => {
  beforeEach(() => {
    requested = []
    setUrl('')
  })

  afterEach(() => {
    delete (globalThis as { fetch?: unknown }).fetch
    delete (globalThis as { window?: unknown }).window
  })

  const install = (frame: (name: string, offset: number) => unknown) => {
    ;(globalThis as { fetch?: unknown }).fetch = async (url: string) => {
      const path = String(url).replace('https://example.test/', '').split('?')[0]
      if (path.endsWith('latest.json')) return json({ manifest: 'runs/x/manifest.json' })
      if (path.endsWith('manifest.json')) return json(manifest)
      if (path.endsWith('tracks.json')) return json(tracks)
      if (!/\.bin$/.test(path)) {
        return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }
      }
      requested.push(path)
      const match = path.match(/(\d{3})h-(.+)\.bin$/)
      return frame(match?.[2] ?? '', Number(match?.[1] ?? 0))
    }
  }

  const ok = (body: Uint8Array) => ({
    ok: true, status: 200, json: async () => ({}),
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
  })

  it('records a settled failure, separately from a frame that was never asked for', async () => {
    install(() => ({ ok: false, status: 503, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }))
    const { forecast } = await loadForecast()
    await forecast.loadFieldAt('tp', 12)
    // Absence alone cannot tell the reader whether the app is thinking or broken, which
    // is the whole reason this is tracked: both look identical from outside.
    expect(forecast.hasFieldAt('tp', 12)).toBe(false)
    expect(forecast.fieldFailedAt('tp', 12)).toBe(true)
  })

  it('does not record a failure for a frame nobody has asked for', async () => {
    install(() => ok(int16Bytes(4)))
    const { forecast } = await loadForecast()
    // tp at +12h is genuinely not here yet. Nothing went wrong and no error is owed.
    expect(forecast.hasFieldAt('tp', 12)).toBe(false)
    expect(forecast.fieldFailedAt('tp', 12)).toBe(false)
  })

  it('never records a failure for a frame that arrived', async () => {
    install(() => ok(int16Bytes(4)))
    const { forecast } = await loadForecast()
    await expect(forecast.loadFieldAt('tp', 12)).resolves.toBe(true)
    expect(forecast.fieldFailedAt('tp', 12)).toBe(false)
  })

  it('clears the failure when the reader retries, and succeeds if the frame comes back', async () => {
    let broken = true
    install(() => (broken
      ? { ok: false, status: 503, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }
      : ok(int16Bytes(4))))
    const { forecast } = await loadForecast()
    await forecast.loadFieldAt('tp', 12)
    expect(forecast.fieldFailedAt('tp', 12)).toBe(true)
    broken = false
    await expect(forecast.retryFieldAt('tp', 12)).resolves.toBe(true)
    expect(forecast.fieldFailedAt('tp', 12)).toBe(false)
    expect(forecast.hasFieldAt('tp', 12)).toBe(true)
  })

  it('leaves no failure behind for a request the reader cancelled', async () => {
    // Cancelling is a change of mind, not a fault. An error about the layer someone
    // abandoned would follow them to the layer they actually chose.
    install(() => ok(int16Bytes(4)))
    const { forecast } = await loadForecast()
    forecast.cancelField('tp')
    await forecast.loadFieldAt('tp', 12)
    expect(forecast.fieldFailedAt('tp', 12)).toBe(false)
  })

  it('tells a frame that is all missing apart from one that never arrived', async () => {
    // The six-hour rain windows at step zero: no block has elapsed, so the honest value
    // is missing rather than zero, and the map draws nothing for a reason.
    install((name, offset) => (name === 'tp' && offset === 0 ? ok(int16Bytes(-32768)) : ok(int16Bytes(4))))
    const { forecast } = await loadForecast()
    await forecast.loadFieldAt('tp', 0)
    expect(forecast.hasFieldAt('tp', 0)).toBe(true)
    expect(forecast.fieldIsEmptyAt('tp', 0)).toBe(true)
    expect(forecast.fieldFailedAt('tp', 0)).toBe(false)
  })

  it('does not call a frame with one real value in it empty', async () => {
    // One cell with rain is a rain field. Treating a partly-filled frame as empty would
    // hide the only place it rained.
    const mostly = int16Bytes(-32768)
    const view = new DataView(mostly.buffer)
    view.setInt16(0, 400, true)
    install(() => ok(mostly))
    const { forecast } = await loadForecast()
    await forecast.loadFieldAt('tp', 6)
    expect(forecast.fieldIsEmptyAt('tp', 6)).toBe(false)
  })

  it('calls a frame absent rather than empty, because nothing has decoded yet', async () => {
    install(() => ok(int16Bytes(4)))
    const { forecast } = await loadForecast()
    // Absence and emptiness are different claims. Reporting "nothing here" for a frame
    // that has not been fetched would be the app inventing a result.
    expect(forecast.fieldIsEmptyAt('tp', 24)).toBe(false)
  })
})

describe('sampling the wind where only one frame is resident', () => {
  beforeEach(() => {
    requested = []
    setUrl('')
    installFetch()
  })

  afterEach(() => {
    delete (globalThis as { fetch?: unknown }).fetch
    delete (globalThis as { window?: unknown }).window
  })

  it('reads a real value at the opening position, whose lower bracket is absent', async () => {
    const { forecast } = await loadForecast()
    // The opening fetch lands on the last published step at or before now, so on load
    // exactly one wind position is resident. The bracket for that position is the step
    // *before* it, which nobody has fetched.
    const offset = Number(requested[0].match(/(\d{3})h/)?.[1])
    expect(forecast.hasFieldAt('10u', offset)).toBe(true)
    expect(forecast.hasFieldAt('10u', Math.max(0, offset - 6))).toBe(false)

    // Without a guard for the empty end this is NaN, because `u + (v - u) * alpha`
    // with a NaN end is NaN at any alpha. That blanked the particle field and the
    // wind heat map on every initial load, while leaving every other layer working,
    // because the scalar sampler had the guard and the wind sampler did not.
    const sampled = forecast.sample(140, 20, offset)
    expect(Number.isFinite(sampled.u)).toBe(true)
    expect(Number.isFinite(sampled.v)).toBe(true)
    expect(Math.round(Math.hypot(sampled.u, sampled.v) * 3.6)).toBeGreaterThan(0)
  })

  it('still interpolates between two frames when both are resident', async () => {
    const { forecast } = await loadForecast()
    const offset = Number(requested[0].match(/(\d{3})h/)?.[1])
    await forecast.loadFieldAt('10u', offset + 6)
    await forecast.loadFieldAt('10v', offset + 6)
    // Midway between two resident frames, and not the value at either: the wind
    // particles interpolate on the exact offset, which is the whole reason a
    // playhead that moves continuously still draws real data.
    const lower = forecast.sample(140, 20, offset)
    const upper = forecast.sample(140, 20, offset + 6)
    const middle = forecast.sample(140, 20, offset + 3)
    expect(Number.isFinite(middle.u)).toBe(true)
    expect(middle.u).toBeCloseTo((lower.u + upper.u) / 2, 4)
    expect(middle.v).toBeCloseTo((lower.v + upper.v) / 2, 4)
  })

  it('clamps a playhead past the last published step onto the resident frame', async () => {
    const { forecast } = await loadForecast()
    const offset = Number(requested[0].match(/(\d{3})h/)?.[1])
    const atOffset = forecast.sample(140, 20, offset)
    // Playback runs on a continuously moving offset and the run publishes discrete
    // steps, so every tick past the last one has to land on it rather than on
    // nothing.
    const beyond = forecast.sample(140, 20, offset + 3)
    expect(beyond.u).toBeCloseTo(atOffset.u, 4)
    expect(beyond.v).toBeCloseTo(atOffset.v, 4)
  })

  it('still reports NaN where no frame has been fetched, rather than inventing one', async () => {
    const { forecast } = await loadForecast()
    const offset = Number(requested[0].match(/(\d{3})h/)?.[1])
    // One resident frame is the answer when there is nothing to blend towards, but
    // inventing a value where no data exists would draw wind over an ocean the model
    // said nothing about.
    expect(Number.isFinite(forecast.sample(140, 20, offset - 6).u)).toBe(false)
  })
})
