import { expect, test, type BrowserContext } from '@playwright/test'

// TASK-25445: from 13 to 24 Nov 2026 /invite showed a dialog that could not be closed inside Instagram's in-app
// browser, so paid Instagram visitors could not reach the store (10,821 visitors, 1 tap). This spec loads both ad
// landing pages with Instagram's user agents and fails if the store button is hidden, covered or goes nowhere.
const instagramAndroidUA =
    'Mozilla/5.0 (Linux; Android 14; SM-A155M Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 358.0.0.47.97 Android (34/14; 450dpi; 1080x2340; samsung; SM-A155M; a15; mt6789; es_US; 664155623)'
const instagramIphoneUA =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 358.0.0.27.92 (iPhone14,7; iOS 18_6; es_AR; es; scale=3.00; 1170x2532; 664155623) NW/3'

const STORE = /^https:\/\/(play\.google\.com|apps\.apple\.com)\//

/** Answers every store request in the context and records its URL, so the tap is observable without leaving. */
async function recordStoreRequests(context: BrowserContext): Promise<string[]> {
    const urls: string[] = []
    await context.route(STORE, async (route) => {
        urls.push(route.request().url())
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>store</title>' })
    })
    return urls
}

const devices = [
    { name: 'Instagram on Android', userAgent: instagramAndroidUA, store: 'play.google.com' },
    { name: 'Instagram on iPhone', userAgent: instagramIphoneUA, store: 'apps.apple.com' },
] as const

const pages = [
    { name: 'invite page', path: '/invite?code=juanacervio&campaign=nita' },
    { name: 'creator page', path: '/c/juanacervio' },
] as const

for (const device of devices) {
    test.describe(device.name, () => {
        test.use({ userAgent: device.userAgent, viewport: { width: 390, height: 760 } })

        for (const landing of pages) {
            test(`the ${landing.name} store button opens the store`, async ({ page, context }) => {
                const storeRequests = await recordStoreRequests(context)
                await page.goto(landing.path, { waitUntil: 'networkidle' })

                const button = page.getByRole(landing.name === 'invite page' ? 'button' : 'link', {
                    name: /Google Play|App Store/,
                })
                await expect(button.first()).toBeVisible()
                await expect(button.first()).toBeInViewport()
                // The 13–24 Nov outage: an unsupported-browser dialog covered the page and could not be closed.
                await expect(page.getByRole('dialog')).toHaveCount(0)

                await button.first().click()

                await expect.poll(() => storeRequests.find((url) => url.includes(device.store)) ?? '').not.toBe('')
                if (device.store === 'play.google.com' && landing.name === 'invite page') {
                    // The Play install referrer carries the invite into the app; without it the signup loses Nita.
                    expect(storeRequests.find((url) => url.includes('play.google.com'))).toMatch(/[?&]referrer=/)
                }
            })
        }
    })
}
