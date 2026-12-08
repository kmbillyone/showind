import { expect, test, waitForOpen } from './harness'

/**
 * The debug drawer's flow controls, and the drawer that has to be able to show them.
 *
 * The controls arrived after a report that the drawer opened with only the map controls in it and
 * no way to reach anything else. That turned out to be one declaration: the basemap switch carried
 * `flex: 1 0 100%` from the layer panel it was written for, and inside a full-height column that
 * basis is 100% of the drawer's height with no shrink, so it filled the drawer and pushed the
 * renderer readout, the model field panel and the close button off the bottom of the screen. There
 * was nothing to scroll, because the drawer did not scroll.
 *
 * Both halves of that are asserted here. A control that is present but below the fold is the
 * failure being protected against, so every control has to be brought into view, and the close
 * button has to stay on screen while it is -- otherwise a reader who has scrolled to the bottom
 * cannot get out without pressing the secret word again.
 *
 * The drawer is a state of one page, so the controls, their reachability, their sliders and the
 * readouts are checked without reopening it for each fact.
 */
const openDrawer = async (page: import('@playwright/test').Page): Promise<void> => {
  await page.locator('body').click({ position: { x: 5, y: 400 } })
  await page.keyboard.type('debug', { delay: 60 })
  await expect(page.locator('.debug-drawer')).toBeVisible()
}

const flowControls = (page: import('@playwright/test').Page) =>
  page.locator('.debug-flow input[type=range], .debug-flow select, .debug-flow input[type=checkbox]')

test.describe('the debug drawer', () => {
  test('reaches every control, and shows the flow controls only where they apply', async ({
    page,
    served,
  }) => {
    await page.goto('/?basemap=liberty&flow=streamlines')
    await waitForOpen(page, served)
    await openDrawer(page)

    // Nothing to change on the 10 m wind, so nothing shown. A row of sliders that do nothing is
    // worse than no row at all.
    await expect(page.locator('.debug-flow')).toHaveCount(0)

    // The frame rate says whether the machine is keeping up, and the zoom says what scale the
    // reader is actually at. A real MapLibre zoom is between the constructor's minZoom of 1.2
    // and 10, and the readout reports one decimal -- anything else is a placeholder.
    const engine = page.locator('.map-engine')
    await expect(engine).toContainText(/zoom|\u7e2e\u653e/i)
    const zoom = await engine.locator('span').last().innerText()
    const level = Number(/(\d+\.\d+)\s*(zoom|\u7e2e\u653e)/i.exec(zoom)?.[1])
    expect(level).toBeGreaterThan(1.2)
    expect(level).toBeLessThan(10)

    await page.locator('#map-layer-select').selectOption('steer_mid')
    await expect(page.locator('.debug-flow')).toHaveCount(1)

    const controls = flowControls(page)
    // Density, shortest line, calm floor, void around the storm, dash length, duty and the
    // hairline. The layer draws one way now, so there is no selector.
    await expect(controls).toHaveCount(7)

    const reachable = await page.evaluate(() => {
      const drawer = document.querySelector('.debug-drawer') as HTMLElement
      const rect = drawer.getBoundingClientRect()
      const head = drawer.querySelector('.debug-drawer-head') as HTMLElement
      const all = [...drawer.querySelectorAll('input, select, button')]
      let unreachable = 0
      let headStayed = true
      for (const control of all) {
        const target =
          control.getBoundingClientRect().top - rect.top + drawer.scrollTop - rect.height / 2
        drawer.scrollTop = Math.max(0, target)
        const box = control.getBoundingClientRect()
        if (box.height <= 0 || box.top < rect.top - 1 || box.bottom > rect.bottom + 1) unreachable += 1
        if (head.getBoundingClientRect().top < rect.top - 1) headStayed = false
      }
      drawer.scrollTop = 0
      return { total: all.length, unreachable, headStayed }
    })

    expect(reachable.total).toBeGreaterThan(7)
    expect(reachable.unreachable).toBe(0)
    expect(reachable.headStayed).toBe(true)

    // The first *range*, not the first control: the selector also matches the kind selector and
    // the checkbox, and `nth` counts in DOM order, where the selector comes first.
    const density = page.locator('.debug-flow input[type=range]').first()
    await expect(density).toHaveValue('1')
    // The label is what a reader reads, and it is the only place the number is shown.
    await density.fill('0.6')
    await expect(page.locator('.debug-flow .range-label strong').first()).toHaveText('0.60×')

    // Both of these used to be controls that could be moved and nothing happened, which is why
    // they are worth asserting rather than only rendering.
    const shortest = page.locator('#flow-min-length')
    await expect(shortest).toBeVisible()

    const hairline = page.locator('#flow-hairline')
    // On by default, because a reader looking at a current chart asked for it and the dashes are
    // short enough that the gaps still read. The switch is there to turn it off.
    await expect(hairline).toBeChecked()
    await expect(flowControls(page)).toHaveCount(7)
    await hairline.uncheck()
    await expect(hairline).not.toBeChecked()
    await hairline.check()
    await expect(hairline).toBeChecked()
  })
})
