import { describe, expect, it } from 'vitest'

import {
  isGuidanceIndex,
  isModelTrackDocument,
  modelSpreadGeoJson,
  modelSpreadsForTracks,
  modelTrackColor,
  modelTrackGeoJson,
  modelTracksForStorm,
  primaryTrackSource,
  PRIMARY_TRACK_ID,
  stormWithModelTrack,
  type ModelTrackSource,
} from './guidance'
import type { EnsembleDocument } from './ensemble'
import type { TropicalStorm } from '../types/weather'

const source = (overrides: Partial<ModelTrackSource> = {}): ModelTrackSource => ({
  id: 'gfs',
  label: 'GFS',
  kind: 'deterministic',
  source: 'NOAA/NCEP',
  runTime: '2026-11-03T00:00:00Z',
  tracks: [
    {
      id: '30WP',
      canonicalId: 'wp-2026-2631',
      points: [
        {
          offsetHours: 0,
          validTime: '2026-11-03T00:00:00Z',
          longitude: 141.9,
          latitude: 22.4,
        },
        {
          offsetHours: 6,
          validTime: '2026-11-03T06:00:00Z',
          longitude: 141.0,
          latitude: 22.8,
        },
      ],
    },
  ],
  ...overrides,
})

const spread = (overrides: Partial<EnsembleDocument> = {}): EnsembleDocument => ({
  schemaVersion: 1,
  runTime: '2026-11-03T00:00:00Z',
  ensembleSize: 3,
  storms: [
    {
      id: '30WP',
      canonicalId: 'wp-2026-2631',
      maxHour: 6,
      members: [
        { number: 1, type: 0, points: [[0, 141.8, 22.4], [6, 141.1, 22.9]] },
        { number: 2, type: 4, points: [[0, 141.7, 22.3], [6, 141.0, 22.8]] },
      ],
    },
  ],
  ...overrides,
})

const storm = (overrides: Partial<TropicalStorm> = {}): TropicalStorm =>
  ({
    id: '37W',
    canonicalId: 'wp-2026-2631',
    name: 'IN-FA',
    basin: 'AIFS basin',
    status: 'active',
    source: 'test',
    points: [],
    ...overrides,
  }) as TropicalStorm

describe('guidance documents', () => {
  it('validates the index and model document shapes', () => {
    expect(
      isGuidanceIndex({
        schemaVersion: 1,
        generatedAt: '2026-11-03T00:00:00Z',
        models: [
          {
            id: 'gfs',
            label: 'GFS',
            kind: 'deterministic',
            source: 'NOAA/NCEP',
            runTime: '2026-11-03T00:00:00Z',
            tracks: 'models/gfs/20261103T000000Z/tracks.json',
            ensembleTracks: 'models/gfs/20261103T000000Z/ensemble-tracks.json',
            stormIds: ['wp-2026-2631'],
          },
          {
            id: 'hko',
            label: 'HKO',
            kind: 'authority',
            source: 'Hong Kong Observatory',
            runTime: '2026-11-03T00:00:00Z',
            tracks: 'models/hko/20261103T000000Z/tracks.json',
            stormIds: ['wp-2026-2631'],
          },
        ],
      }),
    ).toBe(true)
    expect(
      isModelTrackDocument({
        schemaVersion: 1,
        modelId: 'gfs',
        modelName: 'GFS',
        source: 'NOAA/NCEP',
        runTime: '2026-11-03T00:00:00Z',
        updatedAt: '2026-11-03T00:01:00Z',
        tracks: source().tracks,
      }),
    ).toBe(true)
  })

  it('validates gale radii and a per-track envelope', () => {
    const track = {
      ...source().tracks[0],
      points: [
        {
          ...source().tracks[0].points[0],
          gale: {
            thresholdKt: 34,
            averaging: '10min',
            nativeAveraging: '1min',
            method: 'atcf_1min_to_10min_0.95',
            quadrantsNm: { NE: 120, SE: 100, SW: 80, NW: 110 },
          },
        },
      ],
      galeEnvelope: {
        type: 'Polygon',
        coordinates: [
          [
            [140, 20],
            [141, 20],
            [141, 21],
            [140, 20],
          ],
        ],
      },
    }
    const document = {
      schemaVersion: 1,
      modelId: 'aigfs',
      modelName: 'AIGFS',
      source: 'NOAA/NCEP',
      runTime: '2026-11-03T00:00:00Z',
      updatedAt: '2026-11-03T00:01:00Z',
      tracks: [track],
    }
    expect(isModelTrackDocument(document)).toBe(true)
    expect(
      isModelTrackDocument({
        ...document,
        tracks: [
          {
            ...track,
            points: [
              {
                ...track.points[0],
                gale: { ...track.points[0].gale, quadrantsNm: { NE: 120 } },
              },
            ],
          },
        ],
      }),
    ).toBe(false)
  })

  it('joins only by canonical id', () => {
    const active = modelTracksForStorm([source()], storm())
    expect(active).toHaveLength(1)
    expect(active[0].track.id).toBe('30WP')
    expect(modelTracksForStorm([source()], storm({ canonicalId: 'other' }))).toEqual([])
    expect(modelTracksForStorm([source()], storm({ canonicalId: undefined }))).toEqual([])
  })

  it('gives every official source its own colour and joins it like a model', () => {
    const authority = modelTracksForStorm(
      [source({ id: 'hko', label: 'HKO', kind: 'authority' })],
      storm(),
    )
    expect(authority).toHaveLength(1)
    expect(modelTrackColor('hko')).not.toBe(modelTrackColor('gfs'))
    expect(modelTrackColor('jma')).not.toBe(modelTrackColor('hko'))
    expect(modelTrackGeoJson(authority).features[0].properties.model).toBe('hko')
    expect(modelTrackGeoJson(authority).features[0].properties.kind).toBe('authority')
  })

  it('joins authority tracks by their internal agency ids', () => {
    const jma = source({
      id: 'jma',
      label: 'JMA',
      kind: 'authority',
      tracks: [
        {
          id: 'TC2638',
          canonicalId: 'legacy-other',
          points: source().tracks[0].points,
        },
      ],
    })
    const jtwc = source({
      id: 'jtwc',
      label: 'JTWC',
      kind: 'authority',
      tracks: [
        {
          id: 'wp312026',
          canonicalId: 'legacy-other',
          points: source().tracks[0].points,
        },
      ],
    })
    const unnamed = storm({
      canonicalId: undefined,
      jmaTrackId: 'TC2638',
      jtwcTrackId: 'wp312026',
    })
    expect(modelTracksForStorm([jma], unnamed)).toHaveLength(1)
    expect(modelTracksForStorm([jtwc], unnamed)).toHaveLength(1)
  })

  it('joins legacy agency tracks without a canonical id by number and name', () => {
    const legacyStorm = storm({
      canonicalId: undefined,
      internationalNumber: '2631',
      name: 'In-fa',
    })
    const track = (
      id: string,
      name: string,
      canonicalId = 'legacy-other',
    ) => ({
      id,
      name,
      canonicalId,
      points: source().tracks[0].points,
    })
    const sources: ModelTrackSource[] = [
      source({
        id: 'jma',
        label: 'JMA',
        kind: 'authority',
        tracks: [track('2631', 'In-fa')],
      }),
      source({
        id: 'cma',
        label: 'CMA',
        kind: 'authority',
        tracks: [track('2631', 'In-fa')],
      }),
      source({
        id: 'hko',
        label: 'HKO',
        kind: 'authority',
        tracks: [track('2648', 'IN-FA')],
      }),
    ]
    expect(modelTracksForStorm(sources, legacyStorm).map((entry) => entry.source.id)).toEqual([
      'jma',
      'cma',
      'hko',
    ])
  })

  it('turns the AIFS storm into the same kind of track source as the comparisons', () => {
    const primary = primaryTrackSource(
      storm({
        id: '07L',
        canonicalId: 'wp-2026-07l',
        points: [
          {
            offsetHours: 0,
            time: '2026-11-03T00:00:00Z',
            validTime: '2026-11-03T00:00:00Z',
            longitude: 140,
            latitude: 15,
            kind: 'analysis',
          },
          {
            offsetHours: 6,
            time: '2026-11-03T06:00:00Z',
            validTime: '2026-11-03T06:00:00Z',
            longitude: 139,
            latitude: 16,
            kind: 'forecast',
          },
        ],
      }),
      '2026-11-03T00:00:00Z',
      'AIFS Single',
    )
    expect(primary?.id).toBe(PRIMARY_TRACK_ID)
    expect(primary?.label).toBe('ECMWF AIFS')
    expect(primary?.kind).toBe('aifs')
    expect(primary?.tracks[0].canonicalId).toBe('wp-2026-07l')
    expect(modelTrackColor('aifs')).not.toBe(modelTrackColor('ifs-hres'))
    expect(
      modelTracksForStorm(
        primary ? [primary] : [],
        storm({ id: '07L', canonicalId: 'wp-2026-07l' }),
      ),
    ).toHaveLength(1)
  })

  it('replaces only the forecast points with the selected model track', () => {
    const original = storm({
      points: [
        {
          offsetHours: 0,
          time: '2026-11-03T00:00:00Z',
          validTime: '2026-11-03T00:00:00Z',
          longitude: 140,
          latitude: 15,
          kind: 'forecast',
        },
      ],
      observed: [
        {
          offsetHours: 0,
          time: '2026-11-02T18:00:00Z',
          validTime: '2026-11-02T18:00:00Z',
          longitude: 139,
          latitude: 14,
          kind: 'observed',
        },
      ],
    })
    const display = stormWithModelTrack(original, source())
    expect(display?.points.map((point) => point.longitude)).toEqual([141.9, 141.0])
    expect(display?.observed).toBe(original.observed)
  })

  it('joins a spread by canonical id and gives it the source colour', () => {
    const active = modelTracksForStorm([source({ spread: spread() })], storm())
    const spreads = modelSpreadsForTracks(active, storm())
    expect(spreads).toHaveLength(1)
    expect(spreads[0].color).toBe(modelTrackColor('gfs'))
    expect(spreads[0].storm.id).toBe('30WP')

    const collection = modelSpreadGeoJson(spreads)
    expect(collection.features).toHaveLength(2)
    expect(collection.features[0].properties.model).toBe('gfs')
    expect(collection.features[0].properties.color).toBe(modelTrackColor('gfs'))
    expect(collection.features[0].geometry.coordinates).toEqual([
      [141.8, 22.4],
      [141.1, 22.9],
    ])
  })

  it('keeps a spread crossing the antimeridian in one world copy', () => {
    const document = spread()
    document.storms[0].members[0] = {
      number: 1,
      type: 0,
      points: [[0, 178, 20], [6, -178, 21]],
    }
    const active = modelTracksForStorm([source({ spread: document })], storm())
    const collection = modelSpreadGeoJson(modelSpreadsForTracks(active, storm()))
    expect(collection.features[0].geometry.coordinates).toEqual([
      [178, 20],
      [182, 21],
    ])
  })

  it('builds one line feature per model and keeps the colour in properties', () => {
    const active = modelTracksForStorm([source()], storm())
    const collection = modelTrackGeoJson(active)
    expect(collection.features).toHaveLength(1)
    expect(collection.features[0].properties.model).toBe('gfs')
    expect(collection.features[0].properties.color).toBe(modelTrackColor('gfs'))
    expect(collection.features[0].geometry.coordinates).toEqual([
      [141.9, 22.4],
      [141.0, 22.8],
    ])
  })
})
