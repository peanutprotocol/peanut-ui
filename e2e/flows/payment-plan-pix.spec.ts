/**
 * Sign-up payment-plan step for Brazil residents picking Pix:
 * picking Pix for funding without choosing a spending channel must never leave Continue silently blocked.
 * Tapping Continue opens the missing Spend with picker; choosing a spending channel then advances cleanly.
 */
import { expect, test, type Route } from '@playwright/test'
import { KEEP_WEB_COOKIE, KEEP_WEB_TOKEN } from '../../src/constants/migration.consts'

test.use({ viewport: { width: 375, height: 667 } })

test('Brazil Pix on payment-plan: Continue opens Spend with instead of blocking silently, then advances', async ({
    page,
    context,
    baseURL,
}) => {
    const origin = baseURL!
    const corsHeaders = (reqHeaders: Record<string, string>) => ({
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': reqHeaders['access-control-request-headers'] || '*',
        'access-control-allow-methods': 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS',
    })
    await context.addCookies([
        { name: KEEP_WEB_COOKIE, value: encodeURIComponent(JSON.stringify(KEEP_WEB_TOKEN)), url: origin },
        { name: 'app-locale', value: 'en', url: origin },
    ])
    await page.addInitScript(() => {
        window.sessionStorage.setItem('user_geo_country_code', 'BR')
        window.sessionStorage.setItem('user_geo_country_code_timestamp', String(Date.now()))
    })
    await page.route('**/*', async (route: Route) => {
        const req = route.request()
        const url = new URL(req.url())
        const headers = corsHeaders(req.headers())
        if (url.host === new URL(origin).host) {
            if (url.pathname === '/api/geo-country') return route.fulfill({ json: { country: 'BR' }, headers })
            return route.continue()
        }
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        const path = url.pathname.replace(/\/+$/, '') || '/'
        if (path === '/config/residence-restrictions') {
            return route.fulfill({
                status: 200,
                headers,
                json: { full: [], cardOnly: [], bankingOnly: [], refusedIdIssuers: [], bankingNewCustomersOnly: [] },
            })
        }
        if (path === '/config/kyc-intents') {
            return route.fulfill({
                status: 200,
                headers,
                json: {
                    qr: { available: true },
                    local: { available: true, currency: 'BRL' },
                    card: { available: true },
                    bank: { available: true, currencies: ['USD', 'EUR', 'GBP', 'MXN'] },
                },
            })
        }
        if (path === '/config/kill-switches') return route.fulfill({ status: 200, headers, json: {} })
        if (path === '/users/me' || path === '/get-user') {
            return route.fulfill({ status: 401, headers, json: { error: 'unauthorized' } })
        }
        return route.abort()
    })

    const footer = page.locator('[data-setup-footer]')
    const drawer = page.locator('[role="dialog"][data-vaul-drawer]')
    const currentScreen = () =>
        page.evaluate(() => document.querySelector('[data-setup-shell]')?.getAttribute('data-setup-screen') ?? null)

    await page.goto('/setup', { waitUntil: 'domcontentloaded' })
    await expect.poll(currentScreen, { timeout: 30_000 }).toBe('landing')
    await footer.getByRole('button', { name: 'Sign up' }).click()
    await expect.poll(currentScreen).toBe('advantage-fees')
    await page.waitForTimeout(600)
    await footer.getByRole('button', { name: 'Continue' }).click()
    await expect.poll(currentScreen).toBe('advantage-card')
    await page.waitForTimeout(600)
    await footer.getByRole('button', { name: 'Continue' }).click()
    await expect.poll(currentScreen).toBe('residence')
    await page.waitForTimeout(600)
    await footer.getByRole('button', { name: 'Continue' }).click()
    await expect.poll(currentScreen).toBe('payment-plan')
    await page.waitForTimeout(600)

    // Pick Pix for funding, leave spending on Choose
    await page.getByTestId('setup-funding-channel').click()
    await drawer.getByRole('button', { name: 'Pix (BRL)' }).click()
    await expect(drawer).toHaveCount(0)
    await expect(page.getByTestId('setup-funding-channel')).toContainText('Pix')

    // Tapping Continue must NOT block silently: it opens Spend with
    const continueBtn = footer.getByRole('button', { name: 'Continue' })
    await expect(continueBtn).toBeEnabled()
    await continueBtn.click()
    await expect(drawer).toBeVisible()
    await expect(drawer).toContainText('Spend with')
    expect(await currentScreen()).toBe('payment-plan')

    // Pick Peanut Card in the opened drawer, then Continue advances to signup
    await drawer.getByRole('button', { name: 'Peanut Card' }).click()
    await expect(drawer).toHaveCount(0)
    await continueBtn.click()
    await expect.poll(currentScreen).toBe('signup')
})
