import { iosStoreUrlWithCampaign } from '@/constants/migration.consts'
import { commitPendingAdClick, sendStoreTapBeacon } from '@/utils/ad-click-attribution'

jest.mock('@/features/marketing-qr/consent', () => ({
    marketingQrAnalyticsAllowed: jest.fn(() => true),
}))
jest.mock('@/utils/capacitor', () => ({
    isNativeBridge: jest.fn(() => false),
}))
jest.mock('@/utils/posthog-setup', () => ({
    isAnalyticsCaptureBuild: jest.fn(() => true),
}))

import { marketingQrAnalyticsAllowed } from '@/features/marketing-qr/consent'

const JOURNEY_ID = '550e8400-e29b-41d4-a716-446655440000'

describe('ad-click-attribution client helpers', () => {
    const origFetch = global.fetch

    beforeEach(() => {
        window.sessionStorage.clear()
        jest.mocked(marketingQrAnalyticsAllowed).mockReturnValue(true)
        global.fetch = jest.fn(async () => new Response(null, { status: 204 })) as typeof fetch
    })

    afterEach(() => {
        global.fetch = origFetch
    })

    it('commits pending ad click at most once per journeyId in sessionStorage when consented', () => {
        commitPendingAdClick(JOURNEY_ID)
        commitPendingAdClick(JOURNEY_ID)
        expect(global.fetch).toHaveBeenCalledTimes(1)
        const [url, init] = (global.fetch as jest.Mock).mock.calls[0]
        expect(url).toBe('/api/ad-click/commit')
        expect(init.method).toBe('POST')
        expect(init.credentials).toBe('same-origin')
        expect(JSON.parse(init.body)).toEqual({ journeyId: JOURNEY_ID })
    })

    it('does nothing when browser analytics consent is denied or journeyId is invalid', () => {
        jest.mocked(marketingQrAnalyticsAllowed).mockReturnValue(false)
        commitPendingAdClick(JOURNEY_ID)
        sendStoreTapBeacon(JOURNEY_ID, 'ios', '/invite?code=nita')
        expect(global.fetch).not.toHaveBeenCalled()

        jest.mocked(marketingQrAnalyticsAllowed).mockReturnValue(true)
        commitPendingAdClick('not-a-uuid')
        sendStoreTapBeacon('not-a-uuid', 'android', '/app')
        expect(global.fetch).not.toHaveBeenCalled()
    })

    it('sends store-tap beacon stripping query/hash from landingPath', () => {
        sendStoreTapBeacon(JOURNEY_ID, 'ios', '/c/juanacervio?code=juanacervio#top')
        expect(global.fetch).toHaveBeenCalledTimes(1)
        const [url, init] = (global.fetch as jest.Mock).mock.calls[0]
        expect(String(url)).toMatch(/\/app-events\/store-tap$/)
        expect(JSON.parse(init.body)).toEqual({
            journeyId: JOURNEY_ID,
            store: 'ios',
            landingPath: '/c/juanacervio',
        })
    })

    it('builds an App Store URL safely via iosStoreUrlWithCampaign', () => {
        expect(iosStoreUrlWithCampaign('nita/ig')).toContain('https://apps.apple.com/us/app/id6786373552')
    })
})
