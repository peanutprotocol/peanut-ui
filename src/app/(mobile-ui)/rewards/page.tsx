'use client'

import Loading from '@/components/Global/Loading'
import { RewardsPage } from '@/features/rewards/RewardsPage'
import { RewardsV3Screen } from '@/features/rewards/v3/RewardsV3Screen'
import { useRewardsV3ScreenState } from '@/features/rewards/v3/useRewardsV3Screen'

const PointsPage = () => {
    const state = useRewardsV3ScreenState()
    // while PostHog answers, the screen's own loading state, so the old screen never flashes first
    if (state === 'loading') return <Loading variant="mascot" />
    return state === 'on' ? <RewardsV3Screen /> : <RewardsPage />
}

export default PointsPage
