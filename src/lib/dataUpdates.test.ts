import { describe, expect, it } from 'vitest'

import { dataUpdates } from './dataUpdates'
import type { FieldModel } from './models'
import type { ForecastData, TropicalStorm } from '../types/weather'

const forecast = (overrides: Partial<ForecastData> = {}): ForecastData =>
  ({
    updatedAt: '2026-10-26T12:56:00.000Z',
    runTime: '2026-10-26T06:00:00.000Z',
    advisory: null,
    advisories: [],
    ...overrides,
  }) as ForecastData

const fieldModel = (overrides: Partial<FieldModel> = {}): FieldModel =>
  ({
    id: 'aigfs',
    name: 'NOAA AIGFS',
    shortLabel: 'AIGFS',
    provider: 'NOAA/NCEP',
    fieldsLatest: 'https://winddata.example/aigfs/latest.json',
    fields: [],
    derived: [],
    hasFields: true,
    ...overrides,
  }) as FieldModel

const storm = (overrides: Partial<TropicalStorm> = {}): TropicalStorm =>
  ({
    id: '37W',
    name: 'In-fa',
    basin: 'AIFS basin',
    status: 'active',
    source: 'test',
    points: [],
    ...overrides,
  }) as TropicalStorm

describe('the data update times', () => {
  it('reports AIFS, HKO, JMA and JTWC when the run carries all four', () => {
    const updates = dataUpdates(
      forecast({
        advisory: {
          status: 'ok',
          locales: ['en'],
          source: 'jma',
          storm: { nameEn: 'In-fa', nameZh: null, internationalNumber: '2631', nearestKm: 1, matched: true },
          observationErrors: [],
          report: {
            en: {
              locale: 'en',
              text: 'advisory',
              issuedIso: '2026-10-26T15:00:00+00:00',
              drivers: {},
              slots: [],
              suppressed: [],
            },
          },
        },
        advisories: [],
      }),
      [
        storm({
          observed: [
            { offsetHours: 0, time: '2026-10-26T03:00:00+00:00', longitude: 160, latitude: 14, kind: 'observed', source: 'hko' },
            { offsetHours: 0, time: '2026-10-26T06:00:00+00:00', longitude: 160, latitude: 14, kind: 'observed', source: 'jtwc' },
          ],
        }),
      ],
    )

    expect(updates.map((update) => update.id)).toEqual(['aifs', 'hko', 'jma', 'jtwc'])
    expect(updates[0].time).toBe('2026-10-26T12:56:00.000Z')
    expect(updates[0].runTime).toBe('2026-10-26T06:00:00.000Z')
    expect(updates[0].content).toEqual({
      basis: 'forecast',
      time: '2026-10-26T06:00:00.000Z',
    })
    expect(updates[0].nextContent).toEqual({
      basis: 'forecast',
      time: '2026-10-26T12:00:00.000Z',
    })
    expect(updates[1].time).toBe('2026-10-26T03:00:00+00:00')
    expect(updates[1].kind).toBe('observed')
    expect(updates[1].content).toEqual({
      basis: 'observationAndForecast',
      time: '2026-10-26T03:00:00+00:00',
    })
    expect(updates[1].nextContent).toBeUndefined()
    expect(updates[2].time).toBe('2026-10-26T15:00:00+00:00')
    expect(updates[2].kind).toBe('issued')
    expect(updates[2].content).toEqual({
      basis: 'observationAndForecast',
      time: '2026-10-26T15:00:00+00:00',
    })
    expect(updates[3].time).toBe('2026-10-26T06:00:00+00:00')
    expect(updates[3].content).toEqual({
      basis: 'observationAndForecast',
      time: '2026-10-26T06:00:00+00:00',
    })
  })

  it('bases an agency content line on the observation, not the issue time', () => {
    const updates = dataUpdates(
      forecast({
        advisory: {
          status: 'ok',
          locales: ['en'],
          source: 'hko',
          current: { time: '2026-10-26T12:00:00Z' },
          storm: {
            nameEn: 'In-fa',
            nameZh: null,
            internationalNumber: '2631',
            nearestKm: 1,
            matched: true,
          },
          observationErrors: [],
          report: {
            en: {
              locale: 'en',
              text: 'advisory',
              issuedIso: '2026-10-26T15:00:00Z',
              drivers: {},
              slots: [],
              suppressed: [],
            },
          },
        },
        advisories: [],
      }),
    )

    const hko = updates.find((update) => update.id === 'hko')
    expect(hko?.time).toBe('2026-10-26T15:00:00Z')
    expect(hko?.content).toEqual({
      basis: 'observationAndForecast',
      time: '2026-10-26T12:00:00Z',
    })
  })

  it('uses the guidance publication time for an agency without moving its content basis', () => {
    const updates = dataUpdates(
      forecast({
        modelTracks: [
          {
            id: 'jma',
            label: 'JMA',
            kind: 'authority',
            source: 'Japan Meteorological Agency',
            runTime: '2026-10-26T12:00:00Z',
            updatedAt: '2026-10-26T16:30:00Z',
            tracks: [],
          },
        ],
      }),
      [
        storm({
          observedCurrent: {
            source: 'jma',
            time: '2026-10-26T15:00:00Z',
          },
        }),
      ],
    )

    const jma = updates.find((update) => update.id === 'jma')
    expect(jma?.time).toBe('2026-10-26T16:30:00Z')
    expect(jma?.content).toEqual({
      basis: 'observationAndForecast',
      time: '2026-10-26T15:00:00Z',
    })
  })

  it('uses the platform first-read time for an agency fix', () => {
    const updates = dataUpdates(
      forecast({
        authorityFirstSeen: {
          jma: { '2026-10-26T15:00:00Z': '2026-10-26T15:40:00Z' },
        },
      }),
      [
        storm({
          observedCurrent: {
            source: 'jma',
            time: '2026-10-26T15:00:00Z',
          },
        }),
      ],
    )

    const jma = updates.find((update) => update.id === 'jma')
    expect(jma?.time).toBe('2026-10-26T15:40:00Z')
    expect(jma?.content).toEqual({
      basis: 'observationAndForecast',
      time: '2026-10-26T15:00:00Z',
    })
  })

  it('keeps an agency row when only the first-seen map carries its fix', () => {
    const updates = dataUpdates(
      forecast({
        authorityFirstSeen: {
          jma: { '2026-10-26T15:00:00Z': '2026-10-26T15:40:00Z' },
        },
      }),
      [],
    )

    const jma = updates.find((update) => update.id === 'jma')
    expect(jma?.time).toBe('2026-10-26T15:40:00Z')
    expect(jma?.content).toEqual({
      basis: 'observationAndForecast',
      time: '2026-10-26T15:00:00Z',
    })
  })

  it('uses the satellite document time for the update and the image time for its content', () => {
    const updates = dataUpdates(
      forecast({ satelliteUpdatedAt: '2026-10-26T16:30:00Z' }),
      [
        storm({
          observedCurrent: {
            source: 'satellite',
            time: '2026-10-26T12:00:00Z',
          },
        }),
      ],
      null,
      [],
      new Date('2026-10-26T16:43:00.000Z'),
    )

    const satellite = updates.find((update) => update.id === 'satellite')
    expect(satellite?.time).toBe('2026-10-26T16:30:00Z')
    expect(satellite?.content).toEqual({
      basis: 'observation',
      time: '2026-10-26T12:00:00Z',
    })
    expect(satellite?.nextTime).toBe('2026-10-26T16:50:00.000Z')
  })

  it('lists AIGFS from the model index even when AIFS is selected', () => {
    const updates = dataUpdates(forecast(), [], null, [
      fieldModel({
        updatedAt: '2026-10-26T12:58:00.000Z',
        runTime: '2026-10-26T06:00:00.000Z',
      }),
    ])

    expect(updates.map((update) => update.id)).toEqual(['aifs', 'aigfs'])
    expect(updates[1].time).toBe('2026-10-26T12:58:00.000Z')
    expect(updates[1].runTime).toBe('2026-10-26T06:00:00.000Z')
    expect(updates[1].content).toEqual({
      basis: 'forecast',
      time: '2026-10-26T06:00:00.000Z',
    })
    expect(updates[1].nextContent).toEqual({
      basis: 'forecast',
      time: '2026-10-26T12:00:00.000Z',
    })
    expect(updates[1].nextTime).toBe('2026-10-26T17:00:00.000Z')
  })

  it('prefers the loaded AIGFS manifest when it is newer than the index', () => {
    const updates = dataUpdates(
      forecast({
        fieldModelId: 'aigfs',
        fieldUpdatedAt: '2026-10-26T13:05:00.000Z',
        fieldRunTime: '2026-10-26T06:00:00.000Z',
      }),
      [],
      null,
      [fieldModel({ updatedAt: '2026-10-26T12:58:00.000Z' })],
    )

    const aigfs = updates.find((update) => update.id === 'aigfs')
    expect(aigfs?.time).toBe('2026-10-26T13:05:00.000Z')
    expect(aigfs?.runTime).toBe('2026-10-26T06:00:00.000Z')
  })

  it('omits a source that has no observation, advisory or run time', () => {
    const updates = dataUpdates(forecast(), [])
    expect(updates.map((update) => update.id)).toEqual(['aifs'])
  })

  it('reports the latest radar frame independently of the model run', () => {
    const updates = dataUpdates(
      forecast(),
      [],
      '2026-10-26T12:30:00+00:00',
      [],
      new Date('2026-10-26T16:43:00.000Z'),
    )
    expect(updates.map((update) => update.id)).toEqual(['aifs', 'radar'])
    expect(updates[1].time).toBe('2026-10-26T12:30:00+00:00')
    expect(updates[1].kind).toBe('observed')
    expect(updates[1].content).toEqual({
      basis: 'observation',
      time: '2026-10-26T12:30:00+00:00',
    })
    expect(updates[1].nextContent).toEqual({
      basis: 'observation',
      time: '2026-10-26T16:45:00.000Z',
    })
  })

  it('reports the next expected AIFS publication', () => {
    const updates = dataUpdates(
      forecast({ runTime: '2026-10-26T06:00:00.000Z' }),
      [],
      null,
      [],
      new Date('2026-10-26T16:43:00.000Z'),
    )
    expect(updates[0].nextTime).toBe('2026-10-26T18:30:00.000Z')
  })

  it('keeps the scheduled time when the model run is overdue', () => {
    const updates = dataUpdates(
      forecast({ runTime: '2026-10-26T06:00:00.000Z' }),
      [],
      null,
      [],
      new Date('2026-10-26T20:30:00.000Z'),
    )
    expect(updates[0].nextTime).toBe('2026-10-26T18:30:00.000Z')
  })

  it('reports the next radar slot and leaves agencies without a fixed schedule', () => {
    const updates = dataUpdates(
      forecast(),
      [],
      '2026-10-26T12:30:00+00:00',
      [],
      new Date('2026-10-26T16:43:00.000Z'),
    )
    const radar = updates.find((update) => update.id === 'radar')
    expect(radar?.nextTime).toBe('2026-10-26T16:45:00.000Z')
    expect(updates.find((update) => update.id === 'aifs')?.nextTime).toBe(
      '2026-10-26T18:30:00.000Z',
    )
  })

  it('reports the next satellite slot', () => {
    const updates = dataUpdates(
      forecast(),
      [
        storm({
          observedCurrent: {
            source: 'satellite',
            time: '2026-10-26T12:00:00Z',
          },
        }),
      ],
      null,
      [],
      new Date('2026-10-26T16:43:00.000Z'),
    )
    expect(updates.find((update) => update.id === 'satellite')?.nextTime).toBe(
      '2026-10-26T16:50:00.000Z',
    )
    expect(updates.find((update) => update.id === 'satellite')?.content).toEqual({
      basis: 'observation',
      time: '2026-10-26T12:00:00Z',
    })
    expect(
      updates.find((update) => update.id === 'satellite')?.nextContent,
    ).toEqual({
      basis: 'observation',
      time: '2026-10-26T16:50:00.000Z',
    })
  })

  it('keeps the newest time when several storms carry the same source', () => {
    const updates = dataUpdates(forecast(), [
      storm({
        id: 'one',
        observedCurrent: {
          time: '2026-10-26T00:00:00+00:00',
          source: 'hko',
        },
      }),
      storm({
        id: 'two',
        observedCurrent: {
          time: '2026-10-26T06:00:00+00:00',
          source: 'hko',
        },
      }),
    ])
    expect(updates.find((update) => update.id === 'hko')?.time).toBe(
      '2026-10-26T06:00:00+00:00',
    )
  })
})
