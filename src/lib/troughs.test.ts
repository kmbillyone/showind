import { describe, expect, it } from 'vitest'

import { troughSegmentsAtOffset } from './forecast'

const document = {
  levels: [500, 300, 250],
  features: [
    {
      properties: { kind: 'trough', offsetHours: 6, level: 500, depth: -120 },
      geometry: { type: 'LineString', coordinates: [[120, 50], [130, 45]] },
    },
    {
      properties: { kind: 'trough', offsetHours: 6, level: 300, depth: -160 },
      geometry: { type: 'LineString', coordinates: [[120, 55], [130, 50]] },
    },
    {
      properties: { kind: 'ridge', offsetHours: 6, level: 500, peak: 5880 },
      geometry: { type: 'LineString', coordinates: [[140, 30], [150, 30]] },
    },
  ],
}

describe('the trough segments', () => {
  it('selects the level and hour and keeps the depth', () => {
    const segments = troughSegmentsAtOffset(document, 6, 500)
    expect(segments).toHaveLength(1)
    expect(segments[0].depth).toBe(-120)
    expect(segments[0].coordinates).toEqual([[120, 50], [130, 45]])
  })

  it('does not draw a trough on a level the product does not cover', () => {
    expect(troughSegmentsAtOffset(document, 6, 700)).toEqual([])
  })

  it('ignores a ridge feature that shares the document shape', () => {
    expect(troughSegmentsAtOffset(document, 6, 500)).toHaveLength(1)
    expect(troughSegmentsAtOffset(
      { features: [document.features[2]] },
      6,
      500,
    )).toEqual([])
  })
})
