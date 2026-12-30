import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { wrappedFactsQuery } from './wrappedFactsQuery'

/**
 * Reads the recap while Home is open, so Wrapped starts without a wait. Only when this device holds none and the
 * read has not been tried since the app opened: Wrapped itself refreshes a saved one.
 */
export function useWrappedPreload(ready: boolean) {
    const queryClient = useQueryClient()
    const { user } = useAuth()
    useEffect(() => {
        if (!ready || !user) return
        const query = wrappedFactsQuery(user)
        if (!queryClient.getQueryState(query.queryKey)) void queryClient.prefetchQuery(query)
    }, [ready, user, queryClient])
}
