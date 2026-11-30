import type { InvitedFriendStatus, RewardDisplayState, RewardReason, SpendBand } from '@/constants/api-enums.generated'
import type { InvitedFriend, Reward, RewardsBalance } from '@/services/rewards'

// the pure view decisions of the referral v3 rewards screen; the components only translate and lay them out

/** One sentence of the balance card's second line, in the order the card reads them. */
export type BalanceLinePart =
    | { key: 'onTheWay'; amountUsd: number }
    | { key: 'inReview'; amountUsd: number }
    | { key: 'expires'; amountUsd: number; at: string }

/** What is on the way, what waits for review and what expires first. Empty when none of them applies. */
export function balanceLine(balance: RewardsBalance): BalanceLinePart[] {
    const parts: BalanceLinePart[] = []
    if (balance.lockedUsd > 0) parts.push({ key: 'onTheWay', amountUsd: balance.lockedUsd })
    if (balance.inReviewUsd > 0) parts.push({ key: 'inReview', amountUsd: balance.inReviewUsd })
    if (balance.nextExpiry && balance.nextExpiry.amountUsd > 0)
        parts.push({ key: 'expires', amountUsd: balance.nextExpiry.amountUsd, at: balance.nextExpiry.expiresAt })
    return parts
}

/** A spendable balance never shows more than the user can spend (design.md amounts). */
export const spendableUsd = (usd: number): number => Math.floor(usd * 100) / 100

const SPEND_BAND_KEYS: Record<SpendBand, 'spendUnder100' | 'spend100To10k' | 'spend10kPlus'> = {
    UNDER_100: 'spendUnder100',
    FROM_100_TO_10K: 'spend100To10k',
    FROM_10K: 'spend10kPlus',
}
export const spendBandKey = (band: SpendBand) => SPEND_BAND_KEYS[band]

const FRIEND_STATUS_KEYS: Record<InvitedFriendStatus, 'statusSignedUp' | 'statusActive' | 'statusDormant'> = {
    SIGNED_UP: 'statusSignedUp',
    ACTIVE: 'statusActive',
    DORMANT: 'statusDormant',
}
export const friendStatusKey = (status: InvitedFriendStatus) => FRIEND_STATUS_KEYS[status]

/** The right side of a friend's row: the "Under review" badge while a Reward from them is checked, else what they earned the inviter. */
export const friendTrailing = (friend: Pick<InvitedFriend, 'inReview'>): 'underReview' | 'earned' =>
    friend.inReview ? 'underReview' : 'earned'

/** What is held for review from this friend, for the "Under review" sheet. */
export const friendInReviewUsd = (friendId: string, rewards: Reward[]): number =>
    rewards
        .filter((reward) => reward.friendId === friendId && reward.state === 'IN_REVIEW')
        .reduce((sum, reward) => sum + reward.amountUsd, 0)

export type RewardStateLabel =
    | { key: 'stateLocked' | 'stateAvailable' | 'underReview' | 'stateSpent' | 'stateExpired' | 'stateForfeited' }
    | { key: 'stateAvailableUntil' | 'stateExpiring'; at: string }

/** The state line of one Reward in the history. */
export function rewardStateLabel(reward: Pick<Reward, 'state' | 'expiresAt'>): RewardStateLabel {
    const byState: Record<RewardDisplayState, RewardStateLabel> = {
        LOCKED: { key: 'stateLocked' },
        AVAILABLE: reward.expiresAt ? { key: 'stateAvailableUntil', at: reward.expiresAt } : { key: 'stateAvailable' },
        EXPIRING: reward.expiresAt ? { key: 'stateExpiring', at: reward.expiresAt } : { key: 'stateAvailable' },
        IN_REVIEW: { key: 'underReview' },
        SPENT: { key: 'stateSpent' },
        EXPIRED: { key: 'stateExpired' },
        FORFEITED: { key: 'stateForfeited' },
    }
    return byState[reward.state]
}

export type RewardReasonLabel =
    | { key: 'reasonInvite'; handle: string }
    | { key: 'reasonInviteNoFriend' | 'reasonFriend' | 'reasonBugBounty' | 'reasonApology' | 'reasonWinBack' }

/** Why a Reward was given (decision 16), naming the friend when the Reward came from one. */
export function rewardReasonLabel(
    reward: Pick<Reward, 'reason' | 'friendId'>,
    friends: Pick<InvitedFriend, 'id' | 'handle'>[]
): RewardReasonLabel {
    const handle = friends.find((friend) => friend.id === reward.friendId)?.handle
    const byReason: Record<RewardReason, RewardReasonLabel> = {
        REFERRAL_INVITER: handle ? { key: 'reasonInvite', handle } : { key: 'reasonInviteNoFriend' },
        REFERRAL_FRIEND: { key: 'reasonFriend' },
        BUG_BOUNTY: { key: 'reasonBugBounty' },
        APOLOGY: { key: 'reasonApology' },
        WIN_BACK: { key: 'reasonWinBack' },
    }
    return byReason[reward.reason]
}

/** A friend's second line: their status, then their next step when one is left. */
export const friendRowBody = (friend: Pick<InvitedFriend, 'status' | 'nextStep'>) => ({
    statusKey: friendStatusKey(friend.status),
    nextStep: friend.nextStep,
})

/** iOS shows no dollars on Rewards until the store allows it (guess, konrad q4). */
export const rewardsShowMoney = (isIOSNative: boolean, iosShowsMoney: boolean): boolean => !isIOSNative || iosShowsMoney
