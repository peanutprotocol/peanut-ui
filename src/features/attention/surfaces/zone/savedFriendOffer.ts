'use client'

import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SAVED_FRIEND_OFFER } from '@/constants/query.consts'
import { rewardsQueryOptions } from '@/features/rewards/v3/useRewards'
import type { HomeFriendOffer } from '@/services/rewards'

const savedFriendOfferKey = (userId: string | null) => [SAVED_FRIEND_OFFER, userId] as const

const toSaved = ({ spentUsd, targetUsd, rewardUsd, spendEndDate, state, unlocksAt }: HomeFriendOffer) => ({
    spentUsd,
    targetUsd,
    rewardUsd,
    spendEndDate,
    state,
    unlocksAt,
})

/**
 * The friend offer card Home last showed from a live GET /rewards answer. queryPersistence.ts saves it with
 * the profile (same account, 24 h, same build), so the next cold start draws the card in its first frame.
 * Nothing fetches it: the zone writes it, and writes null once the live answer drops the card.
 */
export function useSavedFriendOffer(userId: string | null) {
    const queryClient = useQueryClient()
    const { data } = useQuery<HomeFriendOffer | null>({
        queryKey: savedFriendOfferKey(userId),
        queryFn: () => null,
        enabled: false,
    })
    const save = useCallback(
        (offer: HomeFriendOffer | null) => {
            if (!userId) return
            // the saved copy's 24 h count from the live answer, not from the last time Home drew it
            const updatedAt = queryClient.getQueryState(rewardsQueryOptions(userId).queryKey)?.dataUpdatedAt
            queryClient.setQueryData(savedFriendOfferKey(userId), offer && toSaved(offer), {
                updatedAt: updatedAt || undefined,
            })
        },
        [queryClient, userId]
    )
    return { saved: (userId && data) || null, save }
}
