import { REFERRAL_V3_OFFER_COUNTRIES, REFERRAL_V3_OFFER_STOPPED } from '@/constants/referral-v3.consts'

/**
 * Whether the invite step shows the friend's offer line. An unknown country hides it: the offer
 * runs only in the listed markets, and a line the person cannot use is worse than no line.
 */
export function showsReferralOfferLine(
    country: string | null | undefined,
    stopped: boolean = REFERRAL_V3_OFFER_STOPPED,
    countries: readonly string[] = REFERRAL_V3_OFFER_COUNTRIES
): boolean {
    const code = country?.trim().toUpperCase()
    return !stopped && !!code && countries.includes(code)
}
