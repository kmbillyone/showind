// The card at a fixed point on the selected storm's track.
//
// A reader following a cyclone needs the date, time and strength at each position, not
// just where the line goes. Both halves matter: the agency's past fixes and the model's
// forecast steps. The forecast usually has no category, and the card must omit that row
// rather than invent one from the wind.

import { expect, test, waitForOpen } from './harness'
import { OFFSETS } from './fixture'
import type { Page } from '@playwright/test'

type TrackMap = {
  __knowindMap?: {
    jumpTo: (options: { center: [number, number]; zoom?: number }) => void
    project: (position: [number, number]) => { x: number; y: number }
    getContainer: () => HTMLElement
    isMoving: () => boolean
    once: (event: string, listener: () => void) => void
    querySourceFeatures: (source: string) => {
      properties?: Record<string, unknown>
    }[]
  }
}

/** Wait for the opening flight to land, so a jump to a point is not overridden by it. */
const settleMap = async (page: Page) => {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const map = (window as unknown as TrackMap).__knowindMap
        if (!map) throw new Error('The map handle is not exposed; open with ?probe=1.')
        if (!map.isMoving()) {
          resolve()
          return
        }
        map.once('moveend', () => resolve())
      }),
  )
}

/**
 * Put a track point in the middle of the map and return its page pixels.
 *
 * Two frames, because the jump has to be rendered before a mouse move can hit the circle
 * that was just moved underneath it. Projecting from the map rather than calibrating from
 * the probe keeps this test about the point feature and not about the probe.
 */
const pointOnScreen = async (page: Page, longitude: number, latitude: number) => {
  return page.evaluate(
    ({ longitude, latitude }) =>
      new Promise<{ x: number; y: number }>((resolve) => {
        const map = (window as unknown as TrackMap).__knowindMap
        if (!map) throw new Error('The map handle is not exposed; open with ?probe=1.')
        map.jumpTo({ center: [longitude, latitude], zoom: 6 })
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const projected = map.project([longitude, latitude])
            const box = map.getContainer().getBoundingClientRect()
            resolve({ x: box.left + projected.x, y: box.top + projected.y })
          })
        })
      }),
    { longitude, latitude },
  )
}

const figure = (page: Page, label: string) =>
  page.locator('.track-point-figure', { has: page.locator('dt', { hasText: label }) })

test.describe('the points along a selected storm track', () => {
  test('are in the source for every past fix and forecast step', async ({ page, served }) => {
    // The fixture run is fixed in 2026. Opening at a time between published steps keeps
    // the playhead from landing exactly on +24 h, which would deliberately omit that
    // forecast point from the source beneath the current marker.
    await page.clock.setFixedTime(new Date('2026-01-01T09:30:00Z'))
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await settleMap(page)

    const features = await page.evaluate(() => {
      const map = (window as unknown as TrackMap).__knowindMap
      if (!map) throw new Error('The map handle is not exposed; open with ?probe=1.')
      // A GeoJSON source can report the same feature from more than one tile, so the
      // point's own identity is what is counted, not the rows the query returned.
      const seen = new Set<string>()
      return map
        .querySourceFeatures('storm-tracks')
        .map((feature) => ({ ...(feature.properties ?? {}) }))
        .filter((feature) => {
          const key = [feature.kind, feature.offsetHours, feature.time].join('|')
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
    })

    expect(features.filter((feature) => feature.kind === 'observed-point')).toHaveLength(4)
    expect(features.filter((feature) => feature.kind === 'forecast-point')).toHaveLength(
      OFFSETS.length,
    )

    const forecast = features.find(
      (feature) => feature.kind === 'forecast-point' && feature.offsetHours === 12,
    )
    expect(forecast).toMatchObject({
      phase: 'forecast',
      time: '2026-01-01T12:00:00.000Z',
      windKmh: 134,
    })
    // MapLibre drops a null property on the way into the source; either shape means the
    // point carries no category, which is what the card then omits.
    expect(forecast?.category ?? null).toBeNull()

    const observed = features.find((feature) => feature.kind === 'observed-point')
    expect(observed).toMatchObject({
      phase: 'observed',
      windKmh: 120,
      pressure: 968,
      category: 'typhoon',
      source: 'hko',
    })
  })

  test('writes compact labels beside the dots and thins them out when zoomed out', async ({
    page,
    served,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await settleMap(page)

    const modelLabel = page.locator('.track-point-label.is-model:visible').first()
    await expect(modelLabel).toBeVisible()
    expect(await modelLabel.evaluate((node) => getComputedStyle(node).color)).toBe(
      'rgb(248, 250, 252)',
    )

    const labels = page.locator('.track-point-label:visible')
    const zoomTo = async (zoom: number, center: [number, number] = [140.2, 14.5]) => {
      await page.evaluate(
        ({ nextZoom, nextCenter }) => {
          const map = (window as unknown as TrackMap).__knowindMap
          if (!map) throw new Error('The map handle is not exposed; open with ?probe=1.')
          map.jumpTo({ center: nextCenter, zoom: nextZoom })
        },
        { nextZoom: zoom, nextCenter: center },
      )
      await page.waitForTimeout(250)
    }

    await zoomTo(8)
    await expect(labels.first()).toBeVisible()
    const detailed = (await labels.allInnerTexts()).join('\n')
    expect(detailed).toMatch(/(Today|Yesterday|Tomorrow|\d{2}\/\d{2}) \d{2}:\d{2}/)
    // Observed fixes still carry the agency's measured wind.
    expect(detailed).toContain('km/h')
    // A forecast step names the model's direction instead of its absolute wind. Move the
    // camera onto the forecast half of the track: the opening centre is close enough to
    // the observed line that the only label on screen there is an observation.
    await zoomTo(8, [141.5, 16.5])
    await expect(
      page.locator('.track-point-label[data-phase="forecast"] .track-point-label-trend:visible').first(),
    ).toHaveText(/(Strengthening|Weakening|Steady)/)
    await expect(
      page.locator('.track-point-label[data-phase="forecast"] .track-point-label-wind:visible'),
    ).toHaveCount(0)
    // No pointer has moved over a dot; the label was already there.
    await expect(page.locator('.track-point-popup')).toHaveCount(0)

    await expect(page.locator('.track-overlay-observed-line')).toHaveCount(1)
    await expect(page.locator('.track-overlay-forecast-line')).toHaveCount(1)
    const stacking = await page.evaluate(() => {
      const read = (selector: string) => {
        const node = document.querySelector(selector)
        if (!(node instanceof Element)) throw new Error(`${selector} is missing`)
        return Number(getComputedStyle(node).zIndex)
      }
      return {
        wind: read('.wind-overlay'),
        track: read('.storm-track-overlay'),
        labels: read('.track-point-labels'),
      }
    })
    expect(stacking.track).toBeGreaterThan(stacking.wind)
    expect(stacking.labels).toBeGreaterThan(stacking.track)

    expect(
      await page
        .locator('.track-overlay-forecast-line')
        .evaluate((node) => getComputedStyle(node).stroke),
    ).toBe('rgb(248, 250, 252)')
    expect(
      await page
        .locator('.track-overlay-forecast-line')
        .evaluate((node) => getComputedStyle(node).strokeDasharray),
    ).toBe('10px, 5px')

    const boxes = await labels.evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect()
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }
      }),
    )
    const overlaps = boxes.some((box, index) =>
      boxes.some(
        (other, otherIndex) =>
          index < otherIndex &&
          box.left < other.right &&
          box.right > other.left &&
          box.top < other.bottom &&
          box.bottom > other.top,
      ),
    )
    expect(overlaps).toBe(false)

    await zoomTo(4)
    const low = await labels.count()
    expect(low).toBeGreaterThan(0)
    // The fixture publishes 13 points; a zoomed-out track labels only the ones that fit.
    expect(low).toBeLessThan(13)
  })

  test('tapping a forecast point shows its date, time and trend, and hides the category', async ({
    page,
    served,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await settleMap(page)

    // The +12 h step, clear of the current marker at +24 h and of the observed line.
    const point = await pointOnScreen(page, 138 + 12 * 0.55, 14 + 12 * 0.32)
    await page.mouse.move(point.x, point.y)
    await page.waitForTimeout(150)
    // Hovering a dot no longer opens a card; the label is already on the map.
    await expect(page.locator('.track-point-popup')).toHaveCount(0)
    await page.mouse.click(point.x, point.y)

    const card = page.locator('.track-point-popup')
    await expect(card).toBeVisible()
    await expect(card.locator('.track-point-phase')).toHaveText('Forecast +12 h')
    await expect(card.locator('.track-point-time')).toContainText('1 Jan 2026')
    await expect(card.locator('.track-point-time')).toContainText('20:00')
    await expect(card.locator('.track-point-time')).toContainText('HKT')
    // The card follows the label: a forecast step says what the model does with the
    // intensity, not the absolute wind it under-estimates.
    await expect(figure(page, 'Trend').locator('dd')).toHaveText('Strengthening ↗')
    await expect(figure(page, 'Wind')).toHaveCount(0)
    // No category at this step, so there is no row to leave blank.
    await expect(figure(page, 'Category')).toHaveCount(0)
    // A point is its own card, not a probe reading at the same pixels.
    await expect(page.locator('.map-callout-card')).toHaveCount(0)

    // The card is lifted out of the map container and above the particle canvas and the
    // SVG track: MapLibre's own parent is below both, so the wind used to animate over it.
    const stacking = await page.evaluate((clicked) => {
      const shell = document.querySelector('.track-point-popup-shell')
      if (!shell) return null
      const overlay = document.querySelector('.wind-overlay')
      const track = document.querySelector('.storm-track-overlay')
      const box = shell.getBoundingClientRect()
      return {
        parent: shell.parentElement?.className ?? '',
        zIndex: Number(getComputedStyle(shell).zIndex),
        windZ: Number(overlay ? getComputedStyle(overlay).zIndex : 0),
        trackZ: Number(track ? getComputedStyle(track).zIndex : 0),
        offsetX: Math.abs(box.left + box.width / 2 - clicked.x),
        offsetY: Math.abs(box.top + box.height / 2 - clicked.y),
      }
    }, point)
    expect(stacking).not.toBeNull()
    expect(stacking!.parent).toContain('map-stage')
    expect(stacking!.zIndex).toBeGreaterThan(stacking!.windZ)
    expect(stacking!.zIndex).toBeGreaterThan(stacking!.trackZ)
    // Re-parenting must not move the card: the stage and the map container share an origin.
    expect(stacking!.offsetX).toBeLessThan(240)
    expect(stacking!.offsetY).toBeLessThan(240)
  })

  test('tapping a past fix shows the agency category as well as its wind', async ({
    page,
    served,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await settleMap(page)

    // The fixture's oldest fix: six hours before the run, at lon 140.2 - (-6)*0.28.
    const point = await pointOnScreen(page, 141.88, 13.34)
    await page.mouse.click(point.x, point.y)

    const card = page.locator('.track-point-popup')
    await expect(card).toBeVisible()
    await expect(card.locator('.track-point-phase')).toHaveText('Observed')
    await expect(card.locator('.track-point-time')).toContainText('1 Jan 2026')
    await expect(card.locator('.track-point-time')).toContainText('02:00')
    await expect(figure(page, 'Wind').locator('dd')).toHaveText('120 km/h')
    await expect(figure(page, 'Category').locator('dd')).toHaveText('Typhoon')
    await expect(figure(page, 'Pressure').locator('dd')).toHaveText('968 hPa')
    await expect(figure(page, 'Source').locator('dd')).toHaveText('HKO')
    await expect(page.locator('.map-callout-card')).toHaveCount(0)
  })
})
