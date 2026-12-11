/**
 * Search-engine policy for non-marketing surfaces.
 *
 * Keep this file as plain CommonJS so both Next's build-time config and the
 * TypeScript app can consume the same route inventory.
 */

const NOINDEX_ROUTE_PREFIXES = Object.freeze([
    '/app',
    '/sdk',
    '/home',
    '/profile',
    '/settings',
    '/send',
    '/request',
    '/setup',
    '/claim',
    '/pay',
    '/pay-request',
    '/dev',
    '/qr',
    '/qr-pay',
    '/history',
    '/points',
    '/rewards',
    '/invite',
    '/c',
    '/kyc',
    '/maintenance',
    '/receipt',
    '/crisp-proxy',
    '/card',
    '/card-payment',
    '/add-money',
    '/withdraw',
    '/badges',
    '/notifications',
    '/recover-funds',
    '/card-recovery',
    '/recover-wallet',
    '/fix-card-signature',
])

// Personalized images can include usernames and payment amounts. Keep the
// legacy base endpoint and the sealed person cards (`/api/og/card`) out of
// search; `/api/og/marketing` and `/api/og/page` serve indexable public pages.
const NOINDEX_EXACT_ROUTES = Object.freeze(['/api/og', '/api/og/card'])

// These paths should not be crawled at all. A route can be both noindex and
// disallowed: the HTTP directive protects it if a crawler reaches it through
// another mechanism, while robots.txt avoids routine discovery crawling.
const ROBOTS_DISALLOWED_PATHS = Object.freeze([
    '/api/',
    '/sdk/',
    '/home',
    '/profile',
    '/settings',
    '/send',
    '/request',
    '/setup',
    '/claim',
    '/pay',
    '/dev/',
    '/qr',
    '/history',
    '/points',
    '/rewards',
    '/invite',
    '/kyc',
    '/maintenance',
    '/receipt',
    '/crisp-proxy',
    '/card-payment',
    '/add-money',
    '/withdraw',
])

// GSC shows these exact shells (or their invite query variants) in Google's
// index. They need a narrow crawl exception so search engines can observe and
// refresh the X-Robots-Tag. Descendant transaction/profile URLs remain
// blocked. Keep the exceptions while these routes exist; only remove one once
// its route returns 404/410 or permanently redirects to a safe target.
const GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS = Object.freeze([
    '/home$',
    '/profile$',
    '/send$',
    '/setup$',
    '/invite$',
    '/invite?code=',
])

// Public pages that share prefixes with app routes.
// The longer allow wins over the app disallow for every crawler group.
const MARKETING_CRAWL_ALLOW_PATHS = Object.freeze(['/request-links', '/qr-payments/'])

// Link-preview card images. Chat apps (WhatsApp, Telegram, Facebook, Slack,
// Discord) fetch them under their own user agents and drop the image when
// robots.txt blocks it, so every crawler group must allow them. `/api/og`
// (7 chars) beats the `/api/` disallow (5) by longest match. Person cards stay
// out of search through the X-Robots-Tag header (NOINDEX_EXACT_ROUTES).
const CARD_IMAGE_CRAWL_ALLOW_PATHS = Object.freeze(['/api/og'])

const NOINDEX_HEADER = Object.freeze({ key: 'X-Robots-Tag', value: 'noindex, nofollow' })

/**
 * Fail-closed production check for indexability decisions. BASE_URL
 * deliberately falls back to production for links, but that fallback must not
 * make an unset preview environment indexable — so derive from the RAW env
 * value: only an explicitly configured production origin counts.
 *
 * @param {string | undefined} rawBaseUrl usually process.env.NEXT_PUBLIC_BASE_URL
 * @returns {boolean}
 */
function isProductionDomain(rawBaseUrl) {
    return rawBaseUrl?.replace(/\/$/, '') === 'https://peanut.me'
}

/**
 * True for an app route: the same prefixes the noindex header rules match.
 *
 * @param {string} path URL pathname, e.g. '/home' or '/en/pricing'
 * @returns {boolean}
 */
function isNoindexRoute(path) {
    return NOINDEX_ROUTE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
}

function buildNoindexHeaderRules() {
    return [
        ...NOINDEX_EXACT_ROUTES.map((source) => ({ source, headers: [NOINDEX_HEADER] })),
        ...NOINDEX_ROUTE_PREFIXES.map((source) => ({
            source: `${source}/:path*`,
            headers: [NOINDEX_HEADER],
        })),
    ]
}

module.exports = {
    CARD_IMAGE_CRAWL_ALLOW_PATHS,
    GOOGLE_DEINDEX_CRAWL_ALLOW_PATHS,
    MARKETING_CRAWL_ALLOW_PATHS,
    NOINDEX_HEADER,
    NOINDEX_EXACT_ROUTES,
    NOINDEX_ROUTE_PREFIXES,
    ROBOTS_DISALLOWED_PATHS,
    buildNoindexHeaderRules,
    isNoindexRoute,
    isProductionDomain,
}
