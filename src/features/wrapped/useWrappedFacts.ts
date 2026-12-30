'use client'

import { useCallback, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import type { WrappedFacts } from './facts'
import { eligibleForWrapped } from './season'
import { TOO_LONG, wrappedFactsQuery } from './wrappedFactsQuery'

export function useWrappedFacts() {
    const { user, isFetchingUser, isUserConfirmed, fetchUser } = useAuth()
    const id = user?.user.userId
    const ineligible = !!user && !eligibleForWrapped(user.user.createdAt)
    // The gift shows at once from the saved recap, and a fresh one replaces it until the member unwraps.
    // From then on the story keeps its facts.
    const [unwrapped, setUnwrapped] = useState<{ id: string; facts: WrappedFacts } | null>(null)
    const playing = unwrapped && unwrapped.id === id ? unwrapped.facts : null
    const { data, isError, refetch } = useQuery({
        ...wrappedFactsQuery(user),
        // the recap counts badges and friends, so it waits for the live profile, not the one saved on the device
        enabled: isUserConfirmed && !!user && !ineligible && !playing,
    })
    const tooLong = !ineligible && !playing && data === TOO_LONG
    const latest = data && data !== TOO_LONG ? data : null
    const facts = ineligible ? null : (playing ?? latest)
    const unwrap = useCallback(() => {
        if (id && facts) setUnwrapped({ id, facts })
    }, [id, facts])

    const noUser = !user && !isFetchingUser
    const error = !ineligible && !facts && (noUser || tooLong || isError)
    const retry = () => {
        if (ineligible) return
        if (noUser) void fetchUser()
        else void refetch()
    }

    return { facts, unwrap, ineligible, loading: !ineligible && !facts && !error, error, tooLong, retry }
}
