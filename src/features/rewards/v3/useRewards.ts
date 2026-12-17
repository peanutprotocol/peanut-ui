'use client'

import { queryOptions, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { getRewards } from '@/services/rewards'

/**
 * the one GET /rewards query: Home and the rewards screens share its key and its 5 min freshness,
 * so a Home visit followed by any reader reads the cache, not the api. the rewards routes do not wait
 * for that window: each screen reads with `refresh: true`
 */
export const rewardsQueryOptions = (userId: string | null | undefined) =>
    queryOptions({
        queryKey: ['rewards', userId],
        queryFn: () => getRewards(),
        staleTime: 5 * 60_000,
        refetchOnWindowFocus: false,
    })

/**
 * GET /rewards for the signed-in user. `refresh` is for the rewards routes: the cached answer paints first, then
 * every visit reads the api again, so the route never keeps a balance from minutes ago
 */
export function useRewards({ refresh = false }: { refresh?: boolean } = {}) {
    const { user, isFetchingUser, fetchUser } = useAuth()
    const userId = user?.user.userId
    const query = useQuery({
        ...rewardsQueryOptions(userId),
        ...(refresh && { staleTime: 0, refetchOnMount: 'always' as const, refetchOnWindowFocus: true }),
        enabled: !!userId,
    })
    // with no user the query never runs; once auth settles that is a failed load, not a reason to wait
    const noUser = !userId && !isFetchingUser
    return { query, userId, noUser, retry: () => (noUser ? fetchUser() : query.refetch()) }
}
