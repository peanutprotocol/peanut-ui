'use client'

import Loading from '@/components/Global/Loading'
import { RewardsPage } from '@/features/rewards/RewardsPage'
import { RewardsCircleScreen } from '@/features/rewards/v3/RewardsCircleScreen'
import { useRewardsV3ScreenState } from '@/features/rewards/v3/useRewardsV3Screen'

// behind the same gate as /rewards and /rewards/friends; with it off this route shows today's rewards
const RewardsCirclePage = () => {
    const state = useRewardsV3ScreenState()
    if (state === 'loading') return <Loading variant="mascot" />
    return state === 'off' ? <RewardsPage /> : <RewardsCircleScreen />
}

export default RewardsCirclePage
