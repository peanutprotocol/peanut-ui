'use client'

import { useRemindLater } from '@/components/Setup/redesign/VerifyStart/useRemindLater'
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import { KycGateIntro } from './KycGateIntro'
import { KycGateUnlockedScreen } from './KycGateUnlockedScreen'

/** The moment after the gate, on /verify: Verify identity goes on to Verify start; the link sets tomorrow's reminder. */
export function KycGateUnlockedOnVerify({
    gate,
    onVerify,
    onExit,
}: {
    gate: KycGate
    onVerify: () => void
    onExit: () => void
}) {
    const remindLater = useRemindLater()
    return (
        <KycGateIntro>
            <KycGateUnlockedScreen
                gate={gate}
                onVerify={onVerify}
                onLater={() => {
                    void remindLater()
                    onExit()
                }}
            />
        </KycGateIntro>
    )
}
