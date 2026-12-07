'use client'

import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { getRewards } from '@/services/rewards'

/** GET /rewards for the signed-in user; one query key, so the people invited page reads the answer rewards cached */
export function useRewards() {
    const { user, isFetchingUser, fetchUser } = useAuth()
    const query = useQuery({
        queryKey: ['rewards', user?.user.userId],
        queryFn: getRewards,
        enabled: !!user?.user.userId,
    })
    // with no user the query never runs; once auth settles that is a failed load, not a reason to wait
    const noUser = !user?.user.userId && !isFetchingUser
    return { query, noUser, retry: () => (noUser ? fetchUser() : query.refetch()) }
}
