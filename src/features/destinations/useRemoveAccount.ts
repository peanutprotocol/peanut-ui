'use client'
import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { USER } from '@/constants/query.consts'
import { useAuth } from '@/context/authContext'
import type { IUserProfile } from '@/interfaces/interfaces'
import { accountsApi } from '@/services/accounts'

/** Remove a saved bank account from the user: its accounts are the list every picker reads. */
export function useRemoveAccount(): (id: string) => Promise<void> {
    const { fetchUser } = useAuth()
    const queryClient = useQueryClient()
    return useCallback(
        async (id: string) => {
            await accountsApi.remove(id)
            // The account is gone even if the refresh fails: a failed one keeps the cached profile.
            queryClient.setQueryData<IUserProfile | null>(
                [USER],
                (profile) =>
                    profile && { ...profile, accounts: profile.accounts.filter((account) => account.id !== id) }
            )
            void fetchUser().catch(() => {})
        },
        [fetchUser, queryClient]
    )
}
