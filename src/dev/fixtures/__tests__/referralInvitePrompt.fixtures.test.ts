/**
 * @jest-environment node
 *
 * the rewards-v3-invite-prompt capture opens the invite prompt on home on its first load.
 */
import { FIXTURES } from '../registry'
import { applyCatalogue, asCatalogue, CATALOGUE_VERSION } from '@/features/attention/catalogue'
import { decide } from '@/features/attention/decide'
import { ASKS } from '@/features/attention/registry'
import { baseSession, state } from '@/features/attention/__tests__/legacy-manager.fixture'
import { hasFirstFriendReward } from '@/features/rewards/v3/firstFriendReward'
import { isRewardsV3Fixture } from '@/features/rewards/v3/useRewardsV3Screen'

const FIXTURE = 'rewards-v3-invite-prompt'
const response = (key: string): any => FIXTURES[FIXTURE].responses?.[key]

describe('referral invite prompt fixture', () => {
    it('turns the rewards v3 gate on and serves a friend reward', () => {
        expect(isRewardsV3Fixture(FIXTURE)).toBe(true)
        expect(hasFirstFriendReward(response('GET /rewards').rewards)).toBe(true)
    })

    // reads the catalogue rows the way serverAttention does; importing serverAttention keeps jest from exiting
    it('opens the prompt over the to-do list on the first session', () => {
        const attention = response('GET /users/me/attention')
        expect(attention.catalogueVersion).toBe(CATALOGUE_VERSION)
        const catalogue = asCatalogue(attention.catalogue) ?? []
        const asks = ASKS.map((ask) => {
            const row = catalogue.find((entry) => entry.id === ask.id)
            return row ? applyCatalogue(ask, row) : ask
        })
        const reward = state({ firstFriendReward: true })
        expect(decide(reward, asks, {}, { ...baseSession, count: 1 }).interrupt).toBe('referral-invite')
    })
})
