'use client'

import { type ReactNode, useState } from 'react'
import { parseAsStringEnum, useQueryState } from 'nuqs'
import { useOptionalAuth } from '@/context/authContext'
import { KycGateOnVerify } from './KycGateOnVerify'
import { KYC_GATE_UNLOCKED_PARAM } from './kycGateRoutes'
import { KycGateUnlockedOnVerify } from './KycGateUnlockedOnVerify'

/**
 * What /verify shows in place of the ID check for a person the gate applies to: the gate while it is required,
 * then, once, the "unlocked" moment for someone who just passed it here or came back from the checkout. Null for
 * everyone else, and for an API without the field: their /verify is unchanged.
 */
export function useKycGateScreen(onExit: () => void): ReactNode {
    const gate = useOptionalAuth()?.user?.kycDepositGate
    const [arrived] = useQueryState(KYC_GATE_UNLOCKED_PARAM, parseAsStringEnum(['unlocked'] as const))
    const [gateShown, setGateShown] = useState(false)
    const [unlockedDone, setUnlockedDone] = useState(false)
    if (gate?.required && !gateShown) setGateShown(true)
    if (gate?.required) return <KycGateOnVerify gate={gate} onExit={onExit} />
    if (gate?.passed && (gateShown || arrived) && !unlockedDone)
        return <KycGateUnlockedOnVerify gate={gate} onVerify={() => setUnlockedDone(true)} onExit={onExit} />
    return null
}
