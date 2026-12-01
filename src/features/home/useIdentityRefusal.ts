'use client'

import { useAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { buildContactSupportMessage } from '@/utils/contact-support.utils'
import { identityRejection, rejectionSupportMessage, type IdentityRejection } from '@/utils/identity-rejection.utils'
import { useTranslations } from 'next-intl'
import { useCallback, useMemo } from 'react'

/**
 * An ID check that ended on a final decision, as the one rule (`identityRejection`) reads it, and support
 * prefilled with what that rule says support is asked (a duplicate, a case only a person can review). Home's
 * refusal cards and the Verification screen use it.
 */
export function useIdentityRefusal(): { rejection: IdentityRejection; contactSupport: () => void } {
    const tRoot = useTranslations()
    const { openSupportWithMessage } = useModalsContext()
    const { user } = useAuth()
    const { identity } = useIdentityVerification()
    const userId = user?.user?.userId
    const rejection = useMemo(
        () => identityRejection({ rejectLabels: identity.rejectLabels, reason: identity.reason, retryable: false }),
        [identity.rejectLabels, identity.reason]
    )
    const contactSupport = useCallback(() => {
        const { support } = rejection
        openSupportWithMessage(
            support
                ? rejectionSupportMessage(support, tRoot(support.messageKey as never), identity.reason, userId)
                : buildContactSupportMessage({ reason: identity.reason, userId })
        )
    }, [rejection, identity.reason, openSupportWithMessage, tRoot, userId])
    return { rejection, contactSupport }
}
