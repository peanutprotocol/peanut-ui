/**
 * The Accounts drawer on narrow phones: a status pill never covers the row's name and never leaves the row
 * (TASK-26313). The i18n overflow gate cannot see this: nothing clips, the two just draw over each other.
 * Portuguese has the longest words. Every API answer comes from a fixture.
 */

import { expect, test } from '@playwright/test'
import { openFixture } from '../shots/fixture-page'

// set up links, a transfer with no link, a transfer with its own step, the account limit
const FIXTURES = [
    'verification-accounts-nothing-set-up',
    'verification-accounts-waiting',
    'verification-accounts-ars-step',
    'verification-accounts-all-working',
]

test.use({ locale: 'pt-BR' })

for (const width of [320, 360]) {
    for (const fixture of FIXTURES) {
        test(`${fixture} at ${width}: no pill covers a name or leaves its row`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 })
            await openFixture(page, fixture, 'pt-BR')
            const rows = page.getByTestId('verification-accounts-drawer').locator('.ds-data-row')
            await expect(rows.first()).toBeVisible()
            const bad = await rows.evaluateAll((elements) =>
                elements.flatMap((row) => {
                    const box = row.getBoundingClientRect()
                    const name = row.querySelector('.ds-data-row-label')!.getBoundingClientRect()
                    return Array.from(row.querySelectorAll('.ds-data-row-value span, .ds-data-row-value button'))
                        .map((el) => el.getBoundingClientRect())
                        .some((el) => el.left < name.right || el.right > box.right + 0.5)
                        ? [(row as HTMLElement).innerText.replace(/\s+/g, ' ')]
                        : []
                })
            )
            expect(bad).toEqual([])
        })
    }
}
