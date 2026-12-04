/**
 * @jest-environment node
 *
 * the rewards-v3-invite-prompt capture opens the invite prompt on home on its first load.
 */
import { answer } from '../../../../scripts/screens/adapter'
import { decide } from '@/features/attention/decide'
import { ASKS } from '@/features/attention/registry'
import { applyServerRanking, asServerAttention } from '@/features/attention/serverAttention'
import { baseSession, state } from '@/features/attention/__tests__/legacy-manager.fixture'
import { hasFirstFriendReward } from '@/features/rewards/v3/firstFriendReward'
import { isRewardsV3Fixture } from '@/features/rewards/v3/useRewardsV3Screen'

const FIXTURE = 'rewards-v3-invite-prompt'

describe('referral invite prompt fixture', () => {
    it('turns the rewards v3 gate on and serves a friend reward', async () => {
        expect(isRewardsV3Fixture(FIXTURE)).toBe(true)
        const rewards = await (await answer(FIXTURE, '/rewards', 'GET')).json()
        expect(hasFirstFriendReward(rewards.rewards)).toBe(true)
    })

    it('opens the prompt over the to-do list on the first session', async () => {
        const server = asServerAttention(await (await answer(FIXTURE, '/users/me/attention', 'GET')).json())
        expect(server?.catalogueVersion).toBeDefined()
        const reward = state({ firstFriendReward: true })
        expect(decide(reward, applyServerRanking(ASKS, server), {}, { ...baseSession, count: 1 }).interrupt).toBe(
            'referral-invite'
        )
    })
})
