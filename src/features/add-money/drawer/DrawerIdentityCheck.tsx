'use client'

import { useEffect, useRef } from 'react'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { useIdentityCheckStart } from '@/features/paperwork-verification/useIdentityCheckStart'
import type { VerifySource } from '@/features/paperwork-verification/verifySource'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'

/**
 * The ID check the Add money drawer's Verify opens: the one start every gate uses, so a user outside the
 * kyc-paperwork-verification rollout gets today's check over the place. A straight push to /verify sent
 * them to /home, whose "Add $X" led back here (R171 journey review). Mounted on the tap, so the KYC flow
 * runs only for a user who asked for it; it starts once and stays mounted for its modals.
 */
export function DrawerIdentityCheck({ source, returnTo }: { source: VerifySource; returnTo: () => string }) {
    const kycFlow = useMultiPhaseKycFlow({})
    const identityCheck = useIdentityCheckStart(kycFlow, { source, returnTo })
    const started = useRef(false)
    useEffect(() => {
        if (started.current) return
        started.current = true
        void identityCheck.start()
        // eslint-disable-next-line react-hooks/exhaustive-deps -- one start per tap
    }, [])
    return (
        <>
            {identityCheck.modals}
            <SumsubKycModals flow={kycFlow} />
        </>
    )
}
