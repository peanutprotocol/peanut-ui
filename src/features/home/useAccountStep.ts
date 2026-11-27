'use client'

import { useDepositAccounts } from '@/features/deposit-accounts/useDepositAccounts'
import { useDepositGateRemediation } from '@/features/deposit-accounts/useDepositGateRemediation'
import { TRANSFER_CURRENCIES } from '@/features/kyc-features/accountsGroup'
import { accountEntry, entryAction, UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { corridorOf } from '@/features/verification/accountsDrawerModel'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useCallback } from 'react'

/**
 * Starts the step an account asks for (a proof of address, its terms, an email, a new ID document) from
 * Home and from the verification drawers: the account's deposit gate, resolved by the gate remediation.
 * The caller renders `modals` once. `enabled` loads the accounts only while a step can be offered.
 */
export function useAccountStep(enabled: boolean) {
    const deposit = useDepositAccounts({ enabled })
    const remediation = useDepositGateRemediation()
    const { capabilities, nextActions } = useCapabilities()
    const report = capabilities.features ?? UNKNOWN_REPORT
    const { gates } = deposit
    const { resolveGate, verifyCorridor } = remediation
    const start = useCallback(
        (currency: string) => {
            const corridor = corridorOf(currency)
            const feature = (TRANSFER_CURRENCIES as readonly string[]).includes(currency) ? 'local' : 'bank'
            // A new ID document (a Brazilian whose ID has no CPF) is named on the account's entry, while the
            // corridor's gate can read it as another step (the Pix route says "enrol"): start the restart itself.
            const action = entryAction(accountEntry(report, feature, currency), nextActions)
            if (action?.kind === 'restart-identity') verifyCorridor(corridor, action)
            else resolveGate(gates[corridor], corridor)
        },
        [gates, nextActions, report, resolveGate, verifyCorridor]
    )
    return { start, modals: remediation.modals }
}
