/**
 * Back never loops (TASK-23054).
 *
 * A back control that pushed its parent left the child under it in history,
 * so the next back reopened the child: a list → its details → back → the
 * list → back → the details again.
 * Flow exits now rewind to the page they were opened from, and NavHeader's
 * default back pops history, so each back press moves one page outward and
 * browser back from the destination never re-enters the flow.
 *
 * No API and no login: `?__fixture=` fakes the session and every answer.
 */

import { test, expect, type Page } from '@playwright/test'
import { blockExternal, seenOnceModals } from '../shots/fixture-page'

// The fixtures' balance trips the non-dismissible high-balance sheet, which
// covers the page. Mark it seen for whichever user the fixture uses.
async function suppressBalanceWarning(page: Page) {
    await page.addInitScript(() => {
        const getItem = Storage.prototype.getItem
        Storage.prototype.getItem = function (key: string) {
            const value = getItem.call(this, key)
            if (!key.endsWith(':user-preferences')) return value
            const prefs = value ? JSON.parse(value) : {}
            prefs.hasSeenBalanceWarning = { value: true, expiry: Date.now() + 86_400_000 }
            return JSON.stringify(prefs)
        }
    })
}

const pathOf = (page: Page) => new URL(page.url()).pathname

async function navBack(page: Page) {
    await page.getByTestId('nav-back').first().click()
}

test.describe('back navigation', () => {
    test.beforeEach(async ({ page }) => {
        await suppressBalanceWarning(page)
    })

    test('a menu slide keeps vertical scrolling and lets Back interrupt it', async ({ page }) => {
        await blockExternal(page, 'get-paid')
        await page.addInitScript(seenOnceModals)
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        await page.goto('/home?__fixture=get-paid', { waitUntil: 'domcontentloaded' })
        const menu = page.locator('a[href="/settings"]').first()
        await menu.waitFor({ timeout: 60_000 })

        // Hold the entering page at its initial offset so the test never races a 200 ms slide.
        const scroller = page.locator('#scrollable-content')
        const column = scroller.locator(':scope > div').first()
        await column.evaluate((node) => {
            const animate = node.animate.bind(node)
            node.animate = (frames, options) => {
                node.animate = animate
                const slide = animate(frames, options)
                slide.pause()
                return slide
            }
        })
        await menu.click()
        await page.waitForURL((url) => url.pathname === '/settings')
        await expect.poll(() => column.evaluate((node) => node.getAnimations()[0]?.playState)).toBe('paused')
        await expect(scroller).toHaveCSS('overflow-y', 'auto')
        await expect(scroller).toHaveCSS('overflow-x', 'hidden')

        await navBack(page)
        await expect(menu).toBeVisible()
        await expect.poll(() => column.evaluate((node) => node.getAnimations().length)).toBe(0)
        await expect(column).toHaveCSS('transform', 'none')
        expect(pathOf(page)).toBe('/home')
    })

    test('settings → verification → Accounts drawer → back leaves to settings, then Home', async ({ page }) => {
        await page.goto('/home?__fixture=get-paid', { waitUntil: 'domcontentloaded' })
        await page.locator('a[href="/settings"]').first().click({ timeout: 60_000 })
        await page.waitForURL((url) => url.pathname === '/settings')
        await page.locator('a[href="/settings/verification"]').click()
        await page.waitForURL((url) => url.pathname === '/settings/verification')
        await page.getByTestId('verification-row-accounts').click()
        await expect(page.getByTestId('verification-accounts-drawer')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(page.getByTestId('verification-accounts-drawer')).toBeHidden()

        await navBack(page)
        await page.waitForURL((url) => url.pathname === '/settings')
        // Browser back from settings goes further out, not into the screen it left.
        await page.goBack()
        await page.waitForURL(/\/home/)
        expect(pathOf(page)).toBe('/home')
    })

    // Chip, ui#3477: the history mirror read browser Forward as another Back,
    // so the next header back replaced instead of rewinding and left a
    // duplicate page behind it.
    test('browser Back then Forward, then header back still leaves cleanly', async ({ page }) => {
        await page.goto('/home?__fixture=get-paid', { waitUntil: 'domcontentloaded' })
        await page.locator('a[href="/settings"]').first().click({ timeout: 60_000 })
        await page.waitForURL((url) => url.pathname === '/settings')
        await page.locator('a[href="/settings/verification"]').click()
        await page.waitForURL((url) => url.pathname === '/settings/verification')

        await page.goBack()
        await page.waitForURL((url) => url.pathname === '/settings')
        await page.goForward()
        await page.waitForURL((url) => url.pathname === '/settings/verification')

        await navBack(page)
        await page.waitForURL((url) => url.pathname === '/settings')
        await page.goBack()
        await page.waitForURL(/\/home/)
        expect(pathOf(page)).toBe('/home')
    })

    test('bank transfer from the Add drawer: back lands on closed Home and does not reopen the drawer', async ({
        page,
    }) => {
        await blockExternal(page, 'home-add-drawer')
        await page.addInitScript(seenOnceModals)
        await page.goto('/home?__fixture=home-add-drawer', { waitUntil: 'domcontentloaded' })
        // The same test ID is a picker link while funding readiness is loading.
        const add = page.getByRole('button').and(page.getByTestId('home-submenu-add'))
        await add.click({ timeout: 60_000 })
        await page.getByTestId('home-drawer-add-bank').click()
        await page.waitForURL((url) => url.pathname === '/add-money' && url.searchParams.get('method') === 'bank')
        await expect(page.getByTestId('deposit-account-SEPA_EU')).toBeVisible()

        await navBack(page)
        await page.waitForURL(/\/home/)
        await expect(page.getByTestId('home-submenu-add')).toBeVisible()
        expect(new URL(page.url()).searchParams.get('drawer')).toBeNull()

        await page.goBack()
        // Home was the first entry: browser Back must not reopen the picker.
        expect(page.url()).not.toContain('/add-money')
    })

    test('request link: header back returns home, and browser back from home does not reopen request', async ({
        page,
    }) => {
        await page.goto('/home?__fixture=home-activated', { waitUntil: 'domcontentloaded' })
        await page.getByTestId('home-submenu-request').click({ timeout: 60_000 })
        await page.getByTestId('home-drawer-request-share-link').click()
        await page.waitForURL(/\/request/)

        await navBack(page)
        await page.waitForURL(/\/home/)
        await expect(page.getByTestId('home-submenu-request')).toBeVisible()

        await page.goBack()
        expect(page.url()).not.toContain('/request')
    })

    test('activity: header back returns home, and browser back from home does not reopen activity', async ({
        page,
    }) => {
        await page.goto('/home?__fixture=get-paid', { waitUntil: 'domcontentloaded' })
        await page.locator('a[href="/history"]').first().click({ timeout: 60_000 })
        await page.waitForURL(/\/history/)

        await navBack(page)
        await page.waitForURL(/\/home/)
        await expect(page.getByTestId('home-submenu-add')).toBeVisible()

        await page.goBack()
        expect(page.url()).not.toContain('/history')
    })
})
