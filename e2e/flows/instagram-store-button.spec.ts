import { expect, test, type BrowserContext } from '@playwright/test'

// TASK-25445: from 13 to 24 Nov 2026 /invite showed a dialog that could not be closed inside Instagram's in-app
// browser, so paid Instagram visitors could not reach the store (10,821 visitors, 1 tap). This spec loads both ad
// landing pages with Instagram's user agents and fails if the store button is hidden, covered or goes nowhere.
// `juanacervio` is a real configured creator on purpose: /c/ renders only for creators in experiments.ts.
const instagramAndroidUA =
    'Mozilla/5.0 (Linux; Android 14; SM-A155M Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 358.0.0.47.97 Android (34/14; 450dpi; 1080x2340; samsung; SM-A155M; a15; mt6789; es_US; 664155623)'
const instagramIphoneUA =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 358.0.0.27.92 (iPhone14,7; iOS 18_6; es_AR; es; scale=3.00; 1170x2532; 664155623) NW/3'

const STORE = /^https:\/\/(play\.google\.com|apps\.apple\.com)\//

/**
 * Answers every store page navigation in the context (the tab or a popup) and records its URL, so the tap is
 * observable without leaving. Images or scripts from the store hosts pass through and are not counted.
 */
async function recordStoreNavigations(context: BrowserContext): Promise<URL[]> {
    const urls: URL[] = []
    await context.route(STORE, async (route) => {
        if (!route.request().isNavigationRequest()) return route.continue()
        urls.push(new URL(route.request().url()))
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>store</title>' })
    })
    return urls
}

const devices = [
    { name: 'Instagram on Android', userAgent: instagramAndroidUA, store: 'play.google.com', label: /Google Play/ },
    { name: 'Instagram on iPhone', userAgent: instagramIphoneUA, store: 'apps.apple.com', label: /App Store/ },
] as const

const pages = [
    // No `code`: with one the page validates it against the API, which the CI build does not have. The badge
    // campaign still renders the page and must reach the store hand-off.
    { name: 'invite page', path: '/invite?campaign=nita' },
    { name: 'creator page', path: '/c/juanacervio' },
] as const

for (const device of devices) {
    test.describe(device.name, () => {
        test.use({ userAgent: device.userAgent, viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true })

        for (const landing of pages) {
            test(`the ${landing.name} store button opens the store`, async ({ page, context }) => {
                const storeNavigations = await recordStoreNavigations(context)
                // networkidle on purpose: a tap on /c/ before hydration follows the link's fallback href instead of
                // opening the store. The build has no PostHog key and no API, so the network settles quickly.
                await page.goto(landing.path, { waitUntil: 'networkidle' })

                // /c/ variants can also carry a sticky or footer button; the first visible one is the one people see.
                const button = page
                    .getByRole('button', { name: device.label })
                    .or(page.getByRole('link', { name: device.label }))
                    .filter({ visible: true })
                    .first()
                await expect(button).toBeVisible()
                // The 13–24 Nov outage: an unsupported-browser dialog covered the page and could not be closed.
                await expect(page.locator('[role="dialog"], [role="alertdialog"]')).toHaveCount(0)

                storeNavigations.length = 0
                await button.tap()

                await expect.poll(() => storeNavigations.map((url) => url.hostname)).toContain(device.store)
                if (device.store === 'play.google.com' && landing.name === 'invite page') {
                    // The Play install referrer carries the campaign into the app; without it the signup loses Nita.
                    const play = storeNavigations.find((url) => url.hostname === 'play.google.com')!
                    expect(play.searchParams.get('referrer') ?? '').toMatch(/badge_campaign=[^&]*nita/)
                }
            })
        }
    })
}

// An in-app browser may refuse window.open. The store button must then navigate the page itself
// (openExternalUrl's location.assign fallback), still carrying the campaign in the Play referrer.
test.describe('Instagram on Android with popups blocked', () => {
    test.use({ userAgent: instagramAndroidUA, viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true })

    test('the invite page store button navigates the page to Google Play', async ({ page, context }) => {
        await recordStoreNavigations(context)
        await page.addInitScript(() => {
            window.open = () => null
        })
        await page.goto('/invite?campaign=nita', { waitUntil: 'networkidle' })

        await page.getByRole('button', { name: /Google Play/ }).tap()

        await page.waitForURL(STORE)
        const url = new URL(page.url())
        expect(url.hostname).toBe('play.google.com')
        expect(url.searchParams.get('referrer') ?? '').toMatch(/badge_campaign=[^&]*nita/)
    })
})
