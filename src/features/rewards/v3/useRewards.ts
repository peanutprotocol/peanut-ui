'use client'

import { queryOptions, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { getRewards } from '@/services/rewards'
import { getFromLocalStorage, saveToLocalStorage } from '@/utils/general.utils'

const knownV3Key = (userId: string) => `${userId}:rewards-v3-screen`

/** whether the last GET /rewards answer on this device put the user on the new rewards screen */
export const rewardsV3ScreenKnown = (userId: string | null | undefined): boolean =>
    !!userId && getFromLocalStorage(knownV3Key(userId)) === true

/**
 * the one GET /rewards query: Home, the invite card, the invite modal, the perk receipt and the rewards screens
 * share its key and its 5 min freshness, so a Home visit followed by any of them reads the cache, not the api.
 * every user's Home reads it on every visit, so a return to the tab does not refetch it either
 */
export const rewardsQueryOptions = (userId: string | null | undefined) =>
    queryOptions({
        queryKey: ['rewards', userId],
        queryFn: async () => {
            const rewards = await getRewards()
            // every reader's answer is kept (Home's too), so a later failed read knows whose screen it is
            if (userId) saveToLocalStorage(knownV3Key(userId), rewards.rewardsV3Screen)
            return rewards
        },
        staleTime: 5 * 60_000,
        refetchOnWindowFocus: false,
    })

/** GET /rewards for the signed-in user */
export function useRewards() {
    const { user, isFetchingUser, fetchUser } = useAuth()
    const userId = user?.user.userId
    const query = useQuery({ ...rewardsQueryOptions(userId), enabled: !!userId })
    // with no user the query never runs; once auth settles that is a failed load, not a reason to wait
    const noUser = !userId && !isFetchingUser
    return { query, userId, noUser, retry: () => (noUser ? fetchUser() : query.refetch()) }
}
