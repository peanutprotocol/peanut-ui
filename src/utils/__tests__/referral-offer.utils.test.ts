import { createTranslator } from 'next-intl'
import { APP_LOCALES, type AppLocale } from '@/i18n/app/config'
import { loadMessages } from '@/i18n/app/messages'
import {
    referralOfferOpen,
    referralOfferValues,
    sharerCountryAllowsOffer,
    sharerSeesReferralOffer,
} from '../referral-offer.utils'

const IN_SEASON = new Date('2026-12-15T12:00:00Z')

describe('referralOfferOpen', () => {
    it('is open across the API season instants (UTC-3) only', () => {
        expect(referralOfferOpen(true, new Date('2026-11-30T02:59:59Z'))).toBe(false)
        expect(referralOfferOpen(true, new Date('2026-11-30T03:00:00Z'))).toBe(true)
        expect(referralOfferOpen(true, IN_SEASON)).toBe(true)
        // 2027-01-07 23:59:59 UTC-3 is 2027-01-08 02:59:59 UTC — still open in the API
        expect(referralOfferOpen(true, new Date('2027-01-08T01:00:00Z'))).toBe(true)
        expect(referralOfferOpen(true, new Date('2027-01-08T02:59:59Z'))).toBe(true)
        expect(referralOfferOpen(true, new Date('2027-01-08T03:00:00Z'))).toBe(false)
    })

    it('is closed until the money switch is on', () => {
        expect(referralOfferOpen(false, IN_SEASON)).toBe(false)
    })

    it('is closed when the stop switch is on', () => {
        jest.isolateModules(() => {
            jest.doMock('@/constants/referral-v3.consts', () => ({
                ...jest.requireActual('@/constants/referral-v3.consts'),
                REFERRAL_V3_OFFER_STOPPED: true,
            }))
            const { referralOfferOpen: stopped, sharerSeesReferralOffer: sharerStopped } =
                jest.requireActual('../referral-offer.utils')
            expect(stopped(true, IN_SEASON)).toBe(false)
            expect(sharerStopped({ verified: null, declared: { country: 'AR' } }, true, IN_SEASON)).toBe(false)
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
        const verifiedGB = { country: 'GB', status: 'VERIFIED' as const, updatedAt: null }
        const verifiedBlank = { country: '   ', status: 'VERIFIED' as const, updatedAt: null }
        expect(sharerSeesReferralOffer({ verified: verifiedAR, declared: declared('GB') }, true, IN_SEASON)).toBe(true)
        expect(sharerSeesReferralOffer({ verified: verifiedGB, declared: declared('AR') }, true, IN_SEASON)).toBe(false)
        expect(sharerSeesReferralOffer({ verified: verifiedBlank, declared: declared('GB') }, true, IN_SEASON)).toBe(
            false
        )
        expect(sharerSeesReferralOffer({ verified: null, declared: declared('IN') }, true, IN_SEASON)).toBe(true)
        expect(sharerSeesReferralOffer({ verified: null, declared: declared('GB') }, true, IN_SEASON)).toBe(false)
    })

    it('shows the offer globally for non-uk countries and fails closed on uk, sentinel, or malformed codes (TASK-26210)', () => {
        for (const country of ['AR', 'US', 'DE', 'PL', 'IN', 'CN', 'NO', 'CH', 'CA', 'NG', 'JP', 'AU']) {
            expect(sharerSeesReferralOffer({ verified: null, declared: declared(country) }, true, IN_SEASON)).toBe(true)
        }
        for (const country of ['GB', 'gb', ' GB ', 'UK', 'uk', 'XX', 'ZZ', 'T1', 'GBR', '', '   ']) {
            expect(sharerSeesReferralOffer({ verified: null, declared: declared(country) }, true, IN_SEASON)).toBe(
                false
            )
        }
    })

    it('leaves the offer out until the money switch is on', () => {
        expect(sharerSeesReferralOffer({ verified: null, declared: declared('AR') }, false, IN_SEASON)).toBe(false)
    })

    it('leaves the offer out when the sharer has no residence', () => {
        expect(sharerSeesReferralOffer({ verified: null, declared: declared(null) }, true, IN_SEASON)).toBe(false)
        expect(sharerSeesReferralOffer({ verified: null, declared: null }, true, IN_SEASON)).toBe(false)
        expect(sharerSeesReferralOffer(undefined, true, IN_SEASON)).toBe(false)
    })

    it('follows the same season window as the invite page', () => {
        expect(
            sharerSeesReferralOffer(
                { verified: null, declared: declared('AR') },
                true,
                new Date('2027-01-08T03:00:00Z')
            )
        ).toBe(false)
    })
})

describe('referralOfferValues', () => {
    it('takes the amounts from the config', () => {
        expect(referralOfferValues()).toEqual({ reward: 10, spend: 100, inviterReward: 20 })
    })

    // the full sentences each locale renders, so a doubled period shows up here
    const RENDERED: Record<AppLocale, { offerLine: string; shareTextOffer: string }> = {
        en: {
            offerLine: 'Get $10 back when you spend $100.',
            shareTextOffer:
                'Join me on Peanut. In eligible countries, get $10 back on your first $100 spent with the Peanut Card or QR.',
        },
        'es-419': {
            offerLine: 'Recibe USD 10 de vuelta cuando gastes USD 100.',
            shareTextOffer:
                'Únete a mí en Peanut. En países elegibles, recibe USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR.',
        },
        'es-AR': {
            offerLine: 'Recibí USD 10 de vuelta cuando gastes USD 100.',
            shareTextOffer:
                'Sumate a Peanut conmigo. En países elegibles, recibí USD 10 de vuelta en tus primeros USD 100 gastados con la Peanut Card o QR.',
        },
        'zh-Hans': {
            offerLine: '累计消费满 100 美元，可获得 10 美元奖励。',
            shareTextOffer:
                '和我一起用 Peanut。在符合条件的国家或地区，用 Peanut Card 或扫码付款，累计消费满 100 美元，可获得 10 美元奖励。',
        },
        'pt-BR': {
            offerLine: 'Receba USD 10 de volta quando gastar USD 100.',
            shareTextOffer:
                'Vem pro Peanut comigo. Em países elegíveis, receba USD 10 de volta nos seus primeiros USD 100 gastos com o Peanut Card ou QR.',
        },
    }

    it.each(APP_LOCALES)('renders the offer sentences in %s with one closing period', async (locale) => {
        const messages = await loadMessages(locale)
        const values = referralOfferValues()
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
        const values = referralOfferValues()
        const tInvites = createTranslator({ locale, messages, namespace: 'invites' })
        const tSetup = createTranslator({ locale, messages, namespace: 'setupRedesign' })
        expect(tSetup('invite.offer', values)).toBe(tInvites('offerLine', values))
    })

    // the sharer's country picks the offer, so a friend in an excluded country can receive it (ui#4489). the
    // sharer's own modal says only "Invite a friend. When they spend $100, you get $20." (TASK-25730); the text the friend reads keeps it
    const ELIGIBLE: Record<AppLocale, string> = {
        en: 'In eligible countries',
        'es-419': 'En países elegibles',
        'es-AR': 'En países elegibles',
        'zh-Hans': '在符合条件的国家或地区',
        'pt-BR': 'Em países elegíveis',
    }

    it.each(APP_LOCALES)('says the sharer-side offer applies in eligible countries only, in %s', async (locale) => {
        const messages = await loadMessages(locale)
        const tGlobal = createTranslator({ locale, messages, namespace: 'global' })
        const values = referralOfferValues()
        expect(tGlobal('inviteFriendsModal.shareTextOffer', values).toLowerCase()).toContain(
            ELIGIBLE[locale].toLowerCase()
        )
    })
})

it('a reminder to a friend who already signed up depends on the sharer country alone', () => {
    const from = (country: string) => ({ declared: { country } }) as never
    expect(sharerCountryAllowsOffer(from('AR'))).toBe(true)
    expect(sharerCountryAllowsOffer(from('GB'))).toBe(false)
    expect(sharerCountryAllowsOffer(null)).toBe(false)
})
