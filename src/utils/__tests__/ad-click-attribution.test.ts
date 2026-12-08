import { iosStoreUrlWithCampaign } from '@/constants/migration.consts'
import { commitPendingAdClick, sendStoreTapBeacon } from '@/utils/ad-click-attribution'

jest.mock('@/features/marketing-qr/consent', () => ({
    marketingQrAnalyticsAllowed: jest.fn(() => true),
}))
jest.mock('@/utils/api-fetch', () => ({
    apiFetch: jest.fn(async () => new Response(null, { status: 202 })),
}))
jest.mock('@/utils/capacitor', () => ({
    isNativeBridge: jest.fn(() => false),
}))
jest.mock('@/utils/posthog-setup', () => ({
    isAnalyticsCaptureBuild: jest.fn(() => true),
}))

import { marketingQrAnalyticsAllowed } from '@/features/marketing-qr/consent'
import { apiFetch } from '@/utils/api-fetch'

const JOURNEY_ID = '550e8400-e29b-41d4-a716-446655440000'

describe('ad-click-attribution client helpers', () => {
    const origFetch = global.fetch

    beforeEach(() => {
        document.cookie = 'peanut_ad_click_hint=; Path=/; Max-Age=0'
        jest.mocked(marketingQrAnalyticsAllowed).mockReturnValue(true)
        jest.mocked(apiFetch).mockClear()
        global.fetch = jest.fn(async () => new Response(null, { status: 204 })) as typeof fetch
    })

    afterEach(() => {
        global.fetch = origFetch
    })

    it('makes zero requests on ordinary visits without the hint cookie, and still commits a later /go/ click on the same journey', async () => {
        // 1. Ordinary page visit (no peanut_ad_click_hint cookie) -> no commit request!
        commitPendingAdClick(JOURNEY_ID)
        expect(global.fetch).not.toHaveBeenCalled()

        // 2. Later in the same tab, user opens a /go/ ad link which sets peanut_ad_click_hint=1 -> commits cleanly!
        document.cookie = 'peanut_ad_click_hint=1; Path=/'
        commitPendingAdClick(JOURNEY_ID)
        expect(global.fetch).toHaveBeenCalledTimes(1)
        const [url, init] = (global.fetch as jest.Mock).mock.calls[0]
        expect(url).toBe('/api/ad-click/commit')
        expect(init.method).toBe('POST')
        expect(init.credentials).toBe('same-origin')
        expect(JSON.parse(init.body)).toEqual({ journeyId: JOURNEY_ID })

        // Wait for in-flight promise to settle, then verify a subsequent /go/ click can commit again.
        await Promise.resolve()
        await Promise.resolve()
        commitPendingAdClick(JOURNEY_ID)
        expect(global.fetch).toHaveBeenCalledTimes(2)
    })

    it('does nothing when browser analytics consent is denied or journeyId is invalid', () => {
        document.cookie = 'peanut_ad_click_hint=1; Path=/'
        jest.mocked(marketingQrAnalyticsAllowed).mockReturnValue(false)
        commitPendingAdClick(JOURNEY_ID)
        sendStoreTapBeacon(JOURNEY_ID, 'ios', '/invite?code=nita')
        expect(global.fetch).not.toHaveBeenCalled()
        expect(apiFetch).not.toHaveBeenCalled()

        jest.mocked(marketingQrAnalyticsAllowed).mockReturnValue(true)
        commitPendingAdClick('not-a-uuid')
        sendStoreTapBeacon('not-a-uuid', 'android', '/app')
        expect(global.fetch).not.toHaveBeenCalled()
        expect(apiFetch).not.toHaveBeenCalled()
    })

    it('routes store-tap beacon through apiFetch stripping query/hash from landingPath', () => {
        sendStoreTapBeacon(JOURNEY_ID, 'ios', '/c/juanacervio?code=juanacervio#top')
        expect(apiFetch).toHaveBeenCalledTimes(1)
        const [path, init] = jest.mocked(apiFetch).mock.calls[0]
        expect(path).toBe('/app-events/store-tap')
        expect(init).toMatchObject({ method: 'POST', includeAuth: false, keepalive: true })
        expect(JSON.parse(String(init?.body))).toEqual({
            journeyId: JOURNEY_ID,
            store: 'ios',
            landingPath: '/c/juanacervio',
        })
    })

    it('builds an App Store URL safely via iosStoreUrlWithCampaign', () => {
        expect(iosStoreUrlWithCampaign('nita/ig')).toContain('https://apps.apple.com/us/app/id6786373552')
    })
})
