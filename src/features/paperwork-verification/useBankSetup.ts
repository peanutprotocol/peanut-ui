'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { KycFeatureActivationResult } from '@/app/actions/kyc-feature-activation'
import { useOptionalAuth } from '@/context/authContext'
import { paperworkVerificationRestartPath } from './paperworkVerificationEntry'
import { useBridgeTermsAcceptance } from './useBridgeTermsAcceptance'
import { useKycFeatureActivation } from './useKycFeatureActivation'

export type BankSetupOutcome = 'failed' | 'unavailable' | 'restart_pending'

/**
 * What a set-up answer the row cannot show needs from the drawer: a failed call offers Try again, a
 * feature the API does not open says so, and an open unsubmitted ID restart sends the user to finish
 * the ID check instead of closing silently (TASK-25960). Every other answer shows on the row (its new
 * pill) or opens the step it names (questions, an ID check, a re-verification).
 */
function setupOutcome(result: KycFeatureActivationResult | null, restartPending: boolean): BankSetupOutcome | null {
    if (result?.kind === 'failed') return 'failed'
    if (result?.kind === 'conflict' && result.code === 'feature_not_open') return 'unavailable'
    if (
        result?.kind === 'report' &&
        result.report.state === 'pending' &&
        (result.report.reason === 'identity_restart_pending' || restartPending)
    )
        return 'restart_pending'
    return null
}

/**
 * The "Set up" tap of a bank row that is not set up (TASK-25694, Aleks 2026-12-04). With no Bridge terms
 * owed it sets the bank accounts up at once, and the row then reads "Getting ready". With terms owed it
 * opens `BankSetupDrawer`, whose Accept records them and then sets the accounts up; the drawer stays up
 * until the set-up answers. A set-up that did not start opens the drawer with the failure. An identity of
 * the older flow has nothing to set up here (the activation allows it at once): the tap opens `openPage`.
 */
export function useBankSetup(openPage: () => void) {
    const router = useRouter()
    const auth = useOptionalAuth()
    const activation = useKycFeatureActivation('bank')
    const terms = useBridgeTermsAcceptance()
    // 'terms' while Bridge's terms are up, 'started' once the set-up was asked for
    const [phase, setPhase] = useState<'closed' | 'terms' | 'started'>('closed')
    const { activate, allowed, bridgeTerms, result, isLoading } = activation
    const restartPending = auth?.user?.identityVerification?.restartPending === true
    const outcome = setupOutcome(result, restartPending)
    const start = useCallback(() => {
        if (allowed) return openPage()
        if (bridgeTerms) return setPhase('terms')
        setPhase('started')
        void activate()
    }, [activate, allowed, bridgeTerms, openPage])
    const acceptTerms = terms.accept
    const accept = useCallback(async () => {
        if (!(await acceptTerms())) return
        await activate()
        setPhase('started')
    }, [acceptTerms, activate])
    const continueIdCheck = useCallback(() => {
        setPhase('closed')
        router.push(paperworkVerificationRestartPath(true))
    }, [router])
    return {
        start,
        /** props for `BankSetupDrawer`; null while it has nothing to show */
        drawer:
            outcome || bridgeTerms
                ? {
                      open: phase === 'terms' || (phase === 'started' && !!outcome),
                      onOpenChange: (open: boolean) => setPhase(open ? phase : 'closed'),
                      documents: bridgeTerms,
                      outcome,
                      busy: terms.accepting || isLoading,
                      failed: terms.failed,
                      onAccept: () => void accept(),
                      onRetry: () => void activate(),
                      onContinueIdCheck: continueIdCheck,
                  }
                : null,
    }
}
