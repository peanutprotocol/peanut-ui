import type { MyFriendOffer } from '@/services/rewards'
import { getFromLocalStorage, saveToLocalStorage } from '@/utils/general.utils'

const FRIEND_OFFER_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

const storageKey = (userId: string) => `${userId}:friend-offer-home-snooze`

interface FriendOfferSnooze {
    until: number
    version: string
}

/** version key for the friend offer card; any spend step or state transition re-arms a prior close */
export const friendOfferVersion = (offer: Pick<MyFriendOffer, 'state' | 'spentUsd'>): string =>
    `${offer.state}:${Math.floor(offer.spentUsd)}`

/** true while a prior close still holds for this user and offer version */
export function isFriendOfferSnoozed(userId: string | null | undefined, version: string, nowMs: number): boolean {
    if (!userId) return false
    const stored = getFromLocalStorage(storageKey(userId)) as FriendOfferSnooze | null
    if (!stored || typeof stored.until !== 'number' || typeof stored.version !== 'string') return false
    return stored.version === version && nowMs < stored.until
}

/** hides the friend offer card for 7 days unless its progress or state changes */
export function snoozeFriendOffer(userId: string | null | undefined, version: string, nowMs = Date.now()): void {
    if (!userId) return
    saveToLocalStorage(storageKey(userId), { until: nowMs + FRIEND_OFFER_SNOOZE_MS, version })
}
