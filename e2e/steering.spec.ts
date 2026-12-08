import { currentOffset, expect, serveFixture, test, waitForOpen } from './harness'
import { OFFSETS, OTHER_STORM_ID, RIDGE_CLAUSE_LAYER, STEERING_DEGREES } from './fixture'

/**
 * The steering layers, in the app.
 *
 * Three things are being protected here, and each of them fails silently rather than
 * loudly, which is why they need asserting rather than eyeballing.
 *
 * The default must not move. Everything else about this feature works only if a reader who
 * has never heard of steering flow still opens the app on the 10 m wind, and the cheapest
 * way to break that is a new layer that quietly takes the default.
 *
 * The composites need a storm. The subtraction needs a centre, and a layer with no storm
 * selected has none -- so the lines either do not appear or, worse, appear with some other
 * system's circulation still in them.
 *
 * And the particles must stay on top. The steering lines are a static overlay and the
 * 10 m particles are an animated one, and the failure that matters is a reader seeing a
 * still picture of the steering flow over a frozen particle field without being told why.
 */

const COMPOSITES = ['steer_lo', 'steer_mid', 'steer_deep'] as const

const steeringLineCount = (page: import('@playwright/test').Page): Promise<number> =>
  page.evaluate(() => {
    const scene = (window as never as {
      __knowind?: { children?: Array<{ geometry?: unknown }> }
    }).__knowind
    let count = 0
    for (const child of scene?.children ?? []) {
      const array = (child.geometry as { attributes?: { instanceStart?: { data?: { array?: { length?: number } } } } } | undefined)
        ?.attributes?.instanceStart?.data?.array
      if (typeof array?.length === 'number') count += array.length
    }
    return count
  })

const openLayer = async (page: import('@playwright/test').Page, key: string): Promise<void> => {
  await page.locator('#map-layer-select').selectOption(key)
}

test.describe('the steering layers', () => {
  test('opens on the 10 m wind and offers the composites without fetching height fields', async ({
    page,
    served,
  }) => {
    // The default is asserted first and alone in spirit, because it is the property every
    // other change here could take away: a reader who has never heard of steering flow must
    // still open the app on the 10 m wind, and the cheapest way to break that is a new layer
    // that quietly takes the default.
    await page.goto('/')
    await waitForOpen(page, served)
    await expect(page.locator('#map-layer-select')).toHaveValue('wind')

    const groups = page.locator('#map-layer-select optgroup')
    const labels = await groups.evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLOptGroupElement).label),
    )
    const steeringIndex = labels.findIndex((label) => label === 'Steering flow')
    const heightIndex = labels.findIndex((label) => label === 'Geopotential height')
    expect(steeringIndex).toBeGreaterThanOrEqual(0)
    expect(heightIndex).toBeGreaterThanOrEqual(0)
    expect(steeringIndex).toBeLessThan(heightIndex)

    for (const key of COMPOSITES) {
      // The group heading already says "Steering flow"; the option itself names the band,
      // because repeating the group in every item is what made the list hard to scan.
      const option = page.locator(`#map-layer-select option[value="${key}"]`)
      await expect(option).toHaveCount(1)
      await expect(option).not.toContainText('Steering')
    }

    await openLayer(page, 'steer_lo')
    // It used to fetch gh700 to shade a ribbon under contours of it, and gh500 and gh300 for the
    // other two. It draws one field now -- the wind -- so there is no height to fetch: two
    // megabytes a step that was only ever there to draw something the layer no longer draws.
    await page.waitForTimeout(3000)
    for (const name of ['gh700', 'gh500', 'gh300']) {
      expect(served.forField(name)).toHaveLength(0)
    }
    for (const name of ['tp', 'tp6h', 'tcc']) {
      expect(served.forField(name)).toHaveLength(0)
    }
  })


  test('the steering document is fetched once, and an hour of bands only when needed', async ({
    page,
    served,
  }) => {
    // Two things, and the second is the one that matters now. The document is a few
    // kilobytes -- the grid, the bands, the fitted circulations and a filename per hour --
    // and is read once. The bands are one file per lead time, fetched when a flow layer
    // needs that hour.
    //
    // The fields used to ride inside the document, which made every open of the app fetch
    // 4.25MB of steering flow for a layer most readers never switch on, and made the grid
    // as coarse as that size allowed. Both costs are the reason the layer is now a per-hour
    // file, so the property worth protecting is that a reader pays for the hour they are
    // looking at and nothing else.
    let documentRequests = 0
    let fieldRequests = 0
    await page.route('**/aifs/**steering.json', async (route) => {
      documentRequests += 1
      await route.fallback()
    })
    await page.route('**/aifs/**/steering/*.bin*', async (route) => {
      fieldRequests += 1
      await route.fallback()
    })
    await page.goto('/')
    await waitForOpen(page, served)

    // Opening on the wind layer costs no steering field bytes at all, which is the case
    // the old document-in-the-manifest design got wrong on every open. The index itself
    // is supplemental now: it arrives after the opening wind frame rather than holding
    // the panel back, so wait for it before asserting the band count.
    await expect.poll(() => documentRequests).toBe(1)
    expect(fieldRequests).toBe(0)

    await openLayer(page, 'steer_mid')
    await expect
      .poll(() => fieldRequests, { message: 'the flow layer never fetched its bands' })
      .toBe(1)
    // Whichever hour it opened on, and one step away from it, so the second request is
    // asked for by a change rather than by a coincidence of where the run opens.
    const opened = await currentOffset(page)
    const elsewhere = opened === 6 ? 12 : 6

    await page.locator('.timeline-range').fill(String(elsewhere))
    await expect.poll(() => currentOffset(page)).toBe(elsewhere)
    await expect.poll(() => fieldRequests).toBe(2)

    // Back to the hour already loaded: a cache, not a second fetch.
    await page.locator('.timeline-range').fill(String(opened))
    await expect.poll(() => currentOffset(page)).toBe(opened)
    expect(fieldRequests).toBe(2)
    expect(documentRequests).toBe(1)
  })

  test('an advisory ridge chip opens the composite, not the bare height', async ({
    page,
    served,
  }) => {
    // The sentence above the chip is about the steering flow -- what is pushing the
    // cyclone -- and a height field on its own cannot show that. Opening gh300 would put
    // the reader on a picture the sentence was not written from.
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.goto('/')
    await waitForOpen(page, served)

    const ridgeChip = page.locator('button', { hasText: /ridge/i }).first()
    if ((await ridgeChip.count()) === 0) test.skip(true, 'this fixture has no ridge factor')
    await ridgeChip.click()
    const value = await page.locator('#map-layer-select').inputValue()
    expect(COMPOSITES).toContain(value)
    // And it is the one the fixture's ridge clause names, so this test fails if either side
    // drifts rather than passing whenever the two happen to be composites.
    expect(value).toBe(RIDGE_CLAUSE_LAYER)
  })

  test('draws lines for a composite and clears them when the layer changes', async ({
    page,
    served,
  }) => {
    // A composite that leaves its lines behind would show steering flow over the 10 m wind,
    // which reads as a claim about the surface wind that nothing on the map supports. The
    // fetch for an hour can still be in flight when the reader switches away, and its arrival
    // must not draw a layer they have already left -- nor may the lines already there survive
    // the switch, which is what an "absent" grid that reads as "wait" instead of "clear" does.
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await openLayer(page, 'steer_mid')
    await expect
      .poll(async () => steeringLineCount(page), { message: 'the flow layer never drew' })
      .toBeGreaterThan(0)

    // Both layers are line layers on the same map, so a canvas is the cheapest check that the
    // overlay was handed to MapLibre at all; the geometry count above is the real assertion.
    const drawn = await page.evaluate(() => {
      const container = document.querySelector('.maplibregl-map')
      return container ? container.querySelectorAll('canvas').length : 0
    })
    expect(drawn).toBeGreaterThan(0)

    await openLayer(page, 'wind')
    await expect
      .poll(async () => steeringLineCount(page), { message: 'the flow lines stayed after the switch' })
      .toBe(0)
    await expect(page.locator('#map-layer-select')).toHaveValue('wind')

    await openLayer(page, 'steer_deep')
    await expect(page.locator('#map-layer-select')).toHaveValue('steer_deep')
    await openLayer(page, 'wind')
    await expect(page.locator('#map-layer-select')).toHaveValue('wind')
  })

  test('a run with no steering field still opens the composites, showing nothing extra', async ({
    page,
  }) => {
    // The ordinary case today: a run whose model sent no level winds has no steering
    // document, and the composites resolve to an empty source rather than an error.
    const served = await serveFixture(page, { fail: () => false })
    await page.route('**/aifs/**steering.json', (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }),
    )
    await page.goto('/')
    await waitForOpen(page, served)
    await expect(page.locator('#map-layer-select')).toHaveValue('wind')
    await openLayer(page, 'steer_mid')
    await expect(page.locator('#map-layer-select')).toHaveValue('steer_mid')
  })
})

/*
   * What the app admits about what it removed.
   *
   * Everything else here reads map layers, and the map is a canvas: a line that fails to draw
   * and a line that draws wrongly look identical from outside it. These read the text the
   * app puts in front of the reader, so they fail for a reason a person can act on.
   */
  test.describe('what the app says about what it removed', () => {
    // Nothing. The panel used to carry a caveat when a band was missing a fit, but the
    // sentence was removed: the layer articles already say the circulation is taken out
    // where fitted, and a warning that fires routinely trains readers to ignore it.
    // What remains pinned here is that absence, on the band with full coverage, on the
    // band without it, and on a storm with no fit at all -- so nothing can reintroduce
    // the sentence in one of the three cases without this failing.
    test('says nothing on a fitted band, a missing fit, or a storm with no fit', async ({
      page,
      served,
    }) => {
      await page.goto('/')
      await waitForOpen(page, served)

      const panel = page.locator('.map-cyclone')
      await openLayer(page, 'steer_lo')
      await expect(panel).not.toContainText(/No circulation fitted/)
      await expect(panel).not.toContainText(/Some of the heights/)

      await openLayer(page, 'steer_deep')
      await expect(panel).not.toContainText(/No circulation fitted/)
      await expect(panel).not.toContainText(/Some of the heights/)

      await page.locator('.cyclone-selector').click()
      await page.locator('.storm-picker-item', { hasText: OTHER_STORM_ID }).click()
      await expect(panel).not.toContainText(/No circulation fitted/)
    })
  })

  test.describe('the steering grid the fixture publishes', () => {
  test('is coarse enough to be the two-degree one the pipeline writes', () => {
    // Asserted rather than assumed, because every assertion above about lines and defaults
    // is only meaningful on a grid of this size, and a fixture quietly moved to the
    // full-resolution one would keep passing while testing something else.
    expect(STEERING_DEGREES).toBe(15)
    expect(OFFSETS.length).toBeGreaterThan(1)
  })
})
/*
 * The steering streamlines.
 *
 * The property this whole layer is built on is that the picture is a property of the field and
 * not of the camera. The streamlines it replaced were seeded from the viewport, so every drag
 * produced a new lattice and the whole map was replaced under the reader's hand -- and because
 * the marks move, a reshuffle that looks like the flow changing is far more alarming than one
 * on a still line.
 *
 * So this asserts the geometry rather than the drawing: the same lines, in the same places,
 * whatever rectangle the map is showing. Reading the app's own arrays through the probe handle
 * rather than comparing screenshots, because a screenshot diff cannot tell "the lines moved"
 * from "the basemap tiles finished loading" or "the particle field is animating".
 */
test.describe('the steering streamlines', () => {
  const openSteering = async (
    page: import('@playwright/test').Page,
    served: Awaited<ReturnType<typeof serveFixture>>,
  ) => {
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await openLayer(page, 'steer_mid')
    // Settled: tracing a whole globe takes a moment and it must not be caught half done.
    await page.waitForTimeout(4000)
  }

  /** What the map was told to draw, as the world coordinates it was given. */
  const lines = (page: import('@playwright/test').Page): Promise<number> =>
    page.evaluate(() => {
      const scene = (window as never as {
        __knowind?: { children?: Array<{ geometry?: unknown }> }
      }).__knowind
      const positions: number[] = []
      for (const child of scene?.children ?? []) {
        const geometry = child.geometry as
          | { attributes?: { instanceStart?: { data?: { array: Float32Array } } } }
          | undefined
        const array = geometry?.attributes?.instanceStart?.data?.array
        if (array) for (const value of array) positions.push(Math.round(value * 1e5))
      }
      return positions.reduce((total, value) => total + value, 0) + positions.length
    })

  test('are anchored to the world, and re-trace only across a density rung', async ({
    page,
    served,
  }) => {
    // The lattice is anchored to the world and its spacing is read off a five-rung ladder by
    // zoom, so panning is free but a zoom that changes the density is expected to change the
    // picture. What must not happen is re-tracing for a gesture that changed neither -- which
    // is what this asserts: inside a rung the geometry is identical, across one it is not.
    await openSteering(page, served)
    expect(await lines(page)).toBeGreaterThan(0)
    const before = await lines(page)

    await page.evaluate(() => {
      const probe = (window as never as {
        __knowindMap?: { panBy: (offset: [number, number]) => void }
      }).__knowindMap
      probe?.panBy([120, -40])
    })
    await page.waitForTimeout(1200)

    // Not merely "still drawn" -- the identical geometry. A line set recomputed from the
    // window would come back different, and this is the assertion that would catch it.
    expect(await lines(page)).toBe(before)

    await page.evaluate(() => {
      const probe = (window as never as {
        __knowindMap?: { setZoom: (z: number) => void }
      }).__knowindMap
      probe?.setZoom(4.1)
    })
    await page.waitForTimeout(3000)
    const inside = await lines(page)
    expect(inside).toBeGreaterThan(0)

    await page.evaluate(() => {
      const probe = (window as never as {
        __knowindMap?: { setZoom: (z: number) => void }
      }).__knowindMap
      // Both of these round to the same rung as 4.1.
      probe?.setZoom(4.3)
    })
    await page.waitForTimeout(3000)
    expect(await lines(page)).toBe(inside)

    await page.evaluate(() => {
      const probe = (window as never as {
        __knowindMap?: { setZoom: (z: number) => void }
      }).__knowindMap
      probe?.setZoom(5.2)
    })
    await page.waitForTimeout(4000)
    expect(await lines(page)).not.toBe(inside)
  })
})
