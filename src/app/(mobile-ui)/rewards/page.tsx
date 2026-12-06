'use client'

import { RewardsPage } from '@/features/rewards/RewardsPage'
import { RewardsV3Screen } from '@/features/rewards/v3/RewardsV3Screen'
import { useRewardsV3Screen } from '@/features/rewards/v3/useRewardsV3Screen'

const PointsPage = () => {
    return useRewardsV3Screen() ? <RewardsV3Screen /> : <RewardsPage />
}

export default PointsPage
