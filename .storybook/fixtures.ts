import type {
  ModelTrack,
  ModelTrackSource,
} from '../src/lib/guidance'
import type { StormPoint, TropicalStorm } from '../src/types/weather'

/**
 * The fixtures the stories share.
 *
 * These are shaped like real published records rather than empty objects: the panels
 * read offsets, categories and canonical ids to decide what to draw, and a story built
 * on blank values would show a layout that never occurs in the app.
 */
const trackPoints = (longitude: number, latitude: number): StormPoint[] => [
  {
    offsetHours: 0,
    time: '2026-11-18T00:00:00Z',
    longitude,
    latitude,
    windKmh: 185,
    pressure: 945,
    category: 'TY',
    kind: 'analysis',
  },
  {
    offsetHours: 12,
    time: '2026-11-18T12:00:00Z',
    longitude: longitude + 1.8,
    latitude: latitude + 0.9,
    windKmh: 175,
    pressure: 950,
    category: 'TY',
    kind: 'forecast',
  },
  {
    offsetHours: 24,
    time: '2026-11-19T00:00:00Z',
    longitude: longitude + 3.4,
    latitude: latitude + 2.1,
    windKmh: 160,
    pressure: 960,
    category: 'TY',
    kind: 'forecast',
  },
]

export const stormFixture = (
  overrides: Partial<TropicalStorm> = {},
): TropicalStorm => ({
  id: 'wp312026',
  name: 'Hagibis',
  nameZh: '哈吉貝',
  internationalNumber: '3126',
  canonicalId: 'wp312026',
  basin: 'West Pacific',
  status: 'Typhoon',
  source: 'HKO',
  points: trackPoints(128.4, 15.2),
  centreSource: 'agency',
  ...overrides,
})

export const stormAt = (
  id: string,
  name: string,
  longitude: number,
  latitude: number,
  overrides: Partial<TropicalStorm> = {},
): TropicalStorm =>
  stormFixture({
    id,
    name,
    canonicalId: id,
    points: trackPoints(longitude, latitude),
    ...overrides,
  })

/** Three systems in three basins, so the picker's grouping has something to group. */
export const stormsFixture = (): TropicalStorm[] => [
  stormFixture(),
  stormAt('wp322026', 'Koguma', 118.2, 18.6, {
    nameZh: '小熊',
    internationalNumber: '3226',
  }),
  stormAt('ep172026', 'Simon', -110.4, 14.1, {
    nameZh: '西蒙',
    internationalNumber: '1726',
  }),
]

export const modelTrackFixture = (
  overrides: Partial<ModelTrack> = {},
): ModelTrack => ({
  id: 'wp312026',
  name: 'Hagibis',
  canonicalId: 'wp312026',
  points: [
    {
      offsetHours: 0,
      validTime: '2026-11-18T00:00:00Z',
      longitude: 128.4,
      latitude: 15.2,
    },
    {
      offsetHours: 24,
      validTime: '2026-11-19T00:00:00Z',
      longitude: 131.8,
      latitude: 17.3,
    },
    {
      offsetHours: 48,
      validTime: '2026-11-20T00:00:00Z',
      longitude: 134.1,
      latitude: 20.4,
    },
  ],
  ...overrides,
})

export const modelSourceFixture = ({
  id,
  label,
  kind = 'deterministic',
  track = modelTrackFixture(),
  runTime = '2026-11-18T00:00:00Z',
}: {
  id: string
  label: string
  kind?: ModelTrackSource['kind']
  track?: ModelTrack
  runTime?: string
}): ModelTrackSource => ({
  id,
  label,
  kind,
  source: label,
  runTime,
  tracks: [track],
})
