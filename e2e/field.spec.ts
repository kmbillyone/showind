import { expect, type Page, test } from '@playwright/test'

import { serveFixture, waitForOpen } from './harness'

/**
 * The field layer, on the hours a reader actually moves between.
 *
 * The regression this file exists for is not subtle to observe but was impossible to notice: the
 * field is filled in by blending two grids, the blend is poisoned by an end that has no data,
 * and the result is a layer that is entirely transparent. It looks like "the field is not
 * loading". It is not loading, and it never recovers -- the empty grid is cached, and the cache
 * is only cleared when the forecast itself changes.
 *
 * So the assertion is not "the field exists" but "the field is repainted when the playhead
 * moves", read as what the map is actually holding.
 */

const HEATMAP_SOURCE = 'wind-speed'

type ProbeWindow = Window & {
  __knowindMap?: { getSource: (id: string) => unknown }
}

/**
 * The field's own pixels: how much colour it has, and how much of it is opaque.
 *
 * Two numbers because they fail differently. The opaque count says whether there is a field at
 * all -- the blank case puts it at zero. The colour sum says *which* hour is on screen, which
 * the opaque count cannot: the colourized field saturates alpha to opaque for anything above the
 * ramp's floor, so two different hours both count as fully opaque and a field stuck on the hour
 * it opened with would pass an opacity-only check.
 */
const fieldPixels = (page: Page): Promise<{ colour: number; opaque: number }> =>
  page.evaluate((source) => {
    const map = (window as ProbeWindow).__knowindMap
    const image = (map?.getSource(source) as { image?: ImageData | null } | undefined)?.image
    if (!image) return { colour: -1, opaque: -1 }
    let colour = 0
    let opaque = 0
    for (let index = 0; index < image.data.length; index += 4) {
      colour += image.data[index] + image.data[index + 1] + image.data[index + 2]
      if (image.data[index + 3] > 0) opaque += 1
    }
    return { colour, opaque }
  }, HEATMAP_SOURCE)

const openField = async (
  page: Page,
  options: Parameters<typeof serveFixture>[1] = {},
): Promise<void> => {
  const served = await serveFixture(page, options)
  // Liberty rather than the default basemap: the default needs an API key, and with no style
  // loaded there is no map at all, so without this the file would be asserting that a canvas is
  // blank -- a different and much less interesting failure. The handle is what lets the test
  // read the field rather than guess at it from a screenshot.
  await page.goto('/?probe=1&basemap=liberty')
  await waitForOpen(page, served)
  await expect.poll(() => fieldPixels(page).then((p) => p.opaque), { timeout: 20000 })
    .toBeGreaterThan(0)
}

test.describe('the field layer', () => {
  test('is painted on open', async ({ page }) => {
    await openField(page)
    expect((await fieldPixels(page)).opaque).toBeGreaterThan(0)
  })

  test('repaints when the playhead is moved', async ({ page }) => {
    await openField(page)
    const before = await fieldPixels(page)

    const slider = page.locator('input.timeline-range')
    // A different hour, and not the zero frame: the fixture's frame at zero is a field of
    // zeros, and a field of zeros correctly paints to nothing at all.
    const start = Number(await slider.inputValue())
    await slider.fill(start === 12 ? '18' : '12')
    await slider.dispatchEvent('input')

    // Repainted to the new hour, rather than still showing the one the map opened on.
    await expect.poll(() => fieldPixels(page).then((p) => p.colour), { timeout: 20000 })
      .not.toBe(before.colour)
    // And still a field rather than the blank the blend used to produce.
    expect((await fieldPixels(page)).opaque).toBeGreaterThan(0)
  })

  test('repaints when a frame is slow to arrive', async ({ page }) => {
    // The shape a reader meets on a slow connection: they move the playhead before the hour's
    // bytes are there. Holding the hour already on screen while they come is the whole
    // requirement -- the field must not go blank and stay blank.
    await openField(page, { delayMs: () => 1200 })
    const before = await fieldPixels(page)

    const slider = page.locator('input.timeline-range')
    const start = Number(await slider.inputValue())
    await slider.fill(start === 12 ? '18' : '12')
    await slider.dispatchEvent('input')

    // Immediately after the move, with nothing resident for the new hour, the previous hour
    // has to still be there. This is the assertion the poisoned blend could not pass.
    expect((await fieldPixels(page)).opaque).toBeGreaterThan(0)

    await expect.poll(() => fieldPixels(page).then((p) => p.colour), { timeout: 25000 })
      .not.toBe(before.colour)
    expect((await fieldPixels(page)).opaque).toBeGreaterThan(0)
  })

  test('repaints after the six-hour step buttons', async ({ page }) => {
    await openField(page)
    const before = await fieldPixels(page)
    const slider = page.locator('input.timeline-range')
    const start = Number(await slider.inputValue())

    // Whichever step is actually available. The fixture's run is in the past, so the panel
    // opens on its last step, and which of the two buttons is live depends on the run;
    // asking for a disabled one would time out rather than fail on the thing being tested.
    const [earlier, later] = await Promise.all([
      page.locator('.cyclone-step-button').nth(0),
      page.locator('.cyclone-step-button').nth(1),
    ])
    const target = (await later.isEnabled()) ? later : earlier
    expect(await target.isEnabled()).toBe(true)
    await target.click()
    await expect
      .poll(() => slider.inputValue().then(Number), { timeout: 15000 })
      .not.toBe(start)

    await expect.poll(() => fieldPixels(page).then((p) => p.colour), { timeout: 20000 })
      .not.toBe(before.colour)
    expect((await fieldPixels(page)).opaque).toBeGreaterThan(0)
  })
})