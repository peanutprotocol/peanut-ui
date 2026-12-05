import { run } from '@/features/attention/__tests__/legacy-manager.fixture'
import type { JourneyState } from '@/features/attention/types'
import type { Reward } from '@/services/rewards'
import { REWARDS_EXAMPLE, REWARDS_FIRST_FRIEND_REWARD } from '../__fixtures__/rewards'
import { hasFirstFriendReward } from '../firstFriendReward'

const friendReward = REWARDS_FIRST_FRIEND_REWARD.rewards[0]
const inState = (state: Reward['state']): Reward => ({ ...friendReward, state })
const settled: Partial<JourneyState> = {
    activated: true,
    onboarding: {
        verify: 'done',
        addMoneyDone: true,
        firstPaymentDone: true,
        firstPaymentRoute: 'card_qr',
        step: 'completed',
    },
}

describe('the reward that opens the invite prompt', () => {
    // every one of these states exists only after the fake-account screen passed
    it.each(['AVAILABLE', 'EXPIRING', 'SPENT', 'EXPIRED'] as const)('is the friend reward in state %s', (state) =>
        expect(hasFirstFriendReward([inState(state)])).toBe(true)
    )

    // GET /rewards carries no screened_at, so a LOCKED reward may be an unscreened farm
    it.each(['LOCKED', 'IN_REVIEW', 'FORFEITED'] as const)('is not a friend reward in state %s', (state) => {
        expect(hasFirstFriendReward([inState(state)])).toBe(false)
    })

    // reading: the prompt is for the invited friend; an inviter's own step rewards do not open it
    it('is not an inviter reward or a bounty', () => {
        expect(REWARDS_EXAMPLE.rewards.length).toBeGreaterThan(0)
        expect(hasFirstFriendReward(REWARDS_EXAMPLE.rewards)).toBe(false)
        expect(hasFirstFriendReward([])).toBe(false)
    })
})

describe('referral-invite ask', () => {
    it('interrupts once the reward exists', () => {
        expect(run({ ...settled, firstFriendReward: true }).interrupt).toBe('referral-invite')
    })

    it('stays quiet without it, and on a device whose state predates the field', () => {
        expect(run({ ...settled, firstFriendReward: false }).interrupt).toBeNull()
        expect(run(settled).interrupt).toBeNull()
    })

    it('waits while the rewards read loads', () => {
        const decision = run({ ...settled, firstFriendReward: null })
        expect(decision.interrupt).toBeNull()
        expect(decision.trace.verdicts['referral-invite']).toBe('unknown')
    })

    // a suspected farm is not asked to invite more while its reward is frozen; a release opens the prompt
    it('waits out a fake-account review, then opens once the reward is released', () => {
        const opens = (state: Reward['state']) =>
            run({ ...settled, firstFriendReward: hasFirstFriendReward([inState(state)]) }).interrupt
        expect(opens('LOCKED')).toBeNull()
        expect(opens('IN_REVIEW')).toBeNull()
        expect(opens('AVAILABLE')).toBe('referral-invite')
    })

    it('a dismissal or a share is final', () => {
        const answered = { 'referral-invite': { dismissedAt: '2026-10-01T00:00:00.000Z' } }
        expect(run({ ...settled, firstFriendReward: true }, {}, answered).interrupt).toBeNull()
    })

    it('never interrupts a second time in a session', () => {
        const decision = run({ ...settled, firstFriendReward: true }, { interruptsThisSession: ['push-home-fallback'] })
        expect(decision.interrupt).toBeNull()
    })
})
