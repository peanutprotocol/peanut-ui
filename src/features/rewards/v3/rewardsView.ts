import type { InvitedFriendStatus, RewardDisplayState, RewardReason, SpendBand } from '@/constants/api-enums.generated'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/wallet-token.consts'
import type { InvitedFriend, Reward, RewardsBalance } from '@/services/rewards'
import { printableUsdc } from '@/utils/balance.utils'
import { parseUnits } from 'viem'

// the pure view decisions of the referral v3 rewards screen; the components only translate and lay them out

/** one sentence of the balance card's second line, in the order the card reads them */
export type BalanceLinePart =
    | { key: 'onTheWay'; amountUsd: number }
    | { key: 'inReview'; amountUsd: number }
    | { key: 'expires'; amountUsd: number; at: string }

/**
 * what is on the way, what waits for review and what expires first; empty when none of them applies.
 * floored like the balance above it, so "$20 expires" never sits under "You have $19.99"
 */
export function balanceLine(balance: RewardsBalance): BalanceLinePart[] {
    const locked = spendableUsd(balance.lockedUsd)
    const inReview = spendableUsd(balance.inReviewUsd)
    const expiring = balance.nextExpiry ? spendableUsd(balance.nextExpiry.amountUsd) : 0
    const parts: BalanceLinePart[] = []
    if (locked > 0) parts.push({ key: 'onTheWay', amountUsd: locked })
    if (inReview > 0) parts.push({ key: 'inReview', amountUsd: inReview })
    if (balance.nextExpiry && expiring > 0)
        parts.push({ key: 'expires', amountUsd: expiring, at: balance.nextExpiry.expiresAt })
    return parts
}

/**
 * a spendable amount never shows more than the user can spend (design.md amounts): the usdc floor of
 * printableUsdc, read at usdc precision so float error (8.2 * 100 = 819.99…) cannot take a cent away
 */
export const spendableUsd = (usd: number): number =>
    Number(printableUsdc(parseUnits(usd.toFixed(PEANUT_WALLET_TOKEN_DECIMALS), PEANUT_WALLET_TOKEN_DECIMALS)))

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

/** the right side of a friend's row: the "Under review" badge while a reward from them is checked, else what they earned the inviter */
export const friendTrailing = (friend: Pick<InvitedFriend, 'inReview'>): 'underReview' | 'earned' =>
    friend.inReview ? 'underReview' : 'earned'

/** what is held for review from this friend, for the "Under review" sheet; floored like the balance line's "under review" */
export const friendInReviewUsd = (friendId: string, rewards: Reward[]): number =>
    spendableUsd(
        rewards
            .filter((reward) => reward.friendId === friendId && reward.state === 'IN_REVIEW')
            .reduce((sum, reward) => sum + reward.amountUsd, 0)
    )

export type RewardStateLabel =
    | { key: 'stateLocked' | 'stateAvailable' | 'underReview' | 'stateSpent' | 'stateExpired' | 'stateForfeited' }
    | { key: 'stateAvailableUntil' | 'stateExpiring'; at: string }

/** the state line of one reward in the history */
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

/** why a reward was given (decision 16), naming the friend when the reward came from one */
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
        // the v2 cutover moves old invite balances and airdrops here; existing labels fit, so no new copy
        LEGACY_REFERRAL: { key: 'reasonInviteNoFriend' },
        LEGACY_AIRDROP: { key: 'reasonApology' },
    }
    return byReason[reward.reason]
}

/** ios shows no dollars on rewards until the store allows it (guess, konrad q4) */
export const rewardsShowMoney = (isIOSNative: boolean, iosShowsMoney: boolean): boolean => !isIOSNative || iosShowsMoney

/** peanut stopped the offer by hand, from the api or from the config stand-in */
export const rewardsOfferStopped = (apiOfferStopped: boolean, configOfferStopped: boolean): boolean =>
    apiOfferStopped || configOfferStopped

/**
 * which facts a friend's row and sheet show besides status and the "Under review" badge. ios shows none
 * of them (q4, TASK-25403: nothing that ties money or points to invites); a stopped offer shows no step
 */
export const friendFacts = (showMoney: boolean, offerStopped: boolean) => ({
    spendBand: showMoney,
    nextStep: showMoney && !offerStopped,
    earned: showMoney,
})

/** a friend's second line: their status, then their next step when one is left and may show */
export const friendRowBody = (friend: Pick<InvitedFriend, 'status' | 'nextStep'>, showNextStep: boolean) => ({
    statusKey: friendStatusKey(friend.status),
    nextStep: showNextStep ? friend.nextStep : null,
})
