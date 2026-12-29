import type { paths } from '@/types/api.generated'
import { decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'

type BaseRewardsResponse = paths['/rewards']['get']['responses'][200]['content']['application/json']

// backwards-compatible optional fields served by the paired backend PR; older apis omit them
export type FriendEligibility =
    | 'ELIGIBLE'
    | 'ALL_STEPS_DONE'
    | 'PRE_SEASON_PASSED'
    | 'UNSUPPORTED_REGION'
    | 'PAID_FRIEND_LIMIT'
    | 'SPEND_WINDOW_CLOSED'
    | 'NOT_ELIGIBLE'

export type FriendOfferState = 'IN_PROGRESS' | 'LOCKED' | 'IN_REVIEW'

export interface MyFriendOffer {
    inviterHandle: string
    spentUsd: number
    targetUsd: number
    rewardUsd: number
    spendEndDate: string
    state: FriendOfferState
    unlocksAt: string | null
}

/** What Home's friend offer card draws. The inviter's handle is not drawn, so it never reaches the device. */
export type HomeFriendOffer = Omit<MyFriendOffer, 'inviterHandle'>

export interface PendingFriendStep {
    spendUsd: number
    inviterRewardUsd: number
}

export type InvitedFriend = BaseRewardsResponse['friends'][number] & {
    eligibility?: FriendEligibility
    pendingSteps?: PendingFriendStep[]
}

export type RewardsSeason = NonNullable<BaseRewardsResponse['season']> & {
    startDate?: string
}

export type RewardsResponse = Omit<BaseRewardsResponse, 'friends' | 'season'> & {
    friends: InvitedFriend[]
    season: RewardsSeason | null
    myFriendOffer?: MyFriendOffer | null
}
export type RewardsBalance = RewardsResponse['balance']
export type Reward = RewardsResponse['rewards'][number]
export type RewardPayback = RewardsResponse['paybacks'][number]

const REWARDS_DECODER = openApiDecoder('GET /rewards')

/** the inviter's rewards: balance, each reward, the friends they invited, the running season and the payments paid back */
export async function getRewards(): Promise<RewardsResponse> {
    const response = await apiFetch('/rewards', { method: 'GET' })
    return decodeApiResponseOrThrow(response, REWARDS_DECODER, {
        route: '/rewards',
        method: 'GET',
        fallbackMessage: 'Could not load rewards',
    })
}
