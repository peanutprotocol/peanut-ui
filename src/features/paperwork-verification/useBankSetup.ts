'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { KycFeatureActivationResult } from '@/app/actions/kyc-feature-activation'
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
function setupOutcome(result: KycFeatureActivationResult | null): BankSetupOutcome | null {
    if (result?.kind === 'failed') return 'failed'
    if (result?.kind === 'conflict' && result.code === 'feature_not_open') return 'unavailable'
    if (
        result?.kind === 'report' &&
        result.report.state === 'pending' &&
        result.report.reason === 'identity_restart_pending'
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
export function useBankSetup(openPage: () => void, onDone?: () => void) {
    const router = useRouter()
    const activation = useKycFeatureActivation('bank')
    const terms = useBridgeTermsAcceptance()
    // 'waiting' holds a tap while the legacy plan probe runs; 'terms' shows Bridge's terms; 'started' ran activation
    const [phase, setPhase] = useState<'closed' | 'waiting' | 'terms' | 'started'>('closed')
    const [submitting, setSubmitting] = useState(false)
    const submittingRef = useRef(false)
    const openPageRef = useRef(openPage)
    openPageRef.current = openPage
    const onDoneRef = useRef(onDone)
    onDoneRef.current = onDone
    const { activate, allowed, bridgeTerms, result, isLoading, planProbing = false, reverification } = activation
    const outcome = setupOutcome(result)

    const runActivate = useCallback(async () => {
        if (submittingRef.current) return
        submittingRef.current = true
        setSubmitting(true)
        setPhase('started')
        try {
            const ready = await activate()
            if (ready) {
                setPhase('closed')
                openPageRef.current()
                onDoneRef.current?.()
            } else if (reverification) {
                // reverification redirects without storing a saved result
                setPhase('closed')
                onDoneRef.current?.()
            }
        } finally {
            submittingRef.current = false
            setSubmitting(false)
        }
    }, [activate, reverification])

    const start = useCallback(() => {
        if (planProbing) {
            setPhase('waiting')
            return
        }
        if (reverification) {
            void runActivate()
            return
        }
        if (allowed) {
            openPageRef.current()
            onDoneRef.current?.()
            return
        }
        if (bridgeTerms) {
            setPhase('terms')
            return
        }
        void runActivate()
    }, [allowed, bridgeTerms, planProbing, reverification, runActivate])

    useEffect(() => {
        if (phase !== 'waiting' || planProbing) return
        if (reverification) {
            void runActivate()
            return
        }
        if (allowed) {
            setPhase('closed')
            openPageRef.current()
            onDoneRef.current?.()
            return
        }
        if (bridgeTerms) {
            setPhase('terms')
            return
        }
        void runActivate()
    }, [phase, planProbing, reverification, allowed, bridgeTerms, runActivate])

    // unmount the launcher once activation settles without a drawer error so the 15s poll does not keep running
    useEffect(() => {
        if (phase !== 'started' || submitting || isLoading || planProbing) return
        if (result !== null && !outcome) {
            setPhase('closed')
            onDoneRef.current?.()
        }
    }, [phase, submitting, isLoading, planProbing, result, outcome])

    const acceptTerms = terms.accept
    const accept = useCallback(async () => {
        if (submittingRef.current) return
        submittingRef.current = true
        setSubmitting(true)
        try {
            if (!(await acceptTerms())) return
            const ready = await activate()
            if (ready) {
                setPhase('closed')
                openPageRef.current()
                onDoneRef.current?.()
                return
            }
            setPhase('started')
        } finally {
            submittingRef.current = false
            setSubmitting(false)
        }
    }, [acceptTerms, activate])
    const handleOpenChange = useCallback((open: boolean) => {
        if (open) return
        setPhase('closed')
        onDoneRef.current?.()
    }, [])

    const continueIdCheck = useCallback(() => {
        setPhase('closed')
        onDoneRef.current?.()
        router.push(paperworkVerificationRestartPath(true))
    }, [router])

    return {
        start,
        /** props for `BankSetupDrawer`; null while it has nothing to show */
        drawer:
            outcome || bridgeTerms
                ? {
                      open: phase === 'terms' || (phase === 'started' && !!outcome),
                      onOpenChange: handleOpenChange,
                      documents: bridgeTerms,
                      outcome,
                      busy: terms.accepting || isLoading || submitting,
                      failed: terms.failed,
                      onAccept: () => void accept(),
                      onRetry: () => void runActivate(),
                      onContinueIdCheck: continueIdCheck,
                  }
                : null,
    }
}
