import {
    REFERRAL_V3_OFFER_COUNTRIES,
    REFERRAL_V3_OFFER_END,
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SEASON_START,
} from '@/constants/referral-v3.consts'

// the person's own calendar day, so the line stays on through the whole last day where they live
const localDay = (now: Date) =>
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

// an unknown country hides the line: a line the person cannot use is worse than none
export function showsReferralOfferLine(
    country: string | null | undefined,
    now: Date,
    stopped: boolean = REFERRAL_V3_OFFER_STOPPED,
    countries: readonly string[] = REFERRAL_V3_OFFER_COUNTRIES
): boolean {
    const code = country?.trim().toUpperCase()
    const day = localDay(now)
    return (
        !stopped &&
        !!code &&
        countries.includes(code) &&
        day >= REFERRAL_V3_SEASON_START &&
        day <= REFERRAL_V3_OFFER_END
    )
}
