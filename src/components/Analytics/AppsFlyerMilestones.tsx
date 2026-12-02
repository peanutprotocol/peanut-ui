'use client'

import { useEffect } from 'react'
import { useAuth } from '@/context/authContext'
import { useServerAttention } from '@/features/attention/serverAttention'
import { logMilestone } from '@/services/appsflyer'
import { isIdentityVerified } from '@/utils/verification'

/**
 * Sends the activation milestones to AppsFlyer: verified, first deposit, first spend.
 * First deposit reads the deposit fact, not activationMilestone 'funded', which also counts money from another person.
 */
export function AppsFlyerMilestones() {
    const { user } = useAuth()
    const server = useServerAttention()
    const userId = user?.user.userId
    const verified = isIdentityVerified(user?.identityVerification)
    const deposited = server?.facts?.firstDepositReceived === true
    const activated = user?.user.isActivated === true

    useEffect(() => {
        if (!userId) return
        if (verified) void logMilestone('identity_verified', userId)
        if (deposited) void logMilestone('account_ready', userId)
        if (activated) void logMilestone('account_activated', userId)
    }, [userId, verified, deposited, activated])

    return null
}
