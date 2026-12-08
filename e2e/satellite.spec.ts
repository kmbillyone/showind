import { expect, test } from '@playwright/test'

import { currentOffset, serveFixture, waitForOpen } from './harness'

/**
 * A tiny transparent PNG, enough for MapLibre to decode a satellite tile.
 *
 * The test is about requests and layer state, not about pixel content, so a 1x1
 * image is cheaper than generating a 256x256 fixture for every request.
 */
const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

const iso = (value: number) => new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z')

/**
 * Install a small GIBS time index and tile responder.
 *
 * The app asks for a window ending at the browser's clock. The fixture answers with
 * three hours of ten-minute observations ending shortly before now, which is enough
 * to exercise the observed timeline without depending on the real service.
 */
const serveGibs = async (page: import('@playwright/test').Page) => {
  const requests: string[] = []
  const now = Date.now() - 60_000
  const times = Array.from({ length: 19 }, (_, index) =>
    iso(now - (18 - index) * 10 * 60_000),
  )
  const domain =
    `<Domains><SpaceDomain/><DimensionDomain>` +
    `<ows:Identifier>time</ows:Identifier><Domain>` +
    times.map((time) => `${time}/${time}/PT10M`).join(',') +
    `</Domain><Size>1</Size></DimensionDomain></Domains>`

  await page.route('**/gibs.earthdata.nasa.gov/**', async (route) => {
    const url = route.request().url()
    requests.push(url)
    if (url.includes('wmts.cgi') || url.includes('WMTSCapabilities')) {
      return route.fulfill({ status: 404, body: '' })
    }
    if (url.endsWith('.xml')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/xml',
        body: domain,
      })
    }
    if (url.endsWith('.png') || url.endsWith('.jpeg')) {
      return route.fulfill({
        status: 200,
        contentType: url.endsWith('.jpeg') ? 'image/jpeg' : 'image/png',
        body: TRANSPARENT_PNG,
      })
    }
    return route.fulfill({ status: 404, body: '' })
  })

  return requests
}

const mapStyle = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __knowindMap?: import('maplibre-gl').Map }).__knowindMap
    if (!map) return null
    const layers = map.getStyle().layers ?? []
    const satelliteIndex = layers.findIndex((layer) => layer.id === 'satellite-imagery-layer')
    const observedIndex = layers.findIndex((layer) => layer.id === 'storm-observed-line')
    return {
      hasSatellite: satelliteIndex >= 0,
      satelliteBeforeTracks:
        satelliteIndex >= 0 && observedIndex >= 0 ? satelliteIndex < observedIndex : null,
      heatmapOpacity: map.getPaintProperty('wind-speed-layer', 'raster-opacity'),
      forecastTrack: map.getLayoutProperty('storm-track-line', 'visibility') ?? 'visible',
      observedTrack: map.getLayoutProperty('storm-observed-line', 'visibility') ?? 'visible',
    }
  })

test.describe('satellite observation mode', () => {
  test('loads no imagery until a satellite product is selected', async ({ page }) => {
    const served = await serveFixture(page)
    const gibs = await serveGibs(page)
    const observationDocuments: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith('satellite-observations.json')) {
        observationDocuments.push(request.url())
      }
    })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    expect(gibs).toHaveLength(0)
    expect(observationDocuments).toHaveLength(0)
    await expect(page.locator('.satellite-legend')).toHaveCount(0)
  })

  test('selects a product, loads real frame times, and hides forecast layers', async ({ page }) => {
    const served = await serveFixture(page)
    const gibs = await serveGibs(page)
    const observationDocuments: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith('satellite-observations.json')) {
        observationDocuments.push(request.url())
      }
    })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption('sat:himawari-ir')
    await expect
      .poll(() => observationDocuments.length)
      .toBeGreaterThan(0)
    await expect(page.locator('.map-layer-picker')).toContainText('Himawari Clean IR')
    // The advisory panel is not dismissed by switching to the observed layer.
    await expect(page.locator('.cyclone-panel')).toBeVisible()
    // The satellite information lives in the article and its controls in Settings.
    await expect(page.locator('.satellite-legend')).toHaveCount(0)

    await expect.poll(() => gibs.filter((url) => url.endsWith('.xml')).length).toBeGreaterThan(0)
    await expect
      .poll(async () => Number(await page.locator('.timeline-range').getAttribute('max')))
      .toBeGreaterThan(0)

    await expect.poll(async () => (await mapStyle(page))?.heatmapOpacity).toBe(0)
    const style = await mapStyle(page)
    expect(style?.hasSatellite).toBe(true)
    expect(style?.satelliteBeforeTracks).toBe(true)
    expect(style?.forecastTrack).toBe('none')
    // The observed line is an SVG overlay rather than the MapLibre track layer; in
    // observed mode only its past path is drawn, never the forecast path.
    await expect(page.locator('.track-overlay-observed-line')).toHaveCount(1)
    await expect(page.locator('.track-overlay-forecast-line')).toHaveCount(0)

    // The viewport source asks for tiles through the custom protocol, which then
    // fetches the GIBS tile. At least one visible tile should have been requested.
    await expect.poll(() => gibs.filter((url) => url.endsWith('.png')).length).toBeGreaterThan(0)
  })

  test('plays the observed loop and restores the forecast timeline', async ({ page }) => {
    const served = await serveFixture(page)
    await serveGibs(page)
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption('sat:himawari-ir')
    await expect
      .poll(async () => Number(await page.locator('.timeline-range').getAttribute('max')))
      .toBeGreaterThan(0)
    const maxOffset = Number(await page.locator('.timeline-range').getAttribute('max'))
    await expect.poll(() => currentOffset(page)).toBeCloseTo(maxOffset, 5)

    // Play from the newest frame: the app rewinds to the first frame so the loop
    // has somewhere to go, then advances to a real observation.
    await page.locator('.play-button').click()
    await expect.poll(() => currentOffset(page)).toBeLessThan(maxOffset)
    await page.locator('.play-button').click()

    await page.locator('#map-layer-select').selectOption('wind')
    await expect
      .poll(async () => Number(await page.locator('.timeline-range').getAttribute('max')))
      .toBe(24)
    await expect.poll(async () => (await mapStyle(page))?.heatmapOpacity).toBe(1)
    await expect.poll(async () => (await mapStyle(page))?.hasSatellite).toBe(false)
  })

  test('changes the observation window and clears cached imagery', async ({ page }) => {
    const served = await serveFixture(page)
    await serveGibs(page)
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption('sat:himawari-ir')
    await page.locator('.map-layer-info-settings').click()
    const dialog = page.locator('.settings-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.satellite-settings-controls')).toBeVisible()

    await page.locator('#satellite-span').selectOption('12')
    await expect
      .poll(async () => Number(await page.locator('.timeline-range').getAttribute('max')))
      .toBeLessThanOrEqual(12)
    await expect
      .poll(async () => Number(await page.locator('.timeline-range').getAttribute('max')))
      .toBeGreaterThan(0)

    await page.locator('#satellite-step').selectOption('60')
    await expect(dialog).toContainText('60 min')
    await dialog.locator('.satellite-cache').click()
    await expect(dialog).toContainText('Cached imagery cleared.')
    await dialog.locator('.article-close').click()
    await expect(dialog).toHaveCount(0)
  })

  test('disables only products with no coverage in the current view', async ({ page }) => {
    const served = await serveFixture(page)
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    // Let the opening flight settle before moving the camera in the test.
    await page.waitForTimeout(1200)

    const jumpTo = (longitude: number, latitude: number, zoom: number) =>
      page.evaluate(
        ({ longitude, latitude, zoom }) => {
          const map = (window as unknown as { __knowindMap?: import('maplibre-gl').Map })
            .__knowindMap
          map?.jumpTo({ center: [longitude, latitude], zoom })
        },
        { longitude, latitude, zoom },
      )

    // Europe / Africa: outside all three geostationary footprints, but inside the
    // global polar true-colour products.
    await jumpTo(30, 45, 6)
    await page.waitForTimeout(600)
    await page.locator('.map-layer-picker').click()
    const himawari = page.locator('.layer-menu-item[data-field="sat:himawari-ir"]')
    const modis = page.locator('.layer-menu-item[data-field="sat:modis-terra-truecolor"]')
    await expect(himawari).toBeDisabled()
    await expect(himawari).toHaveAttribute(
      'title',
      'No coverage over this map area',
    )
    await expect(modis).toBeEnabled()
    await page.keyboard.press('Escape')

    // Northwest Pacific: Himawari and the western GOES edge cover part of the view;
    // GOES-East does not reach this side of the world.
    await jumpTo(135, 18, 5)
    await page.waitForTimeout(600)
    await page.locator('.map-layer-picker').click()
    await expect(himawari).toBeEnabled()
    await expect(page.locator('.layer-menu-item[data-field="sat:goes-west-geocolor"]')).toBeEnabled()
    await expect(page.locator('.layer-menu-item[data-field="sat:goes-east-geocolor"]')).toBeDisabled()
  })
})
