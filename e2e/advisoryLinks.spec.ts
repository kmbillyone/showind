// The advisory's keyword links, against the run-level shape the pipeline publishes.
//
// The per-step fixture carries factor labels, which exercise one branch of the panel.
// The run-level report carries the other: an environment summary whose links name a term
// twice at different hours, and a satellite phrase whose layer is observed rather than a
// forecast field.

import type { Page } from '@playwright/test'

import { currentOffset, expect, serveFixture, test, waitForOpen } from './harness'

const ANALYSIS_TIME = '2026-01-01T00:00:00Z'

/** A one-pixel transparent PNG, enough for MapLibre to accept a satellite tile. */
const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

const iso = (value: number) => new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z')

/**
 * A ten-minute GIBS time index ending shortly before now.
 *
 * The last frame is deliberately several frames after the analysis time the advisory
 * names. Without that gap the analysis and the newest frame would be the same instant,
 * and a panel that ignored the link's observation time would still pass.
 */
const gibsFrames = () => {
  const now = Date.now() - 60_000
  return Array.from({ length: 19 }, (_, index) => iso(now - (18 - index) * 10 * 60_000))
}

const serveGibs = async (page: Page, times: readonly string[]) => {
  const domain =
    '<Domains><SpaceDomain/><DimensionDomain>' +
    '<ows:Identifier>time</ows:Identifier><Domain>' +
    times.map((time) => `${time}/${time}/PT10M`).join(',') +
    '</Domain><Size>1</Size></DimensionDomain></Domains>'

  await page.route('**/gibs.earthdata.nasa.gov/**', (route) => {
    const url = route.request().url()
    if (url.includes('wmts.cgi') || url.includes('WMTSCapabilities')) {
      return route.fulfill({ status: 404, body: '' })
    }
    if (url.endsWith('.xml')) {
      return route.fulfill({ status: 200, contentType: 'text/xml', body: domain })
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
}

test.describe('the advisory keyword links', () => {
  test('a term named twice opens its layer at each mention’s own hour', async ({ page }) => {
    const served = await serveFixture(page, { runLevelAdvisory: ANALYSIS_TIME })
    await page.goto('/?lang=zh-Hant')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    const mentions = page.locator('button.advisory-factor-label', { hasText: '垂直風切變' })
    await expect(mentions).toHaveCount(2)

    await mentions.nth(0).click()
    await expect.poll(() => currentOffset(page)).toBe(6)
    await expect(page.locator('.map-layer-picker')).toHaveAttribute(
      'data-field',
      'shear200to850',
    )

    await mentions.nth(1).click()
    await expect.poll(() => currentOffset(page)).toBe(12)
  })

  test('the satellite phrase opens the observed product', async ({ page }) => {
    const served = await serveFixture(page, { runLevelAdvisory: ANALYSIS_TIME })
    // The product activation is synchronous; the frames are not needed for this test.
    // Keeping the GIBS requests off the network makes the assertion independent of it.
    await page.route('**/gibs.earthdata.nasa.gov/**', (route) =>
      route.fulfill({ status: 404, body: '' }),
    )
    await page.goto('/?lang=zh-Hant')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    const satellite = page.locator('button.advisory-factor-label', { hasText: '衞星影像' })
    await expect(satellite).toBeVisible()
    await satellite.click()
    await expect(page.locator('.map-layer-picker')).toHaveAttribute(
      'data-field',
      'sat:himawari-ir',
    )
    await expect(page.locator('.cyclone-panel')).toBeVisible()
  })

  test('the satellite phrase opens the analysis image, not the newest frame', async ({
    page,
  }) => {
    const times = gibsFrames()
    // Eight frames (80 minutes) before the newest one: the product opens on the newest
    // frame unless the link's observation time is actually applied.
    const analysis = times[times.length - 8]
    const served = await serveFixture(page, { runLevelAdvisory: analysis })
    await serveGibs(page, times)
    await page.goto('/?lang=zh-Hant')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    await page.locator('button.advisory-factor-label', { hasText: '衞星影像' }).click()
    await expect(page.locator('.map-layer-picker')).toHaveAttribute(
      'data-field',
      'sat:himawari-ir',
    )
    const expected = new Intl.DateTimeFormat('zh-Hant', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Hong_Kong',
    }).format(new Date(analysis))
    await expect
      .poll(
        async () => (await page.locator('.timeline-time-pill').first().textContent())?.trim(),
      )
      .toBe(expected)
  })
})
