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
        expect(parsePublicProfile(PROFILE)).toEqual(PROFILE)
    })

    it('accepts a profile with no accounts and no badges', () => {
        const body = { userId: 'u-bob', username: 'bob', accounts: [] }
        expect(parsePublicProfile(body)).toEqual(body)
    })

    it.each([
        ['an empty object', {}],
        ['null', null],
        ['an array', [PROFILE]],
        ['a profile without accounts', { ...PROFILE, accounts: undefined }],
        ['accounts that are not an array', { ...PROFILE, accounts: {} }],
        ['an account with a numeric address', { ...PROFILE, accounts: [{ identifier: 12345, type: 'peanut-wallet' }] }],
        ['an account that is not an object', { ...PROFILE, accounts: ['0xa11ce'] }],
        ['a numeric userId', { ...PROFILE, userId: 12345 }],
        ['a numeric username', { ...PROFILE, username: 12345 }],
        ['badges that are not an array', { ...PROFILE, badges: {} }],
    ])('rejects %s', (_, body) => {
        expect(parsePublicProfile(body)).toBeNull()
    })
})
