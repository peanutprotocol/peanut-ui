import type { paths } from '@/types/api.generated'
import { type ApiDecoder, decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'

export type RewardsResponse = paths['/rewards']['get']['responses'][200]['content']['application/json']
export type RewardsBalance = RewardsResponse['balance']
export type Reward = RewardsResponse['rewards'][number]
export type InvitedFriend = RewardsResponse['friends'][number]
export type RewardPayback = RewardsResponse['paybacks'][number]

const OPENAPI_REWARDS_DECODER = openApiDecoder('GET /rewards')

// the ui may ship before the api that sends paybacks (TASK-25308): an answer without them has paid nothing back
const REWARDS_DECODER: ApiDecoder<RewardsResponse> = {
    name: OPENAPI_REWARDS_DECODER.name,
    decode: (body) =>
        OPENAPI_REWARDS_DECODER.decode(
            body && typeof body === 'object' && !Array.isArray(body) && !('paybacks' in body)
                ? { ...body, paybacks: [] }
                : body
        ),
}

/** the inviter's rewards: balance, each reward, the friends they invited, the running season and the payments paid back */
export async function getRewards(): Promise<RewardsResponse> {
    const response = await apiFetch('/rewards', { method: 'GET' })
    return decodeApiResponseOrThrow(response, REWARDS_DECODER, {
        route: '/rewards',
        method: 'GET',
        fallbackMessage: 'Could not load rewards',
    })
}
