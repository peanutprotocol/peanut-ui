'use client'

import { useEffect, useState } from 'react'
import { eligibleForWrapped } from './season'
import { useAuth } from '@/context/authContext'
import { useTransactionHistory } from '@/hooks/useTransactionHistory'
import { computeWrappedFacts, type WrappedFacts } from '@/features/wrapped/facts'

// Stop at 3,000 rows. Never show partial counts.
export const MAX_WRAPPED_PAGES = 60
// The API filters on creation, the facts count by settlement: December keeps a payment that settled in January.
const HISTORY_FROM = '2025-12-01T00:00:00.000Z'

export function useWrappedFacts() {
    const { user, isFetchingUser, fetchUser } = useAuth()
    const id = user?.user.userId
    const ineligible = !!user && !eligibleForWrapped(user.user.createdAt)
    const [snapshot, setSnapshot] = useState<{ id: string; facts: WrappedFacts } | null>(null)
    const facts = !ineligible && snapshot && snapshot.id === id ? snapshot.facts : null
    const history = useTransactionHistory({
        mode: 'infinite',
        enabled: !!user && !ineligible && !facts,
        cacheScope: `wrapped-2026-${user?.user.userId}`,
        from: HISTORY_FROM,
    })
    const { data, hasNextPage, isFetching, isError, fetchNextPage, refetch } = history
    const pages = history.isFetchedAfterMount ? data?.pages : undefined
    const loaded = pages?.length ?? 0
    // The cursor dates creation, not settlement. A stalled page still hasMore.
    const covered = pages?.at(-1)?.hasMore === false
    const tooLong = !covered && loaded >= MAX_WRAPPED_PAGES
    const truncated = tooLong || (!covered && loaded > 0 && !hasNextPage)

    useEffect(() => {
        if (facts || !user || ineligible || !pages || truncated || isFetching || isError) return
        if (!covered) {
            void fetchNextPage()
            return
        }
        // Freeze playback after the first complete refresh.
        setSnapshot({
            id: user.user.userId,
            facts: computeWrappedFacts(
                pages.flatMap((page) => page.entries),
                user
            ),
        })
    }, [facts, user, ineligible, pages, covered, truncated, isFetching, isError, fetchNextPage])

    const noUser = !user && !isFetchingUser
    const error = !ineligible && !facts && (noUser || truncated || isError)
    const retry = () => {
        if (ineligible) return
        if (noUser) void fetchUser()
        else if (pages && !covered && !truncated) void fetchNextPage()
        else void refetch()
    }

    // Refetching cannot shorten the history, so a retry would fail the same way.
    return { facts, ineligible, loading: !ineligible && !facts && !error, error, tooLong: error && tooLong, retry }
}
