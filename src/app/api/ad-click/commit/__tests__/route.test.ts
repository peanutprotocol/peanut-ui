/** @jest-environment node */
import { GET, POST } from '@/app/api/ad-click/commit/route'
import { GO_CLICK_COOKIE_NAME, signAdClickCookie } from '@/utils/ad-click-cookie'

const SECRET = 'commit-route-secret-0123456789'
const JOURNEY_ID = '550e8400-e29b-41d4-a716-446655440000'

describe('POST /api/ad-click/commit', () => {
    const origFetch = global.fetch

    beforeEach(() => {
        process.env.GO_CLICK_CAPTURE = 'true'
        process.env.AD_CLICK_INTERNAL_SECRET = SECRET
        global.fetch = jest.fn(
            async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
        ) as typeof fetch
    })

    afterEach(() => {
        global.fetch = origFetch
        delete process.env.GO_CLICK_CAPTURE
        delete process.env.AD_CLICK_INTERNAL_SECRET
    })

    it('rejects non-POST with 405 and cross-origin POST with 403 while clearing the cookie', async () => {
        const getRes = await GET()
        expect(getRes.status).toBe(405)

        const xOrigin = await POST(
            new Request('https://peanut.me/api/ad-click/commit', {
                method: 'POST',
                headers: { origin: 'https://evil.com', 'content-type': 'application/json' },
                body: JSON.stringify({ journeyId: JOURNEY_ID }),
            })
        )
        expect(xOrigin.status).toBe(403)
        expect(xOrigin.headers.get('set-cookie')).toContain('Max-Age=0')
        expect(global.fetch).not.toHaveBeenCalled()
    })

    it('returns 204 and clears cookie without calling API when capture is off, cookie missing, or privacy opt-out is set', async () => {
        process.env.GO_CLICK_CAPTURE = 'false'
        const darkRes = await POST(
            new Request('https://peanut.me/api/ad-click/commit', {
                method: 'POST',
                headers: { origin: 'https://peanut.me', 'content-type': 'application/json' },
                body: JSON.stringify({ journeyId: JOURNEY_ID }),
            })
        )
        expect(darkRes.status).toBe(204)
        expect(darkRes.headers.get('set-cookie')).toContain('Max-Age=0')
        expect(global.fetch).not.toHaveBeenCalled()

        process.env.GO_CLICK_CAPTURE = 'true'
        const signed = signAdClickCookie(
            { p: 'meta', t: 'fbclid', c: 'IwAR_Test', at: Date.now(), path: '/invite' },
            SECRET
        )!
        const dntRes = await POST(
            new Request('https://peanut.me/api/ad-click/commit', {
                method: 'POST',
                headers: {
                    origin: 'https://peanut.me',
                    'content-type': 'application/json',
                    cookie: `${GO_CLICK_COOKIE_NAME}=${signed}`,
                    'x-vercel-ip-country': 'AR',
                    'sec-gpc': '1',
                },
                body: JSON.stringify({ journeyId: JOURNEY_ID }),
            })
        )
        expect(dntRes.status).toBe(204)
        expect(global.fetch).not.toHaveBeenCalled()
    })

    it('forwards verified click cookie to API /app-events/click with internal secret and clears cookie', async () => {
        const at = Date.now() - 1_000
        const signed = signAdClickCookie(
            { p: 'meta', t: 'fbclid', c: 'IwAR_ExactCase', at, path: '/c/juanacervio' },
            SECRET
        )!
        const res = await POST(
            new Request('https://peanut.me/api/ad-click/commit', {
                method: 'POST',
                headers: {
                    origin: 'https://peanut.me',
                    'content-type': 'application/json',
                    cookie: `${GO_CLICK_COOKIE_NAME}=${signed}`,
                    'x-vercel-ip-country': 'AR',
                    'x-forwarded-for': '198.51.100.99, 203.0.113.42',
                    'user-agent': 'Mozilla/5.0 (Linux; Android 15)',
                },
                body: JSON.stringify({ journeyId: JOURNEY_ID }),
            })
        )
        expect(res.status).toBe(204)
        expect(res.headers.get('set-cookie')).toContain(`${GO_CLICK_COOKIE_NAME}=;`)
        expect(res.headers.get('set-cookie')).toContain('peanut_ad_click_hint=;')
        expect(res.headers.get('set-cookie')).toContain('Max-Age=0')

        expect(global.fetch).toHaveBeenCalledTimes(1)
        const [url, init] = (global.fetch as jest.Mock).mock.calls[0]
        expect(String(url)).toMatch(/\/app-events\/click$/)
        expect(init.headers['x-internal-ad-click-secret']).toBe(SECRET)
        expect(JSON.parse(init.body)).toEqual({
            journeyId: JOURNEY_ID,
            platform: 'meta',
            clickIdType: 'fbclid',
            clickId: 'IwAR_ExactCase',
            clickedAt: new Date(at).toISOString(),
            landingPath: '/c/juanacervio',
            country: 'AR',
            privacyOptOut: false,
            // Edge-appended LAST entry wins over spoofed first entry
            ipAddress: '203.0.113.42',
            userAgent: 'Mozilla/5.0 (Linux; Android 15)',
        })
    })

    it('forwards verified Reddit rdt_cid click cookie to API /app-events/click', async () => {
        const at = Date.now() - 2_000
        const signed = signAdClickCookie(
            { p: 'reddit', t: 'rdt_cid', c: '4209876543210987654', at, path: '/invite' },
            SECRET
        )!
        const res = await POST(
            new Request('https://peanut.me/api/ad-click/commit', {
                method: 'POST',
                headers: {
                    origin: 'https://peanut.me',
                    'content-type': 'application/json',
                    cookie: `${GO_CLICK_COOKIE_NAME}=${signed}`,
                    'x-vercel-ip-country': 'AR',
                    'x-real-ip': '203.0.113.77',
                    'user-agent': 'Mozilla/5.0 (Linux; Android 15)',
                },
                body: JSON.stringify({ journeyId: JOURNEY_ID }),
            })
        )
        expect(res.status).toBe(204)
        expect(global.fetch).toHaveBeenCalledTimes(1)
        const [, init] = (global.fetch as jest.Mock).mock.calls[0]
        expect(JSON.parse(init.body)).toEqual({
            journeyId: JOURNEY_ID,
            platform: 'reddit',
            clickIdType: 'rdt_cid',
            clickId: '4209876543210987654',
            clickedAt: new Date(at).toISOString(),
            landingPath: '/invite',
            country: 'AR',
            privacyOptOut: false,
            ipAddress: '203.0.113.77',
            userAgent: 'Mozilla/5.0 (Linux; Android 15)',
        })
    })
})
