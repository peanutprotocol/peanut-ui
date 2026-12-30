'use client'

import type { ReactNode } from 'react'
import { useIdentityCheckStart } from '@/features/paperwork-verification/useIdentityCheckStart'
import type { VerifySource } from '@/features/paperwork-verification/verifySource'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import type { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { idCheckGate, type IdCheckGate } from './idCheckStage'

/**
 * The ID check behind a "verify first" gate (TASK-25514). `open` is the start the Verification
 * screen's "ID check" card and Home's Verify row use, so a check left part way continues at its
 * step on /verify instead of starting over. The caller owns the KYC flow and renders its
 * SumsubKycModals; it renders `modals` too. A gate that holds a task (a scanned payment) names it in
 * `returnTo`, so /verify ends back on it.
 */
export function useIdCheckGate(
    kycFlow: ReturnType<typeof useMultiPhaseKycFlow>,
    source: VerifySource,
    returnTo?: () => string | null
): { gate: IdCheckGate | null; open: () => void; openForQr: () => void; modals: ReactNode } {
    const { identity, isTerminalFailure } = useIdentityVerification()
    const identityCheck = useIdentityCheckStart(kycFlow, { source, returnTo })
    return {
        gate: idCheckGate(identity, isTerminalFailure),
        open: () => void identityCheck.start(),
        openForQr: identityCheck.startForQr,
        modals: identityCheck.modals,
    }
}
