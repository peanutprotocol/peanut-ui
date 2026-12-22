'use client'
import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { USER } from '@/constants/query.consts'
import {
    mantecaWithdrawIntent,
    pendingChargeSendKey,
    readPendingChargeSendRaw,
} from '@/features/payments/shared/utils/pending-charge-send'
import type { IUserProfile } from '@/interfaces/interfaces'
import { accountsApi } from '@/services/accounts'
import { WithdrawalNotConfirmedError } from './withdrawal-not-confirmed-error'

/** Remove a saved bank account from the user: its accounts are the list every picker reads. */
export function useRemoveAccount(): (id: string) => Promise<void> {
    const queryClient = useQueryClient()
    return useCallback(
        async (id: string) => {
            const userId = queryClient.getQueryData<IUserProfile | null>([USER])?.user.userId
            // The hold of an unconfirmed Manteca withdrawal finds the booked one through this account
            // (`resolveMantecaReadDestination`). Without the account it may never end, and it stops
            // every Manteca withdrawal of the user.
            const holdKey = userId && pendingChargeSendKey(userId, mantecaWithdrawIntent(id))
            if (holdKey && readPendingChargeSendRaw(holdKey)) throw new WithdrawalNotConfirmedError()

            await accountsApi.remove(id)
            // The answer settles the list. A profile read before the delete, or right after it from a
            // read replica that lags, still holds the account, so stop the first and do not start the second.
            await queryClient.cancelQueries({ queryKey: [USER] })
            queryClient.setQueryData<IUserProfile | null>(
                [USER],
                (profile) =>
                    profile && { ...profile, accounts: profile.accounts.filter((account) => account.id !== id) }
            )
        },
        [queryClient]
    )
}
