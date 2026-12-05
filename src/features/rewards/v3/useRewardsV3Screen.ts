'use client'

import { useSyncExternalStore } from 'react'
import { REFERRAL_V3_REWARDS_SCREEN } from '@/constants/referral-v3.consts'
import { peekActiveFixture } from '@/dev/fixtures/active'

/** dev fixtures named like this render the new rewards screen whatever the flag says, so previews can show it */
export const REWARDS_V3_FIXTURE_PREFIX = 'rewards-v3-'

export const isRewardsV3Fixture = (fixture: string | null): boolean =>
    !!fixture && fixture.startsWith(REWARDS_V3_FIXTURE_PREFIX)

const noSubscription = () => () => {}

/** whether /rewards shows the referral v3 screen; the server snapshot is null so hydration matches */
export function useRewardsV3Screen(): boolean {
    const fixture = useSyncExternalStore(noSubscription, peekActiveFixture, () => null)
    return REFERRAL_V3_REWARDS_SCREEN || isRewardsV3Fixture(fixture)
}
