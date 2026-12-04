import { createTranslator } from 'next-intl'
import { APP_LOCALES, type AppLocale } from '@/i18n/app/config'
import { loadMessages } from '@/i18n/app/messages'
import { referralOfferValues, sharerSeesReferralOffer, showsReferralOffer } from '../referral-offer.utils'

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

describe('sharerSeesReferralOffer', () => {
    const declared = (country: string | null) => ({
        country,
        status: 'UNVERIFIED' as const,
        updatedAt: null,
        secondCountry: null,
    })

    it('decides by the verified residence first, then the declared one', () => {
        const verifiedAR = { country: 'AR', status: 'VERIFIED' as const, updatedAt: null }
        expect(sharerSeesReferralOffer({ verified: verifiedAR, declared: declared('US') }, IN_SEASON)).toBe(true)
        expect(sharerSeesReferralOffer({ verified: null, declared: declared('BR') }, IN_SEASON)).toBe(true)
        expect(sharerSeesReferralOffer({ verified: null, declared: declared('US') }, IN_SEASON)).toBe(false)
    })

    it('leaves the offer out when the sharer has no residence', () => {
        expect(sharerSeesReferralOffer({ verified: null, declared: declared(null) }, IN_SEASON)).toBe(false)
        expect(sharerSeesReferralOffer({ verified: null, declared: null }, IN_SEASON)).toBe(false)
        expect(sharerSeesReferralOffer(undefined, IN_SEASON)).toBe(false)
    })

    it('follows the same season window as the invite page', () => {
        expect(sharerSeesReferralOffer({ verified: null, declared: declared('AR') }, new Date('2027-01-08'))).toBe(
            false
        )
    })
})

describe('referralOfferValues', () => {
    it('takes the amounts from the config', () => {
        expect(referralOfferValues('en')).toEqual({ reward: 10, spend: 100, inviterReward: 20, endDate: '7 Jan' })
    })

    // the full sentences each locale renders, so a doubled period from a date format shows up here
    const RENDERED: Record<AppLocale, { offerLine: string; shareTextOffer: string }> = {
        en: {
            offerLine: 'Get $10 back on your first $100 spent with the Peanut Card or QR. Offer ends 7 Jan.',
            shareTextOffer:
                'Join me on Peanut. Get $10 back on your first $100 spent with the Peanut Card or QR. Offer ends 7 Jan.',
        },
        'es-419': {
            offerLine:
                'Recibe USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR. La oferta termina el 7 ene.',
            shareTextOffer:
                'Únete a mí en Peanut. Recibe USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR. La oferta termina el 7 ene.',
        },
        'es-AR': {
            offerLine:
                'Recibí USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR. La oferta termina el 7 ene.',
            shareTextOffer:
                'Sumate a Peanut conmigo. Recibí USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR. La oferta termina el 7 ene.',
        },
        'pt-BR': {
            offerLine:
                'Receba USD 10 de volta nos seus primeiros USD 100 gastos com o Peanut Card ou QR. A oferta termina em 7 de jan.',
            shareTextOffer:
                'Vem pro Peanut comigo. Receba USD 10 de volta nos seus primeiros USD 100 gastos com o Peanut Card ou QR. A oferta termina em 7 de jan.',
        },
    }

    it.each(APP_LOCALES)('renders the offer sentences in %s with one closing period', async (locale) => {
        const messages = await loadMessages(locale)
        const values = referralOfferValues(locale)
        const tInvites = createTranslator({ locale, messages, namespace: 'invites' })
        const tGlobal = createTranslator({ locale, messages, namespace: 'global' })

        const offerLine = tInvites('offerLine', values)
        const shareTextOffer = tGlobal('inviteFriendsModal.shareTextOffer', values)

        expect({ offerLine, shareTextOffer }).toEqual(RENDERED[locale])
        for (const sentence of [offerLine, shareTextOffer, tGlobal('inviteFriendsModal.descriptionOffer', values)]) {
            expect(sentence).not.toMatch(/\.\./)
        }
    })
})
