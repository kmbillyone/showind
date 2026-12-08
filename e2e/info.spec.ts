// The info dialog beside the layer name: what it opens on, and what it can be browsed into.
//
// Two things are pinned here, one of them a bug that was live. The articles are filed by
// quantity while the layers are published by field, so the lookup behind the icon only ever
// resolved `wind`, `sst` and the steering composites -- every height, temperature, humidity,
// shear, rain, cloud and vertical-motion layer opened nothing at all. `gh500` is in the
// fixture for exactly that reason: it is one of the keys that used to be dead.
//
// About, its credits and the build row are one page; the scenarios below read it once per
// language instead of closing and reopening the dialog for each fact.

import { execFileSync } from 'node:child_process'

import { expect, test, waitForOpen } from './harness'

/** The commit this suite is built from, read the same way `vite.config.ts` reads it. */
const headCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
}).trim()

const openInfo = async (page: import('@playwright/test').Page) => {
  await page.locator('.map-layer-info').first().click()
  await expect(page.getByTestId('info-backdrop')).toBeVisible()
}

const currentPane = (page: import('@playwright/test').Page) =>
  page.locator('.info-pane .article-title').first().innerText()

test.describe('the info dialog', () => {
  test('opens on the layer on screen and lists every article', async ({ page, served }) => {
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)
    await openInfo(page)
    await expect(page.locator('.info-dialog .article-title').first()).toHaveText(
      'ShoWIND 風報 Information Centre',
    )
    // The app opens on the wind, so the wind's own article is what should be showing.
    expect(await currentPane(page)).toMatch(/wind/i)

    // The menu is built from the article files, so a menu that has quietly shrunk is a menu
    // that has stopped offering something the site can still explain.
    const items = await page.locator('.info-menu-item').allInnerTexts()
    expect(items.length).toBeGreaterThanOrEqual(13)
    expect(items[0]).toMatch(/about showind/i)
    expect(items[1]).toBe('Data updates')
    // The three steering bands are one article now: one physical concept at three depths.
    expect(items.filter((text) => /steering|引導/i.test(text)).length).toBe(1)
    expect(items.some((text) => /vertical motion|垂直運動/i.test(text))).toBe(true)
    // The menu is a list, not a table of contents for the layer picker.
    await expect(page.locator('.info-menu-heading')).toHaveCount(0)

    // The information centre is prose, not a caption on a control. The sizes are pinned
    // because a later style edit elsewhere would otherwise silently shrink it back.
    await expect(page.locator('.info-dialog .article-title').first()).toHaveCSS('font-size', '17px')
    await expect(page.locator('.info-pane .article-body').first()).toHaveCSS('font-size', '15px')
    await expect(page.locator('.info-menu-item').first()).toHaveCSS('font-size', '14.5px')
  })

  test('resolves a published field, returns to it after browsing away, and closes either way', async ({
    page,
    served,
  }) => {
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)

    // `gh500` is a real palette key the fixture publishes, and not an article key: the
    // articles call the quantity `height`. This is the pair that used to return nothing, so
    // the icon beside the layer name opened no dialog at all.
    await page.locator('#map-layer-select').selectOption('gh500')
    await openInfo(page)
    expect(await currentPane(page)).toMatch(/geopotential|height/i)
    const height = await currentPane(page)

    // Closing and reopening resets to the layer on screen rather than to whatever the reader
    // last read, which is what makes the icon usable for finding out what this layer is.
    await page.locator('.info-menu-item').first().click()
    await expect(page.locator('.info-pane h2')).toContainText(/About ShoWIND 風報/i)

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('info-backdrop')).toHaveCount(0)
    await openInfo(page)
    expect(await currentPane(page)).toBe(height)

    await page.locator('[data-testid="info-backdrop"]').click({ position: { x: 5, y: 5 } })
    await expect(page.getByTestId('info-backdrop')).toHaveCount(0)
  })

  test('carries the credits, the build row and the contact details on About', async ({
    page,
    served,
  }) => {
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)

    // The MapLibre attribution widget is gone from the map. The library still creates its
    // empty control containers, so the corner is checked for content rather than for the
    // container itself.
    await expect(page.locator('.maplibregl-ctrl-attrib')).toHaveCount(0)
    await expect(page.locator('.maplibregl-ctrl-bottom-right > *')).toHaveCount(0)

    await openInfo(page)
    await page.locator('.info-menu-item').first().click()
    await expect(page.locator('.info-pane h2')).toContainText(/About ShoWIND 風報/i)

    await test.step('credits the basemap on About', async () => {
      const credits = page.locator('.about-credits')
      await expect(credits).toBeVisible()
      await expect(credits).toContainText('OpenFreeMap')
      await expect(credits).toContainText('OpenStreetMap')
      await expect(
        credits.locator('a[href="https://www.openstreetmap.org/copyright"]'),
      ).toHaveCount(1)
    })

    await test.step('shows which build it is from', async () => {
      // The build row is the point of putting version information in About: Cloudflare
      // marks a Pages deployment successful whether or not the branch has moved on, so the
      // commit is the only thing on screen that can answer "is this current".
      //
      // This suite builds inside a git checkout, so it has a real commit -- and asserting
      // it is the real one is what proves the whole chain: the build reads git, Vite
      // substitutes the value, and the dialog prints it.
      const version = page.locator('.info-system-row', { hasText: /build|版本/i })
      await expect(version).toHaveCount(1)
      await expect(version).toContainText(headCommit.slice(0, 7))
      await expect(version).toContainText(/HKT/)
    })

    await test.step('names the lab in the page’s own language', async () => {
      const english = page.locator('.info-pane .about-lab-link')
      await expect(english).toHaveText('LittleAI Lab')
      await expect(english).toHaveAttribute('href', 'https://littleai.space')
      await expect(english).toHaveAttribute('target', '_blank')
      await expect(english).toHaveAttribute('rel', 'noopener noreferrer')
    })

    await test.step('says nothing about how it is built', async () => {
      // A public page. About used to name the map library, the renderer, the language model
      // and every URL parameter the interface accepts, none of which tells a reader of a
      // cyclone forecast anything -- and naming a renderer that silently falls back from
      // one to the other reads as a boast rather than an explanation.
      const text = await page.locator('.info-pane').innerText()
      for (const term of [
        /maplibre/i, /webgpu/i, /webgl/i, /\bLLM\b/i, /particle/i, /frame time/i,
        /\?demo/, /\?density/, /\?renderer/, /\?chrome/, /\?basemap/, /heatres/i,
      ]) {
        expect(text, `About mentions ${term}`).not.toMatch(term)
      }
      // The model caveat that used to close this page is gone.
      expect(text).not.toMatch(/not an official warning|官方警告/)
    })

    // The same page in Chinese: the contact section and the lab name are translated,
    // not transliterated. A second load is the cost of changing language in this app.
    await page.goto('/?lang=zh-Hant&basemap=liberty')
    await waitForOpen(page, served)
    await page.locator('.map-brand').click()
    await expect(page.locator('.info-pane h2')).toContainText(/關於 ShoWIND 風報/i)

    await test.step('puts a contact section between the features and the credits', async () => {
      const headings = await page.locator('.about-section-heading').allInnerTexts()
      expect(headings).toEqual(['平台特色', '聯絡', '地圖資料與版權'])
      const contact = page.locator('.about-contact-email')
      await expect(contact).toHaveText('contact@littleai.space')
      await expect(contact).toHaveAttribute('href', 'mailto:contact@littleai.space')
      await expect(page.locator('.about-contact')).toContainText('歡迎提出寶貴意見')
    })

    await expect(page.locator('.info-pane .about-lab-link')).toHaveText('小艾實驗室')
  })

  test('keeps one size while the article changes, and pins its header over the prose', async ({
    page,
    served,
  }) => {
    // Switching from a short layer article to About used to resize the card. A long article
    // then scrolled the dialog's own title and close control out of view; the header now
    // sits outside the article pane, which is the only thing that scrolls.
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)
    await openInfo(page)

    const dialog = page.locator('.info-dialog')
    const header = page.locator('.info-dialog .article-header')
    const first = await dialog.boundingBox()
    const headerBox = await header.boundingBox()
    expect(first).not.toBeNull()
    expect(headerBox).not.toBeNull()

    await page.locator('.info-menu-item').first().click()
    await expect(page.locator('.info-pane h2')).toContainText(/About ShoWIND 風報/i)

    const about = await dialog.boundingBox()
    expect(about).not.toBeNull()
    expect(Math.round(about!.width)).toBe(Math.round(first!.width))
    expect(Math.round(about!.height)).toBe(Math.round(first!.height))

    // The spacing the page asks for: 1.5rem under the dialog title, 2rem above the build
    // row, and the build's label and value beside each other rather than a rail apart.
    await expect(header).toHaveCSS('margin-bottom', '24px')
    await expect(page.locator('.info-system')).toHaveCSS('margin-top', '32px')
    const label = page.locator('.info-system-row dt')
    const value = page.locator('.info-system-row dd')
    const labelBox = await label.boundingBox()
    const valueBox = await value.boundingBox()
    expect(labelBox).not.toBeNull()
    expect(valueBox).not.toBeNull()
    expect(valueBox!.x - (labelBox!.x + labelBox!.width)).toBeLessThan(12)

    const pane = page.locator('.info-pane')
    // The information centre reuses the advisory panel's thin scrollbar on a desktop.
    await expect(pane).toHaveCSS('scrollbar-gutter', 'stable')
    await expect(pane).toHaveCSS('padding-right', '10px')
    await expect(page.locator('.info-menu')).toHaveCSS('scrollbar-gutter', 'stable')
    await expect(page.locator('.info-menu')).toHaveCSS('padding-right', '10px')
    await pane.evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    const after = await header.boundingBox()
    expect(after).not.toBeNull()
    expect(Math.round(after!.y)).toBe(Math.round(headerBox!.y))
    await expect(header).toBeVisible()
  })

  test('renders the wordmark and gives the header controls a larger hover surface', async ({
    page,
    served,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)

    const brand = page.locator('.map-brand')
    await expect(brand.locator('.brand-sho')).toHaveText('Sho')
    await expect(brand.locator('.brand-wind')).toHaveText('WIND')
    await expect(brand.locator('.brand-cn')).toHaveText('風報')
    await expect(brand.locator('.brand-cn')).toBeVisible()

    const styles = await brand.evaluate((element) => {
      const sho = element.querySelector('.brand-sho') as HTMLElement
      const wind = element.querySelector('.brand-wind') as HTMLElement
      return {
        shoColor: getComputedStyle(sho).color,
        windColor: getComputedStyle(wind).color,
        windWeight: getComputedStyle(wind).fontWeight,
      }
    })
    expect(styles.shoColor).toBe('rgba(11, 13, 16, 0.46)')
    expect(styles.windColor).toBe('rgb(11, 13, 16)')
    expect(styles.windWeight).toBe('900')

    const picker = page.locator('.map-layer-picker')
    const info = page.locator('.map-layer-info').first()
    const name = page.locator('.map-layer-name')
    const separator = page.locator('.map-title-separator')
    const chevron = page.locator('.map-layer-chevron')
    await expect(brand).toHaveCSS('height', '36px')
    await expect(picker).toHaveCSS('height', '36px')
    await expect(info).toHaveCSS('height', '36px')

    // The halo is one treatment across the row. It was a text-shadow on the words, a
    // box-shadow on the separator and a filter on the icons; these four comparisons pin
    // them to the info icon's filter, which is the one the reader sees first.
    const halo = await info.evaluate((element) => getComputedStyle(element).filter)
    expect(halo).not.toBe('none')
    for (const element of [brand, separator, name, chevron]) {
      await expect(element).toHaveCSS('filter', halo)
    }

    await picker.hover()
    await expect(picker).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.38)')
    await info.hover()
    await expect(info).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.38)')

    await brand.click()
    await expect(page.getByTestId('info-backdrop')).toBeVisible()
    await expect(page.locator('.info-pane h2')).toContainText(/About ShoWIND 風報/i)

    // The phone keeps the compact Latin half so the layer name still has room.
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(brand.locator('.brand-cn')).toBeHidden()
  })

  test('keeps the phone title row to the wordmark, the layer and info', async ({ page, served }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)

    // A long layer name is the case the row has to survive: it ends in an ellipsis
    // rather than pushing the info icon off the screen.
    await page.locator('#map-layer-select').selectOption('steer_mid')
    const row = await page.evaluate(() => {
      const box = (selector: string) => {
        const element = document.querySelector(selector)
        if (!element) return null
        const rect = element.getBoundingClientRect()
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          right: rect.right,
          bottom: rect.bottom,
        }
      }
      const name = document.querySelector('.map-layer-name') as HTMLElement | null
      const chevron = document.querySelector('.map-layer-chevron') as HTMLElement | null
      const picker = document.querySelector('.map-layer-picker') as HTMLElement | null
      const separator = document.querySelector('.map-title-separator') as HTMLElement | null
      if (!name || !chevron || !picker) return null
      const nameStyle = getComputedStyle(name)
      const nameBox = name.getBoundingClientRect()
      const chevronBox = chevron.getBoundingClientRect()
      return {
        brand: box('.map-brand'),
        picker: box('.map-layer-picker'),
        info: box('.map-layer-info-help'),
        settings: box('.map-layer-info-settings'),
        separatorDisplay: separator ? getComputedStyle(separator).display : 'NONE',
        nameOverflow: nameStyle.overflow,
        nameTextOverflow: nameStyle.textOverflow,
        nameWhiteSpace: nameStyle.whiteSpace,
        nameScrollWidth: name.scrollWidth,
        nameClientWidth: name.clientWidth,
        namePaddingRight: Number.parseFloat(nameStyle.paddingRight),
        nameRight: nameBox.right,
        chevronLeft: chevronBox.left,
        pickerRight: picker.getBoundingClientRect().right,
        viewportWidth: window.innerWidth,
      }
    })
    expect(row).not.toBeNull()

    // The row shows the wordmark, its separator, the layer and the info icon. The gear
    // has left it for the column underneath.
    expect(row!.brand).not.toBeNull()
    expect(row!.picker).not.toBeNull()
    expect(row!.info).not.toBeNull()
    expect(row!.separatorDisplay).toBe('block')
    expect(row!.info!.right).toBe(row!.viewportWidth - 12)
    expect(row!.settings!.y).toBeGreaterThanOrEqual(row!.info!.bottom)

    // The name is the part that gives way, and the caret sits at its end rather than a
    // comfortable desktop gap away from it.
    expect(row!.nameOverflow).toBe('hidden')
    expect(row!.nameTextOverflow).toBe('ellipsis')
    expect(row!.nameWhiteSpace).toBe('nowrap')
    expect(row!.nameScrollWidth).toBeGreaterThan(row!.nameClientWidth)
    const caretGap = row!.chevronLeft - (row!.nameRight - row!.namePaddingRight)
    expect(caretGap).toBeGreaterThanOrEqual(0)
    expect(caretGap).toBeLessThan(8)
  })

  test('lists data updates below About and shows the sources this run carries', async ({
    page,
    served,
  }) => {
    await page.goto('/?basemap=liberty')
    await waitForOpen(page, served)
    await openInfo(page)

    const items = await page.locator('.info-menu-item').allInnerTexts()
    expect(items[0]).toMatch(/about showind/i)
    expect(items[1]).toBe('Data updates')

    await page.getByRole('button', { name: 'Data updates', exact: true }).click()
    await expect(page.locator('.info-pane h2')).toHaveText('Data updates')
    const rows = page.locator('.data-updates-table tbody tr')
    await expect(rows).toHaveCount(2)
    const aifsRow = rows.filter({ hasText: 'AIFS' })
    await expect(aifsRow).toContainText('Forecast based on')
    await expect(aifsRow.locator('.data-update-when').first()).toHaveText(
      /^\d{2}\/\d{2} \d{2}:\d{2}$/,
    )
    await expect(aifsRow.locator('.data-update-content').first()).toHaveText(
      /^Forecast based on \d{2}:\d{2}$/,
    )
    // The fixture's observed track is HKO's, and its packet carries no run-level advisory
    // reports, so exactly the two sources with data are listed. A missing source is not a
    // row with a guessed time.
    const hkoRow = rows.filter({ hasText: 'HKO' })
    await expect(hkoRow).toContainText('Observation and forecast based on')
    await expect(hkoRow.locator('.data-update-content').first()).toHaveText(
      /^Observation and forecast based on \d{2}:\d{2}$/,
    )
    const headers = await page
      .locator('.data-updates-table thead th')
      .allTextContents()
    expect(headers).toEqual([
      'Source',
      'Last update time',
      'Last update content',
      'Next expected',
      'Next update content',
    ])
  })

  test('shows the data updates table in Chinese with dd/mm dates', async ({ page, served }) => {
    await page.goto('/?lang=zh-Hant&basemap=liberty')
    await waitForOpen(page, served)
    await openInfo(page)

    await page.getByRole('button', { name: '數據更新', exact: true }).click()
    const headers = await page
      .locator('.data-updates-table thead th')
      .allTextContents()
    expect(headers).toEqual([
      '來源',
      '最後更新時間',
      '最後更新內容',
      '預計下次更新',
      '下次更新內容',
    ])
    const aifs = page
      .locator('.data-updates-table tbody tr')
      .filter({ hasText: 'AIFS' })
    await expect(aifs.locator('.data-update-when').first()).toHaveText(
      /^\d{2}\/\d{2} \d{2}:\d{2}$/,
    )
    await expect(aifs.locator('.data-update-content').first()).toHaveText(
      /^基於 \d{2}:\d{2} 的預報$/,
    )
  })

  test('uses the same heading rhythm on article pages as on About, and renders long-form articles', async ({
    page,
    served,
  }) => {
    await page.goto('/?lang=zh-Hant&basemap=liberty')
    await waitForOpen(page, served)
    await page.locator('#map-layer-select').selectOption('gh500')
    await openInfo(page)

    const styleOf = (selector: string) =>
      page.locator(selector).first().evaluate((element) => {
        const style = getComputedStyle(element)
        return {
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          marginTop: style.marginTop,
          marginBottom: style.marginBottom,
          lineHeight: style.lineHeight,
        }
      })

    const articleTitle = await styleOf('.info-pane h2.article-title')
    const markdownHeading = await styleOf('.info-pane .markdown-article h2')

    // The long-form Chinese layer article is rendered from Markdown, not from the short
    // structured copy: the table and the prose are what a reader opens the height article
    // for.
    const pane = page.locator('.info-pane')
    await expect(pane.locator('.markdown-article')).toBeVisible()
    await expect(pane.locator('.markdown-article h2').first()).toHaveText('一覽')
    await expect(pane.locator('.markdown-article table')).not.toHaveCount(0)
    await expect(pane.locator('.markdown-article')).toContainText('5880')
    await expect(pane.locator('.markdown-article')).toContainText('副熱帶高壓')

    await page.locator('.info-menu-item').first().click()
    await expect(page.locator('.info-pane h2')).toContainText(/關於 ShoWIND 風報/i)
    const aboutTitle = await styleOf('.info-pane h2')
    const aboutSection = await styleOf('.about-section-heading')

    // The page title and the second-level section headings are one style each, across
    // About and the layer articles. Before this, an article opened two pixels smaller
    // than About and its 一覽 heading was two pixels larger than 平台特色.
    expect(articleTitle).toEqual(aboutTitle)
    expect(markdownHeading).toEqual(aboutSection)
    expect(articleTitle.fontSize).toBe('21px')
    expect(markdownHeading.fontSize).toBe('17px')
  })
})
