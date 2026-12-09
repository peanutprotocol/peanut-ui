'use client'

import { useSyncExternalStore } from 'react'
import { peekActiveFixture } from '@/dev/fixtures/active'
import type { RewardsResponse } from '@/services/rewards'
import { rewardsV3ScreenKnown, useRewards } from './useRewards'

/** dev fixtures named like this render the new rewards screen whatever the api says, so previews can show it */
export const REWARDS_V3_FIXTURE_PREFIX = 'rewards-v3-'

export const isRewardsV3Fixture = (fixture: string | null): boolean =>
    !!fixture && fixture.startsWith(REWARDS_V3_FIXTURE_PREFIX)

/** 'error': GET /rewards failed for a user this device last saw on the new screen */
export type RewardsV3ScreenState = 'on' | 'off' | 'loading' | 'error'

const noSubscription = () => () => {}

/**
 * whether a GET /rewards answer the caller already holds puts this user on the new rewards screen. the api
 * decides it per user (rewardsV3Screen: referral v3 live for them, or a balance moved), never a PostHog flag:
 * a push about a moved balance must open the screen that shows it (R017). no answer reads as off
 */
export function useRewardsV3ScreenFrom(rewards: Pick<RewardsResponse, 'rewardsV3Screen'> | undefined): boolean {
    const fixture = useSyncExternalStore(noSubscription, peekActiveFixture, () => null)
    return isRewardsV3Fixture(fixture) || rewards?.rewardsV3Screen === true
}

/**
 * the rewards routes' read of the gate, from GET /rewards (the query the new screen reads too): 'loading' until
 * it answers. when it fails, a user this device last saw on the new screen gets 'error' (the new screen's load
 * failure, never the old screen, which reads $0 for a moved balance); everyone else gets 'off', so an api
 * failure does not take the old rewards screen away from the users still on it
 */
export function useRewardsV3ScreenState(): RewardsV3ScreenState {
    // the one refreshing reader of each rewards route; the screen under it reads the same query and adds no request
    const { query, userId, noUser } = useRewards({ refresh: true })
    const on = useRewardsV3ScreenFrom(query.data)
    if (on) return 'on'
    if (query.data) return 'off'
    // with no user nobody knows whose screen this is
    if (noUser) return 'error'
    // a retry after a failure is pending again; the answer stays, so the route keeps the screen that is retrying
    // mounted (back to 'loading' would unmount it, and its next mount would refetch: a loop)
    if (!query.isError && query.errorUpdateCount === 0) return 'loading'
    return rewardsV3ScreenKnown(userId) ? 'error' : 'off'
}

/**
 * whether copy may promise rewards as friends pay: only once the api has said this user is on the old rewards.
 * while GET /rewards loads or fails the copy stays neutral, so a user on the new rewards never reads the old
 * promise first
 */
export function useOldRewardsPromise(): boolean {
    const { query } = useRewards()
    const on = useRewardsV3ScreenFrom(query.data)
    return !!query.data && !on
}
