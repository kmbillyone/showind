import { describe, expect, it } from 'vitest'

import {
  buildRadarDocument,
  frameKey,
  frameTimestamp,
  parseHkoKml,
  toDocumentProduct,
} from './kml'

const overlay = (filename: string, when: string): string => `
  <GroundOverlay>
    <name>Case Time</name>
    <TimeStamp><when>${when}</when></TimeStamp>
    <Icon><href>${filename}</href></Icon>
    <LatLonBox>
      <north>22.87770</north>
      <south>21.72659</south>
      <east>113.54956</east>
      <west>114.79378</west>
    </LatLonBox>
  </GroundOverlay>`

const KML = `<kml xmlns="http://www.opengis.net/kml/2.2"><Folder>
${overlay('20261103194201_rad_064.png', '2026-11-03T19:42Z')}
${overlay('20261103194801_rad_064.png', '2026-11-03T19:48Z')}
${overlay('20261103194201_rad_064.png', '2026-11-03T19:42Z')}
</Folder></kml>`

describe('HKO KML parsing', () => {
  it('uses the filename HKT timestamp rather than the wrong <when> value', () => {
    const product = parseHkoKml(KML, {
      kmlUrl: 'https://www.hko.gov.hk/wxinfo/radars/R4_GIS_rad_064/R4_GIS_server_Radar_064.kml',
      rangeKm: 64,
    })
    expect(product?.frames.map((frame) => frame.validTime)).toEqual([
      '2026-11-03T11:42:01.000Z',
      '2026-11-03T11:48:01.000Z',
    ])
  })

  it('normalises the reversed east/west pair', () => {
    const product = parseHkoKml(KML, {
      kmlUrl: 'https://www.hko.gov.hk/wxinfo/radars/R4_GIS_rad_064/R4_GIS_server_Radar_064.kml',
      rangeKm: 64,
    })
    expect(product?.bounds).toEqual({
      west: 113.54956,
      east: 114.79378,
      south: 21.72659,
      north: 22.8777,
    })
  })

  it('resolves relative image URLs and removes duplicate scans', () => {
    const product = parseHkoKml(KML, {
      kmlUrl: 'https://www.hko.gov.hk/wxinfo/radars/R4_GIS_rad_064/R4_GIS_server_Radar_064.kml',
      rangeKm: 64,
    })
    expect(product?.frames).toHaveLength(2)
    expect(product?.frames[0].sourceUrl).toBe(
      'https://www.hko.gov.hk/wxinfo/radars/R4_GIS_rad_064/20261103194201_rad_064.png',
    )
  })

  it('rejects a document with no frames or no bounds', () => {
    expect(
      parseHkoKml('<kml><Folder></Folder></kml>', {
        kmlUrl: 'https://example.test/a.kml',
        rangeKm: 64,
      }),
    ).toBeNull()
  })
})

describe('radar document', () => {
  it('builds the frontend document with descending ranges', () => {
    const product = parseHkoKml(KML, {
      kmlUrl: 'https://www.hko.gov.hk/wxinfo/radars/R4_GIS_rad_064/R4_GIS_server_Radar_064.kml',
      rangeKm: 64,
    })
    expect(product).not.toBeNull()
    const document = buildRadarDocument(
      [toDocumentProduct(product!), toDocumentProduct({ ...product!, rangeKm: 256 })],
      new Date('2026-11-03T12:00:00Z'),
    )
    expect(document.generatedAt).toBe('2026-11-03T12:00:00.000Z')
    expect(document.products.map((entry) => entry.id)).toEqual([
      'hko-radar-256',
      'hko-radar-064',
    ])
    expect(document.products[1].frames[0].url).toBe(
      'frames/hko-64/20261103194201_rad_064.png',
    )
  })

  it('uses a stable R2 key and timestamp', () => {
    expect(frameKey(64, '20261103194201_rad_064.png')).toBe(
      'radar/frames/hko-64/20261103194201_rad_064.png',
    )
    expect(frameTimestamp('20261103194201_rad_064.png')?.toISOString()).toBe(
      '2026-11-03T11:42:01.000Z',
    )
    expect(frameTimestamp('not-a-frame.png')).toBeNull()
  })
})
