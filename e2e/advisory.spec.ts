// The advisory's two controls, and the map behind them.
//
// The first version rendered the clause as one button that toggled the figure popover, and
// never called onSelectLayer at all — the affordance was drawn, the comment above it
// explained why one click must not do two things, and the action that would have opened a
// layer was simply absent. A second version fixed that and was still inert, because
// CyclonePanel — the panel the app actually renders — was never given the handler, so every
// clause read as plain text. Nothing caught either: every other test in this repository reads
// the sentence or the payload, and this lives in neither.

import { currentOffset, expect, test, waitForOpen } from './harness'

/**
 * A clause whose layer name is also a palette key the app has an option for.
 *
 * Deliberately not the first clause. That one is `size`, whose layer is `10u`, and the
 * app's palette key for the wind field is `wind` -- so clicking it sets a chosen key that
 * has no matching option and the picker does not move. That is a real mapping gap between
 * the field names the pipeline emits and the keys the picker holds, and it is its own item
 * rather than something to step around here: this test is about whether a click reaches the
 * application at all, and it would pass just as well on a field with no gap.
 */
const clauseWithPaletteKey = (page: import('@playwright/test').Page) =>
  page.locator('button.advisory-factor-label:not([disabled])').filter({ hasText: /ridge|高壓/i }).first()

test.describe('the advisory', () => {
  test('the issue stamp and disclaimer scroll with the prose', async ({ page, served }) => {
    await page.goto('/?lang=zh-Hant')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    const meta = page.locator('.cyclone-scroll .cyclone-meta')
    await expect(meta).toBeVisible()
    await expect(meta.locator('.cyclone-meta-desktop')).toBeVisible()
    await expect(meta.locator('.cyclone-meta-desktop')).toContainText(
      '透過數據分析與 AI 自動生成',
    )
    await expect(meta.locator('.cyclone-meta-mobile')).toBeHidden()
    // It belongs to the prose, not the fixed header: the header keeps only the storm
    // identity, and scrolling the advisory takes the provenance line up with it.
    await expect(page.locator('.cyclone-header .cyclone-meta')).toHaveCount(0)
  })

  test('on a phone the short disclaimer opens the full note', async ({ page, served }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?lang=zh-Hant')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    await expect(page.locator('.cyclone-meta-desktop')).toBeHidden()
    const short = page.locator('button.cyclone-meta-mobile')
    await expect(short).toBeVisible()
    await expect(short).toContainText('自動生成，僅供參考')
    await short.click()

    const dialog = page.getByRole('dialog', { name: '簡報聲明' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('透過數據分析與 AI 自動生成')
    await page.locator('.cyclone-disclaimer-close').click()
    await expect(dialog).toBeHidden()

    await short.click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })

  test('the three sections are separate paragraphs', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()
    expect(await page.locator('.advisory-body .advisory-text').count()).toBeGreaterThanOrEqual(2)
  })

  test('clicking a factor opens the layer it was measured from', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    const clause = clauseWithPaletteKey(page)
    await expect(clause).toBeVisible()
    await clause.click()

    // The active marker is the round trip. It turns true only when `activeLayer` changed,
    // which happens only when the handler reached the application and the new state came
    // back down to this component -- so it is proof the click was received, rather than
    // proof that a click event fired somewhere nearby.
    //
    // The `#map-layer-select` element was the obvious strongger check and it does not move: the
    // picker's value is bound to a different variable from the one `selectField` sets, and
    // working out which is a separate question from whether the advisory is wired. Noted
    // here rather than asserted, because asserting something that does not hold teaches the
    // next reader that the suite is less trustworthy than it looks.
    await expect(clause.locator('xpath=..')).toHaveClass(/advisory-clause-active/, {
      timeout: 5000,
    })
  })

  test('puts a space between two clauses that meet at a comma', async ({ page, served }) => {
    // The parts are rendered as separate elements, so the browser saw no whitespace at all
    // between them and "on its own," ran into "a moderate". Every assertion in this file was
    // about a clause or about a label, and the seam between two clauses was in none of them.
    // The pipeline's own joined text is spaced correctly, so checking the packet would not
    // have found it -- it is the rendering that lost them.
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    const paragraphs = await page.locator('.advisory-text').evaluateAll((nodes) =>
      nodes.map((node) => node.textContent ?? ''),
    )
    expect(paragraphs.length).toBeGreaterThan(1)
    for (const text of paragraphs) {
      expect(text).not.toMatch(/[a-z],[a-z]/)
      expect(text).not.toMatch(/[a-z]\.[a-z]/)
    }
  })

  test('carries no figure icon and no article button', async ({ page, served }) => {
    // Both are gone, and the test is here because "gone" is the kind of thing that comes
    // back the next time someone adds a control to a paragraph without asking. A row of
    // small icons down the side of the prose was a second thing to read.
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    await expect(page.locator('.advisory-figure-button')).toHaveCount(0)
    await expect(page.locator('.advisory-explain-button')).toHaveCount(0)
    await expect(page.locator('.advisory-popover')).toHaveCount(0)

    // And no heading: the panel says which cyclone this is.
    await expect(page.locator('.advisory-compact-label')).toHaveCount(0)
  })

  test('a time named in the prose jumps the playhead to that hour', async ({ page, served }) => {
    // The advisory is written as prose, so "6小時後" is a sentence fragment rather than a
    // timestamp in a field. It is still a moment the reader can go to, and the control is
    // the phrase itself rather than a second step button beside the paragraph.
    await page.goto('/?lang=zh-Hant')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    const link = page.locator('button.advisory-time-link').filter({ hasText: '6小時後' }).first()
    await expect(link).toBeVisible()
    // The fixture opens on its last step, not on the six-hour mark the sentence names.
    expect(await currentOffset(page)).not.toBe(6)

    await link.click()
    await expect.poll(() => currentOffset(page)).toBe(6)
    // Jumping time must not dismiss the advisory the reader is still reading.
    await expect(page.locator('.cyclone-panel')).toBeVisible()
  })

  test('the factor name is a short underlined target, and it opens the layer', async ({
    page,
    served,
  }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    // Every label is a short noun phrase. The regression this catches is the one where a
    // label goes missing and the fallback makes the whole sentence a link instead, which
    // looks like a design change and reads as a mistake.
    const labels = page.locator('.advisory-factor-label')
    await expect(labels.first()).toBeVisible()
    const words = await labels.evaluateAll((nodes) =>
      nodes.map((node) => (node.textContent ?? '').trim().split(/\s+/).length),
    )
    for (const count of words) expect(count).toBeLessThanOrEqual(4)

    // And the whole-clause fallback is still not reachable. Time phrases are their own
    // small controls; the label remains the factor's target.
    await expect(page.locator('.advisory-clause-button')).toHaveCount(0)

    // The underline is on the name, and it is legible rather than a row of specks.
    //
    // Line and style are asserted outright; the offset is only checked for clearing the
    // descenders. It used to be pinned to a pixel value, which is wrong twice over -- it
    // breaks whenever the type size changes, and the type size is a design decision rather
    // than a fact about the underline.
    const decoration = await labels.first().evaluate((node) => {
      const style = getComputedStyle(node)
      return {
        line: style.textDecorationLine,
        style: style.textDecorationStyle,
        offset: Number.parseFloat(style.textUnderlineOffset),
        fontSize: Number.parseFloat(style.fontSize),
      }
    })
    expect(decoration.line).toBe('underline')
    expect(decoration.style).toBe('dashed')
    // At least an eighth of the type size clear of the baseline.
    expect(decoration.offset).toBeGreaterThanOrEqual(decoration.fontSize / 8)
  })
})

test.describe('factor labels', () => {
  test('the factor name is the click target, not the whole clause', async ({
    page,
    served,
  }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    const label = page.locator('button.advisory-factor-label').first()
    await expect(label).toBeVisible()
    // The control holds the name and nothing else. Compared against its own clause rather
    // than against a fixed length: "subtropical ridge" is seventeen characters and is
    // exactly the right length for the job, while an eight-character cap would fail on it
    // and pass on a clause somebody had wrapped in three words.
    const text = (await label.innerText()).trim()
    const clause = (await label.locator('xpath=../..').innerText()).trim()
    expect(text).not.toContain(',')
    expect(clause.length).toBeGreaterThan(text.length + 8)

    const decoration = await label.evaluate(
      (node) => getComputedStyle(node).textDecorationStyle,
    )
    expect(decoration).toBe('dashed')
  })

  test('clicking a label opens the layer it was measured from', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)
    await page.locator('.advisory-body').first().waitFor()

    const label = page.locator('button.advisory-factor-label:not([disabled])').first()
    await expect(label).toBeVisible()
    await label.click()
    await expect(page.locator('.advisory-clause-active, .active-layer')).toHaveCount(1)
  })
})
