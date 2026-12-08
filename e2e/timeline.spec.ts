import { expect, test } from '@playwright/test'

import { serveFixture, waitForOpen } from './harness'

/**
 * The timeline on a narrow screen.
 *
 * The play button drives the scrubber. On a phone it was on a line of its own below it, which
 * separated the control from the thing it controls in the one place on the screen with least
 * room to spend on a row that could have been a column -- and made the row it sits in twice the
 * height it needed for no gain.
 *
 * Measured rather than asserted through a class name, because the failure was never the class
 * name: the rule that put the track on top was doing exactly what it said.
 */

const rowOf = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const button = document.querySelector('.play-button') as HTMLElement | null
    const track = document.querySelector('.timeline-range') as HTMLElement | null
    if (!button || !track) return null
    const b = button.getBoundingClientRect()
    const t = track.getBoundingClientRect()
    return {
      // Vertical centres within half a button height of each other, which is what "the same row"
      // means for two boxes of different heights.
      sameRow: Math.abs(b.top + b.height / 2 - (t.top + t.height / 2)) < b.height / 2,
      buttonIsLeft: b.right <= t.left + 2,
      overlapsNothing: t.right <= window.innerWidth + 1 && b.left >= 0,
      trackWidth: Math.round(t.width),
      buttonVisible: b.width > 0 && b.height > 0,
    }
  })

const WIDTHS = [
  // The narrowest phone still in use, the common one, and the width at which the narrow
  // layout gives way to the wide one -- where a rule that only applies below the breakpoint
  // has stopped applying and the arrangement must still hold.
  ['the narrowest phone', 320, 640],
  ['a common phone', 390, 844],
  ['the narrow layout’s boundary', 760, 900],
] as const

test('puts the play button left of the timeline at every width', async ({ page }) => {
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty')
  await waitForOpen(page, served)

  for (const [name, width, height] of WIDTHS) {
    await test.step(name, async () => {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(600)

      const row = await rowOf(page)
      expect(row, 'the play button and the timeline should both be on screen').not.toBeNull()
      expect(row?.buttonVisible, 'the play button collapsed rather than moved').toBe(true)
      expect(row?.sameRow, 'the play button is on its own line').toBe(true)
      expect(row?.buttonIsLeft, 'the play button is not to the left of the track').toBe(true)
      expect(row?.overlapsNothing, 'the timeline runs off the edge of the screen').toBe(true)
      // Still a usable scrubber rather than a sliver: the button takes 36 of the row.
      expect(row?.trackWidth ?? 0).toBeGreaterThan(width / 4)
    })
  }
})

/**
 * Hover a given fraction along the usable track and read the time pill.
 *
 * Placed along the usable track rather than along the strip, because that is where a step
 * is: the strip runs half a thumb past both ends, so a pointer near either edge of it is
 * beyond the first or last step and the mapping clamps.
 */
const hoverAt = async (
  page: import('@playwright/test').Page,
  trackFraction: number,
): Promise<string> => {
  const hit = await page.locator('.timeline-hit').boundingBox()
  if (!hit) throw new Error('the timeline has no hit strip')
  const inset = await page.evaluate(() => {
    const strip = document.querySelector('.timeline-hit') as HTMLElement | null
    if (!strip) return 0
    const outer = Number.parseFloat(
      getComputedStyle(strip).getPropertyValue('--timeline-thumb-outer-width'),
    )
    return Number.isFinite(outer) ? outer / 2 : 0
  })
  const x = hit.x + inset + trackFraction * (hit.width - inset * 2)
  await page.mouse.move(x, hit.y + hit.height / 2)
  const readout = page.locator('.timeline-hover-readout')
  await expect(readout).toBeVisible()
  return readout.innerText()
}

test('draws the track, its labels and its play control as one dark band', async ({ page }) => {
  const served = await serveFixture(page)
  await page.goto('/?basemap=liberty')
  await waitForOpen(page, served)
  await page.waitForTimeout(600)

  await test.step('spans the screen width and the bar has visible height', async () => {
    const bar = await page.locator('.timeline-bar').boundingBox()
    const range = await page.locator('.timeline-range').boundingBox()
    const viewport = page.viewportSize()
    expect(bar).not.toBeNull()
    expect(range).not.toBeNull()
    expect(viewport).not.toBeNull()
    expect(bar!.width).toBeGreaterThan(viewport!.width - 40)
    expect(range!.height).toBeGreaterThanOrEqual(12)
  })

  await test.step('labels days and weekdays below the bar, separated', async () => {
    const labels = page.locator('.timeline-label')
    const texts = await labels.allInnerTexts()
    expect(texts.length).toBeGreaterThan(1)
    for (const text of texts) expect(text).toMatch(/^\d{1,2} [A-Z]$/)
    await expect(page.locator('.timeline-label-separator')).toHaveCount(texts.length - 1)

    // The labels are a row under the bar, not the old row above it.
    const range = await page.locator('.timeline-range').boundingBox()
    const first = await labels.first().boundingBox()
    expect(range).not.toBeNull()
    expect(first).not.toBeNull()
    expect(first!.y).toBeGreaterThan(range!.y + range!.height / 2)
  })

  await test.step('shows the time under the pointer the whole way along', async () => {
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const readout = await hoverAt(page, fraction)
      expect(readout, `at ${(fraction * 100).toFixed(0)}% of the track`).toMatch(
        /^\d{2}:\d{2}$/,
      )
    }
  })

  await test.step('the playhead and pointer pills share the same clock style', async () => {
    const current = page.locator('.timeline-current .timeline-time-pill')
    await expect(current).toHaveText(/^\d{2}:\d{2}$/)
    const currentStyle = await current.evaluate((element) => {
      const style = getComputedStyle(element)
      return { color: style.color, background: style.backgroundColor }
    })

    await hoverAt(page, 0.6)
    const hover = page.locator('.timeline-hover-readout')
    await expect(hover).toHaveText(/^\d{2}:\d{2}$/)
    const hoverStyle = await hover.evaluate((element) => {
      const style = getComputedStyle(element)
      return { color: style.color, background: style.backgroundColor }
    })
    expect(hoverStyle).toEqual(currentStyle)
    expect(currentStyle.color).toBe('rgb(11, 13, 16)')
  })

  await test.step('shows the prefetched frames as a more solid stretch of the line', async () => {
    const loaded = page.locator('.timeline-loaded span')
    await expect.poll(() => loaded.count()).toBeGreaterThan(0)
    await expect(loaded.first()).toBeVisible()
    const style = await loaded.first().evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      width: element.getBoundingClientRect().width,
    }))
    // The resident stretch is the same white line at full strength; the track under it is
    // half transparent.
    expect(style.background).toBe('rgba(255, 255, 255, 0.92)')
    expect(style.width).toBeGreaterThan(0)
  })

  await test.step('the play control is a bare white icon and the speed picker is gone', async () => {
    const play = page.locator('.play-button')
    await expect(play).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(play).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(play).toHaveCSS('border-top-width', '0px')
    await expect(page.locator('.speed-control')).toHaveCount(0)
  })

  await test.step('the dark scrim covers the timeline and fades above it', async () => {
    const scrim = page.locator('.timeline-scrim')
    await expect(scrim).toBeVisible()
    const style = await scrim.evaluate((element) => {
      const computed = getComputedStyle(element)
      return {
        position: computed.position,
        bottom: computed.bottom,
        height: Number.parseFloat(computed.height),
        background: computed.backgroundImage,
      }
    })
    expect(style.position).toBe('absolute')
    expect(style.bottom).toBe('0px')
    expect(style.background).toContain('linear-gradient')
    // Dark rather than the old light grey, and a band behind the controls rather than fog.
    // It is a wash now: half transparent at the line, a little deeper at the screen edge,
    // and gone by the top of the band. The old 0.8 band was a plate. The computed style
    // normalises `to top` into a default `to bottom`, so the stops read bottom-first.
    expect(style.background).toContain('rgba(11, 13, 16')
    expect(style.background).toContain('rgba(11, 13, 16, 0.5) 20%')
    expect(style.background).toContain('rgba(11, 13, 16, 0.58) 100%')
    expect(style.height).toBeLessThan(120)
    expect(style.height).toBeGreaterThan(50)

    // The bar sits inside the wash, and the wash still reaches the screen bottom.
    const bar = await page.locator('.timeline-bar').boundingBox()
    const box = await scrim.boundingBox()
    expect(bar).not.toBeNull()
    expect(box).not.toBeNull()
    expect(box!.y).toBeLessThanOrEqual(bar!.y)
    expect(box!.y + box!.height).toBeGreaterThanOrEqual(bar!.y + bar!.height)
  })

  await test.step('the timeline and its labels are white on the dark scrim', async () => {
    await expect(page.locator('.timeline-label').first()).toHaveCSS(
      'color',
      'rgba(255, 255, 255, 0.92)',
    )
    await expect(page.locator('.timeline-label-separator').first()).toHaveCSS(
      'background-color',
      'rgba(255, 255, 255, 0.35)',
    )

    // Chromium does not expose the author style of this shadow pseudo-element through
    // getComputedStyle, so read the declared rule instead: the line is white, not ink.
    const track = await page.evaluate(() => {
      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList
        try {
          rules = sheet.cssRules
        } catch {
          continue
        }
        for (const rule of Array.from(rules)) {
          if (
            rule instanceof CSSStyleRule &&
            rule.selectorText === '.timeline-range::-webkit-slider-runnable-track'
          ) {
            return rule.style.getPropertyValue('background-color')
          }
        }
      }
      return null
    })
    expect(track).toBe('rgba(255, 255, 255, 0.55)')
  })
})
