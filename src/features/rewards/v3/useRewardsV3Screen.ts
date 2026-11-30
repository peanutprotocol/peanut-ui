'use client'

import { useSyncExternalStore } from 'react'
import { REFERRAL_V3_REWARDS_SCREEN } from '@/constants/referral-v3.consts'
import { peekActiveFixture } from '@/dev/fixtures/active'

/** Dev fixtures named like this render the new Rewards screen whatever the flag says, so previews can show it. */
export const REWARDS_V3_FIXTURE_PREFIX = 'rewards-v3-'

export const isRewardsV3Fixture = (fixture: string | null): boolean =>
    !!fixture && fixture.startsWith(REWARDS_V3_FIXTURE_PREFIX)

const noSubscription = () => () => {}

/** Whether /rewards shows the referral v3 screen. The server snapshot is null so hydration matches. */
export function useRewardsV3Screen(): boolean {
    const fixture = useSyncExternalStore(noSubscription, peekActiveFixture, () => null)
    return REFERRAL_V3_REWARDS_SCREEN || isRewardsV3Fixture(fixture)
}
