'use client'
import { useState } from 'react'
import ApplicationStatusScreen from '@/components/Card/ApplicationStatusScreen'
import { useModalsContext } from '@/context/ModalsContext'
import { useIdCheckGate } from '@/features/verification/useIdCheckGate'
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
    const { openSupportWithMessage } = useModalsContext()
    const idCheck = useIdCheckGate(kycFlow, 'card')
    // The card flow's KYC state is shared with the rest of the card page: show its wait and failure only after a
    // tap here, so an older failure elsewhere on the page never reads as this start's.
    const [tapped, setTapped] = useState(false)
    return (
        <>
            <ApplicationStatusScreen
                variant="setup-hold"
                holdReason={holdReason ?? undefined}
                idCheck={{
                    gate: idCheck.gate,
                    open: () => {
                        setTapped(true)
                        idCheck.open()
                    },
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
