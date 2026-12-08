// The cyclone panel's observed category, which is separate from the side-panel storm list
// that used to live behind the debug word. That list has been removed; this file keeps the
// one assertion about the panel that remains useful.
import { expect, test, waitForOpen } from './harness'
import { tracks } from './fixture'

const setOffset = async (page: import('@playwright/test').Page, offsetHours: number) => {
  await page.locator('.timeline-range').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const set = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype, 'value',
    )!.set!
    set.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, offsetHours)
  await expect.poll(async () => Number(await page.locator('.timeline-range').inputValue())).toBeCloseTo(offsetHours, 1)
}

test.describe('the cyclone panel', () => {
  test('hides the panel when no storm exists at the clock', async ({ page, served }) => {
    // The run can carry a track that ended hours before the opening clock. The panel is
    // the selected storm's detail view; opening it on a track with no point at the hour
    // showed a storm the map could not draw and an empty picker beside it. No storm at
    // the hour means a clean map; the corner button appears when the playhead reaches
    // the hours the track does cover.
    const base = tracks()
    const track = base.tracks[0]
    const ended = {
      ...base,
      count: 1,
      tracks: [
        {
          ...track,
          name: 'CEMPAKA',
          points: track.points.filter((point) => point.offsetHours === 0),
        },
      ],
    }
    await page.route('**/aifs/**/tracks.json', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(ended),
      }),
    )
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    // The fixture opens on +24h, where this track has already ended.
    await expect(page.locator('.map-cyclone')).toHaveCount(0)
    await expect(page.locator('.cyclone-panel')).toHaveCount(0)
    await expect(page.locator('.storm-picker-button')).toHaveCount(0)
    await expect(page.locator('.storm-marker')).toHaveCount(0)

    // At +0h the track exists. The corner button is the way in, and choosing the storm
    // opens its panel at the hour it is actually there.
    await setOffset(page, 0)
    const button = page.locator('.storm-picker-button')
    await expect(button).toBeVisible()
    await button.click()
    await expect(page.locator('.storm-picker-list')).toBeVisible()
    await page.locator('.storm-picker-item').first().click()
    await expect(page.locator('.cyclone-panel')).toBeVisible()
    await expect(page.locator('.cyclone-name')).toContainText('CEMPAKA')
  })

  test('keeps the observed category at every hour', async ({ page, served }) => {
    // The header states what the agency currently measures, not the strength at the
    // playhead. The model's forecast is a different claim; switching the label at every
    // step made one storm appear to change category as the reader scrubbed.
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    const category = page.locator('.cyclone-category')
    await expect(category).toHaveText('Typhoon')
    for (const offset of [0, 3, 6, 9, 12, 15, 18, 21, 24]) {
      await setOffset(page, offset)
      await expect(category).toHaveText('Typhoon')
    }
  })
})
