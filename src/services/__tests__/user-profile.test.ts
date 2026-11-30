import { parseUserProfile } from '../user-profile'

const PROFILE = {
    user: { userId: 'u1', username: 'alice' },
    accounts: [{ type: 'peanut-wallet', identifier: '0xa11ce' }],
    rails: [{ id: 'r1', status: 'ENABLED' }],
    contacts: [],
    invitesSent: [],
    capabilities: {
        rails: [{ railId: 'bridge.ach_us', status: 'enabled' }],
        nextActions: [],
        restrictions: [],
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
