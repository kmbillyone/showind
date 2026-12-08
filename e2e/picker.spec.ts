// What the picker offers, and what it says each layer is measured in.
//
// Both were wrong in ways a unit test could not see, because both were only visible once a
// real manifest had been registered: a layer published but in no group is invisible however
// complete the data is, and a layer labelled in its ramp's units rather than its own is
// labelled in the wrong unit.
//
// The dropdown, its groups and the probe are all read from the same page. Loading the app
// again between them only tests the loader, so the scenarios below step through the states
// instead.

import { currentOffset, expect, openLayerMenu, test, waitForOpen } from './harness'
import { SHEAR_FIELD, TOTAL_FIELD, WINDOW_FIELD } from './fixture'

// The unit, which now sits beside the ramp rather than in a heading above it. It was
// `.legend-title` back when the legend was a card with a title, the layer list and a
// reference line in it; the title went with the rest when the scale became the only thing
// left on the card.
const legendUnit = (page: import('@playwright/test').Page) => page.locator('.legend-unit')

test.describe('the layer picker', () => {
  test('groups and labels every published layer, then applies the chosen one', async ({
    page,
    served,
  }) => {
    // This walks the whole picker and applies several layers; under two-worker load the
    // map startup plus the final frame wait can brush the default timeout.
    test.slow()
    await page.goto('/')
    await waitForOpen(page, served)

    await test.step('offers the six-hour window alongside the accumulation it differences', async () => {
      // The labels are the qualifiers under the Rainfall group, not the group name again:
      // the dropdown says "Rainfall" once and the items say which window.
      const options = await page.locator('#map-layer-select option').evaluateAll((nodes) =>
        nodes.map((node) => ({
          value: (node as HTMLOptionElement).value,
          text: node.textContent?.trim() ?? '',
        })),
      )
      expect(options.find((option) => option.value === WINDOW_FIELD)?.text).toBe('Last 6 h')
      expect(options.find((option) => option.value === TOTAL_FIELD)?.text).toBe('Since run')
    })

    await test.step('puts every published layer in exactly one place', async () => {
      // Keyed on the value, not the label. Two groups may legitimately offer an item with
      // the same words -- "925 hPa" under height, temperature and humidity -- because the
      // group header is what tells them apart. What must never happen is one field landing
      // in two groups, which shows up as a duplicate value.
      const values = await page.locator('#map-layer-select option').evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLOptionElement).value),
      )
      expect(new Set(values).size).toBe(values.length)
    })

    await test.step('leads the rain group with the window rather than the running total', async () => {
      const rain = await page
        .locator('#map-layer-select optgroup[label="Rainfall"] option')
        .allTextContents()
      // "How much fell in the last six hours" is the question a reader opens rain for. The
      // running total is the companion view, not the headline.
      expect(rain[0]).toBe('Last 6 h')
    })

    await test.step('gives the remaining single-surface layers a group named after the layer', async () => {
      // Every group is an optgroup now, including a group of one. Hiding the heading on a
      // single item was what made the wind and pressure entries look like unlabelled rows.
      // Sea surface temperature is no longer its own group; it sits under Temperature.
      for (const [label, value] of [
        ['Wind', 'wind'],
        ['Pressure', 'msl'],
      ]) {
        const group = page.locator(`#map-layer-select optgroup[label="${label}"]`)
        await expect(group).toHaveCount(1)
        await expect(group.locator('option')).toHaveCount(1)
        await expect(group.locator('option').first()).toHaveAttribute('value', value)
      }
    })

    await test.step('offers the probability and track-comparison layers under Forecast tracks', async () => {
      const group = page.locator('#map-layer-select optgroup[label="Forecast tracks"]')
      await expect(group).toHaveCount(1)
      await expect(group.locator('option')).toHaveCount(2)
      await expect(group.locator('option').nth(0)).toHaveAttribute('value', 'storm-probability')
      await expect(group.locator('option').nth(0)).toHaveText(
        'AIFS ensemble track probability',
      )
      await expect(group.locator('option').nth(1)).toHaveAttribute('value', 'forecast-tracks')
      await expect(group.locator('option').nth(1)).toHaveText('Forecast track comparison')
    })

    await test.step('labels a layer in the unit the run published', async () => {
      await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
      await expect(legendUnit(page)).toContainText('mm')
      // Not m/s, which is what the sequential ramp carries, and what every scaled layer was
      // showing before the published unit was preferred.
      await expect(legendUnit(page)).not.toContainText('m/s')
    })

    await test.step('puts the probability ramp on the map, not just in the menu', async () => {
      // The group is not just present: choosing it puts the probability ramp and its per
      // cent unit on the map, which is what proves the ensemble document was joined to the
      // selected storm rather than merely downloaded.
      await page.locator('#map-layer-select').selectOption('storm-probability')
      await expect(page.locator('.map-layer-picker')).toHaveAttribute('data-field', 'storm-probability')
      await expect(legendUnit(page)).toContainText('%')
    })

    await test.step('opens a categorised panel with tabs and search', async () => {
      const picker = page.locator('.map-layer-picker')
      await expect(picker).toHaveAttribute('aria-expanded', 'false')
      await openLayerMenu(page)
      const menu = page.locator('.layer-menu')
      await expect(picker).toHaveAttribute('aria-expanded', 'true')

      // The popup starts with the categories, not a repeat of the layer's own name.
      await expect(page.locator('.layer-menu-current')).toHaveCount(0)
      await expect(page.getByRole('tab')).toHaveCount(5)
      await expect(
        page.getByRole('tab', { name: 'Forecast spread' }),
      ).toHaveAttribute('aria-selected', 'true')
      await expect(
        page.locator('.layer-menu-item[data-field="storm-probability"]'),
      ).toBeVisible()

      // The search shares the tab row, and the tabs are large enough to scan.
      const tabBox = await page.locator('.layer-menu-tab').first().boundingBox()
      const searchBox = await page.locator('.layer-menu-search').boundingBox()
      expect(tabBox).not.toBeNull()
      expect(searchBox).not.toBeNull()
      expect(
        Math.abs(tabBox!.y + tabBox!.height / 2 - (searchBox!.y + searchBox!.height / 2)),
      ).toBeLessThanOrEqual(3)
      await expect(page.locator('.layer-menu-tab').first()).toHaveCSS('font-size', '14px')
      await expect(
        page.getByRole('tab', { name: 'Storm characteristics' }),
      ).toHaveAttribute('title', "The storm's own wind, rain and cloud patterns")
      // The category description is no longer printed below the heading, and the
      // phone-only description trigger is hidden on a desktop.
      await expect(page.locator('.layer-menu-category-description')).toHaveCount(0)
      await expect(page.locator('.layer-menu-info').first()).toBeHidden()

      await page.getByRole('tab', { name: 'Storm characteristics' }).click()
      const wind = page.locator('.layer-menu-item[data-field="wind"]')
      await expect(wind).toBeVisible()
      const padding = await wind.evaluate((element) => {
        const style = getComputedStyle(element)
        return { left: style.paddingLeft, right: style.paddingRight }
      })
      expect(padding).toEqual({ left: '8px', right: '8px' })

      // Hovering a layer floats a short what/when card over the watermark.
      await wind.hover()
      const hoverCard = page.locator('.layer-menu-hover')
      await expect(hoverCard).toBeVisible()
      await expect(hoverCard).toContainText('where strong winds will occur')
      await expect(hoverCard).toContainText('model resolution is limited')
      await page.locator('.layer-menu-search input').hover()
      await expect(hoverCard).toHaveCount(0)

      // Each group gets its own content-width column. Different item counts therefore
      // mean different heights, with no empty row shared between neighbouring groups.
      const groups = page.locator('.layer-menu-category.is-active .layer-menu-group')
      await expect(groups).toHaveCount(3)
      await expect(groups.first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      const groupBoxes = await groups.evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect()
          return { x: box.x, y: box.y, width: box.width, height: box.height }
        }),
      )
      expect(new Set(groupBoxes.map((box) => Math.round(box.y))).size).toBe(1)
      expect(new Set(groupBoxes.map((box) => Math.round(box.width))).size).toBeGreaterThan(1)
      expect(new Set(groupBoxes.map((box) => Math.round(box.height))).size).toBeGreaterThan(1)

      await page.locator('.layer-menu-item[data-field="tcc"]').click()
      await expect(menu).toHaveCount(0)
      await expect(picker).toHaveAttribute('data-field', 'tcc')
      await expect(legendUnit(page)).toContainText('%')
    })
  })

  test('groups layers into the five categories in a stable order', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await openLayerMenu(page)

    const tabs = await page.locator('.layer-menu-tab .layer-menu-tab-label').allTextContents()
    expect(tabs).toEqual([
      'Storm characteristics',
      'Steering factors',
      'Intensity factors',
      'Observations',
      'Forecast spread',
    ])

    const groupsFor = async (name: string): Promise<string[]> => {
      await page.getByRole('tab', { name }).click()
      return page
        .locator('.layer-menu-category.is-active .layer-menu-group')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-group') ?? ''))
    }

    expect(await groupsFor('Storm characteristics')).toEqual(['wind', 'rain', 'cloud'])
    expect(await groupsFor('Steering factors')).toEqual(['steering', 'height', 'pressure'])
    expect(await groupsFor('Intensity factors')).toEqual([
      'shear',
      'outflowHigh',
      'inflowLow',
      'humidity',
      'temperature',
      'verticalMotion',
    ])
    expect(await groupsFor('Observations')).toEqual(['satellite', 'radar'])
    expect(await groupsFor('Forecast spread')).toEqual(['ensemble'])

    // Every tab keeps the steering tab's minimum height, so the popup does not collapse
    // on a sparse category and the watermark and hover sentence stay readable.
    const minHeight = await page
      .locator('.layer-menu')
      .evaluate((element) => getComputedStyle(element).minHeight)
    expect(minHeight).toBe('280px')
    const spreadBox = await page.locator('.layer-menu').boundingBox()
    expect(spreadBox).not.toBeNull()
    expect(spreadBox!.height).toBeGreaterThanOrEqual(270)
  })

  test('searches every category and restores the tab after clearing', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await openLayerMenu(page)

    const search = page.getByRole('searchbox', { name: 'Search layers' })
    await search.fill('HKO')

    // Search is a result view, not a filter of the active tab: the tabs disappear and
    // the matching category is named above the layers.
    await expect(page.getByRole('tab')).toHaveCount(0)
    await expect(page.locator('.layer-menu-search-heading')).toContainText('Observations')
    await expect(
      page.locator('.layer-menu-item[data-field="radar:hko-radar-128"]'),
    ).toBeVisible()
    await expect(page.locator('.layer-menu-item[data-field="wind"]')).toHaveCount(0)

    await search.fill('not-a-layer')
    await expect(page.locator('.layer-menu-empty')).toHaveText('No matching layers')

    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(page.getByRole('tab')).toHaveCount(5)
    await expect(
      page.getByRole('tab', { name: 'Storm characteristics' }),
    ).toHaveAttribute('aria-selected', 'true')
  })
})

test.describe('the phone layer menu', () => {
  test('uses accordion categories and stays aligned to the layer name', async ({ page, served }) => {
    // The phone scenario walks the whole menu and then opens the pinned description, and
    // the map startup plus two-worker contention can push it close to the default limit.
    test.slow()
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/')
    await waitForOpen(page, served)

    const picker = page.locator('.map-layer-picker')
    const menu = page.locator('.layer-menu')
    await openLayerMenu(page)

    const layout = await menu.evaluate((element) => {
      const style = getComputedStyle(element)
      const body = element.querySelector('.layer-menu-body')
      const groups = Array.from(
        element.querySelectorAll('.layer-menu-category.is-active .layer-menu-group'),
      ).map((group) => group.getBoundingClientRect().x)
      return {
        display: style.display,
        direction: style.flexDirection,
        overflowY: style.overflowY,
        bodyOverflowY: body ? getComputedStyle(body).overflowY : null,
        groupXs: groups,
      }
    })
    expect(layout.display).toBe('flex')
    expect(layout.direction).toBe('column')
    expect(layout.overflowY).toBe('hidden')
    expect(layout.bodyOverflowY).toBe('auto')
    // The active category is the only one open, so its groups share one vertical line.
    expect(new Set(layout.groupXs.map((x) => Math.round(x))).size).toBe(1)

    // Tabs give way to the five accordion headers.
    await expect(page.locator('.layer-menu-tabs')).toBeHidden()
    const categories = page.locator('.layer-menu-category-toggle')
    await expect(categories).toHaveCount(5)
    await expect(
      page.locator('.layer-menu-category[data-category="storm"]'),
    ).toHaveClass(/is-active/)
    await expect(
      page.locator('.layer-menu-category[data-category="intensity"]'),
    ).not.toHaveClass(/is-active/)

    // The count sits on the title's line, to its right, rather than under it. The
    // category description is gone and the phone-only info trigger is live.
    const stormTitle = page.locator(
      '.layer-menu-category[data-category="storm"] .layer-menu-category-name',
    )
    const stormCount = page.locator(
      '.layer-menu-category[data-category="storm"] .layer-menu-category-count',
    )
    const stormTitleBox = await stormTitle.boundingBox()
    const stormCountBox = await stormCount.boundingBox()
    expect(stormTitleBox).not.toBeNull()
    expect(stormCountBox).not.toBeNull()
    expect(stormCountBox!.x).toBeGreaterThan(stormTitleBox!.x + stormTitleBox!.width)
    expect(
      Math.abs(
        stormCountBox!.y +
          stormCountBox!.height / 2 -
          (stormTitleBox!.y + stormTitleBox!.height / 2),
      ),
    ).toBeLessThanOrEqual(2)
    await expect(page.locator('.layer-menu-category-description')).toHaveCount(0)
    await expect(page.locator('.layer-menu-info').first()).toBeVisible()

    // The watermark belongs to the open category and scrolls with its content. The
    // popup-corner copy is a desktop-only decoration.
    await expect(page.locator('.layer-menu > .layer-menu-watermark')).toBeHidden()
    const categoryWatermark = page.locator(
      '.layer-menu-category.is-active .layer-menu-category-watermark',
    )
    await expect(categoryWatermark).toBeVisible()
    const body = page.locator('.layer-menu-body')
    // Scroll and measure in one layout pass. A separate boundingBox read can itself
    // scroll a clipped element into view, which would hide the movement under test.
    const watermarkMotion = await body.evaluate((element) => {
      const watermark = element.querySelector(
        '.layer-menu-category.is-active .layer-menu-category-watermark',
      )
      if (!watermark) return null
      const before = watermark.getBoundingClientRect().top
      const max = element.scrollHeight - element.clientHeight
      const delta = Math.min(80, max)
      element.scrollTop = delta
      const after = watermark.getBoundingClientRect().top
      return { before, after, delta, scrollTop: element.scrollTop }
    })
    expect(watermarkMotion).not.toBeNull()
    expect(watermarkMotion!.scrollTop).toBeGreaterThan(0)
    expect(watermarkMotion!.after).toBeLessThan(
      watermarkMotion!.before - watermarkMotion!.delta + 1,
    )
    await body.evaluate((element) => {
      element.scrollTop = 0
    })

    await page.locator('.layer-menu-category[data-category="intensity"] .layer-menu-category-toggle').click()
    await expect(
      page.locator('.layer-menu-category[data-category="intensity"]'),
    ).toHaveClass(/is-active/)
    await expect(
      page.locator('.layer-menu-category[data-category="storm"]'),
    ).not.toHaveClass(/is-active/)
    await expect(
      page.locator('.layer-menu-category[data-category="intensity"] .layer-menu-group'),
    ).toHaveCount(6)

    // A phone has no hover, so the info button pins the same sentence to the bottom.
    const selectedBefore = await picker.getAttribute('data-field')
    const info = page.locator('.layer-menu-item[data-field="t850"] + .layer-menu-info')
    await expect(info).toBeVisible()
    const bodyHeightBefore = (await body.boundingBox())!.height
    await info.click()
    const description = page.locator('.layer-menu-description')
    await expect(description).toBeVisible()
    await expect(description.locator('.layer-menu-description-name')).toHaveText('850 hPa')
    await expect(description.locator('.layer-menu-description-text')).toContainText(
      'Air temperature at 850 hPa',
    )
    await expect(info).toHaveAttribute('aria-expanded', 'true')
    // Tapping info is not choosing the layer: the menu stays open and the selection
    // is unchanged.
    await expect(menu).toBeVisible()
    await expect(picker).toHaveAttribute('aria-expanded', 'true')
    expect(await picker.getAttribute('data-field')).toBe(selectedBefore)

    // The panel takes its height from the scroll container, so the list shrinks rather
    // than the panel being pushed off the popup.
    const bodyHeightOpen = (await body.boundingBox())!.height
    expect(bodyHeightOpen).toBeLessThan(bodyHeightBefore - 40)

    // It stays pinned while the list underneath scrolls.
    const descriptionBox = await description.boundingBox()
    await body.evaluate((element) => {
      element.scrollTop += 120
    })
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    const descriptionBoxAfterScroll = await description.boundingBox()
    expect(
      Math.abs(descriptionBoxAfterScroll!.y - descriptionBox!.y),
    ).toBeLessThanOrEqual(1)

    await page.getByRole('button', { name: 'Close layer description' }).click()
    await expect(description).toHaveCount(0)
    const bodyHeightClosed = (await body.boundingBox())!.height
    expect(bodyHeightClosed).toBeGreaterThan(bodyHeightOpen + 20)

    // On a phone the menu is a sheet spanning the gutters rather than a narrow bubble
    // attached to the layer name, which gives the layer labels room to breathe.
    const pickerBox = await picker.boundingBox()
    const menuBox = await menu.boundingBox()
    expect(pickerBox).not.toBeNull()
    expect(menuBox).not.toBeNull()
    expect(menuBox!.x).toBeCloseTo(12, 0)
    expect(menuBox!.width).toBeCloseTo(320 - 24, 0)
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(320 - 12 + 1)

    // The group labels were too small to scan. Twelve pixels is now the same step as the
    // item text, so they read as headings rather than footnotes.
    await expect(
      page.locator('.layer-menu-category.is-active .layer-menu-heading').first(),
    ).toHaveCSS('font-size', '12px')
    await expect(
      page.locator('.layer-menu-category.is-active .layer-menu-heading').first(),
    ).toHaveCSS('color', 'rgb(19, 87, 99)')

    // Search replaces the accordion with the same cross-category result view.
    const search = page.getByRole('searchbox', { name: 'Search layers' })
    await search.fill('radar')
    await expect(page.locator('.layer-menu-category')).toHaveCount(0)
    await expect(page.locator('.layer-menu-search-category')).toHaveCount(1)
    await expect(page.locator('.layer-menu-search-heading')).toContainText('Observations')
  })
})

test.describe('the probe', () => {
  // The probe used to answer one question -- how strong is the wind here -- whichever
  // layer was on the map. The number was never wrong; it was about a different field than
  // the one under the cursor, which teaches a reader not to trust a popup.
  test('reads the layer under the pointer, follows the map, and can be dragged or closed', async ({
    page,
    served,
  }) => {
    await page.goto('/?probe=1')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect(legendUnit(page)).toContainText('mm')

    await test.step('reports the layer the reader clicked, not the wind', async () => {
      await page.mouse.click(700, 450)

      // The layer name is in the flag, because a number without it is unreadable.
      const card = page.locator('.map-callout-card')
      const flag = page.locator('.map-callout')
      await expect(card).toBeVisible()
      await expect(flag.locator('.map-callout-layer')).not.toBeEmpty()
      await expect(card.locator('.map-callout-unit')).toHaveText('mm')
      await expect(card.locator('.map-callout-value')).toHaveText(/\d/)

      // A white dot on the clicked pixel, a thicker vertical line, and the card above
      // it: the flag reads one way everywhere, so the reader is not left to connect the
      // number to the place.
      const dot = await page.locator('.map-callout-dot').boundingBox()
      expect(Math.round(dot!.x + dot!.width / 2)).toBe(700)
      expect(Math.round(dot!.y + dot!.height / 2)).toBe(450)
      const line = await page.locator('.map-callout-flagline').boundingBox()
      expect(line!.width).toBeGreaterThanOrEqual(3)
      expect(Math.round(line!.x + line!.width / 2)).toBe(700)
      // The layer name sits outside and above the white rectangle, on the map itself --
      // with the halo that keeps it legible there -- rather than inside the card.
      const label = await page.locator('.map-callout-layer').boundingBox()
      const cardBox = await card.boundingBox()
      expect(label!.y + label!.height).toBeLessThanOrEqual(cardBox!.y + 1)
    })

    await test.step('follows the map when it moves', async () => {
      // The dot is placed in screen pixels at click time. Any pan, zoom or rotation after
      // that would leave it pointing at empty water while the reading describes the place
      // it used to be on -- so the anchor is geographic and the pixels follow it, not the
      // other way round.
      const dotBefore = await page.locator('.map-callout-dot').boundingBox()
      const startX = dotBefore!.x + dotBefore!.width / 2
      const startY = dotBefore!.y + dotBefore!.height / 2

      await page.evaluate(() => {
        const probe = (window as never as {
          __knowindMap?: { panBy: (offset: [number, number], options?: object) => void }
        }).__knowindMap
        // Without animation: deterministic, and the flag must track a stepped move exactly
        // the same way it tracks an animated one.
        probe?.panBy([120, -40], { animate: false })
      })
      // A geo-anchored point moves opposite the camera: the camera went (+120, -40), so the
      // dot goes (-120, +40). A screen-frozen dot would not have moved at all, which is the
      // defect this pins.
      await expect
        .poll(async () => {
          const dot = await page.locator('.map-callout-dot').boundingBox()
          if (!dot) return null
          return {
            x: Math.round(dot.x + dot.width / 2),
            y: Math.round(dot.y + dot.height / 2),
          }
        })
        .toEqual({ x: Math.round(startX - 120), y: Math.round(startY + 40) })
      // Still open with a reading. Following the map is not a reason to dismiss.
      await expect(page.locator('.map-callout-card')).toBeVisible()
    })

    await test.step('dragging the flag moves the reading with it', async () => {
      const card = page.locator('.map-callout-card')
      // Drag by the card body, not the close button: the button closes, the body moves.
      const box = await card.boundingBox()
      const fromX = box!.x + box!.width / 2
      const fromY = box!.y + box!.height / 2
      const dotBefore = await page.locator('.map-callout-dot').boundingBox()
      const dotStartX = dotBefore!.x + dotBefore!.width / 2
      const dotStartY = dotBefore!.y + dotBefore!.height / 2
      const shiftX = 160
      const shiftY = 80
      await page.mouse.move(fromX, fromY)
      await page.mouse.down()
      await page.mouse.move(fromX + shiftX, fromY + shiftY, { steps: 12 })
      await page.mouse.up()

      // The dot translates with the pointer rather than jumping to it, so the cursor stays
      // where it was grabbed inside the card -- and the figure is read at the dot, which is
      // what moved, rather than at the cursor.
      const dot = await page.locator('.map-callout-dot').boundingBox()
      expect(Math.abs(dot!.x + dot!.width / 2 - (dotStartX + shiftX))).toBeLessThan(8)
      expect(Math.abs(dot!.y + dot!.height / 2 - (dotStartY + shiftY))).toBeLessThan(8)
      // Still open, still a reading. A drag that dismissed the flag would make every
      // small move a close.
      await expect(page.locator('.map-callout-card')).toBeVisible()
      await expect(card.locator('.map-callout-value')).not.toBeEmpty()
    })

    await test.step('the close button dismisses the flag', async () => {
      await page.locator('.map-callout-close').click()
      await expect(page.locator('.map-callout-card')).toHaveCount(0)
    })
  })

  test('a shear layer reports shear, and the wind layer reports its speed', async ({
    page,
    served,
  }) => {
    // The figure follows the layer: shear reports the shear field's value in its own
    // units, not the wind speed at the same pixel. The unit is the assertion that matters
    // here -- a shear figure in km/h would be wind speed wearing the wrong label.
    await page.goto('/')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption(SHEAR_FIELD)
    await page.mouse.click(700, 450)
    const card = page.locator('.map-callout-card')
    await expect(card).toBeVisible()
    // The fixture declares this unit string, and the legend shows the same one: the probe
    // mirrors the palette rather than translating it, so the two cannot disagree.
    await expect(card.locator('.map-callout-unit')).toHaveText('m s-1')
    await expect(card.locator('.map-callout-value')).toHaveText(/\d/)

    // The wind layer reports its speed: the magnitude the particles are advected by, in
    // the layer's own km/h. Direction lives in the animation rather than in a number that
    // would pretend one scalar is the whole vector -- but speed alone is what the layer is
    // titled, and a flag without a figure answers nothing.
    //
    // The palette key, not the field name -- the select is keyed on the former.
    await page.locator('#map-layer-select').selectOption('wind')
    await page.mouse.click(700, 450)
    await expect(card).toBeVisible()
    await expect(card.locator('.map-callout-unit')).toHaveText('km/h')
    await expect(card.locator('.map-callout-value')).toHaveText(/\d/)
    // And the position stays at the foot of the card, so the reading is pinned to a place.
    await expect(card.locator('.map-callout-coords')).toContainText('°N')
    await expect(card.locator('.map-callout-coords')).toContainText('°E')
  })
})

test.describe('the timeline', () => {
  test('shows an absolute local time and calls step zero the run time', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)

    // The permanent "+24h · 24 Sep, 08:00 GMT+8" label is gone: the playhead is the
    // control, and the clock is what the pointer readout is for. The readout is just the
    // time now; the date lives under the bar.
    const opening = await currentOffset(page)
    expect(opening).toBeGreaterThan(0)

    await page.getByLabel('Six hours earlier').click()
    await expect.poll(() => currentOffset(page)).toBeLessThan(opening)

    const line = await page.locator('input.timeline-range').boundingBox()
    if (!line) throw new Error('no timeline')
    await page.mouse.move(line.x + line.width * 0.5, line.y + line.height / 2)
    await expect(page.locator('.timeline-hover-readout')).toHaveText(/^\d{2}:\d{2}$/)

    // Step back to the analysis, the run's own starting point. "+0h" reads as a lead time
    // of nothing and "Now" claims the frame is current, which at the start of a run it is
    // not; the slider's own value of zero says it without either.
    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect(page.locator('.legend-gradient')).toBeVisible()
    const earlier = page.getByLabel('Six hours earlier')
    for (let step = 0; step < 5; step += 1) {
      if (await earlier.isDisabled()) break
      const before = await currentOffset(page)
      await earlier.click()
      await expect.poll(() => currentOffset(page)).not.toBe(before)
    }
    expect(await currentOffset(page)).toBe(0)
  })

  test('opens the playhead at the clock, and keeps it there when a layer changes', async ({
    page,
    served,
  }) => {
    // The fixture run is fixed in 2026. Moving the browser clock inside it makes the
    // opening position deterministic: 09:30Z is halfway between the +6h and +12h steps and
    // 17:30 in Hong Kong, so the playhead is on neither step.
    await page.clock.setFixedTime(new Date('2026-01-01T09:30:00Z'))
    await page.goto('/')
    await waitForOpen(page, served)

    await expect.poll(() => currentOffset(page)).toBeCloseTo(9.5, 1)
    await expect(page.locator('.timeline-current .timeline-time-pill')).toHaveText('17:30')

    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect.poll(() => served.forField(WINDOW_FIELD).length).toBeGreaterThan(0)
    // Choosing a layer is not a time control: it loads the nearest published frame and
    // leaves the playhead where the reader was.
    await expect.poll(() => currentOffset(page)).toBeCloseTo(9.5, 1)
  })
})

test.describe('a continuous timeline', () => {
  // The run publishes 6-hour steps, but the wind has always been sampled at the exact
  // offset every frame and the heat map has always blended the two frames either side.
  // The slider was the only thing insisting on the steps. Assertions are about *between*
  // steps rather than about absolute hours, so they hold for any run length.
  const strip = (page: import('@playwright/test').Page) => page.locator('.timeline-hit')

  test('reads, commits and scrubs a position between the steps', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)

    const box = await (await strip(page)).boundingBox()
    if (!box) throw new Error('no timeline')
    const line = await page.locator('input.timeline-range').boundingBox()
    if (!line) throw new Error('no timeline line')
    const y = line.y + line.height / 2

    await test.step('says what is under the pointer before it is committed to', async () => {
      const open = await currentOffset(page)
      await page.mouse.move(box.x + box.width * 0.7, y - 8)
      const readout = page.locator('.timeline-hover-readout')
      await expect(readout).toBeVisible()
      await expect(readout).toHaveText(/^\d{2}:\d{2}$/)
      // Hovering is not moving: the playhead has not followed the pointer yet.
      await expect.poll(() => currentOffset(page)).toBe(open)

      // The readout names the time a click there lands on. After the click the permanent
      // playhead pill should say the same clock, because both are read from the same offset.
      const hovered = await readout.innerText()
      await page.mouse.click(box.x + box.width * 0.7, y - 8)
      await expect.poll(() => currentOffset(page), { timeout: 20000 }).not.toBe(open)
      await expect(page.locator('.timeline-current .timeline-time-pill')).toHaveText(hovered)
    })

    await test.step('puts the playhead between the steps rather than on the nearest one', async () => {
      // The pointer does not have to be on the line: a strip 24px tall straddles it,
      // because a 5px box demanded the pointer sit within five pixels of a 1px line.
      await page.mouse.click(box.x + box.width * 0.3125, y - 10)
      // A fractional value means it is not sitting on a six-hour step, which is the whole
      // point of the track being continuous.
      await expect
        .poll(async () => {
          const landed = await currentOffset(page)
          return {
            fractional: !Number.isInteger(landed),
            offStep: landed % 6 !== 0,
          }
        })
        .toEqual({ fractional: true, offStep: true })

      // And the map draws that position rather than refusing it.
      await expect(page.locator('.legend-gradient')).toBeVisible()
      await expect(page.locator('.layer-status')).toHaveCount(0)
    })

    await test.step('scrubs when the pointer is dragged across it', async () => {
      await page.mouse.move(box.x + box.width * 0.3, y)
      await page.mouse.down()
      for (const fraction of [0.4, 0.5, 0.62]) {
        await page.mouse.move(box.x + box.width * fraction, y)
        await page.waitForTimeout(600)
      }
      await page.mouse.up()
      expect(await currentOffset(page)).toBeGreaterThan(0)
      await expect(page.locator('.legend-gradient')).toBeVisible()
    })

    await test.step('takes the readout away when the pointer leaves', async () => {
      await page.mouse.move(box.x + box.width * 0.5, line.y + line.height / 2)
      await expect(page.locator('.timeline-hover-readout')).toBeVisible()
      await page.mouse.move(640, 300)
      await expect(page.locator('.timeline-hover-readout')).toHaveCount(0)
    })
  })
})
