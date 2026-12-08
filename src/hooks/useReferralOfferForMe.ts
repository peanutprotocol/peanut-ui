'use client'

import { useAuth } from '@/context/authContext'
import { useReferralOfferLive } from '@/features/kill-switches/useKillSwitches'

/**
 * true when the signed-in user is offered the referral v3 friend offer when they share: live for everyone
 * (the global switch), or the team phase with this user on the list (GET /users/me). fails closed: no
 * answer yet, a failed read or an older api reads as no offer. the profile is never saved across sessions,
 * so like the global switch only this session's answer counts.
 */
export function useReferralOfferForMe(): boolean {
    const liveForEveryone = useReferralOfferLive()
    const { user } = useAuth()
    return liveForEveryone || user?.referralV3OfferLive === true
}
