import {
    GO_CLICK_COOKIE_NAME,
    extractSupportedClickId,
    formatAdClickSetCookie,
    formatClearAdClickCookie,
    readCookieValue,
    signAdClickCookie,
    verifyAdClickCookie,
} from '@/utils/ad-click-cookie'

const SECRET = 'super-secret-hmac-key-0123456789abcdef'

describe('extractSupportedClickId', () => {
    it('extracts fbclid preserving exact case, twclid, and rdt_cid', () => {
        expect(extractSupportedClickId(new URLSearchParams('fbclid=IwAR0AbCdEf_123-xyz'))).toEqual({
            platform: 'meta',
            clickIdType: 'fbclid',
            clickId: 'IwAR0AbCdEf_123-xyz',
        })
        expect(extractSupportedClickId(new URLSearchParams('twclid=2-abc123def'))).toEqual({
            platform: 'x',
            clickIdType: 'twclid',
            clickId: '2-abc123def',
        })
        expect(extractSupportedClickId(new URLSearchParams('rdt_cid=4209876543210987654'))).toEqual({
            platform: 'reddit',
            clickIdType: 'rdt_cid',
            clickId: '4209876543210987654',
        })
    })

    it('rejects unreplaced ad macros, whitespace, and unsupported click IDs', () => {
        expect(extractSupportedClickId(new URLSearchParams('fbclid={{fbclid}}'))).toBeNull()
        expect(extractSupportedClickId(new URLSearchParams('twclid=%%CLICK_ID%%'))).toBeNull()
        expect(extractSupportedClickId(new URLSearchParams('rdt_cid={{rdt_cid}}'))).toBeNull()
        expect(extractSupportedClickId(new URLSearchParams('gclid=only-google-not-captured-yet'))).toBeNull()
        expect(extractSupportedClickId(new URLSearchParams('fbclid=bad value with spaces'))).toBeNull()
    })
})

describe('signAdClickCookie & verifyAdClickCookie', () => {
    const now = 1_796_750_000_000
    const payload = {
        p: 'meta' as const,
        t: 'fbclid' as const,
        c: 'IwAR_ExactCase999',
        at: now - 5_000,
        path: '/invite',
    }

    it('round-trips valid signed cookies for meta, x, and reddit and rejects mismatched platform/type pairs', () => {
        const signed = signAdClickCookie(payload, SECRET)!
        expect(verifyAdClickCookie(signed, SECRET, now)).toEqual(payload)

        const redditPayload = {
            p: 'reddit' as const,
            t: 'rdt_cid' as const,
            c: '4209876543210987654',
            at: now - 5_000,
            path: '/app',
        }
        const signedReddit = signAdClickCookie(redditPayload, SECRET)!
        expect(verifyAdClickCookie(signedReddit, SECRET, now)).toEqual(redditPayload)

        const mismatched = signAdClickCookie({ ...redditPayload, t: 'fbclid' as unknown as 'rdt_cid' }, SECRET)!
        expect(verifyAdClickCookie(mismatched, SECRET, now)).toBeNull()
    })

    it('rejects tampered payloads, wrong secrets, expired cookies, and paths with query strings', () => {
        const signed = signAdClickCookie(payload, SECRET)!
        expect(verifyAdClickCookie(signed, 'wrong-secret', now)).toBeNull()
        expect(verifyAdClickCookie(`${signed.slice(0, -2)}ff`, SECRET, now)).toBeNull()
        // Expired (>10 min)
        expect(verifyAdClickCookie(signed, SECRET, now + 601_000)).toBeNull()
        // Future clock skew (>60s)
        expect(verifyAdClickCookie(signed, SECRET, payload.at - 61_000)).toBeNull()
        // Query string inside path is rejected
        const badPath = signAdClickCookie({ ...payload, path: '/invite?code=x' }, SECRET)!
        expect(verifyAdClickCookie(badPath, SECRET, now)).toBeNull()
    })

    it('formats Set-Cookie and Clear-Cookie headers and reads cookies back cleanly', () => {
        const setHdr = formatAdClickSetCookie('abc.def', true)
        expect(setHdr).toBe(`${GO_CLICK_COOKIE_NAME}=abc.def; Path=/; Max-Age=600; HttpOnly; SameSite=Lax; Secure`)
        const clearHdr = formatClearAdClickCookie(true)
        expect(clearHdr).toBe(`${GO_CLICK_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure`)
        expect(readCookieValue(`other=1; ${GO_CLICK_COOKIE_NAME}=abc.def; foo=bar`, GO_CLICK_COOKIE_NAME)).toBe(
            'abc.def'
        )
    })
})
