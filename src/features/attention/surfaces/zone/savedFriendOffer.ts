'use client'

import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SAVED_FRIEND_OFFER } from '@/constants/query.consts'
import type { MyFriendOffer } from '@/services/rewards'

/** What Home's friend offer card draws. The inviter's handle is not drawn, so it never reaches the device. */
export type HomeFriendOffer = Omit<MyFriendOffer, 'inviterHandle'>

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
        // off Home nothing observes it; the default 5 min would drop it from memory and so from the device
        gcTime: Infinity,
    })
    const save = useCallback(
        (offer: HomeFriendOffer | null) => {
            if (userId) queryClient.setQueryData(savedFriendOfferKey(userId), offer && toSaved(offer))
        },
        [queryClient, userId]
    )
    return { saved: (userId && data) || null, save }
}
