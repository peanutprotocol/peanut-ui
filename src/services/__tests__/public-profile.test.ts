import { parsePublicProfile } from '../public-profile'

const PROFILE = {
    userId: 'u-alice',
    username: 'alice',
    fullName: 'Alice Doe',
    isVerified: true,
    accounts: [{ identifier: '0xa11ce', type: 'peanut-wallet' }],
    badges: [{ code: 'OG', name: 'OG', description: null, iconUrl: null }],
}

describe('parsePublicProfile (Release 171 chaos test)', () => {
    it('accepts a public profile', () => {
        expect(parsePublicProfile(PROFILE)).toEqual({ ok: true, value: PROFILE })
    })

    it('accepts a profile with no accounts and no badges', () => {
        const body = { userId: 'u-bob', username: 'bob', accounts: [] }
        expect(parsePublicProfile(body)).toEqual({ ok: true, value: body })
    })

    it.each([
        ['an empty object', {}, '/userId'],
        ['null', null, ''],
        ['an array', [PROFILE], ''],
        ['a profile without accounts', { ...PROFILE, accounts: undefined }, '/accounts'],
        ['accounts that are not an array', { ...PROFILE, accounts: {} }, '/accounts'],
        [
            'an account with a numeric address',
            { ...PROFILE, accounts: [{ identifier: 12345, type: 'peanut-wallet' }] },
            '/accounts/0/identifier',
        ],
        ['an account that is not an object', { ...PROFILE, accounts: ['0xa11ce'] }, '/accounts/0'],
        ['a numeric userId', { ...PROFILE, userId: 12345 }, '/userId'],
        ['a numeric username', { ...PROFILE, username: 12345 }, '/username'],
        ['badges that are not an array', { ...PROFILE, badges: {} }, '/badges'],
    ])('rejects %s at %j', (_, body, pointer) => {
        expect(parsePublicProfile(body)).toEqual({ ok: false, pointer })
    })
})
