import {
    REFERRAL_V3_OFFER_END,
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SEASON_START,
} from '@/constants/referral-v3.consts'

// the person's own calendar day, so the line stays on through the whole last day where they live
const localDay = (now: Date) =>
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

// the friend's market is the api's answer (referralOfferEligible); this adds the money switch, the season window
// and the stop switch
export function showsReferralOfferLine(
    now: Date,
    offerLive: boolean,
    stopped: boolean = REFERRAL_V3_OFFER_STOPPED
): boolean {
    const day = localDay(now)
    return offerLive && !stopped && day >= REFERRAL_V3_SEASON_START && day <= REFERRAL_V3_OFFER_END
}
