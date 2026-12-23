import { routePatterns, routePatternFor } from './routes.mjs'

const ROUTE_EXCLUSIONS = new Map([
    ['/setup', 'Stateful setup router; each repeatable setup view is catalogued as a synthetic component scenario'],
    [
        '/setup/finish',
        'Stateful incomplete-account route; its repeatable completion view is catalogued as 05-a-signtesttransaction',
    ],
    ['/qr', 'Routing alias for QR scanner and claim destinations; those destination screens are catalogued separately'],
    ['/points', 'Routing alias for the Rewards destination, which is catalogued separately'],
    ['/points/invites', 'Routing alias for the Rewards destination, which is catalogued separately'],
    ['/rewards/invites', 'Routing alias for the Rewards destination, which is catalogued separately'],
    ['/card-payment', 'Routing alias for the card payment destination, which is catalogued separately'],
    ['/request/pay', 'Routing alias for the request payment destination, which is catalogued separately'],
    ['/pay/[...recipient]', 'Routing alias for the send destination, which is catalogued separately'],
    ['/profile', 'Routing alias for the Settings and Verification destinations, which are catalogued separately'],
    ['/profile/details', 'Routing alias for the Verification destination, which is catalogued separately'],
    ['/profile/edit', 'Routing alias for the Verification destination, which is catalogued separately'],
    ['/settings/details', 'Routing alias for the Verification destination, which is catalogued separately'],
    ['/profile/payments', 'Routing alias for the Verification destination, which is catalogued separately'],
    ['/profile/accounts', 'Routing alias for the Verification Accounts drawer, which is catalogued separately'],
    [
        '/profile/identity-verification',
        'Routing alias for the Verification drawers and Home, which are catalogued separately',
    ],
    [
        '/profile/identity-verification/additional',
        'Routing alias for the additional verification destination, which is catalogued separately',
    ],
    [
        '/profile/accounts-and-payments',
        'Routing alias for the Verification destination, which is catalogued separately',
    ],
    [
        '/profile/accounts-and-payments/additional',
        'Routing alias for the additional verification destination, which is catalogued separately',
    ],
    ['/add-money/us/bank', 'Routing alias for the US bank destination, which is catalogued separately'],
    [
        '/withdraw/new-pix-key',
        'Routing alias for the Pix withdrawal outcome on /withdraw/pix, which is catalogued separately',
    ],
    ['/c/[username]', 'Creator landing page: marketing outside app-owned mobile UI, or a redirect to /invite'],
    ['/c/[username]/preview/[variant]', 'Preview of a creator landing page; not on peanut.me'],
])

// The star-feature landing pages (StarLp/starLp.consts.ts STAR_LP_ROUTES): marketing, not app UI.
const STAR_LP_ROUTES = new Set([
    '/us-europe-accounts',
    '/qr-payments/argentina',
    '/qr-payments/brazil',
    '/peanut-card',
    '/request-links',
    '/self-custody',
    '/tools/argentina-tourist-payment-calculator',
    '/tools/brazil-pix-tourist-calculator',
    '/tools/freelancer-usd-salary-calculator',
])

// Reviewed v1 boundaries. Product routes without a scenario stay visible as gaps.
export function inventory(root, catalogue) {
    const patterns = [...new Set(routePatterns(root))].sort()
    const byRoute = new Map()
    for (const screen of catalogue) {
        if (screen.kind !== 'route') continue
        const pattern = screen.routePattern ?? routePatternFor(screen.route.split('?')[0], patterns)
        if (pattern) byRoute.set(pattern, [...(byRoute.get(pattern) ?? []), screen.id])
    }
    return patterns.map((route) => {
        const screens = byRoute.get(route) ?? []
        const reason =
            ROUTE_EXCLUSIONS.get(route) ??
            (route.startsWith('/dev')
                ? 'Developer tooling, outside the app catalogue'
                : route.startsWith('/quests') ||
                    route.startsWith('/[locale]') ||
                    ['/', '/careers', '/lp', '/es-419', '/es-ar', '/pt-br', '/zh-hans'].includes(route) ||
                    STAR_LP_ROUTES.has(route) ||
                    route.startsWith('/m/')
                  ? 'Marketing, editorial or legal website, outside app-owned mobile UI'
                  : route === '/app'
                    ? 'Platform download redirect; destination is outside app-owned UI'
                    : route === '/crisp-proxy'
                      ? 'Third-party support iframe; app-owned support drawer is catalogued separately'
                      : undefined)
        return {
            route,
            status: reason ? 'excluded' : screens.length ? 'catalogued' : 'missing',
            screens,
            ...(reason
                ? { reason }
                : !screens.length
                  ? { reason: 'App route needs a repeatable synthetic scenario' }
                  : {}),
        }
    })
}
