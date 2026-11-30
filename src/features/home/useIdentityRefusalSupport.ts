'use client'

import { useAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { buildContactSupportMessage } from '@/utils/contact-support.utils'
import { identityRejection, rejectionSupportMessage } from '@/utils/identity-rejection.utils'
import { useTranslations } from 'next-intl'
import { useCallback } from 'react'

/**
 * Opens support for an ID check that ended on a final decision, prefilled with what its reject
 * labels say support is asked (a duplicate, a case only a person can review). Home's refusal card
 * uses it during and after onboarding.
 */
export function useIdentityRefusalSupport(): () => void {
    const tRoot = useTranslations()
    const { openSupportWithMessage } = useModalsContext()
    const { user } = useAuth()
    const { identity } = useIdentityVerification()
    const userId = user?.user?.userId
    return useCallback(() => {
        const { support } = identityRejection({
            rejectLabels: identity.rejectLabels,
            reason: identity.reason,
            retryable: false,
        })
        openSupportWithMessage(
            support
                ? rejectionSupportMessage(support, tRoot(support.messageKey as never), identity.reason, userId)
                : buildContactSupportMessage({ reason: identity.reason, userId })
        )
    }, [identity.rejectLabels, identity.reason, openSupportWithMessage, tRoot, userId])
}
