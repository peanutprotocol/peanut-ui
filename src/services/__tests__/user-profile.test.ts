import { parseUserProfile } from '../user-profile'

const PROFILE = {
    user: { userId: 'u1', username: 'alice' },
    accounts: [{ type: 'peanut-wallet', identifier: '0xa11ce' }],
    rails: [
        {
            id: 'ur1',
            railId: 'r1',
            status: 'ENABLED',
            rail: {
                id: 'r1',
                provider: { code: 'BRIDGE', name: 'Bridge' },
                method: { code: 'ACH_US', name: 'ACH', country: 'US', currency: 'USD' },
            },
        },
    ],
    contacts: [],
    invitesSent: [],
    capabilities: {
        rails: [
            {
                id: 'bridge.ach_us',
                provider: 'bridge',
                method: 'ACH_US',
                channel: 'bank',
                country: 'US',
                currency: 'USD',
                status: 'enabled',
                blockingActions: [],
            },
        ],
        nextActions: [{ key: 'tos', kind: 'accept-tos', purpose: 'unlock-bridge' }],
        restrictions: [{ code: 'manteca_us_nationality', affectedRailIds: ['manteca.ar'], userMessage: 'Not here.' }],
        routes: [],
        features: {},
    },
}

describe('parseUserProfile (Release 171 chaos test)', () => {
    it('accepts a profile', () => {
        expect(parseUserProfile(PROFILE)).toEqual({ ok: true, value: PROFILE })
    })

    it('accepts a new user with no accounts, no rails and an API before capabilities', () => {
        const body = { user: { userId: 'u2' }, accounts: [], rails: [] }
        expect(parseUserProfile(body)).toEqual({ ok: true, value: body })
    })

    it.each([
        ['an empty object', {}, '/user'],
        ['an array', [PROFILE], ''],
        ['a profile without user', { ...PROFILE, user: undefined }, '/user'],
        ['a numeric user id', { ...PROFILE, user: { userId: 12345 } }, '/user/userId'],
        ['a profile without accounts', { ...PROFILE, accounts: undefined }, '/accounts'],
        ['accounts that are not a list', { ...PROFILE, accounts: {} }, '/accounts'],
        ['an account with a numeric type', { ...PROFILE, accounts: [{ type: 12345 }] }, '/accounts/0/type'],
        ['a profile without rails', { ...PROFILE, rails: undefined }, '/rails'],
        ['rails that are not a list', { ...PROFILE, rails: {} }, '/rails'],
        [
            'a held rail without its method',
            { ...PROFILE, rails: [{ ...PROFILE.rails[0], rail: { id: 'r1' } }] },
            '/rails/0/rail/provider',
        ],
        // Chip on #4375: a bank rail without a country crashed the ARS add-money screen on `country.toUpperCase()`
        [
            'a capability rail without a country',
            { ...PROFILE, capabilities: { ...PROFILE.capabilities, rails: [{ channel: 'bank' }] } },
            '/capabilities/rails/0/id',
        ],
        [
            'a capability rail with a numeric country',
            {
                ...PROFILE,
                capabilities: { ...PROFILE.capabilities, rails: [{ ...PROFILE.capabilities.rails[0], country: 1 }] },
            },
            '/capabilities/rails/0/country',
        ],
        [
            'a next action without a key',
            { ...PROFILE, capabilities: { ...PROFILE.capabilities, nextActions: [{ kind: 'sumsub' }] } },
            '/capabilities/nextActions/0/key',
        ],
        ['capabilities that are not an object', { ...PROFILE, capabilities: 'abc' }, '/capabilities'],
        [
            'capability rails that are not a list',
            { ...PROFILE, capabilities: { ...PROFILE.capabilities, rails: {} } },
            '/capabilities/rails',
        ],
        [
            'capabilities without next actions',
            { ...PROFILE, capabilities: { ...PROFILE.capabilities, nextActions: undefined } },
            '/capabilities/nextActions',
        ],
        [
            'capability routes that are not a list',
            { ...PROFILE, capabilities: { ...PROFILE.capabilities, routes: {} } },
            '/capabilities/routes',
        ],
    ])('rejects %s at %j', (_, body, pointer) => {
        expect(parseUserProfile(body)).toEqual({ ok: false, pointer })
    })
})
