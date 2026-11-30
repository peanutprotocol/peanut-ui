import { referralOfferValues, sharerOfferCountry, showsReferralOffer } from '../referral-offer.utils'

const IN_SEASON = new Date('2026-12-15T12:00:00Z')

describe('showsReferralOffer', () => {
    it('shows the offer in a paid market during the season', () => {
        expect(showsReferralOffer('AR', IN_SEASON)).toBe(true)
        expect(showsReferralOffer('br', IN_SEASON)).toBe(true)
    })

    it('hides the offer outside the paid markets', () => {
        expect(showsReferralOffer('US', IN_SEASON)).toBe(false)
        expect(showsReferralOffer('ES', IN_SEASON)).toBe(false)
    })

    it('hides the offer when the country is unknown', () => {
        expect(showsReferralOffer(null, IN_SEASON)).toBe(false)
        expect(showsReferralOffer(undefined, IN_SEASON)).toBe(false)
        expect(showsReferralOffer('', IN_SEASON)).toBe(false)
    })

    it('shows the offer from the season start through the end date only', () => {
        expect(showsReferralOffer('MX', new Date('2026-11-29T23:59:59Z'))).toBe(false)
        expect(showsReferralOffer('MX', new Date('2026-11-30T00:00:00Z'))).toBe(true)
        expect(showsReferralOffer('MX', new Date('2027-01-07T23:59:59Z'))).toBe(true)
        expect(showsReferralOffer('MX', new Date('2027-01-08T00:00:00Z'))).toBe(false)
    })

    it('hides every offer when the stop switch is on', () => {
        jest.isolateModules(() => {
            jest.doMock('@/constants/referral-v3.consts', () => ({
                ...jest.requireActual('@/constants/referral-v3.consts'),
                REFERRAL_V3_OFFER_STOPPED: true,
            }))
            const { showsReferralOffer: stopped } = jest.requireActual('../referral-offer.utils')
            expect(stopped('AR', IN_SEASON)).toBe(false)
        })
    })
})

describe('sharerOfferCountry', () => {
    it('prefers the verified residence, then the declared one, and never guesses', () => {
        const declared = { country: 'BR', status: 'UNVERIFIED' as const, updatedAt: null, secondCountry: null }
        expect(sharerOfferCountry({ verified: { country: 'AR', status: 'VERIFIED', updatedAt: null }, declared })).toBe(
            'AR'
        )
        expect(sharerOfferCountry({ verified: null, declared })).toBe('BR')
        expect(sharerOfferCountry({ verified: null, declared: null })).toBeNull()
        expect(sharerOfferCountry(undefined)).toBeNull()
    })
})

describe('referralOfferValues', () => {
    it('takes the amounts from the config and writes the end date day first', () => {
        expect(referralOfferValues('en')).toEqual({ reward: 10, spend: 100, inviterReward: 20, endDate: '7 Jan' })
        expect(referralOfferValues('es-419').endDate).toMatch(/^7 ene/)
        expect(referralOfferValues('pt-BR').endDate).toMatch(/^7 de jan/)
    })
})
