// What the map says about itself while a frame is missing, failed, or genuinely empty.
//
// These three states used to be one state: the map painted the previous hour at full
// strength and said nothing. The distinction matters because only one of them resolves on
// its own, and the reader cannot tell them apart by looking.
//
// Every assertion here is a web-first one, retried by Playwright until it holds. Reading an
// attribute after checking that an element was visible is a race: the element can be
// replaced in between, which is exactly what happens the moment a frame lands.
//
// The scenarios below share a page load where they can. A card, a picker and a marker are
// all states of the same app; reloading it between them costs ten seconds and tests the
// loader, not the state under test.

import { currentOffset, expect, test, waitForOpen } from './harness'
import { STORM_RECENTER_ZOOM, STORM_SELECT_ZOOM } from '../src/lib/storms'
import { serveFixture } from './harness'
import type { Page } from '@playwright/test'
import {
  OFFSETS,
  OTHER_STORM_ID,
  STORM_ID as OPENING_STORM_ID,
  tracks,
  WIND_U,
  WIND_V,
  WINDOW_FIELD,
} from './fixture'

const status = (page: Page) => page.locator('.layer-status')
const dimmed = (page: Page) => page.locator('.map-container.is-stale')
const openingOffset = OFFSETS[OFFSETS.length - 1]

const probeCursor = (page: Page) =>
  page.evaluate(() => (document.querySelector('.maplibregl-canvas') as HTMLCanvasElement | null)?.style.cursor)

/**
 * Step the playhead back to step zero, which is the position the window field is empty at.
 *
 * Bounded by the stepper's own disabled state rather than by a count, so it stops wherever
 * the run actually ends.
 */
const stepBackToZero = async (page: Page) => {
  const earlier = page.getByLabel('Six hours earlier')
  const offset = () => currentOffset(page)
  for (let step = 0; step < OFFSETS.length; step += 1) {
    if (await earlier.isDisabled()) break
    // Wait for the step to move before the next click. Firing them back to back leaves
    // the app with a queue of positions to fetch and each one competes with the next.
    const before = await offset()
    await earlier.click()
    await expect.poll(offset).not.toBe(before)
  }
  // Step zero is the run's own starting point: "+0h" reads as a lead time of nothing
  // and "Now" would claim the frame is current, which at the start of a run it is not.
  expect(await offset()).toBe(0)
}

test.describe('the cyclone card on a phone', () => {
  test('keeps its height, its name and the storm in view', async ({ page }) => {
    // The advisory text changes length between steps. A card that sized to its content
    // resized under the reader's finger, and anything taller than the cap was cut off with
    // nowhere to scroll to. The height is constant now and the content scrolls inside it.
    await page.setViewportSize({ width: 390, height: 844 })
    const served = await serveFixture(page)
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    const panel = page.locator('.map-cyclone .cyclone-panel')
    await expect(panel).toBeVisible()

    await test.step('keeps one height, above the timeline and below the scale', async () => {
      const heightAt = async () =>
        page.evaluate(() => {
          const element = document.querySelector('.map-cyclone .cyclone-panel') as HTMLElement | null
          const scroll = document.querySelector('.map-cyclone .cyclone-scroll') as HTMLElement | null
          const legend = document.querySelector('.map-legend--ramp') as HTMLElement | null
          const timeline = document.querySelector('.timeline-bar') as HTMLElement | null
          const pill = document.querySelector(
            '.timeline-current .timeline-time-pill',
          ) as HTMLElement | null
          const footer = document.querySelector('.cyclone-foot') as HTMLElement | null
          if (!element) return null
          const box = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          return {
            height: Math.round(box.height),
            top: Math.round(box.top),
            bottom: Math.round(box.bottom),
            left: Math.round(box.left),
            right: Math.round(box.right),
            radius: style.borderTopLeftRadius,
            panelOverflow: style.overflowY,
            scrollOverflow: scroll ? getComputedStyle(scroll).overflowY : 'NONE',
            scrollGutter: scroll ? getComputedStyle(scroll).scrollbarGutter : null,
            scrollPaddingRight: scroll ? getComputedStyle(scroll).paddingRight : null,
            legendBottom: legend ? Math.round(legend.getBoundingClientRect().bottom) : null,
            timelineTop: timeline ? Math.round(timeline.getBoundingClientRect().top) : null,
            pillTop: pill ? Math.round(pill.getBoundingClientRect().top) : null,
            footerDisplay: footer ? getComputedStyle(footer).display : null,
          }
        })
      const first = await heightAt()
      expect(first).not.toBeNull()
      // 40dvh, a little shorter than the sheet was: the foot of controls is gone, so the
      // prose is the only thing below the header.
      expect(Math.abs((first?.height ?? 0) - 844 * 0.4)).toBeLessThan(4)
      // A card inset 10px from the edges, above the timeline and below the fixed scale. The
      // three never overlap, and the card clears the playhead's clock pill as well.
      expect(first?.left).toBe(10)
      expect(first?.right).toBe(390 - 10)
      expect(first?.radius).toBe('14px')
      expect(first?.top).toBeGreaterThan(first?.legendBottom ?? 0)
      expect(first?.bottom).toBeLessThan(first?.timelineTop ?? 0)
      expect(first?.pillTop).not.toBeNull()
      expect(first?.bottom).toBeLessThan(first?.pillTop ?? 0)
      // The footer is desktop-only now; the timeline below the card is the phone's control.
      expect(first?.footerDisplay).toBe('none')
      // The panel itself does not scroll. Overflow belongs to the prose alone, or scrolling
      // takes the storm's name off the top with it. The scrollbar is the desktop one: a
      // stable gutter, inset from the prose.
      expect(first?.panelOverflow).toBe('hidden')
      expect(first?.scrollOverflow).toBe('auto')
      expect(first?.scrollGutter).toBe('stable')
      expect(first?.scrollPaddingRight).toBe('10px')

      // Step to another hour with different text; the card must not move.
      await page.locator('.timeline-range').fill('12')
      await page.waitForTimeout(800)
      const second = await heightAt()
      expect(second?.height).toBe(first?.height)
      expect(second?.top).toBe(first?.top)
      expect(second?.scrollOverflow).toBe('auto')
    })

    await test.step('keeps the storm name in place while the text scrolls', async () => {
      // The header answers "which cyclone is this", and the timeline below the card answers
      // "how do I move six hours". The header stays outside the scrolling area, not the
      // first thing in it, so a reader who has scrolled to the end can still see whose
      // advisory they are reading.
      const header = page.locator('.map-cyclone .cyclone-header')
      await expect(header).toBeVisible()

      const before = await header.boundingBox()
      expect(before).not.toBeNull()
      // Scroll the prose to its end, which is where a reader gets to having read it all.
      const scrolled = await page.evaluate(() => {
        const scroll = document.querySelector('.map-cyclone .cyclone-scroll') as HTMLElement | null
        if (!scroll) return null
        const overflows = scroll.scrollHeight > scroll.clientHeight + 1
        scroll.scrollTop = scroll.scrollHeight
        return { overflows, scrollTop: scroll.scrollTop }
      })
      expect(scrolled).not.toBeNull()
      await page.waitForTimeout(400)
      const after = await header.boundingBox()
      expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(2)
      // The timeline is below the card, not under it, so the reader can still move time.
      await expect(page.locator('.timeline-bar')).toBeVisible()
    })

    await test.step('shrinks the advisory prose but not its name', async () => {
      // The prose is two pixels smaller on a phone, where most of it is read. The name is
      // still a heading: a little smaller than the desktop's 24px so the card's header does
      // not eat the prose, but not the prose's 15px either.
      const sizes = await page.evaluate(() => {
        const read = (selector: string) => {
          const element = document.querySelector(selector) as HTMLElement | null
          return element ? Math.round(parseFloat(getComputedStyle(element).fontSize)) : null
        }
        return {
          prose: read('.map-cyclone .advisory-text'),
          factor: read('.map-cyclone .advisory-factor-label'),
          name: read('.map-cyclone .cyclone-name'),
        }
      })
      // The prose was 17px on a phone, so two down.
      expect(sizes.prose).toBe(15)
      // The factor name is a word in that sentence, so it comes with it.
      expect(sizes.factor).toBe(15)
      // The name is 21px: three down from the desktop heading, and still clearly above the
      // prose.
      expect(sizes.name).toBe(21)
    })

    await test.step('lands a focused storm above the card, not underneath it', async () => {
      // The card covers the bottom of a phone screen, so centring a storm puts it under the
      // card. The focus offsets by the card's own overlap, measured from the card rather
      // than from a breakpoint, so the storm lands in the visible chart. Asserted through
      // the map's own projection: the storm's screen position must be above the card's top
      // edge, with room to spare for the marker itself.
      //
      // The app opens focused on its advisory storm; by now the flight has landed.
      const geometry = await page.evaluate(() => {
        const map = (window as never as { __knowindMap?: { project?: (lngLat: [number, number]) => { x: number; y: number }, getCenter?: () => { lat: number; lng: number } } }).__knowindMap
        const card = document.querySelector('.map-cyclone .cyclone-panel') as HTMLElement | null
        if (!map?.project || !card) return null
        // The fixture's opening storm (07L) at the opening offset -- the last step,
        // because the fixture's run is old: 21.68N 151.2E at +24h.
        const point = map.project([151.2, 21.68])
        const cardTop = card.getBoundingClientRect().top
        return { stormY: point.y, cardTop, center: map.getCenter?.() ?? null }
      })
      expect(geometry).not.toBeNull()
      expect(
        geometry!.stormY,
        `storm at y=${geometry!.stormY.toFixed(0)} is under the card starting at y=${geometry!.cardTop.toFixed(0)}`,
      ).toBeLessThan(geometry!.cardTop - 20)
    })
  })

  test('the desktop card does not shift the focus off centre', async ({ page, served }) => {
    // The panel is anchored to the top of the map and grows down with the advisory text,
    // so on a short window it spans the middle of the map. A guard that only asked whether
    // it reached the middle read that as a phone card and offset the focus by the height
    // of the card. The signature of that fault is a correct longitude and a wrong
    // latitude, because the offset is applied as vertical padding and moves nothing
    // horizontally.
    //
    // Asserted on a selection rather than on the opening flight, because the opening
    // flight happens before the advisory text has filled the card: the card is still short,
    // the guard reads zero, and the test passes on the broken code. By the time a storm is
    // picked the card is as tall as it will get, which is the case that was wrong.
    await page.setViewportSize({ width: 1280, height: 420 })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)

    // The card must actually be in the position this is about, or the test would pass
    // because the situation it describes never arose. Measured before the picker opens,
    // which is when the card is a plain panel rather than one behind a closing overlay.
    const geometry = await page.evaluate(() => {
      const container = document.querySelector('.maplibregl-map') as HTMLElement | null
      const card = document.querySelector('.map-cyclone .cyclone-panel') as HTMLElement | null
      if (!container || !card) return null
      const box = container.getBoundingClientRect()
      const panel = card.getBoundingClientRect()
      const middle = box.top + box.height / 2
      return {
        coversMiddle: panel.top < middle && panel.bottom > middle,
        anchoredTop: panel.top < middle,
      }
    })
    expect(geometry?.coversMiddle, 'the card must span the middle for this to test anything').toBe(true)
    expect(geometry?.anchoredTop, 'a card anchored to the top is beside the map, not over it').toBe(true)

    // The storm must land in the middle of the chart the reader can see, in the map's own
    // pixels rather than in the camera's centre: flyTo's padding moves where a point is
    // *drawn* without moving getCenter(), so a test on the centre reads true on the broken
    // build while the reader sees a storm a third of the screen too far north. Which is the
    // report this came from: the longitude right and the latitude not.
    //
    // The desktop panel overlays the right-hand side, so the visible chart ends at its left
    // edge. The horizontal reference is that chart's centre, not the full container's -- the
    // panel is part of the layout, not a reason for the focus to sit off-centre on screen.
    const target = stormPoint(openingOffset)
    const offsetOf = async (): Promise<{ offCentreX: number; offCentreY: number } | null> =>
      page.evaluate((point) => {
        const map = (window as never as {
          __knowindMap?: {
            project: (ll: [number, number]) => { x: number; y: number }
            getContainer: () => HTMLElement
          }
        }).__knowindMap
        if (!map) return null
        const box = map.getContainer().getBoundingClientRect()
        const panel = document.querySelector('.map-cyclone .cyclone-panel') as HTMLElement | null
        const panelBox = panel?.getBoundingClientRect() ?? null
        const chartRight =
          panelBox && panelBox.left > box.left + box.width / 2
            ? panelBox.left - box.left
            : box.width
        const at = map.project([point.longitude, point.latitude])
        return {
          offCentreX: Math.abs(at.x - chartRight / 2),
          offCentreY: Math.abs(at.y - box.height / 2),
        }
      }, target)

    // Polled until the flight eases in, then asserted on both axes: a couple of pixels of
    // slack, because this reads a live projection. The old offset here was 168px.
    await expect.poll(async () => {
      const offset = await offsetOf()
      return offset ? offset.offCentreY < 20 && offset.offCentreX < 20 : false
    }).toBe(true)
    const offset = await offsetOf()
    expect(offset).not.toBeNull()
    expect(offset!.offCentreY, 'the storm must land in the middle of the map, not above it').toBeLessThan(20)
    expect(offset!.offCentreX).toBeLessThan(20)
  })
})

test.describe('the storm list against the playhead', () => {
  /**
   * A third system that exists for part of the run only.
   *
   * The fixture's two storms both run the whole horizon, so neither of them can tell a
   * list that follows the timeline from one that lists the whole run -- which is the
   * distinction under test. +12h and +18h only, the way a system that forms later does:
   * absent at the early hours, present while its track runs, gone once the playhead is
   * past the end of it.
   */
  const partRunTracks = () => {
    const base = tracks()
    return {
      ...base,
      count: base.tracks.length + 1,
      tracks: [
        ...base.tracks,
        {
          id: 'LATE',
          name: 'LATE',
          basin: 'AIFS basin',
          status: 'active',
          source: 'test',
          points: [12, 18].map((offsetHours) => ({
            kind: 'forecast',
            offsetHours,
            time: '2026-09-28T18:00:00Z',
            validTime: '2026-09-28T18:00:00Z',
            longitude: 150 + offsetHours * 0.1,
            latitude: 5 + offsetHours * 0.1,
            windKmh: 90,
            pressure: 985,
          })),
        },
      ],
    }
  }

  const listAt = async (page: Page): Promise<string[]> => {
    await page.locator('.cyclone-selector').click()
    await expect(page.locator('.storm-picker-list')).toBeVisible()
    const items = await page.locator('.storm-picker-item').allInnerTexts()
    await page.keyboard.press('Escape')
    await expect(page.locator('.storm-picker-list')).toHaveCount(0)
    return items
  }

  test('follows the playhead as a track begins and ends', async ({ page }) => {
    const servedFixture = await serveFixture(page)
    // Registered after the fixture, so this answers the tracks document rather than it.
    await page.route('**/aifs/**/tracks.json', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(partRunTracks()),
      }),
    )
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, servedFixture)

    // The app opens on the newest hour, where this storm is already over, so the list is
    // first read at an hour before it forms: the two fixture storms, and nothing that is
    // not there yet.
    await page.locator('.timeline-range').fill('6')
    await expect.poll(() => currentOffset(page)).toBe(6)
    expect((await listAt(page)).join(' ')).not.toContain('LATE')

    // Once the playhead reaches its first hour it is a storm in this run like any other.
    await page.locator('.timeline-range').fill('12')
    await expect.poll(() => currentOffset(page)).toBe(12)
    expect((await listAt(page)).join(' ')).toContain('LATE')

    // Its last point is +18h, so at +24h it is a system this run has finished with.
    await page.locator('.timeline-range').fill('18')
    await expect.poll(() => currentOffset(page)).toBe(18)
    expect((await listAt(page)).join(' ')).toContain('LATE')

    await page.locator('.timeline-range').fill('24')
    await expect.poll(() => currentOffset(page)).toBe(24)
    expect((await listAt(page)).join(' ')).not.toContain('LATE')
  })
})

test.describe('the cyclone panel when a storm has no advisory', () => {
  test('says which cyclones have one, in the reader’s language', async ({ page, served }) => {
    // The fixture's advisory is about 07L; OTHER_ID has none, which is the state of every
    // storm outside the northwest Pacific in a real run. The panel used to render nothing
    // where the advisory goes, and a blank panel reads as a broken storm rather than as a
    // basin with no agency writing about it.
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)
    // The storm that does have one shows the advisory, not the sentence about lacking it.
    await expect(
      page.locator('.map-cyclone .cyclone-panel', { hasText: 'northwest Pacific' }),
    ).toHaveCount(0)
    // The old third line of grey provenance is gone, not reworded.
    await expect(page.locator('.map-cyclone .cyclone-panel')).not.toContainText(
      'Centre located by the model',
    )

    await page.locator('.cyclone-selector').click()
    await page.locator('.storm-picker-item', { hasText: OTHER_STORM_ID }).click()
    await expect.poll(() => panelName(page)).toBe(OTHER_STORM_ID)

    const panel = page.locator('.map-cyclone .cyclone-panel')
    await expect(panel).toContainText('Only northwest Pacific tropical cyclones')
    // No advisory means no provenance line and no tour entry: both would promise
    // analysis the storm does not have.
    await expect(panel.locator('.cyclone-meta')).toHaveCount(0)
    await expect(panel.locator('#cyclone-tour-start')).toHaveCount(0)

    // Chinese readers get the Chinese sentence, not the English one: the panel is read in
    // the reader's language or it is not read at all.
    await page.goto('/?probe=1&basemap=liberty&lang=zh-Hant')
    await waitForOpen(page, served)
    await expect(page.locator('.map-cyclone .cyclone-panel')).not.toContainText(
      '中心位置由模型推斷',
    )
    await page.locator('.cyclone-selector').click()
    await page.locator('.storm-picker-item', { hasText: OTHER_STORM_ID }).click()
    await expect.poll(() => panelName(page)).toBe(OTHER_STORM_ID)
    await expect(page.locator('.map-cyclone .cyclone-panel')).toContainText(
      '只有西北太平洋熱帶氣旋有風暴分析簡報',
    )
  })
})

test.describe('the cyclone panel while the run is still arriving', () => {
  test('arrives with the run instead of showing a loading card', async ({ page }) => {
    // The panel's place is the advisory's place, and a loading sentence there is more
    // conspicuous than the wait. It stays unmounted until there is a storm to describe,
    // then the card fades in.
    const served = await serveFixture(page)
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/aifs/**/manifest.json', async (route) => {
      await gate
      await route.fallback()
    })
    await page.goto('/')

    const panel = page.locator('.map-cyclone')
    await expect(panel).toHaveCount(0)

    release()
    await waitForOpen(page, served)
    await expect(panel).toBeVisible()
    await expect(panel.locator('.cyclone-name')).toBeVisible()
    await expect(panel.locator('.cyclone-loading')).toHaveCount(0)
  })
})

test.describe('a click on the map', () => {
  /*
   * A click asks for the value at the point it landed on. It does not select a storm:
   * only the selected storm is drawn, so an unselected cyclone has no marker to aim at.
   * Selection belongs to the list and the picker, where every storm is visible as a row.
   */
  test('where an unselected cyclone would be it opens the probe, not that storm', async ({
    page,
    served,
  }) => {
    // 1600 wide, because the panel is a 300px column pinned to the right edge and at the
    // suite's default width it covers the middle of the map -- so the point the calibration
    // computes lands on the advisory rather than on the map.
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)

    expect(await panelName(page)).toBe(OPENING_STORM_ID)

    // The opening camera is on the selected storm, and this one is far enough west to be
    // off screen from there. Move the camera first, then click the exact projected centre
    // rather than pretending a coordinate outside the viewport is a tap on the map.
    const centre = stormCentre(OTHER_STORM_ID)
    const point = await page.evaluate(({ longitude, latitude }) => {
      const map = (window as unknown as {
        __knowindMap?: {
          jumpTo: (options: { center: [number, number] }) => void
          project: (position: [number, number]) => { x: number; y: number }
        }
      }).__knowindMap
      if (!map) throw new Error('The map handle is not exposed; open with ?probe=1.')
      map.jumpTo({ center: [longitude, latitude] })
      const screen = map.project([longitude, latitude])
      return { x: screen.x, y: screen.y }
    }, centre)

    await page.mouse.click(point.x, point.y)

    await expect(page.locator('.map-callout-card')).toBeVisible()
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)

    // And open water is the same case: a reading, not a selection.
    await page.mouse.click(200, 200)
    await expect(page.locator('.map-callout-card')).toBeVisible()
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)
  })

  test('on the cyclone already shown it opens the point at that step, not another storm', async ({
    page,
    served,
  }) => {
    // Switching a panel to the storm it is already on does nothing. A tap on its track now
    // asks about the point under the finger, which is the strength at that lead time rather
    // than the wind at an unrelated pixel -- and it still must not select anything.
    await page.setViewportSize({ width: 1600, height: 900 })
    // Keep the playhead off +24 h. At that exact step the forecast point is replaced by the
    // orange current marker, so there is no point circle at the clicked position.
    await page.clock.setFixedTime(new Date('2026-01-01T09:30:00Z'))
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    expect(await panelName(page)).toBe(OPENING_STORM_ID)

    const centre = stormCentre(OPENING_STORM_ID)
    // Projected by the map rather than calibrated from the probe: the point circle is a
    // few pixels across, and the calibration's tolerance is degrees.
    const point = await page.evaluate(
      ({ longitude, latitude }) =>
        new Promise<{ x: number; y: number }>((resolve) => {
          const map = (window as unknown as {
            __knowindMap?: {
              stop: () => void
              jumpTo: (options: { center: [number, number]; zoom?: number }) => void
              project: (position: [number, number]) => { x: number; y: number }
              getContainer: () => HTMLElement
            }
          }).__knowindMap
          if (!map) throw new Error('The map handle is not exposed; open with ?probe=1.')
          map.stop()
          map.jumpTo({ center: [longitude, latitude], zoom: 6 })
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const projected = map.project([longitude, latitude])
              const box = map.getContainer().getBoundingClientRect()
              resolve({ x: box.left + projected.x, y: box.top + projected.y })
            })
          })
        }),
      centre,
    )
    await page.mouse.click(point.x, point.y)

    const card = page.locator('.track-point-popup')
    await expect(card).toBeVisible()
    await expect(card.locator('.track-point-phase')).toHaveText(/Forecast \+|Model analysis/)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)
    await expect(page.locator('.map-callout-card')).toHaveCount(0)
  })
})

test.describe('the cyclone panel', () => {
  test('closes to markers and reopens from a marker', async ({ page, served }) => {
    // The picker is portalled to the body, so it is not clipped by the cyclone panel and
    // does not inherit the panel's pointer-events rules. Escape and a click on the map
    // are the two ways out that do not require aiming at a close button.
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    const openingName = await panelName(page)

    await test.step('closes the picker on Escape and on an outside click', async () => {
      await page.locator('.cyclone-chevron').click()
      await expect(page.locator('.storm-picker')).toBeVisible()
      const anchor = await page.locator('.cyclone-selector').boundingBox()
      const menu = await page.locator('.storm-picker').boundingBox()
      expect(anchor).not.toBeNull()
      expect(menu).not.toBeNull()
      // It hangs from the name rather than covering the map as a centred dialog.
      expect(menu!.y).toBeGreaterThan(anchor!.y + anchor!.height)
      expect(menu!.x).toBeCloseTo(anchor!.x, 0)
      await page.keyboard.press('Escape')
      await expect(page.locator('.storm-picker')).toHaveCount(0)

      await page.locator('.cyclone-chevron').click()
      await expect(page.locator('.storm-picker')).toBeVisible()
      await page.mouse.click(200, 200)
      await expect(page.locator('.storm-picker')).toHaveCount(0)
    })

    await test.step('removes the whole card, with the close in the corner', async () => {
      // The panel is removed outright, on a phone and on a desktop. There is no folded
      // header to keep a reader company: the storm markers on the map are the way back.
      await expect(page.locator('.cyclone-panel')).toBeVisible()

      // The close is in the panel's top-right corner, not on the storm name's baseline.
      const panelBox = await page.locator('.cyclone-panel').boundingBox()
      const closeBox = await page.locator('.cyclone-close').boundingBox()
      const nameBox = await page.locator('.cyclone-name').boundingBox()
      expect(panelBox).not.toBeNull()
      expect(closeBox).not.toBeNull()
      expect(nameBox).not.toBeNull()
      expect(panelBox!.x + panelBox!.width - (closeBox!.x + closeBox!.width)).toBeLessThan(20)
      expect(closeBox!.y - panelBox!.y).toBeLessThan(20)
      expect(closeBox!.y).toBeLessThan(nameBox!.y)

      await page.locator('.cyclone-close').click()

      // Gone, not folded: the panel is no longer in the document.
      await expect(page.locator('.cyclone-panel')).toHaveCount(0)
      // The track belonged to the panel too; only the markers remain.
      await expect(page.locator('.storm-track-overlay')).toHaveCount(0)
      await expect.poll(() => trackLayerVisibility(page)).toBe('none')
      // And the timeline, which the card sits above, is still there.
      await expect(page.locator('.timeline-bar')).toBeVisible()
      // The storm markers are now the way in.
      await expect(page.locator('.storm-marker')).toHaveCount(2)
    })

    await test.step('reopens the advisory from a storm marker', async () => {
      // Closing the panel is not losing it. Each storm that exists at the hour on screen
      // gets a marker at its position; clicking one brings the panel back for that storm.
      const markers = page.locator('.storm-marker')
      const marker = markers.filter({ hasText: OPENING_STORM_ID })
      await expect(marker).toHaveCount(1)
      // The overlay is placed on the next animation frame after the panel unmounts; wait
      // for the off-screen starting transform to be replaced before measuring it.
      await expect
        .poll(() => marker.evaluate((node) => !node.style.transform.includes('-9999')))
        .toBe(true)

      // The marker is an icon on the point, not a white chip. Its name sits to the right,
      // and the glyph's centre is the storm's projected position within a couple of pixels.
      const glyph = marker.locator('.storm-marker-glyph')
      const label = marker.locator('.storm-marker-name')
      await expect(label).toHaveText(OPENING_STORM_ID)
      await expect(marker).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await expect(marker).toHaveCSS('border-top-width', '0px')
      await expect(marker).toHaveCSS('box-shadow', 'none')
      const glyphBox = await glyph.boundingBox()
      const labelBox = await label.boundingBox()
      expect(glyphBox).not.toBeNull()
      expect(labelBox).not.toBeNull()
      expect(labelBox!.x).toBeGreaterThan(glyphBox!.x + glyphBox!.width)

      const point = await marker.evaluate((node) => ({
        longitude: Number(node.getAttribute('data-longitude')),
        latitude: Number(node.getAttribute('data-latitude')),
      }))
      const projected = await page.evaluate(({ longitude, latitude }) => {
        const map = (window as never as {
          __knowindMap?: {
            project?: (lngLat: [number, number]) => { x: number; y: number }
          }
        }).__knowindMap
        return map?.project?.([longitude, latitude]) ?? null
      }, point)
      expect(projected).not.toBeNull()
      expect(Math.abs(glyphBox!.x + glyphBox!.width / 2 - projected!.x)).toBeLessThan(2)
      expect(Math.abs(glyphBox!.y + glyphBox!.height / 2 - projected!.y)).toBeLessThan(2)

      await marker.click()

      await expect(page.locator('.cyclone-panel')).toBeVisible()
      await expect.poll(() => panelName(page)).toBe(openingName)
      await expect(page.locator('.storm-track-overlay')).toBeVisible()
      await expect.poll(() => trackLayerVisibility(page)).toBe('visible')
      // The markers exist only while the panel is closed.
      await expect(page.locator('.storm-marker')).toHaveCount(0)
    })

  })

  test('reopens any storm from the corner button', async ({ page, served }) => {
    // The markers reopen one storm each. The corner button is the other route: a way to
    // choose any storm, in the corner the panel vacated, without finding its marker first.
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await expect(page.locator('.cyclone-panel')).toBeVisible()
    await page.locator('.cyclone-close').click()
    const button = page.locator('.storm-picker-button')
    await expect(button).toBeVisible()

    // The corner control is styled as the info icon at the other end of the title row:
    // a 36px bare target with the same white halo, not a white plate.
    await page.mouse.move(640, 400)
    const infoHalo = await page
      .locator('.map-layer-info')
      .first()
      .evaluate((node) => getComputedStyle(node).filter)
    await expect(button).toHaveCSS('filter', infoHalo)
    await expect(button).toHaveCSS('width', '36px')
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(button).toHaveCSS('border-top-width', '0px')
    await expect(button).toHaveCSS('box-shadow', 'none')

    const box = await button.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x + box!.width).toBeGreaterThan(1280 - 40)
    expect(box!.y).toBeLessThan(40)

    await button.click()
    await expect(page.locator('.storm-picker')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.storm-picker')).toHaveCount(0)
    // Dismissing the picker leaves the panel closed and the button in place.
    await expect(page.locator('.cyclone-panel')).toHaveCount(0)
    await expect(button).toBeVisible()

    await button.click()
    await page.locator('.storm-picker-item', { hasText: OTHER_STORM_ID }).click()
    await expect(page.locator('.storm-picker')).toHaveCount(0)
    await expect(page.locator('.cyclone-panel')).toBeVisible()
    await expect.poll(() => panelName(page)).toBe(OTHER_STORM_ID)
    await expect(button).toHaveCount(0)
  })
})

test.describe('a frame that is on its way', () => {
  test('says so once the wait is worth mentioning, and stops saying it when it lands', async ({ page }) => {
    const served = await serveFixture(page, {
      // Wide enough that the 250ms gate and the 150ms poll cannot both be missed on a
      // loaded machine, and that the notice is observable rather than theoretical.
      delayMs: (f) => (f.name === WINDOW_FIELD ? 3000 : undefined),
    })
    await page.goto('/')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    // Read in one round-trip, so the two facts cannot be taken from different renders, and
    // polled, so a window that opens between attempts is not missed. Asserting them as two
    // separate locators is a race: the window is seconds wide, but the second assertion
    // starts after the first has already succeeded and can begin too late.
    //
    // Both at once, because they are the same fact said twice. A caption the reader has to
    // notice is not enough for a map that looks as authoritative as it did a moment ago.
    await expect
      .poll(() => page.evaluate(() => ({
        pending: document.querySelector('.layer-status')?.className.includes('is-pending') ?? false,
        stale: document.querySelector('.map-container')?.className.includes('is-stale') ?? false,
      })), { timeout: 30_000, intervals: [50, 100, 200] })
      .toEqual({ pending: true, stale: true })

    await expect(status(page)).toHaveCount(0, { timeout: 30_000 })
    await expect(dimmed(page)).toHaveCount(0)
    // The ramp comes back, because the ramp was the thing the reader could not trust.
    await expect(page.locator('.legend-gradient')).toBeVisible()
  })

  test('does not say anything for a frame that is already there', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect(page.locator('.legend-gradient')).toBeVisible()
    // The common case is not slow, and reporting it would mean a notice on every step of a
    // scrub.
    await page.waitForTimeout(1500)
    await expect(status(page)).toHaveCount(0)
    await expect(dimmed(page)).toHaveCount(0)
  })
})

test.describe('a frame that will not load', () => {
  test('says it failed rather than waiting for ever, and stops the probe', async ({ page }) => {
    const served = await serveFixture(page, { fail: (f) => f.name === WINDOW_FIELD })
    await page.goto('/')
    await waitForOpen(page, served)

    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect(status(page)).toHaveClass(/is-failed/)
    await expect(page.locator('.layer-retry')).toBeVisible()
    // The ramp describes the frame on screen, so it goes while the frame is wrong.
    await expect(page.locator('.legend-gradient')).toHaveCount(0)

    // The probe reads the raster on screen, so with a previous hour up it would answer
    // with a number labelled as the hour that was asked for.
    await expect.poll(() => probeCursor(page)).not.toBe('grab')
    await page.mouse.click(700, 450)
    await expect(page.locator('.map-callout-card')).toHaveCount(0)
  })

  test('recovers when the retry finds the frame, and gives the probe back', async ({ page }) => {
    // One request is refused, then the fixture behaves. A retry that cannot recover would
    // be worse than no retry button at all.
    const servedFixture = await serveFixture(page, {
      failOnce: (f) => f.name === WINDOW_FIELD && f.offsetHours === openingOffset,
    })
    await page.goto('/')
    await waitForOpen(page, servedFixture)

    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect(status(page)).toHaveClass(/is-failed/)
    const before = servedFixture.forField(WINDOW_FIELD).length

    await page.locator('.layer-retry').click()
    await expect(status(page)).toHaveCount(0, { timeout: 30_000 })
    await expect(page.locator('.legend-gradient')).toBeVisible()
    // Asking again, rather than quietly succeeding on a frame it already had.
    expect(servedFixture.forField(WINDOW_FIELD).length).toBeGreaterThan(before)

    await expect.poll(() => probeCursor(page)).toBe('grab')
    await page.mouse.click(700, 450)
    await expect(page.locator('.map-callout-card')).toBeVisible()
  })
})

test.describe('a frame that is there and has nothing in it', () => {
  test('explains an all-missing window, and stays quiet where the window has values', async ({
    page,
    served,
  }) => {
    await page.goto('/')
    await waitForOpen(page, served)

    // The window field is entirely missing at step zero: no block has elapsed yet. That is
    // a fact about the data, and it looks identical to a layer that failed.
    await page.locator('#map-layer-select').selectOption(WINDOW_FIELD)
    await expect(page.locator('.legend-gradient')).toBeVisible()
    await stepBackToZero(page)

    await expect(status(page)).toHaveClass(/is-empty/)
    await expect(status(page)).toContainText('six-hour')
    // Not an error: there is nothing to retry.
    await expect(page.locator('.layer-retry')).toHaveCount(0)
    // And not stale: the frame the playhead asked for is the one on screen.
    await expect(dimmed(page)).toHaveCount(0)

    // One step forward is a completed block, so there is nothing to explain.
    await page.getByLabel('Six hours later').click()
    await expect.poll(() => currentOffset(page)).toBe(6)
    await expect(status(page)).toHaveCount(0)
  })
})

test.describe('the wind, which is two fields rather than one', () => {
  test('reports the same three states for the layer the app opens on', async ({ page }) => {
    // The wind went through the prefetcher as the two fields it is made of, so its states
    // have to come from the same place or the opening layer is the one with no reporting.
    // No waitForOpen here on purpose: the wind is what it waits for, and this test is the
    // case where the wind never arrives.
    const served = await serveFixture(page, { fail: (f) => f.name === WIND_U })
    await page.goto('/')
    await expect(status(page)).toHaveClass(/is-failed/, { timeout: 30_000 })
    await expect(page.locator('.layer-retry')).toBeVisible()
    // Half a wind is not a wind, so the failure is reported rather than silently drawn
    // from the one component that did arrive.
    expect(served.forField(WIND_V).length).toBeGreaterThan(0)
    expect(await page.locator('.map-callout-card').count()).toBe(0)
  })
})

/** The name on the panel, which is the storm's id -- the fixture's storms have no names. */
const panelName = (page: Page) => page.locator('.cyclone-name').innerText()

/** The layout visibility of a MapLibre storm layer, for the panel's track. */
const trackLayerVisibility = (page: Page) =>
  page.evaluate(() => {
    const map = (window as never as {
      __knowindMap?: {
        getLayoutProperty?: (layer: string, property: string) => unknown
      }
    }).__knowindMap
    return map?.getLayoutProperty?.('storm-track-line', 'visibility') ?? null
  })

type FocusWindow = Window & {
  __knowindMap?: {
    getCenter: () => { lng: number; lat: number }
    getZoom: () => number
  }
}

const mapView = async (page: Page) => {
  const view = await page.evaluate(() => {
    const map = (window as FocusWindow).__knowindMap
    if (!map) return null
    const centre = map.getCenter()
    return { longitude: centre.lng, latitude: centre.lat, zoom: map.getZoom() }
  })
  if (!view) throw new Error('The map handle is not exposed; open with ?probe=1.')
  return view
}

/** The fixture storm's track position, in the same arithmetic the fixture uses. */
const stormPoint = (offsetHours: number) => ({
  latitude: 14 + offsetHours * 0.32,
  longitude: 138 + offsetHours * 0.55,
})

test.describe('storm focus', () => {
  test('opens on the advisory storm at the fitted scale, and steps without moving the camera', async ({
    page,
    served,
  }) => {
    // The fixture's advisory joins to 07L, so the map should pan to it after load. But
    // stepping through its hours while it is still in view must leave the camera alone:
    // stepping is for following the storm through time, not for re-centring every six
    // hours, and on a phone each needless flight drags the chart out from under the
    // card and back. The zoom is captured after the opening flight settles, so the
    // assertion is about preservation rather than about a particular level.
    //
    // The load flight is not a selection: it keeps the fitted basin zoom and only moves
    // the camera to the storm the panel opened on.
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)

    const opening = stormPoint(openingOffset)
    await expect
      .poll(async () => {
        const view = await mapView(page)
        return (
          Math.abs(view.longitude - opening.longitude) < 1 &&
          Math.abs(view.latitude - opening.latitude) < 1
        )
      })
      .toBe(true)
    // The fitted basin for the fixture's own bounds, before any flight: the scale the map
    // opened on. Small enough that the constant selection level cannot be mistaken for it.
    expect((await mapView(page)).zoom).toBeLessThan(STORM_SELECT_ZOOM - 0.5)

    const before = await mapView(page)
    await page.getByLabel('Six hours earlier').click()
    // The panel moves to the earlier hour while the camera stays: wait out any flight
    // that a re-centring implementation would have started, then assert stillness.
    await page.waitForTimeout(1500)
    const stayed = await mapView(page)
    expect(Math.abs(stayed.longitude - before.longitude)).toBeLessThan(1)
    expect(Math.abs(stayed.latitude - before.latitude)).toBeLessThan(1)
    expect(stayed.zoom).toBeCloseTo(before.zoom, 1)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)
  })

  test('draws no track or marker for a storm the reader did not select', async ({
    page,
    served,
  }) => {
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)

    const sourceIds = () =>
      page.evaluate(() => {
        const map = (window as unknown as {
          __knowindMap?: {
            querySourceFeatures: (source: string) => Array<{ properties?: Record<string, unknown> }>
          }
        }).__knowindMap
        if (!map) throw new Error('The map handle is not exposed; open with ?probe=1.')
        return [
          ...new Set(
            map
              .querySourceFeatures('storm-tracks')
              .map((feature) => String(feature.properties?.id ?? '')),
          ),
        ].sort()
      })

    await expect.poll(sourceIds).toEqual([OPENING_STORM_ID])

    await page.locator('.cyclone-selector').click()
    await page.locator('.storm-picker-item', { hasText: OTHER_STORM_ID }).click()
    await expect.poll(sourceIds).toEqual([OTHER_STORM_ID])
  })

  test('steps refocus when the storm has left the view', async ({ page, served }) => {
    // Pan away first so the storm is off screen; stepping must then fly back to it.
    // A panel describing a storm the map is not looking at is the failure the stay-put
    // rule above would otherwise produce, so the out-of-view case keeps its flight.
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)
    // Wait for the opening flight to land first: panning during it would be overridden
    // when the flight applies, and the step afterwards would find the storm in view.
    const opening = stormPoint(openingOffset)
    await expect
      .poll(async () => {
        const view = await mapView(page)
        return (
          Math.abs(view.longitude - opening.longitude) < 1 &&
          Math.abs(view.latitude - opening.latitude) < 1
        )
      })
      .toBe(true)
    await page.evaluate(() => {
      const map = (window as never as { __knowindMap?: { panBy: (offset: [number, number], options?: object) => void } }).__knowindMap
      map?.panBy([600, 300], { animate: false })
    })
    await page.getByLabel('Six hours earlier').click()
    const previous = stormPoint(openingOffset - 6)
    await expect
      .poll(async () => {
        const view = await mapView(page)
        return (
          Math.abs(view.longitude - previous.longitude) < 2 &&
          Math.abs(view.latitude - previous.latitude) < 2
        )
      })
      .toBe(true)
  })

  test('picking a storm moves the map, uses one fixed scale, and recenters wider', async ({
    page,
    served,
  }) => {
    // Selecting a storm is a request to look at that storm. Without the focus the panel
    // would describe a system the map is not looking at -- on a phone, one underneath the
    // card -- which is what the dropdown did: it switched the panel and left the camera.
    //
    // Moving between cyclones is a comparison, and a comparison needs the same ruler on
    // both. Inheriting the reader's zoom meant a storm picked from the fitted basin
    // arrived at basin scale -- a circulation a dozen pixels across -- and the same storm
    // picked after a zoom in arrived as a different size.
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)

    // The app opens on the fitted basin, which is not the selection scale. Asserted so
    // that a later change to the opening flight cannot quietly make this test pass.
    const openingZoom = (await mapView(page)).zoom
    expect(Math.abs(openingZoom - STORM_SELECT_ZOOM)).toBeGreaterThan(0.5)

    await page.locator('.cyclone-selector').click()
    await page.locator('.storm-picker-item', { hasText: OTHER_STORM_ID }).click()
    await expect.poll(() => panelName(page)).toBe(OTHER_STORM_ID)

    const target = stormCentre(OTHER_STORM_ID)
    await expect
      .poll(async () => {
        const view = await mapView(page)
        return {
          centred:
            Math.abs(view.longitude - target.longitude) < 1.5 &&
            Math.abs(view.latitude - target.latitude) < 1.5,
          zoom: Math.abs(view.zoom - STORM_SELECT_ZOOM) < 0.05,
        }
      })
      .toEqual({ centred: true, zoom: true })

    // The recenter control is for finding the storm again after the reader has moved the
    // map, not a second way to select it. Clicking it must not drop the reader back at the
    // close selection scale; it widens to the track scale, and never zooms in on a reader
    // who is already looking wider.
    const canvas = page.locator('.maplibregl-canvas')
    const box = await canvas.boundingBox()
    if (!box) throw new Error('map canvas has no box')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(
      box.x + box.width / 2 + 140,
      box.y + box.height / 2 + 90,
      { steps: 10 },
    )
    await page.mouse.up()

    const recenter = page.locator('.cyclone-recenter')
    await expect(recenter).toBeVisible()
    await recenter.click()

    const recenterTarget = stormCentre(OTHER_STORM_ID)
    await expect
      .poll(async () => {
        const view = await mapView(page)
        return {
          centred:
            Math.abs(view.longitude - recenterTarget.longitude) < 1.5 &&
            Math.abs(view.latitude - recenterTarget.latitude) < 1.5,
          zoom: Math.abs(view.zoom - STORM_RECENTER_ZOOM) < 0.05,
        }
      })
      .toEqual({ centred: true, zoom: true })
  })

  test('a storm picked after stepping lands on the step the panel is showing', async ({ page, served }) => {
    // The reported failure, and it needed two things to line up. The playhead is continuous
    // -- the slider moves in tenths -- so it is routinely not on a published step, and the
    // six-hour buttons added six to whatever it was and snapped the result to the nearest
    // published step. From +10 that is +16, which is nearer +18 than +12, so the button
    // skipped a step and threw away the step in between. Picking a storm then resolved
    // against the playhead, so the map centred on a step the reader had not asked for.
    await page.goto('/?probe=1&basemap=liberty')
    await waitForOpen(page, served)
    await expect.poll(() => panelName(page)).toBe(OPENING_STORM_ID)

    // Walk back to +6 for room ahead, then scrub to +10: between +6 and +12.
    for (const expected of [18, 12, 6]) {
      await page.getByLabel('Six hours earlier').click()
      await expect.poll(() => currentOffset(page)).toBe(expected)
    }
    await setOffset(page, 10)

    await page.getByLabel('Six hours later').click()
    // Wait for the playhead to move rather than for a fixed span, then assert where it
    // landed. A fixed wait is a race against the click landing, which is how this test
    // passed in isolation and failed in a full run.
    await expect.poll(() => currentOffset(page)).not.toBe(10)
    // The next published step, and not the one after it.
    const stepped = await currentOffset(page)
    expect(stepped).toBe(12)

    await page.locator('.cyclone-selector').click()
    await page.locator('.storm-picker-item', { hasText: OTHER_STORM_ID }).click()
    await expect.poll(() => panelName(page)).toBe(OTHER_STORM_ID)

    // The panel and the camera agree: the storm is centred on the hour the panel is showing.
    const target = otherStormPoint(stepped)
    await expect
      .poll(async () => {
        const view = await mapView(page)
        return Math.abs(view.longitude - target.longitude) < 1 && Math.abs(view.latitude - target.latitude) < 1
      })
      .toBe(true)
  })
})

/** OTHER_ID's own track, from the fixture: lon 120 + h*0.5, lat 18 + h*0.2. */
const otherStormPoint = (offsetHours: number) => ({
  latitude: 18 + offsetHours * 0.2,
  longitude: 120 + offsetHours * 0.5,
})

/** Put the playhead on an hour, as dragging the slider would. */
const setOffset = async (page: Page, offsetHours: number) => {
  await page.locator('.timeline-range').evaluate((element, value) => {
    const input = element as HTMLInputElement
    const set = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype, 'value',
    )!.set!
    set.call(input, String(value))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, offsetHours)
  await expect.poll(() => currentOffset(page)).toBeCloseTo(offsetHours, 1)
}

/** A fixture storm's centre at the step the app opens on. */
const stormCentre = (id: string) =>
  id === OPENING_STORM_ID
    ? { latitude: 14 + openingOffset * 0.32, longitude: 138 + openingOffset * 0.55 }
    : { latitude: 18 + openingOffset * 0.2, longitude: 120 + openingOffset * 0.5 }
