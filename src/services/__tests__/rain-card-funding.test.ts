import { parseRainCardFunding } from '../rain-card-funding'

const FUNDING = {
    allowance: '0',
    chainId: '42161',
    sessionKeyAddress: '0x4300F803a281e257F3C1de001512e68972f8d022',
    spenderAddress: '0x5a6E6b0d5Ea051CfFF9b3dcC2Aa8Dac226458f29',
    tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    walletAddress: '0xc97fffbf8768ca90cd62fae2e313b084fe13e553',
    permission: {
        scopeVersion: 2,
        ceiling: '300000000',
        termsVersion: 'rtf-2026-09-29',
        authorizationText: 'I agree.',
    },
    management: { status: 'required', reason: null, migration: null, stop: null },
}

const withManagement = (management: Record<string, unknown>) => ({
    ...FUNDING,
    management: { ...FUNDING.management, ...management },
})

describe('parseRainCardFunding (Release 171 chaos test)', () => {
    it('accepts a funding state', () => {
        expect(parseRainCardFunding(FUNDING)).toEqual({ ok: true, value: FUNDING })
    })

    it('accepts a migration, a stop and a reason', () => {
        const body = withManagement({
            status: 'migration_required',
            reason: 'legacy_grant',
            migration: { invalidateNonceFloor: 5, uninstall: [{ validationId: '0x02ab', deinitData: '0x1234' }] },
            stop: { cause: 'card_locked', state: 'confirmed' },
        })
        expect(parseRainCardFunding(body)).toEqual({ ok: true, value: body })
    })

    it('accepts a management without migration and stop', () => {
        const body = { ...FUNDING, management: { status: 'ready', reason: null } }
        expect(parseRainCardFunding(body)).toEqual({ ok: true, value: body })
    })

    it.each([
        ['an empty object', {}, '/allowance'],
        ['null', null, ''],
        ['an array', [FUNDING], ''],
        ['a body without management', { ...FUNDING, management: undefined }, '/management'],
        ['a status this build does not know', withManagement({ status: 'granted' }), '/management/status'],
        ['a numeric status', withManagement({ status: 12345 }), '/management/status'],
        ['a numeric reason', withManagement({ reason: 12345 }), '/management/reason'],
        [
            'a migration without an uninstall list',
            withManagement({ migration: { invalidateNonceFloor: 5 } }),
            '/management/migration/uninstall',
        ],
        ['a stop that is not an object', withManagement({ stop: 'paused' }), '/management/stop'],
        ['a body without permission', { ...FUNDING, permission: undefined }, '/permission'],
        [
            'a numeric ceiling',
            { ...FUNDING, permission: { ...FUNDING.permission, ceiling: 300 } },
            '/permission/ceiling',
        ],
        ['a numeric wallet address', { ...FUNDING, walletAddress: 12345 }, '/walletAddress'],
    ])('rejects %s at %j', (_, body, pointer) => {
        expect(parseRainCardFunding(body)).toEqual({ ok: false, pointer })
    })
})
