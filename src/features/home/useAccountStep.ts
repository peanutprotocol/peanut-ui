'use client'

import { useAuth } from '@/context/authContext'
import { DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import { useDepositAccounts } from '@/features/deposit-accounts/useDepositAccounts'
import { useDepositGateRemediation } from '@/features/deposit-accounts/useDepositGateRemediation'
import { TRANSFER_CURRENCIES } from '@/features/kyc-features/accountsGroup'
import { accountEntry, entryAction, UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { getGateReasonCode, isNonUnifiedBridgeAction } from '@/utils/capability-gate'
import { corridorOf } from '@/features/verification/accountsDrawerModel'
import { useVerificationDrawer, type AccountCurrency } from '@/features/verification/verificationDrawerParams'
import { useAcceptedBridgeTosKeys } from '@/hooks/useBridgeTosAccepted'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useCallback } from 'react'

/**
 * Starts the step an account asks for (a proof of address, its terms, an email, a new ID document) from
 * Home and from the verification drawers: the account's deposit gate, resolved by the gate remediation.
 * A provider's request for more information opens the account's drawer instead.
 * The caller renders `modals` once. `enabled` loads the accounts only while a step can be offered.
 */
export function useAccountStep(enabled: boolean) {
    const userId = useAuth().user?.user?.userId
    const acceptedTosKeys = useAcceptedBridgeTosKeys(userId)
    const deposit = useDepositAccounts({ enabled })
    const remediation = useDepositGateRemediation()
    const { capabilities, nextActions } = useCapabilities()
    const resolvedNextActions = nextActions ?? capabilities.nextActions ?? []
    const report = capabilities.features ?? UNKNOWN_REPORT
    const { gates } = deposit
    const { resolveGate, verifyCorridor } = remediation
    const { open: openDrawer } = useVerificationDrawer()
    const start = useCallback(
        (currency: string) => {
            const corridor = corridorOf(currency)
            const feature = (TRANSFER_CURRENCIES as readonly string[]).includes(currency) ? 'local' : 'bank'
            // A new ID document (a Brazilian whose ID has no CPF) is named on the account's entry, while the
            // corridor's gate can read it as another step (the Pix route says "enrol"): start the restart itself.
            const entry = accountEntry(report, feature, currency)
            const action = entryAction(entry, resolvedNextActions)
            const explicitNonUnified =
                entry.state === 'action_required' && isNonUnifiedBridgeAction(action ?? entry.action)
            // a request for more information opens on the account's drawer, which holds its deadline and its questions
            if (!explicitNonUnified && entry.informationRequest?.state === 'open')
                return void openDrawer('account', currency as AccountCurrency)
            if (action?.kind === 'accept-tos') {
                // Bridge already confirmed this exact terms variant in this tab: show the waiting accounts drawer instead of re-prompting.
                if (acceptedTosKeys.has(action.key)) return void openDrawer('accounts')
                resolveGate({ kind: 'accept-tos', userMessage: null }, corridor)
                return
            }
            if (action?.kind === 'restart-identity') {
                verifyCorridor(corridor, action)
                return
            }
            const gate = gates[corridor]
            const isBankPostalCorrection =
                !!gate &&
                DEPOSIT_RAILS[corridor].provider === 'bridge' &&
                getGateReasonCode(gate) === 'invalid_bank_postal_code'
            // resolveGate returns early for loading/ready/pending/waiting-on-provider; open the accounts drawer
            // instead so a tap while gates are loading or syncing never silently drops
            if (
                !gate ||
                (!isBankPostalCorrection &&
                    (gate.kind === 'loading' ||
                        gate.kind === 'ready' ||
                        gate.kind === 'pending' ||
                        gate.kind === 'waiting-on-provider'))
            ) {
                if (feature === 'local') void openDrawer('account', currency as AccountCurrency)
                else void openDrawer('accounts')
                return
            }
            resolveGate(gate, corridor)
        },
        [acceptedTosKeys, gates, openDrawer, report, resolveGate, resolvedNextActions, verifyCorridor]
    )
    return { start, modals: remediation.modals }
}
