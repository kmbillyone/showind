import { describe, expect, it } from 'vitest'
import {
  ensembleMemberGeoJson,
  ensembleStorm,
  isEnsembleDocument,
  type EnsembleDocument,
} from './ensemble'

const documentOf = (overrides: Partial<EnsembleDocument> = {}): EnsembleDocument => ({
  schemaVersion: 1,
  runTime: '2026-10-24T00:00:00Z',
  ensembleSize: 52,
  storms: [
    {
      id: '36W',
      name: 'CHAMPI',
      maxHour: 90,
      members: [
        { number: 1, type: 4, points: [[0, 120, 20], [6, 121, 21]] },
        { number: 2, type: 0, points: [[0, 120.2, 20.2], [6, 121.2, 21.2]] },
      ],
    },
  ],
  ...overrides,
})

describe('isEnsembleDocument', () => {
  it('accepts a decoded run', () => {
    expect(isEnsembleDocument(documentOf())).toBe(true)
  })

  it('accepts an empty run', () => {
    expect(isEnsembleDocument(documentOf({ storms: [] }))).toBe(true)
  })

  it('rejects a document without a usable ensemble size', () => {
    expect(isEnsembleDocument(documentOf({ ensembleSize: 0 }))).toBe(false)
    expect(isEnsembleDocument(documentOf({ ensembleSize: 1.5 }))).toBe(false)
  })

  it('rejects a point that is not three finite numbers', () => {
    const document = documentOf()
    // The reader indexes [offset, longitude, latitude] positionally; a two-element
    // point would be read as a latitude that is a longitude.
    ;(document.storms[0].members[0].points as unknown[]) = [[0, 120]]
    expect(isEnsembleDocument(document)).toBe(false)
  })

  it('rejects a storm without an identifier', () => {
    const document = documentOf()
    ;(document.storms[0] as { id: unknown }).id = 36
    expect(isEnsembleDocument(document)).toBe(false)
  })

  it('rejects another schema', () => {
    expect(isEnsembleDocument(documentOf({ schemaVersion: 2 }))).toBe(false)
    expect(isEnsembleDocument(null)).toBe(false)
  })
})

describe('ensembleStorm', () => {
  it('finds the selected storm by identifier', () => {
    expect(ensembleStorm(documentOf(), '36W')?.name).toBe('CHAMPI')
  })

  it('returns null for a storm this run has no members for', () => {
    // The app's storm list can carry an agency identifier the ensemble does not use;
    // that is a run without the layer, not an error.
    expect(ensembleStorm(documentOf(), 'HKO-1')).toBeNull()
    expect(ensembleStorm(documentOf(), null)).toBeNull()
    expect(ensembleStorm(null, '36W')).toBeNull()
  })

  it('also joins a comparison document by its canonical id', () => {
    const document = documentOf()
    document.storms[0].id = '30WP'
    document.storms[0].canonicalId = 'wp-2026-2631'
    expect(ensembleStorm(document, '07L', 'wp-2026-2631')?.name).toBe('CHAMPI')
    expect(ensembleStorm(document, '30WP')?.name).toBe('CHAMPI')
    expect(ensembleStorm(document, '07L', 'other')).toBeNull()
  })
})

describe('ensembleMemberGeoJson', () => {
  it('draws one line per member, in longitude, latitude order', () => {
    const collection = ensembleMemberGeoJson(documentOf().storms[0])

    expect(collection.features).toHaveLength(2)
    expect(collection.features[0].properties.member).toBe(1)
    expect(collection.features[0].geometry.coordinates).toEqual([
      [120, 20],
      [121, 21],
    ])
  })

  it('skips a member with fewer than two positions', () => {
    const storm = documentOf().storms[0]
    storm.members.push({ number: 3, type: 4, points: [[0, 130, 25]] })

    expect(ensembleMemberGeoJson(storm).features).toHaveLength(2)
    expect(ensembleMemberGeoJson(null).features).toHaveLength(0)
  })

  it('keeps a member that crosses the antimeridian in one world copy', () => {
    // 178 then -178 is a four-degree step east, not a 356-degree step west. Drawing the
    // raw pair put a horizontal line across nearly the whole earth on the In-fa members.
    const storm = documentOf().storms[0]
    storm.members[0] = {
      number: 1,
      type: 4,
      points: [[0, 178, 20], [6, -178, 21]],
    }

    const coordinates = ensembleMemberGeoJson(storm).features[0].geometry.coordinates
    expect(coordinates).toEqual([[178, 20], [182, 21]])
  })
})
