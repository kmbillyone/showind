import { expect, test, type Browser, type Page } from '@playwright/test'

import { serveFixture, waitForOpen } from './harness'
import { changedLuminance } from './pngPixels'

test('the field stays populated across several particle lifetimes', async ({ page }) => {
  // The lifecycle guard. Expiry, holes and density cuts all retire through a fade now,
  // and a bug that strands slots -- retiring forever, or dormant forever -- would empty
  // the field over a minute or two. Lifetimes run about eighteen seconds, so a minute
  // turns the whole population over several times; anything still bright then is cycling
  // rather than leaking. Generous bounds: this guards collapse, not subtle drift.
  test.setTimeout(300000)
  const served = await serveFixture(page)
  await page.goto('/?probe=1&basemap=liberty&trailwidth=2')
  await waitForOpen(page, served)
  await page.waitForTimeout(12000)
  const motion = async (): Promise<number> => {
    const first = await page.screenshot({ clip: { x: 440, y: 220, width: 400, height: 400 } })
    await page.waitForTimeout(2500)
    const second = await page.screenshot({ clip: { x: 440, y: 220, width: 400, height: 400 } })
    return changedLuminance(first, second)
  }
  const early = await motion()
  await page.waitForTimeout(65000)
  const late = await motion()
  console.log(`sustained motion light: early=${Math.round(early)} late=${Math.round(late)}`)
  expect(late).toBeGreaterThan(early * 0.4)
})

/**
 * Trail width, end to end, in one session.
 *
 * Lines are one pixel everywhere WebGL and WebGPU actually run, so width comes from
 * ribbon triangles whose screen size `trailwidth` sets (and `setTrailWidthPx` changes at
 * runtime). Unit tests pin the geometry math exactly; this pins that wider geometry
 * means visibly thicker trails on screen rather than, say, a parameter the renderer
 * never reads.
 *
 * Changed light between two frames seconds apart, not brightness of one frame. Static
 * background cancels exactly -- same tiles, same chrome, same viewport -- leaving
 * whatever moved, which on a running map is the advected trails. Wider trails repaint
 * more pixels per unit of motion, so this scales with width where a single frame's
 * brightness saturates on dense additive fields and where tile caches drift across
 * reloads. Both comparisons happen seconds apart in one page load.
 */
const CLIP = { x: 440, y: 220, width: 400, height: 400 }

const motionLight = async (page: Page): Promise<number> => {
  const first = await page.screenshot({ clip: CLIP })
  await page.waitForTimeout(2500)
  const second = await page.screenshot({ clip: CLIP })
  return changedLuminance(first, second)
}

const setWidth = (page: Page, pixels: number) =>
  page.evaluate((width) => {
    const handle = (
      window as never as {
        __knowindParticles?: { setTrailWidthPx: (pixels: number) => void }
      }
    ).__knowindParticles
    if (!handle) throw new Error('no particle handle; open with ?probe=1')
    handle.setTrailWidthPx(width)
  }, pixels)

const measure = async (browser: Browser, widths: number[]): Promise<number[]> => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const served = await serveFixture(page)
  await page.goto('/?probe=1&basemap=liberty&trailwidth=1')
  await waitForOpen(page, served)
  await page.waitForTimeout(12000)
  const results: number[] = []
  for (const width of widths) {
    await setWidth(page, width)
    await page.waitForTimeout(2500)
    results.push(await motionLight(page))
  }
  await context.close()
  return results
}

test('wider trails repaint more light per unit of motion', async ({ browser }) => {
  test.setTimeout(480000)
  // A/B/A in one session: the return to narrow bounds drift, so a wide reading far above
  // both narrows is width rather than weather.
  const [narrow, wide, narrowAgain] = await measure(browser, [1, 6, 1])
  console.log(
    `motion light: width=1 -> ${Math.round(narrow)}, ` +
      `width=6 -> ${Math.round(wide)}, width=1 again -> ${Math.round(narrowAgain)}`,
  )
  const drift = Math.max(narrow, narrowAgain) / Math.max(1, Math.min(narrow, narrowAgain))
  expect(drift).toBeLessThan(1.8)
  expect(wide / Math.max(1, (narrow + narrowAgain) / 2)).toBeGreaterThan(2)
})
