// pin the offer open: these tests cover the open path; the last referralOfferOpen test pins the shipped stop
let mockOfferStopped: boolean | undefined = false
jest.mock('@/constants/referral-v3.consts', () => {
    const actual = jest.requireActual('@/constants/referral-v3.consts')
    return {
        ...actual,
        get REFERRAL_V3_OFFER_STOPPED() {
            return mockOfferStopped ?? actual.REFERRAL_V3_OFFER_STOPPED
        },
    }
})

import { createTranslator } from 'next-intl'
import { APP_LOCALES, type AppLocale } from '@/i18n/app/config'
import { loadMessages } from '@/i18n/app/messages'
import { showsReferralOfferLine } from '@/features/setup/referral-offer-line'
import { referralOfferOpen, referralOfferValues, sharerSeesReferralOffer } from '../referral-offer.utils'

const IN_SEASON = new Date('2026-12-15T12:00:00Z')

describe('referralOfferOpen', () => {
    it('is open from the season start through the end date only', () => {
        expect(referralOfferOpen(new Date('2026-11-29T23:59:59Z'))).toBe(false)
        expect(referralOfferOpen(new Date('2026-11-30T00:00:00Z'))).toBe(true)
        expect(referralOfferOpen(IN_SEASON)).toBe(true)
        expect(referralOfferOpen(new Date('2027-01-07T23:59:59Z'))).toBe(true)
        expect(referralOfferOpen(new Date('2027-01-08T00:00:00Z'))).toBe(false)
    })

    afterEach(() => {
        mockOfferStopped = false
    })

    it('is closed when the stop switch is on', () => {
        mockOfferStopped = true
        expect(referralOfferOpen(IN_SEASON)).toBe(false)
        expect(
            sharerSeesReferralOffer(
                { verified: { country: 'AR', status: 'VERIFIED', updatedAt: null }, declared: null },
                IN_SEASON
            )
        ).toBe(false)
    })

    it('ships closed until money is on (D8 fallback)', () => {
        mockOfferStopped = undefined
        expect(referralOfferOpen(IN_SEASON)).toBe(false)
        expect(showsReferralOfferLine(IN_SEASON)).toBe(false)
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
        expect(referralOfferValues('en')).toEqual({ reward: 10, spend: 100, inviterReward: 20, endDate: 'Jan 7' })
    })

    // the full sentences each locale renders, so a doubled period from a date format shows up here
    const RENDERED: Record<AppLocale, { offerLine: string; shareTextOffer: string }> = {
        en: {
            offerLine: 'Get $10 back on your first $100 spent with the Peanut Card or QR. Offer ends Jan 7.',
            shareTextOffer:
                'Join me on Peanut. In eligible countries, get $10 back on your first $100 spent with the Peanut Card or QR. Offer ends Jan 7.',
        },
        'es-419': {
            offerLine:
                'Recibe USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR. La oferta termina el 7 ene.',
            shareTextOffer:
                'Únete a mí en Peanut. En países elegibles, recibe USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR. La oferta termina el 7 ene.',
        },
        'es-AR': {
            offerLine:
                'Recibí USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR. La oferta termina el 7 ene.',
            shareTextOffer:
                'Sumate a Peanut conmigo. En países elegibles, recibí USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR. La oferta termina el 7 ene.',
        },
        'pt-BR': {
            offerLine:
                'Receba USD 10 de volta nos seus primeiros USD 100 gastos com o Peanut Card ou QR. A oferta termina em 7 de jan.',
            shareTextOffer:
                'Vem pro Peanut comigo. Em países elegíveis, receba USD 10 de volta nos seus primeiros USD 100 gastos com o Peanut Card ou QR. A oferta termina em 7 de jan.',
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

    // S-3: a friend reads one offer sentence from the invite page through sign-up
    it.each(APP_LOCALES)('the sign-up invite step says the offer in the invite page words, in %s', async (locale) => {
        const messages = await loadMessages(locale)
        const values = referralOfferValues(locale)
        const tInvites = createTranslator({ locale, messages, namespace: 'invites' })
        const tSetup = createTranslator({ locale, messages, namespace: 'setupRedesign' })
        expect(tSetup('invite.offer', values)).toBe(tInvites('offerLine', values))
    })

    // the sharer's country picks the offer, so a friend in an excluded country can receive it (ui#4489)
    const ELIGIBLE: Record<AppLocale, string> = {
        en: 'In eligible countries',
        'es-419': 'En países elegibles',
        'es-AR': 'En países elegibles',
        'pt-BR': 'Em países elegíveis',
    }

    it.each(APP_LOCALES)('says the sharer-side offer applies in eligible countries only, in %s', async (locale) => {
        const messages = await loadMessages(locale)
        const tGlobal = createTranslator({ locale, messages, namespace: 'global' })
        const values = referralOfferValues(locale)
        for (const key of ['inviteFriendsModal.shareTextOffer', 'inviteFriendsModal.descriptionOffer'] as const) {
            expect(tGlobal(key, values).toLowerCase()).toContain(ELIGIBLE[locale].toLowerCase())
        }
    })
})
