import { apiRouteTemplate, parseServerTiming, screenTemplate, shouldSampleApiRequest } from '../performance-analytics'

describe('performance analytics templates', () => {
    it('templates identifiers by position and removes queries', () => {
        expect(apiRouteTemplate('/points/invites?includePending=false')).toBe('/points/invites')
        expect(apiRouteTemplate('/rain/cards/550e8400-e29b-41d4-a716-446655440000?secret=nope')).toBe(
            '/rain/cards/:cardId'
        )
        expect(apiRouteTemplate('/users/alice')).toBe('/users/:userId')
        expect(apiRouteTemplate('/users/username/bank')).toBe('/users/username/:username')
    })

    it('preserves explicit static endpoints and collapses unknown shapes', () => {
        expect(apiRouteTemplate('/bridge/onramp/create')).toBe('/bridge/onramp/create')
        expect(apiRouteTemplate('/manteca/withdraw/init')).toBe('/manteca/withdraw/init')
        expect(apiRouteTemplate('/users/me')).toBe('/users/me')
        expect(apiRouteTemplate('/users/username/check')).toBe('/users/username/check')
        expect(apiRouteTemplate('/rain/cards/readiness')).toBe('/rain/cards/readiness')
        expect(apiRouteTemplate('/future/secret-user-value')).toBe('/unmatched')
    })

    it.each([
        ['/rhino/bridge/quote', '/rhino/bridge/quote'],
        ['/rhino/bridge/commit', '/rhino/bridge/commit'],
        ['/rhino/bridge/chains', '/rhino/bridge/chains'],
        ['/rhino/bridge/status/provider-secret', '/rhino/bridge/status/:bridgeId'],
        ['/rhino/sda-transfer', '/rhino/sda-transfer'],
        ['/rhino/sda-transfer/preview', '/rhino/sda-transfer/preview'],
        ['/invites/graph?mode=payment', '/invites/graph'],
        ['/invites/graph/external?topNodes=10', '/invites/graph/external'],
    ])('covers the API shape used by service call sites: %s', (path, expected) => {
        expect(apiRouteTemplate(path)).toBe(expected)
    })

    it.each([
        ['/users/deposit-accounts', '/users/deposit-accounts'],
        ['/users/kyc/plan?attemptId=5909f76c-fded-43dd-a828-c073d8561ccf', '/users/kyc/plan'],
        ['/users/kyc/features', '/users/kyc/features'],
        ['/users/kyc/identity/refresh?attemptId=secret', '/users/kyc/identity/refresh'],
        ['/users/kyc/answers/address?feature=bank', '/users/kyc/answers/:step'],
        ['/users/kyc/attempts/5909f76c-fded-43dd-a828-c073d8561ccf/token', '/users/kyc/attempts/:attemptId/token'],
        ['/users/kyc/attempts/5909f76c/document-check', '/users/kyc/attempts/:attemptId/document-check'],
        ['/users/kyc/features/bank/activate', '/users/kyc/features/:feature/activate'],
        ['/users/kyc-intents', '/users/kyc-intents'],
    ])('names the add-money and verification route %s (TASK-25448)', (path, expected) => {
        expect(apiRouteTemplate(path)).toBe(expected)
    })

    it('names fixed screen states without exporting their dynamic values', () => {
        expect(screenTemplate('/home', '?drawer=add')).toBe('/home#add')
        expect(screenTemplate('/add-money', '?country=germany&view=bank')).toBe('/add-money/:id/bank')
        expect(screenTemplate('/send', '?recipient=alice')).toBe('/send/:id')
        expect(screenTemplate('/claim/secret', '?token=also-secret')).toBe('/claim/:id')
    })

    it('parses the API app duration out of a multi-metric Server-Timing header', () => {
        expect(parseServerTiming('db;dur=8.1, app;dur=42.7')).toBe(42.7)
        expect(parseServerTiming('cache;desc="hit"')).toBeUndefined()
    })

    it('uses a uniform ten percent request sample', () => {
        expect(shouldSampleApiRequest(() => 0.099)).toBe(true)
        expect(shouldSampleApiRequest(() => 0.1)).toBe(false)
    })
})
