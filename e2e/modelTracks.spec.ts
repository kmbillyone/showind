import { expect, test } from '@playwright/test'

import { STORM_ID } from './fixture'
import { serveFixture, waitForOpen } from './harness'

const modelTrackState = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __knowindMap?: import('maplibre-gl').Map }).__knowindMap
    if (!map) return null
    const features = map.querySourceFeatures('model-tracks')
    return {
      // A GeoJSON source can repeat a feature across rendered tiles; count the models
      // rather than the tile copies.
      features: new Set(features.map((feature) => feature.properties?.model)).size,
      models: Array.from(new Set(features.map((feature) => String(feature.properties?.model)))),
      visibility: map.getLayoutProperty('model-tracks-layer', 'visibility') ?? 'visible',
      stormTrackVisibility:
        map.getLayoutProperty('storm-track-line', 'visibility') ?? 'visible',
    }
  })

const modelSpreadState = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const map = (window as unknown as { __knowindMap?: import('maplibre-gl').Map }).__knowindMap
    if (!map) return null
    const features = map.querySourceFeatures('model-spread-tracks')
    return {
      models: Array.from(new Set(features.map((feature) => String(feature.properties?.model)))),
      visibility:
        map.getLayoutProperty('model-spread-tracks-layer', 'visibility') ?? 'visible',
      width: map.getPaintProperty('model-spread-tracks-layer', 'line-width'),
      opacity: map.getPaintProperty('model-spread-tracks-layer', 'line-opacity'),
    }
  })

test.describe('forecast-track layer', () => {
  test('draws AIFS and every comparison source in one map layer, with sources in a panel and Settings', async ({ page }) => {
    test.slow()
    const served = await serveFixture(page, { guidance: true })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    // The fixture opens on the nearer, unnamed system. Select the named storm that the
    // guidance documents actually carry.
    await page.locator('.cyclone-selector').click()
    await page.locator('.storm-picker-item', { hasText: STORM_ID }).click()

    // The source controls are no longer part of the advisory.
    await expect(page.locator('.cyclone-panel .forecast-track-controls')).toHaveCount(0)

    // Choose the dedicated layer from the ordinary layer dropdown.
    await page.locator('#map-layer-select').selectOption('forecast-tracks')
    await expect(page.locator('.map-layer-picker')).toHaveAttribute('data-field', 'forecast-tracks')
    await expect(page.locator('.timeline-bar')).toHaveCount(0)
    await expect(page.locator('.timeline-scrim')).toHaveCount(0)

    const panel = page.locator('.forecast-track-panel')
    await expect(panel).toBeVisible()
    const mapBox = await page.locator('.map-panel').boundingBox()
    const panelBox = await panel.boundingBox()
    expect(mapBox).not.toBeNull()
    expect(panelBox).not.toBeNull()
    // The full source legend is docked at the bottom-left of the map on a desktop.
    expect(panelBox!.x - mapBox!.x).toBeLessThan(30)
    expect(mapBox!.y + mapBox!.height - (panelBox!.y + panelBox!.height)).toBeLessThan(30)
    await expect(page.locator('.forecast-track-legend')).toBeHidden()
    await expect(panel.locator('.forecast-track-row')).toHaveCount(7)
    const ai = panel.locator('.forecast-track-group').nth(0)
    await expect(ai.locator('.forecast-track-group-label')).toHaveText('AI forecasts')
    await expect(ai.locator('.forecast-track-row')).toHaveCount(1)
    await expect(ai.locator('.forecast-track-row').first()).toContainText('ECMWF AIFS')
    const traditional = panel.locator('.forecast-track-group').nth(1)
    await expect(traditional.locator('.forecast-track-group-label')).toHaveText('Traditional NWP')
    await expect(traditional.locator('.forecast-track-row')).toHaveCount(2)
    await expect(traditional).toContainText('ECMWF IFS')
    await expect(traditional).toContainText('GFS')
    await expect(panel).toContainText('HKO')
    await expect(panel).toContainText('JMA')
    await expect(panel).toContainText('JTWC')
    await expect(panel).toContainText('CMA')

    // Every source is on by default, and AIFS is drawn by the same dashed map layer
    // rather than by the primary storm-track layers.
    await expect.poll(async () => (await modelTrackState(page))?.features).toBe(7)
    const state = await modelTrackState(page)
    expect(state?.models).toContain('aifs')
    expect(state?.visibility).toBe('visible')
    expect(state?.stormTrackVisibility).toBe('none')

    // The track layer still carries the observed/past path and its date-time labels.
    await expect(page.locator('.track-overlay-observed-line')).toHaveCount(1)
    await expect
      .poll(async () => page.locator('.track-point-label').count())
      .toBeGreaterThan(0)
    await expect(page.locator('.track-point-label-time').first()).not.toBeEmpty()

    // A legend maps the colours to sources; on a phone it is the only key. The desktop
    // card above replaces it, so the compact key stays out of the way here.
    // (Its mobile behaviour is covered by the phone test below.)

    // The member lines are drawn for AIFS, IFS and GFS in their own colours, beneath
    // the deterministic tracks.
    await expect
      .poll(async () => (await modelSpreadState(page))?.models.length)
      .toBe(3)
    const spreads = await modelSpreadState(page)
    expect(spreads?.models).toEqual(expect.arrayContaining(['aifs', 'ifs-hres', 'gfs']))
    expect(spreads?.visibility).toBe('visible')
    expect(spreads?.width).toBe(0.7)
    expect(spreads?.opacity).toBe(0.3)

    // The separate toggle hides the thin lines without hiding the deterministic tracks.
    await panel.locator('.forecast-track-spread input').uncheck()
    await expect
      .poll(async () => (await modelSpreadState(page))?.visibility)
      .toBe('none')
    await expect.poll(async () => (await modelTrackState(page))?.features).toBe(7)
    await panel.locator('.forecast-track-spread input').check()
    await expect
      .poll(async () => (await modelSpreadState(page))?.visibility)
      .toBe('visible')

    // The panel toggles the same state the Settings dialog reads.
    await panel.locator('.forecast-track-row').first().locator('input').uncheck()
    await expect.poll(async () => (await modelTrackState(page))?.features).toBe(6)
    await expect.poll(async () => (await modelTrackState(page))?.models).not.toContain('aifs')
    await expect
      .poll(async () => (await modelSpreadState(page))?.models)
      .not.toContain('aifs')

    await page.locator('.map-layer-info-settings').click()
    const settings = page.locator('.settings-dialog')
    await expect(settings).toBeVisible()
    await expect(settings.locator('.forecast-track-row')).toHaveCount(7)
    await expect(settings.locator('.forecast-track-spread')).toBeVisible()
    await expect(settings.locator('.forecast-track-row').first().locator('input')).not.toBeChecked()
    await settings.locator('.forecast-track-row').nth(1).locator('input').uncheck()
    await expect.poll(async () => (await modelTrackState(page))?.features).toBe(5)

    // Bulk show/hide and the per-source run times were removed from the legend.
    await expect(settings.getByRole('button', { name: 'Show all' })).toHaveCount(0)
    await expect(settings.locator('.forecast-track-run')).toHaveCount(0)
  })

  test('keeps the source controls reachable in Settings on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const served = await serveFixture(page, { guidance: true })
    await page.goto('/')
    await waitForOpen(page, served)

    await page.locator('.cyclone-selector').click()
    await page.locator('.storm-picker-item', { hasText: STORM_ID }).click()
    await page.locator('#map-layer-select').selectOption('forecast-tracks')
    await expect(page.locator('.timeline-bar')).toHaveCount(0)
    await expect(page.locator('.timeline-scrim')).toHaveCount(0)

    // The desktop legend card is hidden; the compact horizontal key is the phone's
    // source of truth for colours.
    await expect(page.locator('.forecast-track-panel')).toBeHidden()
    const legend = page.locator('.forecast-track-legend')
    await expect(legend).toBeVisible()
    await expect(legend.locator('.forecast-track-legend-item')).toHaveCount(8)
    await expect(legend).toContainText('ECMWF AIFS')
    await expect(legend).toContainText('Thin lines: ensemble members')
    await page.locator('.map-layer-info-settings').click()
    const settings = page.locator('.settings-dialog')
    await expect(settings).toBeVisible()
    await expect(settings.locator('.forecast-track-row')).toHaveCount(7)
    await expect(settings.locator('.forecast-track-spread')).toBeVisible()
    await expect(settings.locator('.forecast-track-row').first()).toContainText('ECMWF AIFS')
  })
})
