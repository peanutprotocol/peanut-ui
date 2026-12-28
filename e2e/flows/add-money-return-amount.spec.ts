/**
 * Add money for a payment, then go back (TASK-26213).
 *
 * The payment screen and the peso top-up page both keep an `amount` in the
 * URL. The top-up's amount ($6.90 to add) came back as the payment's: a Pix
 * payment of $10 returned as R$6.90. It never was in the payment's URL: the
 * payment screen's first render read the last write of the page it came from.
 *
 * No API and no login: `?__fixture=` fakes the session and every answer.
 */

import { expect, test, type Page } from '@playwright/test'
import { fixtureHref } from '../../src/dev/fixtures/active'
import { FIXTURES } from '../../src/dev/fixtures/registry'
import { blockExternal, HIDE_FIXTURE_BANNER_CSS, seenOnceModals } from '../shots/fixture-page'

const amountField = (page: Page) => page.locator('input[inputmode="decimal"]').first()

async function openPayment(page: Page, name: string) {
    await blockExternal(page, name)
    await page.addInitScript(seenOnceModals, 'AR')
    await page.goto(fixtureHref(FIXTURES[name].route, name), { waitUntil: 'domcontentloaded' })
    await page.addStyleTag({ content: HIDE_FIXTURE_BANNER_CSS })
    await expect(amountField(page)).toBeVisible({ timeout: 60_000 })
}

/** Add $X → the ARS account → the top-up page with its own amount → back on the payment. */
async function openPesoTopUpAndGoBack(page: Page, addButton: string, topUp: string) {
    await page.getByTestId(addButton).click()
    await page.getByTestId('card-add-money-rail-bank_transfer_ar').click()
    await page.waitForURL((url) => url.pathname.startsWith('/add-money/'))
    await expect(amountField(page)).toHaveValue(topUp)
    // the page writes its amount to the URL as it opens
    await page.waitForTimeout(500)
    await page.getByTestId('nav-back').first().click()
    await page.waitForURL((url) => !url.pathname.startsWith('/add-money'))
    await expect(amountField(page)).toBeVisible()
}

test('a Pix payment never takes the peso top-up amount', async ({ page }) => {
    await openPayment(page, 'qr-pay-add-money-ars')
    await page.getByRole('button', { name: 'Switch currency' }).click()
    await amountField(page).fill('10')
    await openPesoTopUpAndGoBack(page, 'qr-pay-add-money', '6.90')
    await expect(amountField(page)).toHaveValue('')
})

test('a $10 link stays $10 after the peso top-up page', async ({ page }) => {
    await openPayment(page, 'send-link-add-money-ars')
    await expect(amountField(page)).toHaveValue('10')
    await openPesoTopUpAndGoBack(page, 'send-link-add-money', '6.80')
    await expect(amountField(page)).toHaveValue('10')
})
