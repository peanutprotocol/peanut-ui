import { apiErrorFromResponse } from '@/services/api-error'
import { apiFetch } from '@/utils/api-fetch'
import type { paths } from '@/types/api.generated'

export type RewardsResponse = paths['/rewards']['get']['responses'][200]['content']['application/json']
export type RewardsBalance = RewardsResponse['balance']
export type Reward = RewardsResponse['rewards'][number]
export type InvitedFriend = RewardsResponse['friends'][number]

/** the inviter's rewards: balance, each reward, the friends they invited and the running season */
export async function getRewards(): Promise<RewardsResponse> {
    const response = await apiFetch('/rewards', { method: 'GET' })
    if (!response.ok) throw await apiErrorFromResponse(response, 'Could not load rewards')
    return (await response.json()) as RewardsResponse
}
