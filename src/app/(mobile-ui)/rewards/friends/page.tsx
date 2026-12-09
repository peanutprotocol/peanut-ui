'use client'

import Loading from '@/components/Global/Loading'
import { RewardsPage } from '@/features/rewards/RewardsPage'
import { RewardsFriendsScreen } from '@/features/rewards/v3/RewardsFriendsScreen'
import { useRewardsV3ScreenState } from '@/features/rewards/v3/useRewardsV3Screen'

// behind the same gate as /rewards; with it off this route shows today's rewards, as /rewards does
const RewardsFriendsPage = () => {
    const state = useRewardsV3ScreenState()
    if (state === 'loading') return <Loading variant="mascot" />
    return state === 'off' ? <RewardsPage /> : <RewardsFriendsScreen />
}

export default RewardsFriendsPage
