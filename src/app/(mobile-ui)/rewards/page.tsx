'use client'

import Loading from '@/components/Global/Loading'
import { RewardsPage } from '@/features/rewards/RewardsPage'
import { RewardsV3Screen } from '@/features/rewards/v3/RewardsV3Screen'
import { useRewardsV3ScreenState } from '@/features/rewards/v3/useRewardsV3Screen'

const PointsPage = () => {
    const state = useRewardsV3ScreenState()
    // while the api answers, the screen's own loading state, so the old screen never flashes first
    if (state === 'loading') return <Loading variant="mascot" />
    // 'error' is a failed read for a user known to be on the new screen: its own load failure retries the request
    return state === 'off' ? <RewardsPage /> : <RewardsV3Screen />
}

export default PointsPage
