import {
    REFERRAL_V3_EXCLUDED_COUNTRIES,
    REFERRAL_V3_FRIEND_REWARD_USD,
    REFERRAL_V3_FRIEND_SPEND_USD,
    REFERRAL_V3_INVITER_FIRST_STEP_USD,
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SIGNUP_BEFORE,
    REFERRAL_V3_SIGNUP_FROM,
} from '@/constants/referral-v3.consts'
import type { ResidenceProfile } from '@/interfaces/interfaces'
import { normalizeCountrySignal } from '@/utils/country-signal'

const SIGNUP_FROM_MS = Date.parse(REFERRAL_V3_SIGNUP_FROM)
const SIGNUP_BEFORE_MS = Date.parse(REFERRAL_V3_SIGNUP_BEFORE)

// the money switch (useReferralOfferLive), the API season instants (UTC-3) and the stop switch;
// a friend's market comes from the api (referralOfferEligible)
export function referralOfferOpen(offerLive: boolean, now: Date = new Date()): boolean {
    if (!offerLive || REFERRAL_V3_OFFER_STOPPED) return false
    const time = now.getTime()
    return time >= SIGNUP_FROM_MS && time < SIGNUP_BEFORE_MS
}

/**
 * Whether this sharer may see the offer's text at all, by country. Without the sign-up window: a reminder to a
 * friend who already signed up stays right until the spend window ends.
 */
export function sharerCountryAllowsOffer(residence: ResidenceProfile | null | undefined): boolean {
    const country =
        normalizeCountrySignal(residence?.verified?.country) ?? normalizeCountrySignal(residence?.declared?.country)
    return !!country && country !== 'UK' && !REFERRAL_V3_EXCLUDED_COUNTRIES.includes(country)
}

// any non-uk sharer with a valid iso-2 verified or declared residence sees the referral offer (TASK-26210);
// missing, sentinel (XX/ZZ), malformed, or UK codes fail closed so unverified uk users do not see
// uk-prohibited promo text, and geo observations never count as residence
export function sharerSeesReferralOffer(
    residence: ResidenceProfile | null | undefined,
    offerLive: boolean,
    now: Date = new Date()
): boolean {
    return referralOfferOpen(offerLive, now) && sharerCountryAllowsOffer(residence)
}

// pt-BR's short month ends in a period that would double the sentence's own, so a date that
// ends a sentence drops it
export function withoutTrailingPeriod(formattedDate: string): string {
    return formattedDate.replace(/\.$/, '')
}

// the offer's amounts, as the share text, the invite page and the sign-up invite step print them
export function referralOfferValues() {
    return {
        reward: REFERRAL_V3_FRIEND_REWARD_USD,
        spend: REFERRAL_V3_FRIEND_SPEND_USD,
        inviterReward: REFERRAL_V3_INVITER_FIRST_STEP_USD,
    }
}
