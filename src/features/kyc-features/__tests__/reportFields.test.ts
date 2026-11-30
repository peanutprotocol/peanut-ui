import { entryProviderId, idCheckLeftPartWay, signupIntentsOf } from '../reportFields'

describe('entryProviderId', () => {
    it("reads the entry's own provider", () => {
        expect(entryProviderId({ state: 'on', provider: 'avenia' }, { feature: 'local', currency: 'BRL' })).toBe(
            'avenia-br'
        )
        expect(entryProviderId({ state: 'on', provider: 'manteca' }, { feature: 'local', currency: 'ARS' })).toBe(
            'manteca-ar'
        )
        expect(entryProviderId({ state: 'on', provider: 'rain' }, { feature: 'card' })).toBe('third-national')
    })

    it('picks the Bridge entity by residence', () => {
        expect(
            entryProviderId(
                { state: 'on', provider: 'bridge' },
                { feature: 'bank', currency: 'EUR', residenceIso2: 'DE' }
            )
        ).toBe('bridge-eea')
        expect(entryProviderId({ state: 'on' }, { feature: 'bank', currency: 'USD', residenceIso2: 'US' })).toBe(
            'bridge-us'
        )
        expect(entryProviderId({ state: 'on' }, { feature: 'bank', currency: 'USD' })).toBe('bridge')
    })

    it("falls back to the app's own registry when the API sends no provider", () => {
        expect(entryProviderId({ state: 'on' }, { feature: 'card' })).toBe('third-national')
        expect(entryProviderId({ state: 'on' }, { feature: 'local', currency: 'ARS', residenceIso2: 'AR' })).toBe(
            'manteca-ar'
        )
        expect(entryProviderId({ state: 'on' }, { feature: 'local', currency: 'BRL', residenceIso2: 'BR' })).toBe(
            'avenia-br'
        )
        expect(entryProviderId({ state: 'on' }, { feature: 'qr', residenceIso2: 'AR' })).toBe('manteca-ar')
        expect(entryProviderId(undefined, { feature: 'qr', residenceIso2: 'BR' })).toBe('avenia-br')
    })
})

describe('idCheckLeftPartWay', () => {
    it('is true only on action_required with notSubmitted', () => {
        expect(idCheckLeftPartWay({ status: 'action_required', notSubmitted: true })).toBe(true)
        expect(idCheckLeftPartWay({ status: 'action_required', rejectLabels: ['SELFIE_MISMATCH'] })).toBe(false)
        expect(idCheckLeftPartWay({ status: 'processing', notSubmitted: true })).toBe(false)
    })

    it('is false on an API that sends no notSubmitted', () => {
        expect(idCheckLeftPartWay({ status: 'action_required' })).toBe(false)
        expect(idCheckLeftPartWay(undefined)).toBe(false)
    })
})

describe('signupIntentsOf', () => {
    it("reads the API's signupIntents first", () => {
        const intents = { bank: false, card: true, local: false, qr: true }
        expect(
            signupIntentsOf({
                signupIntents: intents,
                signupPreferences: { fundingChannel: 'bank', paymentChannel: 'bank' },
            })
        ).toBe(intents)
    })

    it.each([
        ['bank', 'qr', { qr: true, bank: true, local: false, card: false }],
        ['crypto', 'bank', { qr: true, bank: true, local: false, card: false }],
        ['arsBank', 'qr', { qr: true, bank: false, local: true, card: false }],
        ['brlBank', 'card', { qr: true, bank: false, local: true, card: true }],
        ['crypto', 'qr', { qr: true, bank: false, local: false, card: false }],
    ] as const)('maps the answers %s / %s when the API sends no intents', (fundingChannel, paymentChannel, intents) => {
        expect(signupIntentsOf({ signupPreferences: { fundingChannel, paymentChannel } })).toEqual(intents)
    })

    it('is null without answers', () => {
        expect(signupIntentsOf({ signupPreferences: null })).toBeNull()
        expect(signupIntentsOf(undefined)).toBeNull()
    })
})
