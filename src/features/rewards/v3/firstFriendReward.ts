import { REFERRAL_V3_INVITE_PROMPT_REASON, REFERRAL_V3_INVITE_PROMPT_SKIP_STATES } from '@/constants/referral-v3.consts'
import type { Reward } from '@/services/rewards'

/** whether the user holds the reward that opens the invite prompt: their own first-spend reward as an invited friend */
export function hasFirstFriendReward(rewards: readonly Reward[]): boolean {
    return rewards.some(
        (reward) =>
            reward.reason === REFERRAL_V3_INVITE_PROMPT_REASON &&
            !REFERRAL_V3_INVITE_PROMPT_SKIP_STATES.includes(reward.state)
    )
}
