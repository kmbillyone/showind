import { describe, expect, it } from 'vitest'

import {
  contourStats,
  contourUrlAt,
  hasContourField,
  isContourCollection,
  isContourDocument,
  type ContourCollection,
} from './contours'

const collection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { level: 5880, ridge: true },
      geometry: { type: 'LineString', coordinates: [[120, 10], [130, 12]] },
    },
    {
      type: 'Feature',
      properties: { level: 5860, ridge: false },
      geometry: { type: 'LineString', coordinates: [[110, 8], [120, 9]] },
    },
  ],
}

const document = {
  schemaVersion: 1,
  fields: {
    gh500: { interval: 40, min: 4850, max: 5950, ridge: 5880 },
  },
  frames: [
    {
      offsetHours: 0,
      fields: { gh500: { url: 'contours/000h-gh500.json', bytes: 100 } },
    },
  ],
}

describe('the contour index', () => {
  it('accepts a well-formed document and rejects malformed fields', () => {
    expect(isContourDocument(document)).toBe(true)
    expect(isContourDocument({ ...document, fields: { gh500: { interval: 0 } } })).toBe(false)
    expect(isContourDocument({ ...document, frames: [{ offsetHours: 0, fields: { gh500: {} } }] })).toBe(false)
  })

  it('finds the file for the field and hour, and nothing for the others', () => {
    expect(contourUrlAt(document, 'gh500', 0)).toBe('contours/000h-gh500.json')
    expect(contourUrlAt(document, 'gh500', 6)).toBeNull()
    expect(contourUrlAt(document, 'msl', 0)).toBeNull()
    expect(contourUrlAt(null, 'gh500', 0)).toBeNull()
  })

  it('knows whether a field is published at all, even before a frame is present', () => {
    expect(hasContourField(document, 'gh500')).toBe(true)
    expect(hasContourField(document, 'msl')).toBe(false)
    expect(hasContourField(null, 'gh500')).toBe(false)
  })
})

describe('the contour feature collection', () => {
  it('accepts the shape the pipeline publishes', () => {
    expect(isContourCollection(collection)).toBe(true)
    expect(contourStats(collection as unknown as ContourCollection)).toEqual({
      count: 2,
      ridgeCount: 1,
      levels: [5860, 5880],
    })
  })

  it('rejects a file that would draw nothing useful', () => {
    expect(isContourCollection({ type: 'FeatureCollection', features: [{}] })).toBe(false)
    expect(
      isContourCollection({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { level: 5880, ridge: true },
            geometry: { type: 'Point', coordinates: [0, 0] },
          },
        ],
      }),
    ).toBe(false)
  })

  it('reports zero stats for no collection', () => {
    expect(contourStats(null)).toEqual({ count: 0, ridgeCount: 0, levels: [] })
  })
})
