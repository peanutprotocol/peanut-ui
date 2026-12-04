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

// the offer is paid only in the listed markets, so an unknown country hides it (guess, konrad q5)
export function showsReferralOffer(country: string | null | undefined, now: Date = new Date()): boolean {
    if (REFERRAL_V3_OFFER_STOPPED || !country) return false
    const today = now.toISOString().slice(0, 10)
    if (today < REFERRAL_V3_SEASON_START || today > REFERRAL_V3_OFFER_END) return false
    return REFERRAL_V3_OFFER_COUNTRIES.includes(country.trim().toUpperCase())
}

// share text reaches a friend whose country is unknown, so the sharer's own residence decides;
// geo observations never count as residence (guess, konrad q5)
export function sharerSeesReferralOffer(
    residence: ResidenceProfile | null | undefined,
    now: Date = new Date()
): boolean {
    return showsReferralOffer(residence?.verified?.country || residence?.declared?.country || null, now)
}

// pt-BR's short month ends in a period that would double the sentence's own, so a date that
// ends a sentence drops it
export function withoutTrailingPeriod(formattedDate: string): string {
    return formattedDate.replace(/\.$/, '')
}

// the offer copy writes the end date day first
export function referralOfferValues(locale: string) {
    const endDate = withoutTrailingPeriod(
        new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, {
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
