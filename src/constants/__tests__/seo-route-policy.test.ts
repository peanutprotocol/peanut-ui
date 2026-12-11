/** @jest-environment node */

import {
    CARD_IMAGE_CRAWL_ALLOW_PATHS,
    GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS,
    MARKETING_CRAWL_ALLOW_PATHS,
    NOINDEX_EXACT_ROUTES,
    NOINDEX_HEADER,
    NOINDEX_ROUTE_PREFIXES,
    ROBOTS_DISALLOWED_PATHS,
    buildNoindexHeaderRules,
} from '../seo-route-policy'
import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'

const criticalAppRoutes = [
    '/app',
    '/home',
    '/profile',
    '/send',
    '/setup',
    '/invite',
    '/card',
    '/badges',
    '/notifications',
    '/recover-funds',
    '/card-recovery',
    '/fix-card-signature',
]

const crawlablePublicRoutes = ['/lp', '/api/og/marketing', '/m/stain', '/m/badigitalnomads']

/** Google's robots.txt matching: a prefix, or an exact path when the rule ends in '$'. */
function robotsRuleMatches(rule: string, path: string): boolean {
    return rule.endsWith('$') ? path === rule.slice(0, -1) : path.startsWith(rule)
}

/** Longest matching rule wins; an allow wins a tie (Google, Bing). */
function robotsAllows(path: string, allow: readonly string[], disallow: readonly string[]): boolean {
    const longest = (rules: readonly string[]) =>
        Math.max(-1, ...rules.filter((rule) => robotsRuleMatches(rule, path)).map((rule) => rule.length))
    return longest(allow) >= longest(disallow)
}

function receivesNoindexHeader(path: string): boolean {
    return (
        NOINDEX_EXACT_ROUTES.includes(path) ||
        NOINDEX_ROUTE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
    )
}

async function renderedRobotsHeader(path: string): Promise<string | null> {
    const response = await unstable_getResponseFromNextConfig({
        url: `https://peanut.me${path}`,
        nextConfig: { headers: async () => buildNoindexHeaderRules() },
    })

    return response.headers.get('x-robots-tag')
}

describe('SEO route policy', () => {
    it('emits noindex response headers for every non-marketing route prefix', () => {
        expect(buildNoindexHeaderRules()).toEqual([
            ...NOINDEX_EXACT_ROUTES.map((source) => ({ source, headers: [NOINDEX_HEADER] })),
            ...NOINDEX_ROUTE_PREFIXES.map((source) => ({
                source: `${source}/:path*`,
                headers: [NOINDEX_HEADER],
            })),
        ])
    })

    it('keeps personalized OG images private without suppressing marketing OG images', () => {
        expect(receivesNoindexHeader('/api/og')).toBe(true)
        expect(receivesNoindexHeader('/api/og/marketing')).toBe(false)
        // sealed social preview cards: person cards stay out of search, page cards may be indexed
        expect(receivesNoindexHeader('/api/og/card')).toBe(true)
        expect(receivesNoindexHeader('/api/og/page')).toBe(false)
    })

    it('lets crawlers fetch card images while the rest of /api/ stays disallowed', () => {
        for (const path of ['/api/og', '/api/og/marketing', '/api/og/card']) {
            expect(robotsAllows(path, CARD_IMAGE_CRAWL_ALLOW_PATHS, ROBOTS_DISALLOWED_PATHS)).toBe(true)
        }
        expect(robotsAllows('/api/user', CARD_IMAGE_CRAWL_ALLOW_PATHS, ROBOTS_DISALLOWED_PATHS)).toBe(false)
    })

    it.each(criticalAppRoutes)('keeps %s out of the index', (route) => {
        expect(NOINDEX_ROUTE_PREFIXES).toContain(route)
    })

    it('also applies noindex to every robots-disallowed page surface', () => {
        for (const path of ROBOTS_DISALLOWED_PATHS.filter((path) => path !== '/api/')) {
            expect(NOINDEX_ROUTE_PREFIXES).toContain(path.replace(/\/$/, ''))
        }
    })

    it.each(crawlablePublicRoutes)('does not suppress the public route %s', (route) => {
        expect(receivesNoindexHeader(route)).toBe(false)
    })

    it.each([
        '/home',
        '/home/activity',
        '/invite?code=abc&lid=campaign',
        '/api/og?type=send&username=alice&amount=10',
        '/api/og/card?t=x',
    ])('renders a noindex header for %s through Next route matching', async (route) => {
        await expect(renderedRobotsHeader(route)).resolves.toBe('noindex, nofollow')
    })

    it.each([
        '/lp',
        '/api/og/marketing?title=Peanut',
        '/api/og/page?t=x',
        '/m/stain',
        '/en/pay-with/pix',
        ...Object.values(STAR_LP_ROUTES),
    ])('does not render a noindex header for %s through Next route matching', async (route) => {
        await expect(renderedRobotsHeader(route)).resolves.toBeNull()
    })

    it('has no duplicate or malformed route entries', () => {
        expect(new Set(NOINDEX_ROUTE_PREFIXES).size).toBe(NOINDEX_ROUTE_PREFIXES.length)
        expect(new Set(NOINDEX_EXACT_ROUTES).size).toBe(NOINDEX_EXACT_ROUTES.length)
        expect(new Set(ROBOTS_DISALLOWED_PATHS).size).toBe(ROBOTS_DISALLOWED_PATHS.length)
        expect(new Set(GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS).size).toBe(GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS.length)

        for (const path of [
            ...NOINDEX_ROUTE_PREFIXES,
            ...ROBOTS_DISALLOWED_PATHS,
            ...MARKETING_CRAWL_ALLOW_PATHS,
            ...CARD_IMAGE_CRAWL_ALLOW_PATHS,
        ]) {
            expect(path).toMatch(/^\/[a-z0-9/-]+\/?$/)
        }
    })

    it.each(Object.values(STAR_LP_ROUTES))('lets crawlers reach the star LP %s so its meta robots governs', (route) => {
        expect(robotsAllows(route, MARKETING_CRAWL_ALLOW_PATHS, ROBOTS_DISALLOWED_PATHS)).toBe(true)
    })

    it.each([
        '/request',
        '/request?amount=5',
        '/request/pay',
        '/qr',
        '/qr?code=1',
        '/qr/abc',
        '/qr-pay',
        '/qr-pay?code=1',
        '/qr-pay/abc',
    ])('still keeps the app surface %s out of crawling', (path) => {
        // The bare prefix blocks it for prefix-only crawlers too.
        expect(ROBOTS_DISALLOWED_PATHS.some((rule) => robotsRuleMatches(rule, path))).toBe(true)
        expect(robotsAllows(path, MARKETING_CRAWL_ALLOW_PATHS, ROBOTS_DISALLOWED_PATHS)).toBe(false)
    })

    it('keeps crawl exceptions narrowly scoped to exact indexed shells', () => {
        expect(GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS).toEqual([
            '/home$',
            '/profile$',
            '/send$',
            '/setup$',
            '/invite$',
            '/invite?code=',
        ])
    })
})
