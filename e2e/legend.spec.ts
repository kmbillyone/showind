import { expect, test, waitForOpen } from './harness'

test.describe('the colour legend', () => {
  test('is a minimal vertical scale above the timeline, low at the top', async ({ page, served }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    await waitForOpen(page, served)

    const geometry = await page.evaluate(() => {
      const rect = (selector: string) => {
        const element = document.querySelector(selector)
        if (!element) return null
        const box = element.getBoundingClientRect()
        return {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          right: box.right,
          bottom: box.bottom,
        }
      }
      const legend = document.querySelector('.map-legend') as HTMLElement | null
      const unit = document.querySelector('.legend-unit') as HTMLElement | null
      const gradient = document.querySelector('.legend-gradient') as HTMLElement | null
      const vertical = document.querySelector('.legend-vertical') as HTMLElement | null
      const head = document.querySelector('.legend-head') as HTMLElement | null
      const foot = document.querySelector('.legend-foot') as HTMLElement | null
      if (!legend || !unit || !gradient || !vertical || !head || !foot) return null
      const labels = [...document.querySelectorAll<HTMLElement>('.legend-labels span')].map(
        (element) => {
          const box = element.getBoundingClientRect()
          return {
            text: element.textContent ?? '',
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
            color: getComputedStyle(element).color,
            fontSize: getComputedStyle(element).fontSize,
            textShadow: getComputedStyle(element).textShadow,
          }
        },
      )
      return {
        legend: rect('.map-legend'),
        vertical: rect('.legend-vertical'),
        opacity: getComputedStyle(vertical).opacity,
        paddingTop: getComputedStyle(vertical).paddingTop,
        paddingBottom: getComputedStyle(vertical).paddingBottom,
        head: rect('.legend-head'),
        foot: rect('.legend-foot'),
        unit: rect('.legend-unit'),
        gradient: rect('.legend-gradient'),
        timeline: rect('.timeline-bar'),
        background: getComputedStyle(legend).backgroundColor,
        border: getComputedStyle(legend).borderTopWidth,
        shadow: getComputedStyle(legend).boxShadow,
        headBackground: getComputedStyle(head).backgroundColor,
        footBackground: getComputedStyle(foot).backgroundColor,
        unitBackground: getComputedStyle(unit).backgroundColor,
        gradientImage: getComputedStyle(gradient).backgroundImage,
        labels,
      }
    })

    expect(geometry).not.toBeNull()
    const value = geometry!
    expect(value.legend).not.toBeNull()
    expect(value.head).not.toBeNull()
    expect(value.unit).not.toBeNull()
    expect(value.gradient).not.toBeNull()
    expect(value.foot).not.toBeNull()
    expect(value.timeline).not.toBeNull()

    // The scale is a tall, narrow vertical bar: about half the window high and a small
    // fraction of its width, with type large enough to read against the colours.
    expect(value.legend!.height).toBeGreaterThan(800 * 0.4)
    expect(value.legend!.width).toBeLessThan(40)
    expect(value.legend!.width).toBeLessThan(value.legend!.height)
    expect(value.unit!.y).toBeLessThan(value.gradient!.y)
    expect(value.legend!.bottom).toBeLessThanOrEqual(value.timeline!.y)

    // The coloured caps, not transparent padding, now clear the unit above and the
    // timeline below. The foot is deeper than the head: the highest number is clamped
    // just inside the bar, and the extra pixels keep it off the timeline.
    expect(value.opacity).toBe('0.9')
    expect(value.paddingTop).toBe('0px')
    expect(value.paddingBottom).toBe('0px')
    expect(value.head!.height).toBe(8)
    expect(value.foot!.height).toBe(14)
    expect(value.head!.y).toBeCloseTo(value.vertical!.y, 1)
    expect(value.head!.width).toBe(value.vertical!.width)
    expect(value.unit!.y).toBeCloseTo(value.head!.bottom, 1)
    expect(value.gradient!.y).toBeCloseTo(value.unit!.bottom, 1)
    expect(value.foot!.y).toBeCloseTo(value.gradient!.bottom, 1)
    expect(value.foot!.width).toBe(value.vertical!.width)
    expect(value.foot!.bottom).toBeCloseTo(value.vertical!.bottom, 1)

    // Minimal: no plate, border or shadow behind it.
    expect(value.background).toBe('rgba(0, 0, 0, 0)')
    expect(value.border).toBe('0px')
    expect(value.shadow).toBe('none')

    // The head and unit carry the low end of the ramp; the foot carries the high end.
    // The numbers are white on the colours.
    const colours = value.gradientImage.match(/rgba?\([^)]*\)/g) ?? []
    expect(colours.length).toBeGreaterThan(0)
    expect(value.headBackground).toBe(colours[0])
    expect(value.unitBackground).toBe(colours[0])
    expect(value.footBackground).toBe(colours[colours.length - 1])
    expect(value.labels.map((label) => label.text)).toEqual(['15', '30', '41', '63', '88', '118', '150'])
    for (const label of value.labels) {
      expect(label.color).toBe('rgb(255, 255, 255)')
      expect(label.fontSize).toBe('11px')
      // A tight black edge as well as the halo: a yellow or orange band gave white type
      // almost no contrast of its own.
      expect(label.textShadow).toContain('rgba(0, 0, 0, 0.95)')
      // Sub-pixel tolerance: the line box can round a fraction past the colour edge.
      expect(label.x).toBeGreaterThanOrEqual(value.gradient!.x - 1.5)
      expect(label.x + label.width).toBeLessThanOrEqual(value.gradient!.right + 1.5)
      expect(label.y).toBeGreaterThanOrEqual(value.gradient!.y - 1.5)
      expect(label.y + label.height).toBeLessThanOrEqual(value.gradient!.bottom + 1.5)
    }
    for (let index = 1; index < value.labels.length; index += 1) {
      expect(value.labels[index].y).toBeGreaterThan(value.labels[index - 1].y)
    }
  })

  test('names the HKO wind categories beside the matching ticks on hover', async ({ page, served }) => {
    await page.goto('/?lang=zh-Hant&basemap=liberty')
    await waitForOpen(page, served)

    const categories = page.locator('.legend-category')
    await expect(categories).toHaveCount(4)
    await expect(page.locator('.legend-categories')).toHaveCSS('opacity', '0')

    await page.locator('.legend-vertical').hover()
    await expect(page.locator('.legend-categories')).toHaveCSS('opacity', '1')
    expect(await categories.allTextContents()).toEqual([
      '強風 (41)',
      '烈風 (63)',
      '暴風 (88)',
      '颶風 (118)',
    ])

    // Black on the field, held by the title row's white halo.
    await expect(categories.first()).toHaveCSS('color', 'rgb(11, 13, 16)')
    const shadow = await categories.first().evaluate(
      (element) => getComputedStyle(element).textShadow,
    )
    expect(shadow).toContain('rgba(255, 255, 255')

    // To the right of the bar, not on top of it.
    const bar = await page.locator('.legend-gradient').boundingBox()
    const first = await categories.first().boundingBox()
    expect(bar).not.toBeNull()
    expect(first).not.toBeNull()
    expect(first!.x).toBeGreaterThanOrEqual(bar!.x + bar!.width)
  })

  test('puts each layer on its own scale and unit', async ({ page, served }) => {
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)

    await test.step('cloud is a masked grey-blue layer without a bottom threshold', async () => {
      // Cloud is a masked layer: its legend starts at the mask threshold (10%), so the
      // lowest label is the threshold itself. The underline there marks the start of the
      // bar, not anything the reader can act on.
      await page.locator('#map-layer-select').selectOption('tcc')
      const labels = page.locator('.legend-labels span')
      await expect(labels.first()).toHaveText('10')
      await expect(labels.first()).not.toHaveClass(/is-threshold/)
      await expect(page.locator('.legend-labels span.is-threshold')).toHaveCount(0)
      // Every legend has the same coloured cap structure, including this masked one:
      // the transparent low end sits on the white backing, and the high end is a solid
      // foot below the ramp.
      await expect(page.locator('.legend-head')).toHaveCount(1)
      await expect(page.locator('.legend-foot')).toHaveCount(1)
      await expect(page.locator('.legend-vertical')).toHaveCSS('padding-top', '0px')
      await expect(page.locator('.legend-vertical')).toHaveCSS('padding-bottom', '0px')
      // Cloud is deliberately grey-blue rather than the yellow-to-red sequential ramp:
      // it should not read as another rainfall or wind layer.
      const gradient = await page.locator('.legend-gradient').evaluate(
        (element) => getComputedStyle(element).backgroundImage,
      )
      expect(gradient).toContain('rgb(184, 199, 210)')
      expect(gradient).toContain('rgb(30, 38, 48)')
    })

    await test.step('rain is on a millimetre scale', async () => {
      await page.locator('#map-layer-select').selectOption('tp6h')
      await expect(page.locator('.legend-unit')).toHaveText('mm')
      const labels = await page.locator('.legend-labels span').allTextContents()
      expect(labels).toContain('1')
      expect(labels).toContain('25')
      expect(labels).toContain('50')
      expect(labels).toContain('100')
    })

    await test.step('total column water is in millimetres', async () => {
      await page.locator('#map-layer-select').selectOption('tcw')
      await expect(page.locator('.legend-unit')).toHaveText('mm')
      await expect(page.locator('.legend-labels span')).toHaveText(['0', '40', '80'])
    })

    await test.step('temperature is labelled at its colour boundaries', async () => {
      await page.locator('#map-layer-select').selectOption('t850')
      await expect(page.locator('.legend-unit')).toHaveText('°C')
      const labels = await page.locator('.legend-labels span').allTextContents()
      expect(labels.length).toBeGreaterThanOrEqual(5)
      expect(labels[0]).toBe('-33')
      expect(labels[labels.length - 1]).toBe('27')
    })

    await test.step('vertical motion names ascent and subsidence', async () => {
      await page.locator('#map-layer-select').selectOption('w850')
      await expect(page.locator('.legend-unit')).toHaveText('Pa/s')
      await expect(page.locator('.legend-labels span')).toHaveText(['-2', '-1', '0', '1', '2'])
      await page.locator('.legend-vertical').hover()
      await expect(page.locator('.legend-categories')).toHaveCSS('opacity', '1')
      expect(await page.locator('.legend-category').allTextContents()).toEqual([
        '-1: Ascent',
        '1: Subsidence',
      ])
    })

    await test.step('pressure draws 4 hPa isobars and H/L centres', async () => {
      await page.locator('#map-layer-select').selectOption('msl')
      await expect(page.locator('.legend-unit')).toHaveText('hPa')
      await expect(page.locator('.legend-labels span')).toHaveText([
        '930', '960', '990', '1010', '1030',
      ])
      const stage = page.locator('.map-stage')
      await expect(stage).toHaveAttribute('data-contour-source', 'published')
      await expect
        .poll(async () => Number((await stage.getAttribute('data-pressure-contour-count')) ?? 0), {
          timeout: 15_000,
        })
        .toBeGreaterThan(0)
      await expect
        .poll(async () => Number((await stage.getAttribute('data-pressure-centre-count')) ?? 0))
        .toBeGreaterThan(0)
      const levels = ((await stage.getAttribute('data-pressure-contour-levels')) ?? '')
        .split(' ')
        .map(Number)
        .filter((value) => Number.isFinite(value))
      for (const level of levels) {
        expect(level).toBeGreaterThanOrEqual(900)
        expect(level).toBeLessThanOrEqual(1030)
        expect((level - 900) % 4).toBe(0)
      }
    })
  })

  test('puts the height layers on a fixed anomaly scale and draws their contours and troughs', async ({
    page,
    served,
  }) => {
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)
    // The fixture publishes 500 hPa as a narrow ridge ribbon. The app overrides that with
    // the product's fixed anomaly scale: teal troughs, red ridges, and a transparent band
    // at the zonal mean. Both ends are real colours, but the middle is the map.
    await page.locator('#map-layer-select').selectOption('gh500')
    const vertical = page.locator('.legend-vertical')
    await expect(vertical).toHaveClass(/is-transparent-middle/)
    await expect(vertical).not.toHaveClass(/is-transparent-low/)
    await expect(page.locator('.legend-unit')).toHaveText('Δgpm')
    await expect(page.locator('.legend-labels span')).toHaveText([
      '-300',
      '-150',
      '0',
      '60',
      '120',
    ])

    const value = await page.evaluate(() => {
      const unit = document.querySelector('.legend-unit') as HTMLElement | null
      const gradient = document.querySelector('.legend-gradient') as HTMLElement | null
      const bar = document.querySelector('.legend-vertical') as HTMLElement | null
      const head = document.querySelector('.legend-head') as HTMLElement | null
      const foot = document.querySelector('.legend-foot') as HTMLElement | null
      if (!unit || !gradient || !bar) return null
      const style = getComputedStyle(bar)
      return {
        unitBackground: getComputedStyle(unit).backgroundColor,
        headBackground: head ? getComputedStyle(head).backgroundColor : null,
        gradientImage: getComputedStyle(gradient).backgroundImage,
        gradientBackground: getComputedStyle(gradient).backgroundColor,
        paddingBottom: style.paddingBottom,
        head: head !== null,
        foot: foot !== null,
      }
    })
    expect(value).not.toBeNull()

    // Deep teal for a trough, deep red for a ridge, and the unit header is the same teal
    // as the first pixel of the bar.
    expect(value!.unitBackground).toBe('rgb(0, 80, 95)')
    expect(value!.gradientImage).toContain('0, 80, 95')
    expect(value!.gradientImage).toContain('110, 10, 25')
    // The transparent band sits at zero anomaly, which is 300/420 of the way down this
    // asymmetric scale. The browser may serialize the zero alpha as 0 or 0.000.
    expect(value!.gradientImage).toContain('247, 247, 247')
    expect(value!.gradientImage).toMatch(/0(?:\.0+)?\) 71/)
    // The empty band is backed by white, not by whatever happens to be under the map.
    expect(value!.gradientBackground).toBe('rgb(255, 255, 255)')
    // The high colour is carried into the foot of the bar, so the outlined block does not
    // end in an empty strip below the last label; the low colour is carried into the head
    // above the unit.
    expect(value!.paddingBottom).toBe('0px')
    expect(value!.head).toBe(true)
    expect(value!.headBackground).toBe(value!.unitBackground)
    expect(value!.foot).toBe(true)

    // The same layer draws labelled fixed-interval contours and the 5880 gpm ridge.
    const stage = page.locator('.map-stage')
    await expect(stage).toHaveAttribute('data-contour-source', 'published')
    await expect
      .poll(async () => Number((await stage.getAttribute('data-height-contour-count')) ?? 0), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0)
    await expect
      .poll(async () => Number((await stage.getAttribute('data-height-ridge-count')) ?? 0))
      .toBeGreaterThan(0)

    const levels = ((await stage.getAttribute('data-height-contour-levels')) ?? '')
      .split(' ')
      .map(Number)
      .filter((value) => Number.isFinite(value))
    expect(levels).toContain(5880)
    // The interval is fixed with the scale: every level is a 40 gpm step inside the
    // product's 4850–5950 gpm range, whatever the hour's own minimum happens to be.
    for (const level of levels) {
      expect(level).toBeGreaterThanOrEqual(4850)
      expect(level).toBeLessThanOrEqual(5950)
      expect(level % 40).toBe(0)
    }

    // The trough axis belongs only to the westerly-trough levels.
    await expect
      .poll(async () => Number((await stage.getAttribute('data-trough-count')) ?? 0))
      .toBeGreaterThan(0)

    await page.locator('#map-layer-select').selectOption('gh700')
    await expect(stage).toHaveAttribute('data-trough-count', '0')

    await page.locator('#map-layer-select').selectOption('gh300')
    await expect
      .poll(async () => Number((await stage.getAttribute('data-trough-count')) ?? 0))
      .toBeGreaterThan(0)
  })

  test('hangs under the title controls at the right edge on a phone', async ({ page, served }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)
    const topWithCard = await page
      .locator('.map-legend--ramp')
      .evaluate((element) => Math.round(element.getBoundingClientRect().top))

    // Closing the card puts the storm picker back in the column, so all three controls
    // are on screen at once.
    await page.locator('.cyclone-close').click()
    await expect(page.locator('.storm-picker-button')).toBeVisible()

    const geometry = await page.evaluate(() => {
      const rect = (selector: string) => {
        const element = document.querySelector(selector)
        if (!element) return null
        const box = element.getBoundingClientRect()
        return {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          right: box.right,
          bottom: box.bottom,
        }
      }
      const head = document.querySelector('.legend-head') as HTMLElement | null
      const unit = document.querySelector('.legend-unit') as HTMLElement | null
      const gradient = document.querySelector('.legend-gradient') as HTMLElement | null
      const foot = document.querySelector('.legend-foot') as HTMLElement | null
      return {
        info: rect('.map-layer-info-help'),
        settings: rect('.map-layer-info-settings'),
        storm: rect('.storm-picker-button'),
        legend: rect('.map-legend--ramp'),
        head: rect('.legend-head'),
        gradient: rect('.legend-gradient'),
        foot: rect('.legend-foot'),
        radii: {
          headTopLeft: head ? getComputedStyle(head).borderTopLeftRadius : null,
          headTopRight: head ? getComputedStyle(head).borderTopRightRadius : null,
          unitTopLeft: unit ? getComputedStyle(unit).borderTopLeftRadius : null,
          unitTopRight: unit ? getComputedStyle(unit).borderTopRightRadius : null,
          gradientBottomLeft: gradient
            ? getComputedStyle(gradient).borderBottomLeftRadius
            : null,
          gradientBottomRight: gradient
            ? getComputedStyle(gradient).borderBottomRightRadius
            : null,
          footBottomLeft: foot ? getComputedStyle(foot).borderBottomLeftRadius : null,
          footBottomRight: foot ? getComputedStyle(foot).borderBottomRightRadius : null,
        },
        width: window.innerWidth,
        height: window.innerHeight,
      }
    })
    expect(geometry.info).not.toBeNull()
    expect(geometry.settings).not.toBeNull()
    expect(geometry.storm).not.toBeNull()
    expect(geometry.legend).not.toBeNull()
    expect(geometry.head).not.toBeNull()
    expect(geometry.gradient).not.toBeNull()
    expect(geometry.foot).not.toBeNull()

    // One column at the right edge: info, then the gear, then the storm picker.
    expect(geometry.settings!.x).toBe(geometry.info!.x)
    expect(geometry.settings!.y).toBeGreaterThanOrEqual(geometry.info!.bottom)
    expect(geometry.storm!.x).toBe(geometry.info!.x)
    expect(geometry.storm!.y).toBeGreaterThanOrEqual(geometry.settings!.bottom)

    // The scale hangs below them, flush with the right edge, and is shorter than it was.
    // Its top is the same with the card open and the storm picker hidden: the third
    // button slot is reserved, so the scale does not jump as the advisory opens.
    expect(geometry.legend!.y).toBe(topWithCard)
    expect(geometry.legend!.y).toBeGreaterThanOrEqual(geometry.storm!.bottom)
    expect(geometry.legend!.right).toBe(geometry.width)
    expect(geometry.legend!.height).toBeLessThan(geometry.height * 0.4)
    expect(geometry.gradient!.height).toBeLessThan(geometry.height * 0.35)

    // Attached to the right edge: the right corners are square, the left ones are not.
    // The head and foot own the outer corners; the unit and gradient join them squarely.
    expect(geometry.radii.headTopLeft).toBe('4px')
    expect(geometry.radii.headTopRight).toBe('0px')
    expect(geometry.radii.unitTopLeft).toBe('0px')
    expect(geometry.radii.unitTopRight).toBe('0px')
    expect(geometry.radii.gradientBottomLeft).toBe('0px')
    expect(geometry.radii.gradientBottomRight).toBe('0px')
    expect(geometry.radii.footBottomLeft).toBe('4px')
    expect(geometry.radii.footBottomRight).toBe('0px')
  })
})
