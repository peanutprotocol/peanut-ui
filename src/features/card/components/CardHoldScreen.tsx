'use client'

import ApplicationStatusScreen from '@/components/Card/ApplicationStatusScreen'
import { useModalsContext } from '@/context/ModalsContext'
import { useIdCheckGate } from '@/features/verification/useIdCheckGate'
import type { CardHoldReason } from '@/services/rain'

/**
 * The card on hold (TASK-24764). An ID check restart offers the start the Verification screen's ID check uses
 * (/verify?step=id&restart=1). Every hold links to support. Mounted only while the hold shows, so the gate's
 * reads stay off the rest of the card page.
 */
export function CardHoldScreen({ holdReason, onPrev }: { holdReason: CardHoldReason | null; onPrev: () => void }) {
    const { openSupportWithMessage } = useModalsContext()
    const idCheck = useIdCheckGate('card')
    return (
        <>
            <ApplicationStatusScreen
                variant="setup-hold"
                holdReason={holdReason ?? undefined}
                idCheck={{
                    gate: idCheck.gate,
                    open: idCheck.open,
                }}
                // English on purpose: the line is for the support agent
                onContactSupport={() => openSupportWithMessage(`Card on hold: ${holdReason ?? 'unknown'}`)}
                onPrev={onPrev}
            />
            {idCheck.modals}
        </>
    )
}
