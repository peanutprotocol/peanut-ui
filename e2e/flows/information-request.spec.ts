/**
 * A provider's request for more information (TASK-25645, mono projects/bridge-rfis.md 3.4 and 3.5): the account
 * drawer of an open request holds its deadline and opens the questions; each item is one step; the one send
 * ends on "Answers sent". UI state only: every API answer comes from a fixture
 * (`?__fixture=information-request-*`, src/dev/fixtures/information-requests.ts). Backend truth belongs to Nutcracker.
 */

import { expect, test, type Page } from '@playwright/test'
import { dismissModals } from '../utils/dismiss-modals'

test.use({ viewport: { width: 375, height: 667 } })

async function open(page: Page, route: string, fixture: string) {
    const separator = route.includes('?') ? '&' : '?'
    await page.goto(`${route}${separator}__fixture=${fixture}`, { waitUntil: 'domcontentloaded' })
    await page.addStyleTag({ content: '[data-testid="fixture-banner"]{display:none!important}' })
    await dismissModals(page)
}

test('the drawer of an open request shows the deadline and opens the questions', async ({ page }) => {
    await open(page, '/home?verification=account&verificationFor=USD', 'information-request-account-open')
    const drawer = page.getByTestId('verification-account-drawer')
    await expect(drawer).toContainText('Action needed', { timeout: 60_000 })
    await expect(page.getByTestId('information-request-deadline')).toHaveText(
        "Answer by January 4, 2027. Without your answer, our provider can't open this account."
    )
    await drawer.getByRole('button', { name: 'Continue' }).click()
    await expect(page).toHaveURL(/\/settings\/verification\/request\?request=fixture-information-request/)
    await expect(page.getByTestId('information-request-item-1')).toBeVisible({ timeout: 60_000 })
})

test('each item is one step, and the one send ends on Answers sent', async ({ page }) => {
    const sent: string[] = []
    await page.addInitScript(() => {
        ;(window as Window & { __fixtureRequests?: string[] }).__fixtureRequests = []
    })
    await open(page, '/settings/verification/request?request=fixture-information-request', 'information-request-flow')
    const text = page.getByTestId('information-request-text')
    const next = page.getByTestId('information-request-continue')

    await expect(page.getByTestId('information-request-item-1')).toBeVisible({ timeout: 60_000 })
    await expect(next).toBeDisabled()
    await text.fill('From my salary')
    await next.click()

    await expect(page.getByTestId('information-request-item-2')).toBeVisible()
    await text.fill('Nurse at a hospital')
    await next.click()

    await expect(page.getByTestId('information-request-item-3')).toBeVisible()
    await expect(next).toBeDisabled()
    await page.getByTestId('information-request-file-input').setInputFiles({
        name: 'statement.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4'),
    })
    await expect(page.getByText('statement.pdf')).toBeVisible()
    await next.click()

    // the typed text stays out of the URL: it reaches analytics and logs
    expect(page.url()).not.toContain('salary')
    await expect(page.getByTestId('information-request-send-step')).toContainText('From my salary')
    await page.getByTestId('information-request-send').click()
    await expect(page.getByTestId('information-request-sent')).toContainText('Answers sent')

    sent.push(
        ...(await page.evaluate(() => (window as Window & { __fixtureRequests?: string[] }).__fixtureRequests ?? []))
    )
    expect(sent.filter((call) => call.startsWith('POST /users/information-requests/'))).toHaveLength(1)
})
