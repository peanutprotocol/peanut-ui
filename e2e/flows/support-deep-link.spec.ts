/**
 * The support deep link `/home?support=open` opens the support drawer once.
 *
 * A support-reply push lands here through `router.push` (useNativeAppLinks).
 * The drawer opened, but `support=open` stayed on Home's history entry, so
 * every Back to Home reopened the drawer: 50 opens from 11 taps for one
 * Argentine user on 171.1, pulling them off a peso deposit each time
 * (Release 172, lane r172-ars-details-nav).
 *
 * The contract: the drawer opens, the param leaves Home's URL, and Back to
 * that Home entry later shows Home with the drawer closed.
 *
 * No API and no login: the home fixture fakes the session and every answer.
 */

import { test, expect, type Page } from '@playwright/test'
import { blockExternal } from '../shots/fixture-page'

type NextWindow = Window & { next: { router: { push: (href: string) => void } } }

const SUPPORT_LINK = '/home?support=open&msg=support.message.received'
// SupportDrawer is its own overlay on web, not a vaul drawer
const OPEN_DRAWER = '[role="dialog"][aria-modal="true"]'

// The home fixture's balance trips the non-dismissible high-balance sheet, which would cover Home.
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

// the in-app navigation a push tap makes
const routerPush = (page: Page, href: string) =>
    page.evaluate((target) => (window as unknown as NextWindow).next.router.push(target), href)

const linkParams = (page: Page) => {
    const params = new URL(page.url()).searchParams
    return { support: params.get('support'), msg: params.get('msg') }
}

async function openHome(page: Page) {
    await suppressBalanceWarning(page)
    await blockExternal(page, 'home')
}

async function expectOpenedOnceThenClearedOnBack(page: Page) {
    await expect(page.locator(OPEN_DRAWER)).toHaveCount(1, { timeout: 30_000 })
    // the link leaves the entry, so nothing can reopen the drawer from it
    await expect.poll(() => linkParams(page), { timeout: 10_000 }).toEqual({ support: null, msg: null })

    await page.keyboard.press('Escape')
    await expect(page.locator(OPEN_DRAWER)).toHaveCount(0)

    await routerPush(page, '/settings')
    await page.waitForURL(/\/settings/, { timeout: 60_000 })
    await page.goBack()
    await page.waitForURL(/\/home/, { timeout: 60_000 })
    await expect(page.getByTestId('home-submenu-send')).toBeVisible({ timeout: 60_000 })
    // give a reopen the time it would need to land
    await page.waitForTimeout(2_000)
    expect(linkParams(page)).toEqual({ support: null, msg: null })
    await expect(page.locator(OPEN_DRAWER)).toHaveCount(0)
}

test.describe('support deep link', () => {
    test('a push tap opens support once; Back to Home does not reopen it', async ({ page }) => {
        await openHome(page)
        await page.goto('/home?__fixture=home', { waitUntil: 'domcontentloaded' })
        await expect(page.getByTestId('home-submenu-send')).toBeVisible({ timeout: 60_000 })

        await routerPush(page, SUPPORT_LINK)
        await page.waitForURL(/support=open/, { timeout: 60_000 })
        await expectOpenedOnceThenClearedOnBack(page)
    })

    test('a cold open of the link opens support once; Back to Home does not reopen it', async ({ page }) => {
        await openHome(page)
        await page.goto(`${SUPPORT_LINK}&__fixture=home`, { waitUntil: 'domcontentloaded' })
        await expectOpenedOnceThenClearedOnBack(page)
    })
})
