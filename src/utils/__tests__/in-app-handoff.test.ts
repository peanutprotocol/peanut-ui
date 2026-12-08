import { buildAndroidIntentUrl, buildIosOpenPeanutUrl, currentCampaignToken } from '@/utils/in-app-handoff'

describe('in-app-handoff helpers', () => {
    it('builds open.peanut.me iOS Universal Link with ?pnutdl=1&app_entry=1 and strips ad click IDs', () => {
        const url = buildIosOpenPeanutUrl('i=juanacervio&c=nita&fbclid=IwAR_123&twclid=tw_99&gclid=g_1')
        expect(url).toBe('https://open.peanut.me/home?i=juanacervio&c=nita&pnutdl=1&app_entry=1')
        expect(url).not.toContain('fbclid')
        expect(url).not.toContain('twclid')
        expect(url).not.toContain('gclid')
    })

    it('builds package-targeted Android intent:// URL with same-origin fallback and strips click IDs', () => {
        const intent = buildAndroidIntentUrl(
            'i=juanacervio&fbclid=IwAR_123',
            'https://peanut.me/app?i=juanacervio&fbclid=IwAR_123'
        )
        expect(intent).toContain('intent://peanut.me/home?i=juanacervio&pnutdl=1&app_entry=1#Intent;')
        expect(intent).toContain('package=me.peanut.wallet;')
        expect(intent).toContain(
            `S.browser_fallback_url=${encodeURIComponent('https://peanut.me/app?i=juanacervio')};end`
        )
        expect(intent).not.toContain('fbclid')

        // Rejects off-origin fallback URLs
        const safeIntent = buildAndroidIntentUrl('i=nita', 'https://evil.com/phish')
        expect(safeIntent).not.toContain('evil.com')
        expect(safeIntent).toContain(encodeURIComponent('https://peanut.me/app?i=nita&pnutdl=1&app_entry=1'))
    })

    it('reads utm_campaign from current URL for App Store ct=<campaign> token', () => {
        window.history.replaceState({}, '', '/app?utm_campaign=nita-dec-2026')
        expect(currentCampaignToken()).toBe('nita-dec-2026')
    })
})
