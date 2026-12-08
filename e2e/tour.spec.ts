import { expect, test, type Page } from '@playwright/test'

import { currentOffset, serveFixture, waitForOpen } from './harness'

const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

const iso = (value: number) => new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z')

/** A deterministic GIBS time index around the fixture run, plus transparent tiles. */
const serveGibs = async (page: Page) => {
  const runTime = Date.parse('2026-01-01T00:00:00Z')
  const times = Array.from({ length: 19 }, (_, index) =>
    iso(runTime - (18 - index) * 10 * 60_000),
  )
  const domain =
    '<Domains><SpaceDomain/><DimensionDomain>' +
    '<ows:Identifier>time</ows:Identifier><Domain>' +
    times.map((time) => `${time}/${time}/PT10M`).join(',') +
    '</Domain><Size>1</Size></DimensionDomain></Domains>'
  await page.route('**/gibs.earthdata.nasa.gov/**', async (route) => {
    const url = route.request().url()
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

const openTour = async (page: Page) => {
  await expect(page.locator('#cyclone-tour-start')).toBeVisible({ timeout: 30_000 })
  await page.locator('#cyclone-tour-start').click()
  await expect(page.locator('.tour-guide')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.tour-slide-title')).toBeVisible()
}

test('opens the tour, moves a slide and restores the map state', async ({ page }) => {
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant&probe=1')
  await waitForOpen(page, served)
  const initialOffset = await currentOffset(page)
  await openTour(page)

  await expect(page.locator('.tour-slide-title')).toHaveText('整體形勢')
  await expect(page.locator('.tour-map-hero-name')).toHaveText('07L')
  await expect(page.locator('.tour-map-hero-time')).toContainText('HKT')
  await expect(page.locator('.tour-valid')).toContainText('HKT')

  await page.locator('.tour-next').click()
  await expect(page.locator('.tour-slide-title')).toHaveText('風暴現況')
  await expect(page.locator('.tour-page')).toHaveText('02 / 05')

  await page.locator('.tour-close').click()
  await expect(page.locator('.tour-guide')).toBeHidden({ timeout: 5_000 })
  await expect(page.locator('.cyclone-panel')).toBeVisible()
  expect(await currentOffset(page)).toBe(initialOffset)
  await expect(page.locator('.map-layer-name')).toContainText('10 米風速')
  await expect(page.locator('#cyclone-tour-start')).toBeFocused()
})

test('opens on the satellite structure slide when an observation is available', async ({ page }) => {
  const served = await serveFixture(page, { satellite: true })
  await serveGibs(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant')
  await waitForOpen(page, served)
  await openTour(page)

  await expect(page.locator('.tour-slide-title')).toHaveText('整體形勢')
  await page.locator('.tour-next').click()
  await expect(page.locator('.tour-slide-title')).toHaveText('衞星影像分析')
  await expect(page.locator('.tour-valid-label')).toHaveText('衛星影像時間')
  await expect(page.locator('.tour-callout-label').filter({ hasText: '風眼' })).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.tour-callout-label').filter({ hasText: '對流重心' })).toBeVisible()
  await expect(page.locator('.tour-satellite-stats')).toBeVisible()
  await expect(page.locator('.tour-satellite-ring')).toHaveCount(1)
  await expect(page.locator('.map-layer-picker')).toBeHidden()
})

test('uses AI segment text and factors for the forecast analysis slides', async ({ page }) => {
  const served = await serveFixture(page, { environment: true })
  await page.goto('/?basemap=liberty&lang=zh-Hant')
  await waitForOpen(page, served)
  await openTour(page)

  await expect(page.locator('.tour-slide-title')).toHaveText('整體形勢')
  await expect(page.locator('.tour-panel')).toContainText('系統規模中等')
  await page.locator('.tour-next').click()
  await expect(page.locator('.tour-slide-title')).toHaveText('預報起點')
  await expect(page.locator('.tour-body')).toContainText('風切較低')
  await expect(page.locator('.tour-look')).toHaveCount(0)
  await expect(page.locator('.tour-chip')).toHaveCount(0)
  await expect(page.locator('.tour-provenance')).toHaveCount(0)
  await expect(page.locator('.tour-valid-utc')).toHaveCount(0)
  await expect(page.locator('.tour-link').first()).toBeVisible()
  await expect(page.locator('.tour-meta')).toContainText('AIFS')
  await expect(page.locator('.tour-callout-label').first()).toBeVisible({ timeout: 10_000 })
  await page.locator('.tour-next').click()
  await expect(page.locator('.tour-slide-title')).toHaveText('路徑轉變：向西北')
  await expect(page.locator('.tour-body')).toContainText('環境條件轉為中性')
  await expect(page.locator('.tour-page')).toHaveText('03 / 04')
})

test('offers satellite statistics in a popup on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  const served = await serveFixture(page, { satellite: true })
  await serveGibs(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant')
  await waitForOpen(page, served)
  await openTour(page)
  await page.locator('.tour-next').click()
  await expect(page.locator('.tour-slide-title')).toHaveText('衞星影像分析')
  const statsButton = page.locator('.tour-stats-button')
  await expect(statsButton).toBeVisible()
  await statsButton.click()
  await expect(page.locator('.tour-stats-popover')).toBeVisible()
  await expect(page.locator('.tour-stats-popover')).toContainText('風眼')
})

test('does not steal the camera after a manual drag, and refocuses on request', async ({ page }) => {
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant&probe=1')
  await waitForOpen(page, served)
  await openTour(page)
  await expect(page.locator('.tour-callout-label').first()).toBeVisible({ timeout: 10_000 })

  const camera = () =>
    page.evaluate(() => {
      const map = (window as unknown as { __knowindMap?: { getCenter(): { lng: number; lat: number } } }).__knowindMap
      return map ? map.getCenter() : null
    })
  const before = await camera()
  expect(before).not.toBeNull()

  await page.mouse.move(900, 350)
  await page.mouse.down()
  await page.mouse.move(990, 390, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('.tour-refocus')).toBeVisible()
  const dragged = await camera()
  expect(dragged).not.toEqual(before)

  await page.locator('.tour-refocus').click()
  await expect(page.locator('.tour-refocus')).toBeHidden({ timeout: 5_000 })
  await page.waitForTimeout(1_200)
  const refocused = await camera()
  expect(refocused).not.toEqual(dragged)
})

test('walks to the last slide and completes with the restore choice', async ({ page }) => {
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant')
  await waitForOpen(page, served)
  await openTour(page)

  for (const title of ['風暴現況', '引導氣流', '強度高峰', '預報不確定性']) {
    await page.locator('.tour-next').click()
    await expect(page.locator('.tour-slide-title')).toHaveText(title)
  }
  await expect(page.locator('.tour-next')).toHaveText('完成')
  await expect(page.locator('.tour-end-actions')).toBeVisible()
  await page.locator('.tour-next').click()
  await expect(page.locator('.tour-dialog')).toBeVisible()
  await expect(page.locator('.tour-dialog-title')).toHaveText('導覽完成')
  await page.locator('.tour-dialog .tour-secondary').first().click()
  await expect(page.locator('.tour-guide')).toBeHidden({ timeout: 5_000 })
  await expect(page.locator('.cyclone-panel')).toBeVisible()
})

test('keeps the last slide layers when the reader asks for them', async ({ page }) => {
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant')
  await waitForOpen(page, served)
  await openTour(page)
  for (let index = 0; index < 4; index += 1) {
    await page.locator('.tour-next').click()
  }
  await page.locator('.tour-next').click()
  await expect(page.locator('.tour-dialog')).toBeVisible()
  await page.locator('.tour-dialog .tour-primary').click()
  await expect(page.locator('.tour-guide')).toBeHidden({ timeout: 5_000 })
  await expect(page.locator('.cyclone-panel')).toBeVisible()
})

test('opens a shared slide, clamps rapid navigation and updates the URL', async ({ page }) => {
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant&tour=07L&slide=2')
  await waitForOpen(page, served)
  await expect(page.locator('.tour-guide')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.tour-slide-title')).toHaveText('風暴現況')
  await expect(page.locator('.tour-page')).toHaveText('02 / 05')

  await page.locator('.tour-next').click()
  await page.locator('.tour-next').click()
  await expect(page.locator('.tour-page')).toHaveText('04 / 05')
  expect(new URL(page.url()).searchParams.get('slide')).toBe('4')
})

test('uses the bottom-sheet layout on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant')
  await waitForOpen(page, served)
  await openTour(page)
  await expect(page.locator('.tour-panel')).toBeVisible()
  const metrics = await page.evaluate(() => {
    const panel = document.querySelector('.tour-panel')?.getBoundingClientRect()
    const controls = document.querySelector('.tour-controls')?.getBoundingClientRect()
    const buttons = [...document.querySelectorAll('.tour-nav-button')].map((element) => {
      const box = element.getBoundingClientRect()
      return { width: box.width, height: box.height }
    })
    return {
      panel,
      controls,
      buttons,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }
  })
  expect(metrics.panel).not.toBeNull()
  expect(metrics.controls).not.toBeNull()
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1)
  expect(metrics.panel!.width).toBeLessThanOrEqual(metrics.innerWidth - 8)
  for (const button of metrics.buttons) {
    expect(button.width).toBeGreaterThanOrEqual(44)
    expect(button.height).toBeGreaterThanOrEqual(44)
  }
})

test('disables the decorative motion when reduced motion is requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty&lang=zh-Hant')
  await waitForOpen(page, served)
  await openTour(page)
  const animation = await page.locator('.tour-frame-line').evaluate((element) =>
    getComputedStyle(element).animationName,
  )
  expect(animation).toBe('none')
})
