'use client'

import { useAuth } from '@/context/authContext'
import { corridorFromRailId, DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import type { DepositAccount, DepositAccountStatus, DepositAccountView } from '@/features/deposit-accounts/types'
import { DEPOSIT_ACCOUNTS_QUERY_KEY, preferred } from '@/features/deposit-accounts/useDepositAccounts'
import { activityStatusRows, type ActivityStatusRow } from '@/features/home/homeVerification'
import { UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useVerification } from '@/hooks/useVerification'
import { fetchDepositAccounts } from '@/services/deposit-accounts'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

/** The status of each account the user holds, by currency, one per corridor as the account drawer picks it. */
function heldStatuses(accounts: DepositAccount[] | undefined): Partial<Record<string, DepositAccountStatus>> {
    const byCurrency: Partial<Record<string, DepositAccountView>> = {}
    for (const account of accounts ?? []) {
        const corridor = corridorFromRailId(account.railId)
        if (!corridor) continue
        const { currency } = DEPOSIT_RAILS[corridor]
        byCurrency[currency] = preferred(byCurrency[currency], account)
    }
    return Object.fromEntries(Object.entries(byCurrency).map(([currency, account]) => [currency, account?.status]))
}

/** The verification rows of the user's own Activity, after the first payment (spec 6.2). */
export function useVerificationActivityRows(ownHistory: boolean): ActivityStatusRow[] {
    const { user, userId } = useAuth()
    const { capabilities } = useCapabilities()
    const { identityVerified: isVerified } = useVerification()
    const afterOnboarding = ownHistory && !!user?.user?.isActivated
    // the held accounts the account drawer reads, so a row and its drawer show one state (TASK-25133).
    // Home's Add money shares this read, without polling.
    const deposit = useQuery({
        queryKey: [...DEPOSIT_ACCOUNTS_QUERY_KEY, userId],
        queryFn: fetchDepositAccounts,
        enabled: !!userId && afterOnboarding && isVerified,
        staleTime: 5 * 60 * 1000,
    })
    const accounts = deposit.data?.accounts
    // A failed read, retries included, reads as no held account: the report decides, as before the read.
    // While the read loads, an account row waits, so a working account never shows a wait for a moment;
    // the card row needs no account read and never waits.
    const accountsKnown = !deposit.isLoading || deposit.failureCount > 0
    return useMemo(() => {
        if (!afterOnboarding) return []
        const rows = activityStatusRows({
            report: capabilities.features ?? UNKNOWN_REPORT,
            identityVerified: isVerified,
            held: heldStatuses(accounts),
        })
        return accountsKnown ? rows : rows.filter((row) => row.kind === 'card')
    }, [afterOnboarding, accountsKnown, accounts, capabilities.features, isVerified])
}
