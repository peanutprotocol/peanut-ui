/** @jest-environment node */
const afterCallbacks: Array<() => unknown> = []

jest.mock('next/server', () => ({
    after: (fn: () => unknown) => {
        afterCallbacks.push(fn)
    },
}))

import { GET, HEAD } from '@/app/go/[...key]/route'
import { GO_CLICK_COOKIE_NAME, verifyAdClickCookie } from '@/utils/ad-click-cookie'

const TEST_SECRET = 'test-ad-click-internal-secret-value-0123456789'

async function open(
    path: string,
    opts: {
        query?: string
        method?: 'GET' | 'HEAD'
        headers?: Record<string, string>
    } = {}
): Promise<Response> {
    const method = opts.method ?? 'GET'
    const url = `https://peanut.me/go/${path}${opts.query ? `?${opts.query}` : ''}`
    const req = new Request(url, {
        method,
        headers: {
            'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
            ...opts.headers,
        },
    })
    const handler = method === 'HEAD' ? HEAD : GET
    return handler(req, { params: Promise.resolve({ key: path.split('/') }) })
}

beforeEach(() => {
    afterCallbacks.length = 0
    delete process.env.GO_CLICK_CAPTURE
    delete process.env.AD_CLICK_INTERNAL_SECRET
})

it('answers a 307 to the exact mapped path, ignoring case, with noindex + no-store headers', async () => {
    const res1 = await open('app')
    expect(res1.status).toBe(307)
    expect(res1.headers.get('location')).toBe('/app')
    expect(res1.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(res1.headers.get('cache-control')).toContain('no-store')

    const res2 = await open('APP')
    expect(res2.status).toBe(307)
    expect(res2.headers.get('location')).toBe('/app')
})

// Former username links included: /go/ no longer knows usernames.
it.each(['app/x', 'konrad', 'konrad/1', 'juanacervio/ig', 'constructor', '__proto__'])(
    'answers 404 for /go/%s, which is not a key, with noindex',
    async (path) => {
        const res = await open(path)
        expect(res.status).toBe(404)
        expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
        expect(afterCallbacks).toHaveLength(0)
    }
)

it('merges missing utm_content/utm_term without overwriting entry params and strips all click IDs from Location', async () => {
    const res = await open('palermo/1', {
        query: 'utm_source=evil&utm_content=override&utm_term=hero_v2&fbclid=IwAR_CaseSensitive123&twclid=tw_999&rdt_cid=rdt_420&gclid=g_1',
    })
    expect(res.status).toBe(307)
    const location = res.headers.get('location')!
    expect(location).toContain('utm_source=poster')
    expect(location).toContain('utm_content=p1')
    expect(location).toContain('utm_term=hero_v2')
    expect(location).not.toContain('fbclid')
    expect(location).not.toContain('twclid')
    expect(location).not.toContain('rdt_cid')
    expect(location).not.toContain('gclid')
    expect(location).not.toContain('evil')
})

it('sets a signed HttpOnly ad-click cookie ONLY when GO_CLICK_CAPTURE=true and a supported click ID is present', async () => {
    // Default OFF: never sets cookie even when fbclid is present.
    const darkRes = await open('app', { query: 'fbclid=IwAR_DarkTest' })
    expect(darkRes.headers.get('set-cookie')).toBeNull()

    // Enabled + secret: sets signed HttpOnly cookie, strips fbclid from Location.
    process.env.GO_CLICK_CAPTURE = 'true'
    process.env.AD_CLICK_INTERNAL_SECRET = TEST_SECRET
    const liveRes = await open('app', { query: 'fbclid=IwAR_LiveCase123' })
    expect(liveRes.status).toBe(307)
    expect(liveRes.headers.get('location')).toBe('/app')
    const setCookie = liveRes.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain(`${GO_CLICK_COOKIE_NAME}=`)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Secure')

    const rawValue = setCookie.split(';')[0].slice(`${GO_CLICK_COOKIE_NAME}=`.length)
    const verified = verifyAdClickCookie(rawValue, TEST_SECRET)
    expect(verified).toMatchObject({
        p: 'meta',
        t: 'fbclid',
        c: 'IwAR_LiveCase123',
        path: '/app',
    })

    // Reddit rdt_cid: sets signed HttpOnly cookie, strips rdt_cid from Location.
    const redditRes = await open('app', { query: 'rdt_cid=4209876543210987654' })
    expect(redditRes.status).toBe(307)
    expect(redditRes.headers.get('location')).toBe('/app')
    const redditSetCookie = redditRes.headers.get('set-cookie') ?? ''
    const redditRaw = redditSetCookie.split(';')[0].slice(`${GO_CLICK_COOKIE_NAME}=`.length)
    expect(verifyAdClickCookie(redditRaw, TEST_SECRET)).toMatchObject({
        p: 'reddit',
        t: 'rdt_cid',
        c: '4209876543210987654',
        path: '/app',
    })
})

it('skips hit capture and click cookie for HEAD, bots, prefetch, DNT/Sec-GPC, but counts Telegram in-app browser', async () => {
    process.env.GO_CLICK_CAPTURE = 'true'
    process.env.AD_CLICK_INTERNAL_SECRET = TEST_SECRET

    // HEAD: no hit capture, no cookie
    const headRes = await open('app', { method: 'HEAD', query: 'fbclid=abc' })
    expect(headRes.status).toBe(307)
    expect(headRes.headers.get('set-cookie')).toBeNull()
    expect(afterCallbacks).toHaveLength(0)

    // TelegramBot link previewer: skipped
    const botRes = await open('app', {
        query: 'fbclid=abc',
        headers: { 'user-agent': 'TelegramBot (like TwitterBot)' },
    })
    expect(botRes.headers.get('set-cookie')).toBeNull()
    expect(afterCallbacks).toHaveLength(0)

    // Sec-GPC: skipped
    const gpcRes = await open('app', {
        query: 'fbclid=abc',
        headers: { 'sec-gpc': '1' },
    })
    expect(gpcRes.headers.get('set-cookie')).toBeNull()
    expect(afterCallbacks).toHaveLength(0)

    // Real Telegram Android in-app browser: counted & cookie set!
    const tgAppRes = await open('app', {
        query: 'twclid=tw_real_user_1',
        headers: {
            'user-agent':
                'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 Telegram-Android/10.5.0',
        },
    })
    expect(tgAppRes.status).toBe(307)
    expect(afterCallbacks).toHaveLength(1)
    expect(tgAppRes.headers.get('set-cookie')).toContain(`${GO_CLICK_COOKIE_NAME}=`)
})
