import {
    REFERRAL_V3_FRIEND_REWARD_USD,
    REFERRAL_V3_FRIEND_SPEND_USD,
    REFERRAL_V3_INVITER_FIRST_STEP_USD,
    REFERRAL_V3_OFFER_COUNTRIES,
    REFERRAL_V3_OFFER_END,
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SEASON_START,
} from '@/constants/referral-v3.consts'
import type { ResidenceProfile } from '@/interfaces/interfaces'

/**
 * Whether the friend's offer line shows for a person in `country`. An unknown
 * country hides it: the offer is paid only in the listed markets (guess, konrad q5).
 */
export function showsReferralOffer(country: string | null | undefined, now: Date = new Date()): boolean {
    if (REFERRAL_V3_OFFER_STOPPED || !country) return false
    const today = now.toISOString().slice(0, 10)
    if (today < REFERRAL_V3_SEASON_START || today > REFERRAL_V3_OFFER_END) return false
    return REFERRAL_V3_OFFER_COUNTRIES.includes(country.trim().toUpperCase())
}

/**
 * The sharer's own country, for share text that the friend reads without a
 * country of their own. Geo observations never count as residence.
 */
export function sharerOfferCountry(residence: ResidenceProfile | null | undefined): string | null {
    return residence?.verified?.country || residence?.declared?.country || null
}

/** Values for the offer strings; the end date reads day first, as the offer copy does. */
export function referralOfferValues(locale: string) {
    const endDate = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
    }).format(new Date(`${REFERRAL_V3_OFFER_END}T00:00:00Z`))
    return {
        reward: REFERRAL_V3_FRIEND_REWARD_USD,
        spend: REFERRAL_V3_FRIEND_SPEND_USD,
        inviterReward: REFERRAL_V3_INVITER_FIRST_STEP_USD,
        endDate,
    }
}
