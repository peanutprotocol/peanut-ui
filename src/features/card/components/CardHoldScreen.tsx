'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import ApplicationStatusScreen from '@/components/Card/ApplicationStatusScreen'
import { useModalsContext } from '@/context/ModalsContext'
import { paperworkVerificationRestartPath } from '@/features/paperwork-verification/paperworkVerificationEntry'
import { useIdCheckGate } from '@/features/verification/useIdCheckGate'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import type { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import type { CardHoldReason } from '@/services/rain'

/**
 * The card on hold (TASK-24764). An ID check restart offers the start the Verification screen's ID check uses, on
 * the card flow's KYC flow, whose SumsubKycModals CardPage renders. Every hold links to support. Mounted only while
 * the hold shows, so the gate's reads stay off the rest of the card page.
 */
export function CardHoldScreen({
    holdReason,
    kycFlow,
    onPrev,
}: {
    holdReason: CardHoldReason | null
    kycFlow: ReturnType<typeof useMultiPhaseKycFlow>
    onPrev: () => void
}) {
    const router = useRouter()
    const { openSupportWithMessage } = useModalsContext()
    const { identity } = useIdentityVerification()
    const idCheck = useIdCheckGate(kycFlow, 'card')
    // The card flow's KYC state is shared with the rest of the card page: show its wait and failure only after a
    // tap here, so an older failure elsewhere on the page never reads as this start's.
    const [tapped, setTapped] = useState(false)
    // An unsubmitted identity restart keeps `status: 'verified'` (so `idCheck.gate` stays null and working
    // features stay unlocked), yet still needs a Continue CTA on this hold screen (TASK-25960).
    const openRestartPending = holdReason === 'identity-restart' && !idCheck.gate && identity.restartPending === true
    const gate = idCheck.gate ?? (openRestartPending ? 'resume' : null)
    const open = () => {
        setTapped(true)
        if (idCheck.gate) idCheck.open()
        else if (identity.oneShot) router.push(paperworkVerificationRestartPath(true))
        else void kycFlow.handleRestartIdentity()
    }
    return (
        <>
            <ApplicationStatusScreen
                variant="setup-hold"
                holdReason={holdReason ?? undefined}
                idCheck={{
                    gate,
                    open,
                    loading: tapped && kycFlow.isLoading,
                    error: tapped ? kycFlow.error : null,
                }}
                // English on purpose: the line is for the support agent
                onContactSupport={() => openSupportWithMessage(`Card on hold: ${holdReason ?? 'unknown'}`)}
                onPrev={onPrev}
            />
            {idCheck.modals}
        </>
    )
}
