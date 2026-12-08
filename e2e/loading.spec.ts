// What a layer costs, counted in the requests that actually go out.
//
// A field is fetched a position at a time because a field is 2MB at one position and 50MB
// across a 25-frame run. That change is invisible in a screenshot: a map that re-fetches
// the whole run still ends up drawing the right picture. So these tests count requests, and
// assert on the field rather than on the total, because the total includes the wind the app
// loads on open and moves whenever the opening position does.

import { currentOffset, expect, test, waitForOpen } from './harness'
import { OFFSETS, WIND_U, WIND_V, WINDOW_FIELD } from './fixture'

const positions = (field: string, served: { forField: (name: string) => unknown[] }) =>
  (served.forField(field) as { offsetHours: number }[]).map((r) => r.offsetHours)

test.describe('opening the map', () => {
  test('fetches the wind at the opening position only, not the whole run', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)

    const wind = [...served.forField(WIND_U), ...served.forField(WIND_V)].map((r) => r.offsetHours)
    const distinct = [...new Set(wind)]
    // Two components, one position. The run declares five; taking all of them would be
    // ten requests for something a reader looks at once.
    expect(distinct).toHaveLength(1)
    expect(wind).toHaveLength(2)
  })

  test('opens on a position that exists rather than the first step', async ({ page, served }) => {
    // The app opens the playhead at the clock. The fixture's run is in the past, so the
    // opening position clamps to its last step, and that is the one the wind was fetched
    // for.
    await page.goto('/')
    await waitForOpen(page, served)
    const opened = positions(WIND_U, served)[0]
    expect(opened).toBe(OFFSETS[OFFSETS.length - 1])
    expect(await currentOffset(page)).toBe(opened)
  })

  test('does not fetch ridge axes until a height layer needs them', async ({ page, served }) => {
    // The ridge document is large and belongs to the height overlays. The opening wind
    // view never draws it, so paying for it on every open was pure waste.
    const ridgeRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/ridges.json')) ridgeRequests.push(request.url())
    })
    await page.goto('/')
    await waitForOpen(page, served)
    // Give the supplemental load enough time to finish. Under the old eager load this is
    // where the ridges document arrived.
    await page.waitForTimeout(600)
    expect(ridgeRequests).toHaveLength(0)

    await page.locator('#map-layer-select').selectOption('gh500')
    await expect.poll(() => ridgeRequests.length).toBe(1)
  })
})

test.describe('choosing a layer', () => {
  test('costs one position, not the run', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect(page.locator('.timeline-range')).toBeVisible()
    await expect.poll(() => served.forField(WINDOW_FIELD).length).toBeGreaterThan(0)

    const asked = positions(WINDOW_FIELD, served)
    expect(new Set(asked).size).toBeLessThanOrEqual(2)
    // The whole run is five positions. Taking all of them is the regression this guards.
    expect(asked.length).toBeLessThan(OFFSETS.length)
  })

  test('does not fetch a field the reader did not ask for', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect.poll(() => served.forField(WINDOW_FIELD).length).toBeGreaterThan(0)

    // Nothing about opening a rain layer should pull cloud, dewpoint or heights.
    expect(served.forField('tcc')).toHaveLength(0)
    expect(served.forField('gh500')).toHaveLength(0)
  })

  test('does not refetch a frame it already has when the reader comes back to it', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect.poll(() => served.forField(WINDOW_FIELD).length).toBeGreaterThan(0)
    const first = served.forField(WINDOW_FIELD).length

    // Away to another layer and back again. The frame is resident, so returning to it
    // should cost nothing: a refetch here is the difference between switching layers being
    // instant and costing a frame or two every time.
    await page.locator('#map-layer-select').selectOption('tcc')
    await expect.poll(() => served.forField('tcc').length).toBeGreaterThan(0)
    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await page.waitForTimeout(500)

    expect(served.forField(WINDOW_FIELD)).toHaveLength(first)
  })

  test('fetches the new position and keeps the old one rather than dropping it', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect.poll(() => served.forField(WINDOW_FIELD).length).toBeGreaterThan(0)
    const before = [...new Set(positions(WINDOW_FIELD, served))].sort((a, b) => a - b)

    // Step back one position. The frame the reader came from is still wanted for the step
    // back again, and discarding it would make every step of a scrub cost two fetches.
    await page.getByLabel('Six hours earlier').click()
    await page.waitForTimeout(600)

    const after = [...new Set(positions(WINDOW_FIELD, served))].sort((a, b) => a - b)
    for (const offset of before) expect(after).toContain(offset)
  })
})
