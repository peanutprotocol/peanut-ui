'use client'

import { useEffect, useState } from 'react'
import { eligibleForWrapped } from './season'
import { useAuth } from '@/context/authContext'
import { useTransactionHistory } from '@/hooks/useTransactionHistory'
import { computeWrappedFacts, type WrappedFacts } from '@/features/wrapped/facts'

/** Bounded work: 60 pages of 50 rows. A year that needs more reads as an error, never as a short total. */
export const MAX_WRAPPED_PAGES = 60

/**
 * The signed-in user's 2026 recap. Starts reading history when the screen mounts and follows the cursor
 * until the feed ends. Facts stay null until the year is fully read, so a partial read never shows as a total.
 */
export function useWrappedFacts(): { facts: WrappedFacts | null; loading: boolean; error: boolean; retry: () => void } {
    const { user, isFetchingUser, fetchUser } = useAuth()
    const id = user?.user.userId
    const [snapshot, setSnapshot] = useState<{ id: string; facts: WrappedFacts } | null>(null)
    const facts = snapshot && snapshot.id === id ? snapshot.facts : null
    const history = useTransactionHistory({
        mode: 'infinite',
        enabled: !facts && eligibleForWrapped(user?.user.createdAt),
        cacheScope: `wrapped-2026-${user?.user.userId}`,
    })
    const { data, hasNextPage, isFetching, isError, fetchNextPage, refetch } = history
    const pages = history.isFetchedAfterMount ? data?.pages : undefined
    const loaded = pages?.length ?? 0
    // The cursor follows creation time, but a December 2025 transfer might settle in January 2026.
    // Only the end of the feed proves coverage. A stalled cursor still has hasMore=true.
    const covered = pages?.at(-1)?.hasMore === false
    const truncated = !covered && loaded > 0 && (!hasNextPage || loaded >= MAX_WRAPPED_PAGES)

    useEffect(() => {
        if (facts || !user || !pages || truncated || isFetching || isError) return
        if (!covered) {
            void fetchNextPage()
            return
        }
        // Capture the first complete, fresh result once. A cache hit or background retry must
        // never change the order of the slides during playback.
        setSnapshot({
            id: user.user.userId,
            facts: computeWrappedFacts(
                pages.flatMap((page) => page.entries),
                user
            ),
        })
    }, [facts, user, pages, covered, truncated, isFetching, isError, fetchNextPage])

    const noUser = !user && !isFetchingUser
    const error = !facts && (noUser || truncated || isError)
    const retry = () => {
        if (noUser) void fetchUser()
        else if (pages && !covered && !truncated) void fetchNextPage()
        else void refetch()
    }

    return { facts, loading: !facts && !error, error, retry }
}
