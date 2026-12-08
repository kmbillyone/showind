import { describe, expect, it } from 'vitest'
import type { Advisory } from '../advisory'
import type { SatelliteObservation, StormPoint, TropicalStorm } from '../../types/weather'
import type { EnvironmentDocument } from '../environment'
import { buildTour, type BuildTourInput } from './buildTour'

const RUN_TIME = '2026-10-31T00:00:00Z'

const point = (offsetHours: number, longitude: number, latitude: number, windKmh: number): StormPoint => ({
  offsetHours,
  time: new Date(Date.parse(RUN_TIME) + offsetHours * 3_600_000).toISOString(),
  validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3_600_000).toISOString(),
  longitude,
  latitude,
  windKmh,
  pressure: 1000 - windKmh / 10,
  kind: offsetHours === 0 ? 'analysis' : 'forecast',
})

const storm = (id: string, points: StormPoint[]): TropicalStorm => ({
  id,
  name: id,
  nameZh: '測試風暴',
  basin: 'West Pacific',
  status: 'active',
  source: 'test',
  centreSource: 'model',
  points,
})

const direct = storm('DIRECT', [
  point(0, 132, 14, 80),
  point(6, 130, 15, 100),
  point(12, 128, 16, 120),
  point(18, 126, 17, 140),
  point(24, 124, 18, 160),
  point(30, 122, 19, 180),
  point(36, 120, 20, 150),
  point(42, 118, 21, 110),
  point(48, 116, 22, 70),
])

const distant = storm('DISTANT', [
  point(0, 165, 10, 60),
  point(12, 166, 11, 80),
  point(24, 167, 12, 100),
  point(36, 168, 13, 80),
  point(48, 169, 14, 60),
])


const satelliteObservation = (): SatelliteObservation => ({
  stormId: 'DIRECT',
  observedAt: '2026-10-31T00:00:00Z',
  source: 'himawari',
  metrics: {
    centre: { latitude: 16, longitude: 126 },
    cloudTopC: -78,
    cloudTopHeightKm: 15,
    eye: {
      state: 'clear',
      diameterKm: 24,
      confidence: 0.9,
      latitude: 16.1,
      longitude: 126.2,
    },
    convection: {
      centroid: { offsetKm: 30, bearingDeg: 135 },
    },
  },
  fix: { time: '2026-10-31T00:00:00Z', latitude: 16, longitude: 126 },
})


const environmentTour = (): EnvironmentDocument => ({
  schemaVersion: 2,
  status: 'ok',
  runTime: RUN_TIME,
  stormId: 'DIRECT',
  stormName: 'DIRECT',
  steps: [0, 12, 24, 36, 48].map((offsetHours, index) => ({
    step: index + 1,
    offsetHours,
    validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3_600_000).toISOString(),
    latitude: 14 + offsetHours * 0.15,
    longitude: 132 - offsetHours * 0.3,
    headingDeg: 300,
    speedKmh: 20,
  })),
  segments: [
    {
      fromStep: 1,
      toStep: 2,
      fromOffsetHours: 0,
      toOffsetHours: 12,
      heading: 'NW',
      trackFactors: ['ridge_north_of_storm'],
      intensityFactors: ['shear_low', 'sst_warm'],
      intensityEnvironment: 'favourable',
      confidence: 'high',
      textZh: '副熱帶高壓脊位於風暴以北，風暴向西北移動；環境有利維持強度。',
      textEn: 'The subtropical ridge lies north of the storm and the storm moves northwest; the environment favours maintaining strength.',
      timeZh: null,
      timeEn: null,
    },
    {
      fromStep: 2,
      toStep: 4,
      fromOffsetHours: 12,
      toOffsetHours: 36,
      heading: 'NW',
      trackFactors: ['midlat_trough_approaching'],
      intensityFactors: ['shear_moderate', 'sst_warm', 'moisture_moderate'],
      intensityEnvironment: 'neutral',
      confidence: 'medium',
      textZh: '西風槽逐漸接近，風暴維持西北移動；環境條件轉為中性。',
      textEn: 'An approaching mid-latitude trough keeps the storm moving northwest; the environment turns neutral.',
      timeZh: null,
      timeEn: null,
    },
    {
      fromStep: 4,
      toStep: 5,
      fromOffsetHours: 36,
      toOffsetHours: 48,
      heading: 'N',
      trackFactors: ['ridge_gap_at_storm'],
      intensityFactors: ['shear_increasing', 'sst_cool'],
      intensityEnvironment: 'unfavourable',
      confidence: 'low',
      textZh: '脊線在風暴附近斷開，風暴轉向北移動；環境逐步轉為不利。',
      textEn: 'The ridge line breaks near the storm and it turns north; the environment becomes less favourable.',
      timeZh: null,
      timeEn: null,
    },
  ],
  causes: [
    {
      step: 1,
      offsetHours: 0,
      shearState: 'low',
      shearTrend: 'baseline',
      sstState: 'warm',
      sstTrend: 'baseline',
      moistureState: 'ample',
      moistureTrend: 'baseline',
      midlevelState: 'not_dry',
      midlevelTrend: 'baseline',
      landState: 'at_sea',
    },
  ],
  keySteps: [
    { step: 1, role: 'start', why: 'baseline' },
    { step: 2, role: 'motion_change', why: 'turn' },
    { step: 4, role: 'environment_change', why: 'trough' },
    { step: 5, role: 'end', why: 'end' },
  ],
  summary: {
    'zh-Hant': '風暴在副熱帶高壓脊引導下向西北移動，其後環境轉為不利。',
    en: 'The storm moves northwest under the subtropical ridge before the environment becomes less favourable.',
  },
  needsHumanReview: false,
})

const baseInput = (target: TropicalStorm): BuildTourInput => ({
  storm: target,
  runTime: RUN_TIME,
  source: 'AIFS Single',
  hasSteering: true,
  ensembleSize: 8,
  overrides: {},
})

const advisoryWithLandfall = (offsetHours: number): Advisory => ({
  status: 'ok',
  locales: ['zh-Hant'],
  source: 'hko',
  storm: {
    nameEn: 'DIRECT',
    nameZh: '測試風暴',
    internationalNumber: '2601',
    nearestKm: 100,
    matched: true,
    id: 'DIRECT',
  },
  observationErrors: [],
  report: {
    'zh-Hant': {
      locale: 'zh-Hant',
      text: 'landfall',
      drivers: {},
      slots: [],
      suppressed: [],
      sections: [
        {
          id: 'track',
          text: 'landfall',
          parts: [
            {
              id: 'landfall',
              kind: 'factor',
              text: '登陸',
              influence: 1,
              offsetHours,
            },
          ],
        },
      ],
    },
  },
})

describe('buildTour', () => {
  it('builds the expected sequence for a direct approach', () => {
    const tour = buildTour(baseInput(direct))
    expect(tour).not.toBeNull()
    const kinds = tour!.slides.map((slide) => slide.kind)
    expect(kinds[0]).toBe('overview')
    expect(kinds.at(-1)).toBe('uncertainty')
    expect(kinds).toContain('closest-approach')
    expect(kinds).toContain('uncertainty')
    expect(tour!.slides.length).toBeLessThanOrEqual(8)
  })

  it('always shows the time, source and uncertainty, and never invents a number', () => {
    const tour = buildTour(baseInput(direct))!
    for (const slide of tour.slides) {
      expect(slide.validTime).toMatch(/^2026-/)
      expect(slide.title.zh.length).toBeGreaterThan(0)
      expect(slide.callouts.length).toBeGreaterThan(0)
    }
    expect(JSON.stringify(tour)).not.toContain('NaN')
    expect(tour.source).toBe('AIFS Single')
  })

  it('puts the overview first and the satellite structure slide second', () => {
    const tour = buildTour({
      ...baseInput(direct),
      satelliteObservation: satelliteObservation(),
      satelliteProductId: 'himawari-ir',
    })!
    expect(tour.slides[0].kind).toBe('overview')
    expect(tour.slides[1].kind).toBe('satellite')
    expect(tour.slides[1].timeKind).toBe('observed')
    expect(tour.slides[1].satellite).toEqual({
      productId: 'himawari-ir',
      observedAt: '2026-10-31T00:00:00Z',
      source: 'himawari',
    })
    expect(tour.slides[1].callouts.map((callout) => callout.id)).toEqual([
      'satellite-centre',
      'satellite-eye',
      'satellite-convection',
    ])
    expect(tour.slides[1].layers.show[0].id).toBe('satelliteIR')
  })

  it('drops the storm-centre callout when the centre is uncertain', () => {
    const tour = buildTour({
      ...baseInput(direct),
      satelliteObservation: { ...satelliteObservation(), timing: { showCentre: false } },
      satelliteProductId: 'himawari-ir',
    })!
    expect(tour.slides[1].callouts.map((callout) => callout.id)).toEqual([
      'satellite-eye',
      'satellite-convection',
    ])
  })

  it('still builds a viable tour for a storm far from Hong Kong', () => {
    const tour = buildTour(baseInput(distant))
    expect(tour).not.toBeNull()
    expect(tour!.slides.length).toBeGreaterThanOrEqual(3)
    expect(tour!.slides.some((slide) => slide.kind === 'closest-approach')).toBe(false)
    expect(tour!.slides.at(-1)?.kind).toBe('uncertainty')
    expect(tour!.slides.at(-1)?.advisoryLink).toBeUndefined()
  })

  it('merges an intensity peak into a closest-approach event less than six hours away', () => {
    const merged = storm('MERGED', [
      point(0, 130, 15, 80),
      point(6, 128, 16, 100),
      point(12, 126, 17, 120),
      point(18, 124, 18, 140),
      point(24, 122, 19, 160),
      point(30, 120, 20, 180),
      point(36, 118, 21, 200),
      point(42, 116, 22, 220),
      point(48, 114.2, 22.3, 240),
    ])
    const tour = buildTour(baseInput(merged))!
    const dynamic = tour.slides.filter(
      (slide) => slide.kind === 'closest-approach' || slide.kind === 'intensity-peak',
    )
    expect(dynamic).toHaveLength(1)
    expect(dynamic[0].kind).toBe('closest-approach')
  })

  it('uses an advisory landfall offset and keeps the slide ceiling', () => {
    const tour = buildTour({
      ...baseInput(direct),
      advisory: advisoryWithLandfall(36),
      advisoryBaseOffsetHours: 0,
    })!
    expect(tour.slides.some((slide) => slide.kind === 'landfall')).toBe(true)
    expect(tour.slides.length).toBeLessThanOrEqual(8)
  })

  it('omits a landfall slide without a structured advisory', () => {
    const tour = buildTour(baseInput(direct))!
    expect(tour.slides.some((slide) => slide.kind === 'landfall')).toBe(false)
  })

  it('applies per-slide overrides', () => {
    const modified = storm('DIRECT', direct.points)
    const tour = buildTour({
      ...baseInput(modified),
      overrides: {
        DIRECT: {
          overview: {
            title: { zh: '自訂標題', en: 'Custom title' },
            body: [{ zh: '自訂內容。', en: 'Custom copy.' }],
          },
        },
      },
    })!
    expect(tour.slides[0].title.zh).toBe('自訂標題')
    expect(tour.slides[0].body[0].zh).toBe('自訂內容。')
  })

  it('starts at the first forecast point when the track has no analysis step', () => {
    const late = storm('LATE', [
      point(6, 124, 18, 100),
      point(12, 122, 19, 120),
      point(24, 118, 21, 140),
      point(36, 116, 22, 110),
    ])
    const tour = buildTour(baseInput(late))
    expect(tour).not.toBeNull()
    expect(tour!.slides[0].leadHours).toBe(6)
  })

  it('uses the AI segments as the tour content when the environment document is valid', () => {
    const tour = buildTour({
      ...baseInput(direct),
      environment: environmentTour(),
    })!
    const kinds = tour.slides.map((slide) => slide.kind)
    expect(kinds[0]).toBe('overview')
    expect(kinds).toContain('environment')
    expect(kinds.at(-1)).toBe('uncertainty')
    const firstEnvironment = tour.slides.find((slide) => slide.kind === 'environment')!
    expect(firstEnvironment.body[0].zh).toContain('副熱帶高壓脊')
    expect(firstEnvironment.lookFor).toBeUndefined()
    expect(firstEnvironment.ai?.trackFactors).toEqual(['ridge_north_of_storm'])
    expect(firstEnvironment.layers.show[0].id).toBe('height500')
    expect(firstEnvironment.track?.forecastUntilLeadHours).toBe(12)
    expect(tour.slides.some((slide) => slide.kind === 'impact')).toBe(false)
  })

  it('opens the outflow and inflow layers when a segment names them', () => {
    const environment = environmentTour()
    environment.segments[0] = {
      ...environment.segments[0],
      textZh: `${environment.segments[0].textZh} 高層外流減弱，低層流入受阻。`,
      textEn: `${environment.segments[0].textEn} The upper outflow weakens and the low-level inflow is blocked.`,
    }
    const tour = buildTour({ ...baseInput(direct), environment })!
    const slide = tour.slides.find(
      (entry) =>
        entry.kind === 'environment' &&
        entry.body.some((part) => part.zh.includes('高層外流')),
    )!
    const ids = slide.layers.show.map((request) => request.id)
    expect(ids).toContain('outflowHigh')
    expect(ids).toContain('inflowLow')
  })

  it('maps flow factors to the outflow and inflow layers', () => {
    const environment = environmentTour()
    environment.segments[0] = {
      ...environment.segments[0],
      // Keep the prose free of the flow terms: this test is about the structured factor
      // path, which the tour uses when the model supplies the factor but writes the
      // direction in ordinary words.
      intensityFactors: [
        ...environment.segments[0].intensityFactors,
        'outflow_present',
        'inflow_present',
        'channel_open',
      ],
    }
    const tour = buildTour({ ...baseInput(direct), environment })!
    const slide = tour.slides.find((entry) => entry.kind === 'environment')!
    const ids = slide.layers.show.map((request) => request.id)
    expect(ids).toContain('outflowHigh')
    expect(ids).toContain('inflowLow')
  })

  it('falls back to the derived tour when the environment document needs review', () => {
    const environment = { ...environmentTour(), status: 'needs_review' }
    const tour = buildTour({ ...baseInput(direct), environment })!
    expect(tour.slides.some((slide) => slide.kind === 'environment')).toBe(false)
    expect(tour.slides[0].kind).toBe('overview')
  })

  it('returns null for a track with no forecast point', () => {
    expect(
      buildTour({
        ...baseInput(storm('STATIC', [point(0, 120, 20, 80)])),
      }),
    ).toBeNull()
  })
})
