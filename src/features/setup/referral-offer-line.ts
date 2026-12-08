import {
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SIGNUP_BEFORE,
    REFERRAL_V3_SIGNUP_FROM,
} from '@/constants/referral-v3.consts'

const SIGNUP_FROM_MS = Date.parse(REFERRAL_V3_SIGNUP_FROM)
const SIGNUP_BEFORE_MS = Date.parse(REFERRAL_V3_SIGNUP_BEFORE)

// the friend's market is the api's answer (referralOfferEligible); this adds the money switch,
// the API season instants (UTC-3) and the stop switch
export function showsReferralOfferLine(
    now: Date,
    offerLive: boolean,
    stopped: boolean = REFERRAL_V3_OFFER_STOPPED
): boolean {
    const time = now.getTime()
    return offerLive && !stopped && time >= SIGNUP_FROM_MS && time < SIGNUP_BEFORE_MS
}
