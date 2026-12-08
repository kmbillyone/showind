import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  bestRadarProduct,
  buildRadarRange,
  hkoFramesForProduct,
  isHkoRadarDocument,
  parseJmaFrames,
  fetchRainViewerFrames,
  parseRainViewerFrames,
  resetRainViewerIndexCache,
  radarCoverageContains,
  radarFrameAtOffset,
  radarImageCoordinates,
  radarProduct,
  radarCoverageMaskGeoJson,
  radarProductCoversBounds,
  radarTileUrl,
  RADAR_BEST_KEY,
  resolveRadarProduct,
} from './radar'

describe('RainViewer index', () => {
  it('uses the host and path from the response and keeps only real frames', () => {
    const frames = parseRainViewerFrames({
      host: 'https://tilecache.rainviewer.com/',
      radar: {
        past: [
          { time: 1_793_667_600, path: '/v2/radar/a2acef496150' },
          { time: 1_793_667_600, path: '/v2/radar/a2acef496150' },
          { time: 1_793_667_000, path: '/v2/radar/ad4b2fda8325' },
          { time: 'bad', path: '/nope' },
        ],
      },
    })
    expect(frames).toHaveLength(2)
    expect(frames[0].validTime).toBe('2026-11-03T00:50:00Z')
    expect(frames[1].tileTemplate).toBe(
      'https://tilecache.rainviewer.com/v2/radar/a2acef496150/512/{z}/{x}/{y}/2/1_0.png',
    )
    expect(frames[1].coverageTileTemplate).toBe(
      'https://tilecache.rainviewer.com/v2/coverage/0/512/{z}/{x}/{y}/0/0_0.png',
    )
  })
})

describe('RainViewer request budget', () => {
  afterEach(() => {
    resetRainViewerIndexCache()
    vi.unstubAllGlobals()
  })

  it('uses the larger tiles and the shorter default window', () => {
    const product = radarProduct('rainviewer-nwp')!
    expect(product.tileSize).toBe(512)
    expect(product.defaultSpanHours).toBe(1)
  })

  it('caches the index for repeated loads and bypasses it on retry', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            host: 'https://tilecache.rainviewer.com',
            radar: { past: [{ time: 1_793_667_600, path: '/v2/radar/a2acef496150' }] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await fetchRainViewerFrames()
    await fetchRainViewerFrames()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await fetchRainViewerFrames(undefined, true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('deduplicates concurrent index loads', async () => {
    let resolveFetch: ((value: Response) => void) | undefined
    const fetchMock = vi.fn().mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveFetch = resolve
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const first = fetchRainViewerFrames()
    const second = fetchRainViewerFrames()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    resolveFetch?.(
      new Response(
        JSON.stringify({
          host: 'https://tilecache.rainviewer.com',
          radar: { past: [{ time: 1_793_667_600, path: '/v2/radar/a2acef496150' }] },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )
    await Promise.all([first, second])
  })

  it('reports the retry delay when the index is rate limited', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('rate limited', {
          status: 429,
          headers: { 'retry-after': '7' },
        }),
      ),
    )
    await expect(fetchRainViewerFrames()).rejects.toThrow(/429.*7s/)
  })
})

describe('JMA manifest', () => {
  it('keeps the analysis leg and ignores the forecast leg', () => {
    const frames = parseJmaFrames([
      {
        basetime: '20261103010000',
        validtime: '20261103010000',
        elements: ['hrpns'],
      },
      {
        basetime: '20261103010000',
        validtime: '20261103010500',
        elements: ['hrpns'],
      },
      {
        basetime: '20261103005500',
        validtime: '20261103005500',
        elements: ['hrpns'],
      },
    ])
    expect(frames.map((frame) => frame.validTime)).toEqual([
      '2026-11-03T00:55:00Z',
      '2026-11-03T01:00:00Z',
    ])
    expect(frames[1].tileTemplate).toBe(
      'https://www.jma.go.jp/bosai/jmatile/data/nowc/20261103010000/none/20261103010000/surf/hrpns/{z}/{x}/{y}.png',
    )
  })
})

describe('radar ranges', () => {
  const frames = [
    { validTime: '2026-11-03T00:00:00Z', tileTemplate: 'a/{z}/{x}/{y}.png' },
    { validTime: '2026-11-03T00:06:00Z', tileTemplate: 'b/{z}/{x}/{y}.png' },
    { validTime: '2026-11-03T00:12:00Z', tileTemplate: 'c/{z}/{x}/{y}.png' },
    { validTime: '2026-11-03T00:18:00Z', tileTemplate: 'd/{z}/{x}/{y}.png' },
  ]

  it('builds a window ending at the newest frame', () => {
    const range = buildRadarRange(frames, { spanHours: 1, stepMinutes: 6 })
    expect(range.timelineFrames.map((frame) => frame.validTime)).toEqual([
      '2026-11-03T00:00:00Z',
      '2026-11-03T00:06:00Z',
      '2026-11-03T00:12:00Z',
      '2026-11-03T00:18:00Z',
    ])
    expect(range.playbackFrames).toHaveLength(4)
    expect(range.latestTime).toBe('2026-11-03T00:18:00Z')
    expect(range.timelineFrames[2].tileTemplate).toBe('c/{z}/{x}/{y}.png')
  })

  it('selects the nearest frame and the next step', () => {
    const range = buildRadarRange(frames, { spanHours: 0, stepMinutes: 6 })
    expect(radarFrameAtOffset(range.timelineFrames, 0.07)?.validTime).toBe(
      '2026-11-03T00:06:00Z',
    )
    expect(radarTileUrl(range.timelineFrames[0], 6, 53, 27)).toBe('a/6/53/27.png')
  })
})

describe('radar products and coverage', () => {
  it('contains Hong Kong in the HKO ranges and chooses the tightest one', () => {
    const hko64 = radarProduct('hko-radar-064')!
    const hko256 = radarProduct('hko-radar-256')!
    expect(radarCoverageContains(hko64, 114.17, 22.3)).toBe(true)
    expect(radarCoverageContains(hko256, 114.17, 22.3)).toBe(true)
    const best = bestRadarProduct({ west: 113.9, south: 22.1, east: 114.4, north: 22.5 })
    expect(best?.id).toBe('hko-radar-064')
  })

  it('falls back to the basin composite outside the regional footprints', () => {
    const best = bestRadarProduct({ west: 150, south: 5, east: 170, north: 20 })
    expect(best?.id).toBe('rainviewer-nwp')
  })

  it('does not choose a local product just because it clips a basin-wide view', () => {
    const best = bestRadarProduct({ west: 100, south: 0, east: 160, north: 35 })
    expect(best?.id).toBe('rainviewer-nwp')
  })

  it('steps out to the HKO range that contains the whole viewport', () => {
    const best = bestRadarProduct({ west: 112.5, south: 21.5, east: 116.2, north: 23.8 })
    expect(best?.id).toBe('hko-radar-256')
  })

  it('resolves the best-radar picker value from the current viewport', () => {
    expect(
      resolveRadarProduct(RADAR_BEST_KEY, { west: 113.9, south: 22.1, east: 114.4, north: 22.5 })?.id,
    ).toBe('hko-radar-064')
    expect(
      resolveRadarProduct(RADAR_BEST_KEY, { west: 130, south: 30, east: 140, north: 38 })?.id,
    ).toBe('jma-hrpn')
    expect(
      resolveRadarProduct(RADAR_BEST_KEY, { west: 100, south: 0, east: 160, north: 35 })?.id,
    ).toBe('rainviewer-nwp')
  })

  it('reports coverage for a viewport that clips a footprint', () => {
    const jma = radarProduct('jma-hrpn')!
    expect(radarProductCoversBounds(jma, { west: 120, south: 20, east: 130, north: 30 })).toBe(true)
    expect(radarProductCoversBounds(jma, { west: 90, south: -5, east: 100, north: 5 })).toBe(false)
  })

  it('builds image coordinates in MapLibre order', () => {
    expect(
      radarImageCoordinates({ west: 111, south: 20, east: 117, north: 25 }),
    ).toEqual([
      [111, 25],
      [117, 25],
      [117, 20],
      [111, 20],
    ])
  })

  it('builds a coverage mask with a hole for HKO range circles', () => {
    const mask = radarCoverageMaskGeoJson(radarProduct('hko-radar-256')!)
    expect(mask?.type).toBe('Feature')
    expect(mask?.geometry.type).toBe('Polygon')
    expect(mask?.geometry.coordinates).toHaveLength(2)
    expect(mask?.geometry.coordinates[0].length).toBe(5)
    expect(mask?.geometry.coordinates[1].length).toBeGreaterThan(100)
    expect(radarCoverageMaskGeoJson(radarProduct('rainviewer-nwp')!)).toBeNull()
  })
})

describe('HKO document', () => {
  const document = {
    schemaVersion: 1 as const,
    generatedAt: '2026-11-03T00:40:00Z',
    products: [
      {
        id: 'hko-radar-256',
        rangeKm: 256,
        cadenceMinutes: 6,
        bounds: { west: 111.68321, south: 20.00107, east: 116.66013, north: 24.6056 },
        frames: [
          { validTime: '2026-11-03T00:36:00Z', url: 'frames/hko-256/a.png' },
        ],
      },
    ],
  }

  it('validates and resolves frame URLs against the document', () => {
    expect(isHkoRadarDocument(document)).toBe(true)
    const frames = hkoFramesForProduct(document, 'hko-radar-256')
    expect(frames).toHaveLength(1)
    expect(frames[0].imageUrl).toContain('/radar/frames/hko-256/a.png')
  })

  it('rejects a document without products or frames', () => {
    expect(isHkoRadarDocument({ schemaVersion: 1, generatedAt: 'x', products: [] })).toBe(true)
    expect(isHkoRadarDocument({ schemaVersion: 1, generatedAt: 'x' })).toBe(false)
  })
})
