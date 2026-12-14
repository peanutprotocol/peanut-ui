'use client'

import { useState } from 'react'
import { useIdentityCheckStart } from '@/features/paperwork-verification/useIdentityCheckStart'
import { useAccountSetup } from '@/hooks/useAccountSetup'

/**
 * The Celebration's Verify identity: opens /verify (replacing sign-up so Back
 * cannot reopen it), or a short-circuit drawer when verification is degraded or
 * the residence is restricted.
 */
export function useCelebrationVerify() {
    const { consumeRedirect, handleRedirect } = useAccountSetup()
    const leave = () => handleRedirect({ isNewAccount: true })
    // /verify takes sign-up's place, so Back cannot reopen it; closing a short-circuit leaves sign-up as Remind me later does
    const identityCheck = useIdentityCheckStart({ replace: true, onClose: leave, source: 'signup' })
    const [starting, setStarting] = useState(false)

    const start = async () => {
        // the bookkeeping of the redirect it replaces: a stored record of an earlier session must not outlive it
        consumeRedirect({ isNewAccount: true })
        setStarting(true)
        try {
            await identityCheck.start()
        } finally {
            setStarting(false)
        }
    }

    return { start, starting, modals: identityCheck.modals }
}
