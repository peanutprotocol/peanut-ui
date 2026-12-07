import {
    REFERRAL_V3_FRIEND_REWARD_USD,
    REFERRAL_V3_FRIEND_SPEND_USD,
    REFERRAL_V3_INVITER_FIRST_STEP_USD,
    REFERRAL_V3_OFFER_END,
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SHARER_OFFER_COUNTRIES,
    REFERRAL_V3_SIGNUP_BEFORE,
    REFERRAL_V3_SIGNUP_FROM,
} from '@/constants/referral-v3.consts'
import type { ResidenceProfile } from '@/interfaces/interfaces'

const SIGNUP_FROM_MS = Date.parse(REFERRAL_V3_SIGNUP_FROM)
const SIGNUP_BEFORE_MS = Date.parse(REFERRAL_V3_SIGNUP_BEFORE)

// the money switch (useReferralOfferLive), the API season instants (UTC-3) and the stop switch;
// a friend's market comes from the api (referralOfferEligible)
export function referralOfferOpen(offerLive: boolean, now: Date = new Date()): boolean {
    if (!offerLive || REFERRAL_V3_OFFER_STOPPED) return false
    const time = now.getTime()
    return time >= SIGNUP_FROM_MS && time < SIGNUP_BEFORE_MS
}

// share text reaches a friend whose country is unknown, so the sharer's own residence decides;
// geo observations never count as residence (guess, konrad q5)
export function sharerSeesReferralOffer(
    residence: ResidenceProfile | null | undefined,
    offerLive: boolean,
    now: Date = new Date()
): boolean {
    const country = residence?.verified?.country || residence?.declared?.country
    return (
        referralOfferOpen(offerLive, now) &&
        !!country &&
        REFERRAL_V3_SHARER_OFFER_COUNTRIES.includes(country.trim().toUpperCase())
    )
}

// pt-BR's short month ends in a period that would double the sentence's own, so a date that
// ends a sentence drops it
export function withoutTrailingPeriod(formattedDate: string): string {
    return formattedDate.replace(/\.$/, '')
}

// the end date takes the locale's own order ("Jan 7" in en), as the rewards screen prints its dates (S-4)
export function referralOfferValues(locale: string) {
    const endDate = withoutTrailingPeriod(
        new Intl.DateTimeFormat(locale, {
            day: 'numeric',
            month: 'short',
            timeZone: 'UTC',
        }).format(new Date(`${REFERRAL_V3_OFFER_END}T00:00:00Z`))
    )
    return {
        reward: REFERRAL_V3_FRIEND_REWARD_USD,
        spend: REFERRAL_V3_FRIEND_SPEND_USD,
        inviterReward: REFERRAL_V3_INVITER_FIRST_STEP_USD,
        endDate,
    }
}
