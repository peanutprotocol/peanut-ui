'use client'

import { useAuth } from '@/context/authContext'
import { virtualAccountRows } from '@/features/deposit-accounts/hubRows'
import { DEPOSIT_RAIL_ORDER } from '@/features/deposit-accounts/rails'
import { useDepositAccounts } from '@/features/deposit-accounts/useDepositAccounts'
import { useDepositAccountsEnabled } from '@/features/deposit-accounts/useDepositAccountsEnabled'
import { useResidenceIso2s } from '@/features/deposit-accounts/useResidenceIso2s'
import { UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { applyBridgeTosAccepted, useAcceptedBridgeTosKeys } from '@/hooks/useBridgeTosAccepted'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useVerification } from '@/hooks/useVerification'
import { accountsDrawerModel, type AccountsDrawerModel } from './accountsDrawerModel'

/**
 * The Accounts drawer's model from the two layers of spec 7.1, read the same way by the drawer and
 * by the Accounts row on the Verification screen, so the row's pill is the drawer's. Null while the
 * standing accounts load. `deposit` goes along for the gates a step needs.
 */
export function useAccountsDrawerModel(enabled: boolean): {
    model: AccountsDrawerModel | null
    deposit: ReturnType<typeof useDepositAccounts>
} {
    const userId = useAuth().user?.user?.userId
    const acceptedTosKeys = useAcceptedBridgeTosKeys(userId)
    const { capabilities } = useCapabilities()
    const { isTerminalFailure } = useIdentityVerification()
    const { identityVerified: isVerified } = useVerification()
    const residenceIso2s = useResidenceIso2s()
    const claimsEnabled = useDepositAccountsEnabled()
    const deposit = useDepositAccounts({ enabled })
    const report =
        applyBridgeTosAccepted(capabilities.features, capabilities.nextActions, acceptedTosKeys) ?? UNKNOWN_REPORT
    const model = deposit.isLoading
        ? null
        : accountsDrawerModel({
              report,
              accounts: deposit.accounts,
              held: virtualAccountRows(deposit, claimsEnabled, isTerminalFailure).held,
              unavailable: deposit.unavailable,
              claimsEnabled,
              swappable: new Set(DEPOSIT_RAIL_ORDER.filter((corridor) => deposit.claimable[corridor]?.swapFrom)),
              extra: new Set(DEPOSIT_RAIL_ORDER.filter((corridor) => deposit.claimable[corridor]?.extra)),
              paused: new Set(DEPOSIT_RAIL_ORDER.filter((corridor) => deposit.claimable[corridor]?.paused)),
              // the API lifts the limit from a reopening it has asked for, and from no other one at the limit
              reopening: new Set(
                  DEPOSIT_RAIL_ORDER.filter(
                      (corridor) => deposit.claimable[corridor]?.reopens && !deposit.claimable[corridor]?.blockedBy
                  )
              ),
              offer: deposit.offer,
              slotsHeld: deposit.slotsHeld,
              readFailed: deposit.isError,
              accountLimit: deposit.accountLimit,
              residenceIso2s,
              routes: capabilities.routes,
              nextActions: capabilities.nextActions,
              locked: !isVerified,
          })
    return { model, deposit }
}
