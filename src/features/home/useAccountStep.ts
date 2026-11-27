'use client'

import { useDepositAccounts } from '@/features/deposit-accounts/useDepositAccounts'
import { useDepositGateRemediation } from '@/features/deposit-accounts/useDepositGateRemediation'
import { corridorOf } from '@/features/verification/accountsDrawerModel'
import { useCallback } from 'react'

/**
 * Starts the step an account asks for (a proof of address, its terms, an email) from Home, the way the
 * verification drawers start it: the account's deposit gate, resolved by the gate remediation. The
 * caller renders `modals` once. `enabled` loads the accounts only while Home offers a step.
 */
export function useAccountStep(enabled: boolean) {
    const deposit = useDepositAccounts({ enabled })
    const remediation = useDepositGateRemediation()
    const { gates } = deposit
    const { resolveGate } = remediation
    const start = useCallback(
        (currency: string) => {
            const corridor = corridorOf(currency)
            resolveGate(gates[corridor], corridor)
        },
        [gates, resolveGate]
    )
    return { start, modals: remediation.modals }
}
