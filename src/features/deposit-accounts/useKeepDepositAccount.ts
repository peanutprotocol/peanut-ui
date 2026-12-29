'use client'

import { useAuth } from '@/context/authContext'
import { keepDepositAccount, type DepositAccountsSnapshot } from '@/services/deposit-accounts'
import { captureException } from '@sentry/nextjs'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from './useDepositAccounts'

/** Keep an account that is about to close, and show the new day as soon as the API confirms it. */
export function useKeepDepositAccount(id: string) {
    const { userId } = useAuth()
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: () => keepDepositAccount(id),
        // the answer is the proof: the read that follows can fail, and must not bring the old day back
        onSuccess: async (closesAt) => {
            const queryKey = [...DEPOSIT_ACCOUNTS_QUERY_KEY, userId]
            await queryClient.cancelQueries({ queryKey })
            queryClient.setQueryData<DepositAccountsSnapshot>(
                queryKey,
                (held) =>
                    held && {
                        ...held,
                        accounts: held.accounts.map((row) =>
                            row.id === id ? { ...row, closing: { closesAt, canKeep: false, kept: true } } : row
                        ),
                    }
            )
        },
        onError: (error) => captureException(error),
        // a refusal means our answer is old, so read it again either way
        onSettled: () => queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY }),
    })
}
