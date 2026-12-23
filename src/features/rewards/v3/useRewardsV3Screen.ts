'use client'

import { useSyncExternalStore } from 'react'
import { peekActiveFixture } from '@/dev/fixtures/active'
import type { RewardsResponse } from '@/services/rewards'

/** dev fixtures named like this render the new rewards screen whatever the api says, so previews can show it */
export const REWARDS_V3_FIXTURE_PREFIX = 'rewards-v3-'

export const isRewardsV3Fixture = (fixture: string | null): boolean =>
    !!fixture && fixture.startsWith(REWARDS_V3_FIXTURE_PREFIX)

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
