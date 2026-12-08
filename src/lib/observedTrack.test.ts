import { describe, expect, it } from 'vitest'

import { currentAuthority, forecastLinePoints, forecastPointsAfterObserved, normalizeTracks } from './forecast'
import { withSatelliteObserved } from './advisoryTrack'

/** The bits of the manifest normalisation reads, which is all a track needs to reach a storm. */
type Manifest = Parameters<typeof normalizeTracks>[1]

/**
 * The agency's observed track, which is where the storm has actually been, against the
 * model's forecast for the whole run. Two different claims about one storm, kept apart so a
 * reader comparing them is comparing them deliberately.
 */
const manifest = {
  runTime: '2026-10-08T18:00:00Z',
  model: 'AIFS Single',
  source: 'ecmwf',
} as unknown as Manifest

const track = (observed?: unknown[]) => ({
  id: '34W',
  name: 'KOGUMA',
  basin: 'WP',
  status: 'Forecast',
  points: [
    { offsetHours: 0, latitude: 17.9, longitude: 158.5, time: '2026-10-08T18:00:00Z' },
    { offsetHours: 12, latitude: 18.7, longitude: 155.9, time: '2026-10-09T06:00:00Z' },
  ],
  ...(observed === undefined ? {} : { observed }),
})

/**
 * Where the centre at the base step came from, which is the difference between an agency
 * saying where a storm is and the model saying where it put its own low. A historical run has
 * no agency behind any of its centres, and a reader comparing them should be able to tell.
 */
describe('the centre source', () => {
  it('defaults to the model when the run does not say', () => {
    // The older documents say nothing, and reading that as an agency's confirmation would be
    // the more comforting of the two wrong answers.
    expect(normalizeTracks({ tracks: [track()] } as never, manifest)[0].centreSource).toBe('model')
  })

  it('keeps an agency label', () => {
    const storm = normalizeTracks(
      { tracks: [{ ...track(), centreSource: 'agency' }] } as never,
      manifest,
    )[0]
    expect(storm.centreSource).toBe('agency')
  })

  it('refuses a label it does not recognise', () => {
    // Anything else is a corrupted field, and passing it through would put an unrecognised
    // word in front of the reader as though it meant something.
    const storm = normalizeTracks(
      { tracks: [{ ...track(), centreSource: 'gfs' }] } as never,
      manifest,
    )[0]
    expect(storm.centreSource).toBe('model')
  })
})

/**
 * JTWC's own number, which is not the model's identifier: the BUFR calls Choi-wan 33W
 * where every JTWC bulletin calls it 26W, so the code a reader cross-checks has to come
 * from the track document rather than from the id.
 */
describe('the JTWC number', () => {
  it('is carried through when the pipeline matched one', () => {
    const storm = normalizeTracks(
      { tracks: [{ ...track(), jtwcNumber: '26' }] } as never,
      manifest,
    )[0]
    expect(storm.jtwcNumber).toBe('26')
  })

  it('is read as a string when the document carries it as a number', () => {
    // The number is digits, so a producer that writes it unquoted must not turn into a
    // numeric field the label then concatenates the basin letter onto.
    const storm = normalizeTracks(
      { tracks: [{ ...track(), jtwcNumber: 26 }] } as never,
      manifest,
    )[0]
    expect(storm.jtwcNumber).toBe('26')
  })

  it('is absent when JTWC is not tracking the storm', () => {
    expect(normalizeTracks({ tracks: [track()] } as never, manifest)[0].jtwcNumber).toBeUndefined()
  })
})

/**
 * The persistent identity and HKO's archive id are what the frontend joins an advisory
 * on. They are not display fields, so they have to survive normalisation or the join
 * silently falls back to nothing.
 */
describe('the cross-agency identity', () => {
  it('carries the canonical id and HKO track id through', () => {
    const storm = normalizeTracks(
      {
        tracks: [{
          ...track(),
          canonicalId: 'wp-2026-2631',
          hkoTrackId: 'TC2637',
        }],
      } as never,
      manifest,
    )[0]
    expect(storm.canonicalId).toBe('wp-2026-2631')
    expect(storm.hkoTrackId).toBe('TC2637')
  })
})

describe('the observed track', () => {
  it('is absent when the agency supplied none', () => {
    // The ordinary case for a basin only the model is tracking, and it must stay absent
    // rather than becoming an empty array that reads as "the storm has not moved".
    const storm = normalizeTracks({ tracks: [track()] } as never, manifest)[0]
    expect(storm.observed).toBeUndefined()
  })

  it('carries the agency positions in time order', () => {
    const storm = normalizeTracks(
      {
        tracks: [
          track([
            { time: '2026-10-08T09:00:00Z', latitude: 16.9, longitude: 160.5 },
            { time: '2026-10-08T15:00:00Z', latitude: 17.4, longitude: 159.4 },
          ]),
        ],
      } as never,
      manifest,
    )[0]
    expect(storm.observed).toHaveLength(2)
    expect(storm.observed!.map((point) => point.latitude)).toEqual([16.9, 17.4])
    expect(storm.observed!.every((point) => point.kind === 'observed')).toBe(true)
  })

  it('sorts by time rather than trusting the order it arrived in', () => {
    const storm = normalizeTracks(
      {
        tracks: [
          track([
            { time: '2026-10-08T15:00:00Z', latitude: 17.4, longitude: 159.4 },
            { time: '2026-10-08T09:00:00Z', latitude: 16.9, longitude: 160.5 },
          ]),
        ],
      } as never,
      manifest,
    )[0]
    expect(storm.observed!.map((point) => point.longitude)).toEqual([160.5, 159.4])
  })

  it('drops a malformed entry rather than drawing it at the origin', () => {
    // A missing coordinate would otherwise become a point off the coast of Africa, which
    // is a thing a storm track has never once been.
    const storm = normalizeTracks(
      {
        tracks: [
          track([
            { time: '2026-10-08T09:00:00Z', latitude: 16.9, longitude: 160.5 },
            { time: '2026-10-08T15:00:00Z', latitude: null, longitude: 159.4 },
          ]),
        ],
      } as never,
      manifest,
    )[0]
    expect(storm.observed).toHaveLength(1)
    expect(storm.observed![0].latitude).toBe(16.9)
  })

  it('carries the authority strength the agency measured', () => {
    const storm = normalizeTracks(
      {
        tracks: [
          track([
            {
              time: '2026-10-08T09:00:00Z',
              latitude: 16.9,
              longitude: 160.5,
              windKmh: 120,
              pressureHpa: 968,
              category: 'typhoon',
              source: 'hko',
            },
          ]),
        ],
      } as never,
      manifest,
    )[0]
    expect(storm.observed![0]).toMatchObject({
      windKmh: 120,
      pressure: 968,
      category: 'typhoon',
      source: 'hko',
    })
  })

  it('does not disturb the forecast points', () => {
    const storm = normalizeTracks(
      { tracks: [track([{ time: '2026-10-08T09:00:00Z', latitude: 16.9, longitude: 160.5 }])] } as never,
      manifest,
    )[0]
    expect(storm.points).toHaveLength(2)
    expect(storm.points.map((point) => point.offsetHours)).toEqual([0, 12])
  })

  it('clips rendered forecast points at the latest observed position', () => {
    const storm = normalizeTracks(
      {
        tracks: [
          {
            ...track([
              { time: '2026-10-09T06:00:00Z', latitude: 18.7, longitude: 155.9, source: 'jma' },
            ]),
            points: [
              { offsetHours: 0, latitude: 17.9, longitude: 158.5, time: '2026-10-08T18:00:00Z' },
              { offsetHours: 12, latitude: 18.7, longitude: 155.9, time: '2026-10-09T06:00:00Z' },
              { offsetHours: 24, latitude: 19.4, longitude: 153.2, time: '2026-10-09T18:00:00Z' },
              { offsetHours: 36, latitude: 20.0, longitude: 150.4, time: '2026-10-10T06:00:00Z' },
            ],
          },
        ],
      } as never,
      manifest,
    )[0]
    expect(forecastPointsAfterObserved(storm).map((point) => point.offsetHours)).toEqual([24, 36])
  })

  it('keeps every forecast point when there is no observation', () => {
    const storm = normalizeTracks({ tracks: [track()] } as never, manifest)[0]
    expect(forecastPointsAfterObserved(storm).map((point) => point.offsetHours)).toEqual([0, 12])
  })
})

describe('the current authority measurement', () => {
  const storm = (observedCurrent?: unknown, observed?: unknown[]) =>
    normalizeTracks(
      { tracks: [{ ...track(observed), ...(observedCurrent ? { observedCurrent } : {}) }] } as never,
      manifest,
    )[0]

  it('is read separately from the past track', () => {
    const found = currentAuthority(
      storm(
        {
          time: '2026-10-08T15:00:00Z',
          latitude: 17.4,
          longitude: 159.4,
          windKmh: 150,
          pressureHpa: 950,
          category: 'severe_typhoon',
          source: 'hko',
          fieldSources: { category: 'hko', wind: 'hko', pressure: 'jma' },
        },
        [{ time: '2026-10-08T09:00:00Z', latitude: 16.9, longitude: 160.5 }],
      ),
    )
    expect(found).toMatchObject({
      windKmh: 150,
      pressureHpa: 950,
      category: 'severe_typhoon',
      source: 'hko',
      fieldSources: { pressure: 'jma' },
    })
  })

  it('falls back to the last observed fix that carries a value', () => {
    const found = currentAuthority(
      storm(undefined, [
        { time: '2026-10-08T09:00:00Z', latitude: 16.9, longitude: 160.5 },
        {
          time: '2026-10-08T15:00:00Z',
          latitude: 17.4,
          longitude: 159.4,
          windKmh: 120,
          pressureHpa: 968,
          source: 'jma',
        },
      ]),
    )
    expect(found).toMatchObject({ windKmh: 120, pressureHpa: 968, source: 'jma' })
    expect(found?.category).toBeUndefined()
  })

  it('is absent when the agency published no measurement', () => {
    // A position alone is not an intensity. The model's own wind must not be promoted
    // into its place, because that would present a forecast as an observation.
    const found = currentAuthority(
      storm(undefined, [{ time: '2026-10-08T09:00:00Z', latitude: 16.9, longitude: 160.5 }]),
    )
    expect(found).toBeUndefined()
  })

  it('drops a current record with no measurement at all', () => {
    expect(
      currentAuthority(
        storm({ time: '2026-10-08T15:00:00Z', latitude: 17.4, longitude: 159.4 }),
      ),
    ).toBeUndefined()
  })
})


describe('the satellite fix on the observed track', () => {
  const base = () =>
    normalizeTracks(
      {
        tracks: [
          {
            ...track([
              { time: '2026-10-08T09:00:00Z', latitude: 16.9, longitude: 160.5 },
            ]),
            points: [
              { offsetHours: 0, latitude: 17.9, longitude: 158.5, time: '2026-10-08T18:00:00Z' },
              { offsetHours: 12, latitude: 18.7, longitude: 155.9, time: '2026-10-09T06:00:00Z' },
              { offsetHours: 24, latitude: 19.4, longitude: 153.2, time: '2026-10-09T18:00:00Z' },
            ],
          },
        ],
      } as never,
      manifest,
    )[0]

  it('is appended when it is newer than the last observation', () => {
    const storm = withSatelliteObserved(base(), {
      time: '2026-10-09T12:00:00Z',
      latitude: 18.2,
      longitude: 157.2,
      source: 'CIMSS ADT v9.1',
    })
    expect(storm?.observed?.at(-1)).toMatchObject({
      latitude: 18.2,
      kind: 'satellite',
      source: 'CIMSS ADT v9.1',
    })
    expect(storm?.observed?.at(-1)?.longitude).toBeCloseTo(157.2, 6)
  })

  it('keeps the forecast filter and the dotted connector after the fix', () => {
    const storm = withSatelliteObserved(base(), {
      time: '2026-10-09T12:00:00Z',
      latitude: 18.2,
      longitude: 157.2,
    })
    expect(forecastPointsAfterObserved(storm!).map((point) => point.offsetHours)).toEqual([24])
    expect(forecastLinePoints(storm!)[0]).toMatchObject({ kind: 'satellite', latitude: 18.2 })
  })

  it('is ignored when it is older than the last observation', () => {
    const storm = withSatelliteObserved(base(), {
      time: '2026-10-08T06:00:00Z',
      latitude: 15.0,
      longitude: 162.0,
    })
    expect(storm?.observed).toHaveLength(1)
  })

  it('is ignored when there is no forecast after it', () => {
    const storm = withSatelliteObserved(base(), {
      time: '2026-10-10T00:00:00Z',
      latitude: 20.0,
      longitude: 150.0,
    })
    expect(storm?.observed).toHaveLength(1)
  })
})
