'use client'

import type { ComponentProps } from 'react'
import { useAuth } from '@/context/authContext'
import { signupIntentsOf } from '@/features/kyc-features/reportFields'
import { KycFeatureActivationGate } from '@/features/paperwork-verification/KycFeatureActivationGate'
import { ClaimAccountContent } from './ClaimAccountContent'

export function ClaimAccountScreen(props: ComponentProps<typeof ClaimAccountContent>) {
    // Bank was picked at signup: the set-up screen would ask for that choice again (TASK-25708 B2).
    // The gate still shows it when Bridge's terms are owed, which are accepted there.
    const { user } = useAuth()
    return (
        <KycFeatureActivationGate
            feature="bank"
            operation="deposit"
            scope={{ channel: 'bank', method: props.rail.corridor }}
            startOnArrival={signupIntentsOf(user)?.bank === true}
        >
            <ClaimAccountContent {...props} />
        </KycFeatureActivationGate>
    )
}
