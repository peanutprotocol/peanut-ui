'use client'

import { queryOptions, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { getRewards } from '@/services/rewards'

/**
 * the one GET /rewards query: Home, the invite card, the invite modal, the perk receipt and the rewards screens
 * share its key and its 60 s freshness, so a Home visit followed by any of them reads the cache, not the api
 */
export const rewardsQueryOptions = (userId: string | null | undefined) =>
    queryOptions({ queryKey: ['rewards', userId], queryFn: getRewards, staleTime: 60_000 })

/** GET /rewards for the signed-in user */
export function useRewards() {
    const { user, isFetchingUser, fetchUser } = useAuth()
    const query = useQuery({ ...rewardsQueryOptions(user?.user.userId), enabled: !!user?.user.userId })
    // with no user the query never runs; once auth settles that is a failed load, not a reason to wait
    const noUser = !user?.user.userId && !isFetchingUser
    return { query, noUser, retry: () => (noUser ? fetchUser() : query.refetch()) }
}
