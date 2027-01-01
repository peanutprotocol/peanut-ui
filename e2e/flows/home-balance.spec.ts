import { expect, test } from '@playwright/test'
import { openFixture } from '../shots/fixture-page'

test.use({ viewport: { width: 320, height: 667 }, locale: 'en' })

test('Home keeps the whole amount and its controls visible at double text size', async ({ page }) => {
    await openFixture(page, 'motion-live', 'en')
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })

    const amount = page.locator('.app-balance [aria-live]')
    const hide = page.getByRole('button', { name: 'Hide balance' })
    const deposit = page.getByRole('button', { name: 'Deposit +$24.32' })
    const charge = page.getByRole('button', { name: 'Card charge −$4.50' })
    await expect(amount).toHaveText('186.75')
    for (const item of [deposit, charge, page.getByText('$', { exact: true }).first(), amount, hide]) {
        await expect(item).toBeInViewport({ ratio: 0.99 })
    }

    await deposit.click()
    await expect(amount).toHaveText('211.07')
    await charge.click()
    await expect(amount).toHaveText('206.57')
    await expect(amount).toBeInViewport({ ratio: 0.99 })
    await hide.click()
    await expect(amount).toHaveText('****')
})
