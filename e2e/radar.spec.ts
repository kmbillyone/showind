import { expect, test } from '@playwright/test'

import { serveFixture, waitForOpen } from './harness'

/**
 * A tiny transparent PNG, enough for MapLibre to decode a radar tile.
 *
 * The test is about requests and layer state, not pixel content. RainViewer's real
 * service is not contacted: the API index and every tile are answered here.
 */
const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

const iso = (value: number) => new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z')

const serveRainViewer = async (page: import('@playwright/test').Page) => {
  const requests: string[] = []
  const now = Date.now() - 60_000
  const past = Array.from({ length: 13 }, (_, index) => ({
    time: Math.floor((now - (12 - index) * 10 * 60_000) / 1000),
    path: `/v2/radar/test-${index}`,
  }))
  const serveIndex = async (route: import('@playwright/test').Route, host: string) => {
    requests.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        version: '2.0',
        generated: Math.floor(now / 1000),
        host,
        radar: { past },
      }),
    })
  }
  await page.route('**/api.rainviewer.com/public/weather-maps.json', (route) =>
    serveIndex(route, 'https://tilecache.rainviewer.com'),
  )
  await page.route('**/tilecache.rainviewer.com/**', async (route) => {
    requests.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: TRANSPARENT_PNG,
    })
  })
  await page.route('**/winddata.littleai.space/rainviewer/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/index.json')) {
      await serveIndex(route, `${url.origin}/rainviewer`)
      return
    }
    requests.push(url.toString())
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: TRANSPARENT_PNG,
    })
  })
  return requests
}

const serveHko = async (page: import('@playwright/test').Page) => {
  const now = Date.now() - 60_000
  const frames = Array.from({ length: 10 }, (_, index) => ({
    validTime: iso(now - (9 - index) * 6 * 60_000),
    url: `frames/hko-256/test-${index}.png`,
  }))
  await page.route('**/radar/latest.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 1,
        generatedAt: iso(now),
        products: [
          {
            id: 'hko-radar-256',
            rangeKm: 256,
            cadenceMinutes: 6,
            bounds: { west: 111.68321, south: 20.00107, east: 116.66013, north: 24.6056 },
            frames,
          },
        ],
      }),
    }),
  )
  await page.route('**/radar/frames/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TRANSPARENT_PNG }),
  )
}

const mapState = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __knowindMap?: import('maplibre-gl').Map }).__knowindMap
    if (!map) return null
    const layers = map.getStyle().layers ?? []
    const radarIndex = layers.findIndex((layer) => layer.id === 'radar-imagery-layer')
    const coverageIndex = layers.findIndex((layer) => layer.id === 'radar-coverage-layer')
    return {
      radar: radarIndex >= 0,
      radarCoverage: coverageIndex >= 0,
      coverageBelowRadar: coverageIndex >= 0 && radarIndex >= 0 ? coverageIndex < radarIndex : null,
      heatmapOpacity: map.getPaintProperty('wind-speed-layer', 'raster-opacity'),
      forecastTrack: map.getLayoutProperty('storm-track-line', 'visibility') ?? 'visible',
    }
  })

test.describe('radar observation mode', () => {
  test('loads the basin composite and replaces the forecast timeline', async ({ page }) => {
    const served = await serveFixture(page)
    const rainviewer = await serveRainViewer(page)
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption('radar:rainviewer-nwp')
    await expect(page.locator('.map-layer-picker')).toContainText('RainViewer')
    await expect(page.locator('.radar-legend')).toBeVisible()
    await expect(page.locator('.radar-legend')).toContainText('dBZ')
    await expect(page.locator('.radar-legend')).toContainText('60')
    await expect
      .poll(
        () =>
          rainviewer.filter(
            (url) => url.includes('weather-maps.json') || url.endsWith('/rainviewer/index.json'),
          ).length,
      )
      .toBeGreaterThan(0)
    await expect
      .poll(async () => Number(await page.locator('.timeline-range').getAttribute('max')))
      .toBeGreaterThan(0)

    await expect.poll(async () => (await mapState(page))?.heatmapOpacity).toBe(0)
    const state = await mapState(page)
    expect(state?.radar).toBe(true)
    expect(state?.radarCoverage).toBe(true)
    expect(state?.coverageBelowRadar).toBe(true)
    expect(state?.forecastTrack).toBe('none')
    await expect.poll(() => rainviewer.filter((url) => url.endsWith('.png')).length)
      .toBeGreaterThan(0)
    expect(rainviewer.some((url) => url.includes('/512/'))).toBe(true)
    expect(rainviewer.some((url) => url.includes('/256/'))).toBe(false)
    await expect.poll(() => rainviewer.filter((url) => url.includes('/v2/coverage/')).length)
      .toBeGreaterThan(0)
  })

  test('loads the HKO image overlay from the published document', async ({ page }) => {
    const served = await serveFixture(page)
    await serveHko(page)
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    // The HKO product is only selectable where its footprint is on screen. Move the view
    // over Hong Kong first, as the reader would, rather than racing the initial fit.
    await page.evaluate(() => {
      const map = (window as unknown as { __knowindMap?: import('maplibre-gl').Map }).__knowindMap
      map?.jumpTo({ center: [114.17, 22.3], zoom: 8 })
    })
    await expect
      .poll(() =>
        page.locator('#map-layer-select option[value="radar:hko-radar-256"]').isEnabled(),
      )
      .toBe(true)

    await page.locator('#map-layer-select').selectOption('radar:hko-radar-256')
    await expect(page.locator('.map-layer-picker')).toContainText('HKO 256 km')
    await expect(page.locator('.radar-legend')).toHaveAttribute(
      'title',
      /Hong Kong Observatory/,
    )
    await expect(page.locator('.radar-legend')).toContainText('mm/h')
    await expect(page.locator('.radar-legend')).toContainText('300+')
    await expect.poll(async () => (await mapState(page))?.radar).toBe(true)
    await expect.poll(async () => (await mapState(page))?.radarCoverage).toBe(true)
    const sourceType = await page.evaluate(() => {
      const map = (window as unknown as { __knowindMap?: import('maplibre-gl').Map }).__knowindMap
      return map?.getSource('radar-imagery')?.type ?? null
    })
    expect(sourceType).toBe('image')
  })

  test('keeps the Best radar option selected while the map changes product', async ({ page }) => {
    const served = await serveFixture(page)
    await serveRainViewer(page)
    await serveHko(page)
    await page.goto('/?radar=best&probe=1&basemap=liberty')
    await waitForOpen(page, served)

    await expect(page.locator('.map-layer-picker')).toContainText('Best radar')
    await expect
      .poll(() => page.evaluate(() => Boolean((window as unknown as { __knowindMap?: unknown }).__knowindMap)))
      .toBe(true)

    await page.evaluate(() => {
      const map = (window as unknown as { __knowindMap?: import('maplibre-gl').Map }).__knowindMap
      map?.jumpTo({ center: [114.17, 22.3], zoom: 8 })
    })

    await expect
      .poll(() => page.locator('.radar-legend').getAttribute('title'))
      .toContain('HKO 256 km')
    await expect(page.locator('.map-layer-picker')).toContainText('Best radar')
  })

  test('pins the legend to the phone edge without clipping its labels', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const served = await serveFixture(page)
    await serveRainViewer(page)
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption('radar:rainviewer-nwp')
    await expect(page.locator('.radar-legend')).toBeVisible()

    const layout = await page.locator('.radar-legend').evaluate((element) => {
      const container = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      const labels = Array.from(element.querySelectorAll('.legend-labels span')).map((label) => {
        const rect = label.getBoundingClientRect()
        return { text: label.textContent, left: rect.left, right: rect.right }
      })
      return {
        position: style.position,
        right: container.right,
        width: container.width,
        viewport: window.innerWidth,
        labels,
      }
    })

    expect(layout.position).toBe('fixed')
    expect(layout.right).toBe(layout.viewport)
    expect(layout.width).toBe(32)
    for (const label of layout.labels) {
      expect(label.left, `${label.text} starts inside the viewport`).toBeGreaterThanOrEqual(0)
      expect(label.right, `${label.text} ends inside the viewport`).toBeLessThanOrEqual(
        layout.viewport,
      )
    }
  })

  test('switching back to a forecast field leaves radar mode', async ({ page }) => {
    const served = await serveFixture(page)
    await serveRainViewer(page)
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption('radar:rainviewer-nwp')
    await expect(page.locator('.radar-legend')).toBeVisible()
    await page.locator('#map-layer-select').selectOption('wind')
    await expect(page.locator('.radar-legend')).toHaveCount(0)
    await expect(page.locator('.map-layer-picker')).toContainText('10 m wind')
    await expect.poll(async () => (await mapState(page))?.radar).toBe(false)
  })
})
