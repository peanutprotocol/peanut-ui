'use client'
import { useCallback } from 'react'
import { useAuth } from '@/context/authContext'
import { accountsApi } from '@/services/accounts'

/** Remove a saved bank account, then refetch the user: its accounts are the list every picker reads. */
export function useRemoveAccount(): (id: string) => Promise<void> {
    const { fetchUser } = useAuth()
    return useCallback(
        async (id: string) => {
            await accountsApi.remove(id)
            await fetchUser()
        },
        [fetchUser]
    )
}
