// Smoke-check the real preview data through the 5173 dev server.
/* global document */
//
// This is intentionally tiny: it proves that the preview manifest loaded, that the
// precomputed contour path is in use, and that both height and pressure geometry arrived.
// It is not a replacement for the fixture-driven Playwright suite.
import { chromium } from 'playwright'

const base = process.env.PREVIEW_URL ?? 'http://127.0.0.1:5173/'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })

const fail = async (message) => {
  console.error(`preview smoke failed: ${message}`)
  await browser.close()
  process.exit(1)
}

try {
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  await page.locator('.map-layer-picker').waitFor({ state: 'visible', timeout: 120000 })

  await page.locator('#map-layer-select').selectOption('gh500')
  await page.waitForFunction(() => {
    const stage = document.querySelector('.map-stage')
    return (
      stage?.getAttribute('data-contour-source') === 'published' &&
      Number(stage?.getAttribute('data-height-contour-count') ?? 0) > 0
    )
  }, { timeout: 120000 })

  const height = await page.locator('.map-stage').evaluate((stage) => ({
    source: stage.getAttribute('data-contour-source'),
    count: Number(stage.getAttribute('data-height-contour-count') ?? 0),
    ridge: Number(stage.getAttribute('data-height-ridge-count') ?? 0),
    levels: stage.getAttribute('data-height-contour-levels') ?? '',
  }))
  if (height.source !== 'published') await fail(`contour source is ${height.source}`)
  if (!height.levels.split(' ').includes('5880')) await fail('the 5880 contour is missing')

  await page.locator('#map-layer-select').selectOption('msl')
  await page.waitForFunction(() => {
    const stage = document.querySelector('.map-stage')
    return (
      stage?.getAttribute('data-contour-source') === 'published' &&
      Number(stage?.getAttribute('data-pressure-contour-count') ?? 0) > 0
    )
  }, { timeout: 120000 })

  const pressure = await page.locator('.map-stage').evaluate((stage) => ({
    source: stage.getAttribute('data-contour-source'),
    count: Number(stage.getAttribute('data-pressure-contour-count') ?? 0),
  }))
  if (pressure.source !== 'published') await fail(`pressure source is ${pressure.source}`)

  console.log(JSON.stringify({ height, pressure }, null, 2))
  console.log('preview smoke passed')
  await browser.close()
} catch (error) {
  await fail(error instanceof Error ? error.message : String(error))
}
