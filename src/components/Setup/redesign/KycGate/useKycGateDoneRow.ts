'use client'

import { useTranslations } from 'next-intl'
import { useOptionalAuth } from '@/context/authContext'
import { formatGateUsd, kycGateMode } from '@/features/paperwork-verification/kycGate'

/**
 * Verify start's ticked first row once the gate is passed ("$10 added", "$10 fee paid"): the step the person
 * just did stays in view above the steps left. Null for everyone the gate never applied to.
 */
export function useKycGateDoneRow(): string | undefined {
    const t = useTranslations('setupRedesign.kycGate')
    const gate = useOptionalAuth()?.user?.kycDepositGate
    if (!gate || gate.required || gate.depositedUsd < gate.requiredUsd) return undefined
    return t(`${kycGateMode(gate)}.doneRow`, { amount: formatGateUsd(gate.requiredUsd) })
}
