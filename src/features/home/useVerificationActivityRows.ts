'use client'

import { useAuth } from '@/context/authContext'
import { activityStatusRows, type ActivityStatusRow } from '@/features/home/homeVerification'
import { UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useMemo } from 'react'

/** The verification rows at the top of the user's own Activity, after the first payment (spec 6.2). */
export function useVerificationActivityRows(ownHistory: boolean): ActivityStatusRow[] {
    const { user } = useAuth()
    const { capabilities } = useCapabilities()
    const { isVerified } = useIdentityVerification()
    const afterOnboarding = ownHistory && !!user?.user?.isActivated
    return useMemo(
        () =>
            afterOnboarding
                ? activityStatusRows({ report: capabilities.features ?? UNKNOWN_REPORT, identityVerified: isVerified })
                : [],
        [afterOnboarding, capabilities.features, isVerified]
    )
}
