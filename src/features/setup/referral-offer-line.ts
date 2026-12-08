import {
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SIGNUP_BEFORE,
    REFERRAL_V3_SIGNUP_FROM,
} from '@/constants/referral-v3.consts'

const SIGNUP_FROM_MS = Date.parse(REFERRAL_V3_SIGNUP_FROM)
const SIGNUP_BEFORE_MS = Date.parse(REFERRAL_V3_SIGNUP_BEFORE)

// the friend's market, the money switch and the team phase are the api's answer (referralOfferEligible);
// this adds the API season instants (UTC-3) and the stop switch
export function showsReferralOfferLine(now: Date, stopped: boolean = REFERRAL_V3_OFFER_STOPPED): boolean {
    const time = now.getTime()
    return !stopped && time >= SIGNUP_FROM_MS && time < SIGNUP_BEFORE_MS
}
