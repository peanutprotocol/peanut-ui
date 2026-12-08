'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { peekActiveFixture } from '@/dev/fixtures/active'
import { useFeatureFlags } from '@/hooks/useFeatureFlag'
import { areFeatureFlagsLoaded } from '@/utils/featureFlag.utils'

/** the PostHog flag that launches the referral v3 rewards screen (TASK-25297) */
export const REWARDS_V3_SCREEN_FLAG = 'rewards-v3-screen'

/** dev fixtures named like this render the new rewards screen whatever the flag says, so previews can show it */
export const REWARDS_V3_FIXTURE_PREFIX = 'rewards-v3-'

export const isRewardsV3Fixture = (fixture: string | null): boolean =>
    !!fixture && fixture.startsWith(REWARDS_V3_FIXTURE_PREFIX)

/**
 * how long /rewards waits for PostHog before it gives up and shows the old screen. an ad blocker or a failed
 * request can leave the flags unloaded forever, and a missing flag is off (FLAG_DEFAULTS)
 */
export const REWARDS_V3_FLAG_WAIT_MS = 3000

export type RewardsV3ScreenState = 'on' | 'off' | 'loading'

const noSubscription = () => () => {}

/**
 * the one read of the v3 rewards gate: 'on' for the PostHog flag or a rewards-v3- fixture, 'loading' while
 * PostHog has not answered yet (up to REWARDS_V3_FLAG_WAIT_MS), else 'off'. the first render is 'loading' on
 * the server and the client alike, so hydration matches whatever flags are cached
 */
export function useRewardsV3ScreenState(): RewardsV3ScreenState {
    const fixture = useSyncExternalStore(noSubscription, peekActiveFixture, () => null)
    const flagEnabled = useFeatureFlags()
    const [mounted, setMounted] = useState(false)
    const [gaveUp, setGaveUp] = useState(false)
    useEffect(() => {
        setMounted(true)
        const timer = setTimeout(() => setGaveUp(true), REWARDS_V3_FLAG_WAIT_MS)
        return () => clearTimeout(timer)
    }, [])

    if (isRewardsV3Fixture(fixture)) return 'on'
    if (!mounted) return 'loading'
    if (flagEnabled(REWARDS_V3_SCREEN_FLAG)) return 'on'
    return areFeatureFlagsLoaded() || gaveUp ? 'off' : 'loading'
}

/** whether the v3 rewards screen is on; while PostHog has not answered it is off, like a missing flag */
export const useRewardsV3Screen = (): boolean => useRewardsV3ScreenState() === 'on'
