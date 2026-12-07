'use client'

import { RewardsPage } from '@/features/rewards/RewardsPage'
import { RewardsFriendsScreen } from '@/features/rewards/v3/RewardsFriendsScreen'
import { useRewardsV3Screen } from '@/features/rewards/v3/useRewardsV3Screen'

// behind the same gate as /rewards; with it off this route shows today's rewards, as /rewards does
const RewardsFriendsPage = () => {
    return useRewardsV3Screen() ? <RewardsFriendsScreen /> : <RewardsPage />
}

export default RewardsFriendsPage
