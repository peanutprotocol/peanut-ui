'use client'

import { useEffect, useMemo } from 'react'
import { eligibleForWrapped } from './season'
import { useAuth } from '@/context/authContext'
import { useTransactionHistory } from '@/hooks/useTransactionHistory'
import { computeWrappedFacts, historyCoversYear, type WrappedFacts } from '@/features/wrapped/facts'

/** Bounded work: 60 pages of 50 rows. A year that needs more reads as an error, never as a short total. */
export const MAX_WRAPPED_PAGES = 60

/**
 * The signed-in user's 2026 recap. Starts reading history when the screen mounts and follows the cursor back
 * to 2026-01-01. Facts stay null until the year is fully read, so a partial read never shows as a total.
 */
export function useWrappedFacts(): { facts: WrappedFacts | null; loading: boolean; error: boolean; retry: () => void } {
    const { user, isFetchingUser, fetchUser } = useAuth()
    const history = useTransactionHistory({
        mode: 'infinite',
        enabled: eligibleForWrapped(user?.user.createdAt),
        cacheScope: `wrapped-2026-${user?.user.userId}`,
    })
    const { data, hasNextPage, isFetching, isError, fetchNextPage, refetch } = history
    const pages = data?.pages
    const loaded = pages?.length ?? 0
    // A stalled cursor and a genuine end of history both stop pagination. Only the latter proves coverage.
    const covered = !!pages && historyCoversYear(pages)
    const truncated = !covered && loaded > 0 && (!hasNextPage || loaded >= MAX_WRAPPED_PAGES)

    useEffect(() => {
        if (!user || !pages || covered || truncated || isFetching || isError) return
        void fetchNextPage()
    }, [user, pages, covered, truncated, isFetching, isError, fetchNextPage])

    const facts = useMemo(
        () =>
            user && pages && covered
                ? computeWrappedFacts(
                      pages.flatMap((page) => page.entries),
                      user
                  )
                : null,
        [user, pages, covered]
    )

    const noUser = !user && !isFetchingUser
    const error = !facts && (noUser || truncated || isError)
    const retry = () => {
        if (noUser) void fetchUser()
        else if (data && !truncated) void fetchNextPage()
        else void refetch()
    }

    return { facts, loading: !facts && !error, error, retry }
}
