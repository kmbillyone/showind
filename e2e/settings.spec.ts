import { expect, test, waitForOpen } from './harness'

test.describe('preferences', () => {
  test('the gear beside the layer info opens the language control', async ({ page, served }) => {
    await page.goto('/')
    await waitForOpen(page, served)

    const gear = page.locator('.map-layer-info').nth(1)
    await expect(gear).toBeVisible()
    await expect(gear).toHaveAttribute('aria-haspopup', 'dialog')
    await gear.click()

    const modal = page.locator('.settings-dialog')
    await expect(modal).toBeVisible()
    await expect(page.locator('#settings-language')).toBeVisible()
    await expect(page.locator('#settings-theme')).toHaveCount(0)

    await page.locator('#settings-language').selectOption('zh-Hant')
    await expect(modal.locator('h2')).toHaveText('設定')

    await modal.locator('.article-close').click()
    await expect(modal).toHaveCount(0)
  })
})
