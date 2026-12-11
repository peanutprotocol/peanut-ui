'use client'

import { useContext, useMemo } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import {
    corridorFromRailId,
    DEPOSIT_RAIL_ORDER,
    DEPOSIT_RAILS,
    hasCompleteDepositInstructions,
} from '@/features/deposit-accounts/rails'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { useDepositAccountsEnabled } from '@/features/deposit-accounts/useDepositAccountsEnabled'
import { accountEntry, UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { useCapabilities } from '@/hooks/useCapabilities'
import { fetchDepositAccounts } from '@/services/deposit-accounts'
import type { OpenBankAccount } from './homeVerification'

const FALLBACK_QUERY_CLIENT = new QueryClient()

/**
 * Active standing bank accounts with complete deposit details, in catalogue order.
 * Shares the `['deposit-accounts', userId]` query already loaded on Home by
 * `useAddMoneyReadiness` and falls back to `[]` in unit tests without a QueryClientProvider.
 */
export function useOpenBankAccounts(enabled: boolean): OpenBankAccount[] {
    const { user } = useAuth()
    const userId = user?.user?.userId
    const depositAccountsEnabled = useDepositAccountsEnabled()
    const { capabilities } = useCapabilities()
    const contextClient = useContext(QueryClientContext)

    const query = useQuery(
        {
            queryKey: [...DEPOSIT_ACCOUNTS_QUERY_KEY, userId],
            queryFn: fetchDepositAccounts,
            enabled: enabled && depositAccountsEnabled && !!userId && !!contextClient,
            staleTime: 5 * 60 * 1000,
        },
        contextClient ?? FALLBACK_QUERY_CLIENT
    )

    return useMemo(() => {
        if (!enabled || !depositAccountsEnabled || query.isError || !query.data?.accounts?.length) return []
        const report = capabilities.features ?? UNKNOWN_REPORT
        const activeByCorridor = new Map<string, boolean>()
        for (const account of query.data.accounts) {
            const corridor = corridorFromRailId(account.railId)
            if (
                corridor &&
                account.status === 'active' &&
                hasCompleteDepositInstructions(corridor, account.instructions)
            ) {
                activeByCorridor.set(corridor, true)
            }
        }
        return DEPOSIT_RAIL_ORDER.flatMap((corridor) => {
            const rail = DEPOSIT_RAILS[corridor]
            if (
                rail.provider === 'bridge' &&
                activeByCorridor.get(corridor) &&
                accountEntry(report, 'bank', rail.currency).state === 'on'
            ) {
                return [{ currency: rail.currency, corridor }]
            }
            return []
        })
    }, [enabled, depositAccountsEnabled, query.isError, query.data?.accounts, capabilities.features])
}
