import { RewardDisplayState } from '@/constants/api-enums.generated'
import type { InvitedFriendStatus, RewardReason, SpendBand } from '@/constants/api-enums.generated'
import { REFERRAL_V3_SIGNUP_FROM } from '@/constants/referral-v3.consts'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/wallet-token.consts'
import type {
    FriendEligibility,
    InvitedFriend,
    MyFriendOffer,
    PendingFriendStep,
    Reward,
    RewardPayback,
    RewardsBalance,
    RewardsResponse,
    RewardsSeason,
} from '@/services/rewards'
import { printableUsdc } from '@/utils/balance.utils'
import { parseUnits } from 'viem'

const DAY_MS = 24 * 60 * 60 * 1000
// local calendar day index so "tomorrow" and local dates agree for viewers outside UTC (e.g. LatAm evenings)
const localDayIndex = (ms: number): number => {
    const d = new Date(ms)
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)
}

/** the season start date; falls back to the season-1 start constant when an older api omits it */
export const seasonStartDate = (season: Pick<RewardsSeason, 'startDate'>): string =>
    season.startDate ?? REFERRAL_V3_SIGNUP_FROM

/** a friend's eligibility for this season; inferred from nextStep / allStepsDone when an older api omits it */
export function friendEligibility(
    friend: Pick<InvitedFriend, 'eligibility' | 'nextStep' | 'allStepsDone'>
): FriendEligibility {
    if (friend.eligibility) return friend.eligibility
    if (friend.nextStep) return 'ELIGIBLE'
    if (friend.allStepsDone) return 'ALL_STEPS_DONE'
    return 'NOT_ELIGIBLE'
}

export type UnlockTiming = { kind: 'tomorrow' } | { kind: 'day'; at: string } | { kind: 'soon' }

/** when a locked reward unlocks relative to now: tomorrow, a later calendar day, or soon */
export function unlockTiming(unlocksAt: string | null | undefined, nowMs: number): UnlockTiming {
    if (!unlocksAt) return { kind: 'soon' }
    const targetMs = Date.parse(unlocksAt)
    if (!Number.isFinite(targetMs)) return { kind: 'soon' }
    const dayDiff = localDayIndex(targetMs) - localDayIndex(nowMs)
    if (dayDiff === 1) return { kind: 'tomorrow' }
    if (dayDiff > 1) return { kind: 'day', at: unlocksAt }
    return { kind: 'soon' }
}

export type EarnedSoFarSubtitle =
    | { key: 'earnedUnlocksTomorrow'; amountUsd: number }
    | { key: 'earnedUnlocksDay'; amountUsd: number; at: string }
    | { key: 'earnedUnlockingSoon'; amountUsd: number }
    | { key: 'earnedPendingReview'; amountUsd: number }

/** subtitle under "Earned so far" when locked or in-review rewards are waiting */
export function earnedSoFarSubtitle(
    balance: Pick<RewardsBalance, 'lockedUsd' | 'inReviewUsd'>,
    rewards: Pick<Reward, 'state' | 'unlocksAt'>[],
    nowMs: number
): EarnedSoFarSubtitle | null {
    const lockedUsd = spendableUsd(balance.lockedUsd)
    if (lockedUsd > 0) {
        const locked = rewards.filter((reward) => reward.state === RewardDisplayState.LOCKED)
        const days = new Set(
            locked
                .map((reward) => Date.parse(reward.unlocksAt))
                .filter(Number.isFinite)
                .map(localDayIndex)
        )
        if (days.size === 1) {
            const first = locked.find((reward) => Number.isFinite(Date.parse(reward.unlocksAt)))
            const timing = unlockTiming(first?.unlocksAt, nowMs)
            if (timing.kind === 'tomorrow') return { key: 'earnedUnlocksTomorrow', amountUsd: lockedUsd }
            if (timing.kind === 'day') return { key: 'earnedUnlocksDay', amountUsd: lockedUsd, at: timing.at }
        }
        return { key: 'earnedUnlockingSoon', amountUsd: lockedUsd }
    }
    const inReviewUsd = spendableUsd(balance.inReviewUsd)
    if (inReviewUsd > 0) return { key: 'earnedPendingReview', amountUsd: inReviewUsd }
    return null
}

// the pure view decisions of the referral v3 rewards screen; the components only translate and lay them out

/** the balance card's expiry line: the amount that expires first and when; null when nothing expires */
export function balanceExpiry(balance: RewardsBalance): { amountUsd: number; at: string } | null {
    if (!balance.nextExpiry) return null
    // floored like the balance above it, so "$20 expires" never sits under "You have $19.99"
    const amountUsd = spendableUsd(balance.nextExpiry.amountUsd)
    return amountUsd > 0 ? { amountUsd, at: balance.nextExpiry.expiresAt } : null
}

/**
 * a spendable amount never shows more than the user can spend (design.md amounts): the usdc floor of
 * printableUsdc, read at usdc precision so float error (8.2 * 100 = 819.99…) cannot take a cent away
 */
export const spendableUsd = (usd: number): number =>
    Number(printableUsdc(parseUnits(usd.toFixed(PEANUT_WALLET_TOKEN_DECIMALS), PEANUT_WALLET_TOKEN_DECIMALS)))

/**
 * the headline: what the user can spend now. the balance plus the balance not moved into it yet
 * (legacyPendingUsd reads 0 once the user's balance moved, so the same dollars never count twice)
 */
export const rewardsSpendUsd = (data: Pick<RewardsResponse, 'balance' | 'legacyPendingUsd'>): number =>
    spendableUsd(data.balance.availableUsd + (data.legacyPendingUsd ?? 0))

/** home's "rewards waiting" card counts the new balance for a user on the new screen, else what the old screen shows */
export const rewardsWaitingUsd = (
    rewards: Pick<RewardsResponse, 'balance' | 'legacyPendingUsd'> | undefined,
    newScreen: boolean,
    oldPendingUsd: number | undefined
): number | undefined => (newScreen && rewards ? rewardsSpendUsd(rewards) : oldPendingUsd)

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

// the api's friends[].earnedUsd counts every state but FORFEITED, waiting ones included; the sheet splits it by
// state so a locked reward reads "On the way" there as it does in the history (round 6 F2)
const EARNED_STATES: ReadonlySet<RewardDisplayState> = new Set([
    RewardDisplayState.AVAILABLE,
    RewardDisplayState.EXPIRING,
    RewardDisplayState.SPENT,
    RewardDisplayState.EXPIRED,
])

export type FriendRewardTotals = { earnedUsd: number; onTheWayUsd: number; inReviewUsd: number }

/** what one friend brought the inviter, by state: unlocked (earned), locked and held; optionally scoped to one season */
export function friendRewardTotals(friendId: string, rewards: Reward[], seasonId?: string): FriendRewardTotals {
    const matchFriend = (reward: Reward) =>
        reward.friendId === friendId && (seasonId === undefined || reward.seasonId === seasonId)
    const sum = (match: (state: RewardDisplayState) => boolean) =>
        spendableUsd(
            rewards
                .filter((reward) => matchFriend(reward) && match(reward.state))
                .reduce((total, reward) => total + reward.amountUsd, 0)
        )
    return {
        earnedUsd: sum((state) => EARNED_STATES.has(state)),
        onTheWayUsd: sum((state) => state === RewardDisplayState.LOCKED),
        inReviewUsd: sum((state) => state === RewardDisplayState.IN_REVIEW),
    }
}

/** the one status badge of a reward in the history: its word and its design.md badge colour */
export type RewardBadge = {
    status: 'neutral' | 'processing' | 'pending' | 'completed' | 'failed'
    key:
        | 'stateLocked'
        | 'statePending'
        | 'stateAvailable'
        | 'statePartlySpent'
        | 'stateSpent'
        | 'stateExpired'
        | 'stateForfeited'
        | 'stateExpiringSoon'
        | 'statePartlyExpired'
        | 'stateSpentAndExpired'
        | 'stateNotMovedYet'
}

// locked rewards wear the yellow pending badge; spent and expired stay neutral
const REWARD_BADGES: Record<RewardDisplayState, RewardBadge> = {
    LOCKED: { status: 'pending', key: 'stateLocked' },
    IN_REVIEW: { status: 'processing', key: 'statePending' },
    AVAILABLE: { status: 'completed', key: 'stateAvailable' },
    // a date is not a status (design.md badges): the expiry shows under the amount, not in the badge
    EXPIRING: { status: 'completed', key: 'stateAvailable' },
    SPENT: { status: 'neutral', key: 'stateSpent' },
    EXPIRED: { status: 'neutral', key: 'stateExpired' },
    FORFEITED: { status: 'failed', key: 'stateForfeited' },
}
// "Partly spent" wears the green of "Available": what is left of the reward is still money to spend
const PARTLY_SPENT: RewardBadge = { status: 'completed', key: 'statePartlySpent' }
export const rewardBadge = (state: RewardDisplayState, partlySpent = false): RewardBadge =>
    partlySpent ? PARTLY_SPENT : REWARD_BADGES[state]

/** what a tap on a history row opens: the waiting states explain the steps, a refusal says why */
export function rewardExplainer(state: RewardDisplayState): 'howItWorks' | 'notApproved' | null {
    if (state === 'LOCKED' || state === 'IN_REVIEW') return 'howItWorks'
    if (state === 'FORFEITED') return 'notApproved'
    return null
}

export type RewardReasonLabel =
    | { key: 'reasonInvite'; handle: string }
    | {
          key:
              | 'reasonInviteNoFriend'
              | 'reasonFriend'
              | 'reasonBugBounty'
              | 'reasonApology'
              | 'reasonWinBack'
              | 'earnedLastSeason'
      }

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
        // the cutover moves invite balances and airdrops here; the history folds both into "Earned last season"
        LEGACY_REFERRAL: { key: 'earnedLastSeason' },
        LEGACY_AIRDROP: { key: 'earnedLastSeason' },
    }
    return byReason[reward.reason]
}

/** one row of the rewards history: why, its one badge and the amount earned */
export interface RewardHistoryRow {
    kind: 'reward'
    id: string
    reason: RewardReasonLabel
    state: RewardDisplayState
    amountUsd: number
    /** what the review took back from a refused reward; its amountUsd is only what was paid back before */
    refusedUsd: number
    /** part of it is spent and the rest can still be spent */
    partlySpent: boolean
    /** when what is left can no longer be spent; null when nothing is left to spend or it never expires */
    expiresAt: string | null
    /** when a locked reward unlocks; null for every other state */
    unlocksAt: string | null
}

/** a card or QR payment Rewards paid back, in the same history; its id is the payment's history entry id */
export interface PaybackHistoryRow {
    kind: 'payback'
    id: string
    paymentKind: RewardPayback['paymentKind']
    state: RewardPayback['state']
    amountUsd: number
}

export type RewardsHistoryRow = RewardHistoryRow | PaybackHistoryRow

/** the receipt of the payment a payback row stands for */
export const paybackReceiptPath = (row: Pick<PaybackHistoryRow, 'id' | 'paymentKind'>): string =>
    `/receipt/${encodeURIComponent(row.id)}?kind=${row.paymentKind}`

/** rewards lists this many friends, in the api's order (active first); "See all" opens the people invited page */
export const REWARDS_FRIENDS_PREVIEW = 3

// a payback still on its way waits like a reward that has not unlocked
const isWaiting = (row: RewardsHistoryRow) =>
    row.kind === 'reward' ? row.state === 'LOCKED' || row.state === 'IN_REVIEW' : row.state === 'PENDING'
// whole cents, so 8.4 + 4 reads 12.4 and not 12.400000000000002
const cents = (usd: number) => Math.round(usd * 100) / 100
const isLegacy = (reason: RewardReason) => reason === 'LEGACY_REFERRAL' || reason === 'LEGACY_AIRDROP'
const isUsable = (state: RewardDisplayState) => state === 'AVAILABLE' || state === 'EXPIRING'

/**
 * the rewards history: each reward and each payment Rewards paid back, waiting rows first, then the latest
 * (a reward by when it was earned, a payback by its date). the moved lots are not rows here: the user knew
 * them as last season's balance, so earnedLastSeasonRow folds them into its one row
 */
export function rewardHistoryRows(
    rewards: Pick<
        Reward,
        'id' | 'state' | 'reason' | 'friendId' | 'amountUsd' | 'spentUsd' | 'earnedAt' | 'unlocksAt' | 'expiresAt'
    >[],
    friends: Pick<InvitedFriend, 'id' | 'handle'>[],
    paybacks: RewardPayback[]
): RewardsHistoryRow[] {
    const rows: (RewardsHistoryRow & { earnedAt: string })[] = paybacks.map(
        ({ paymentId, paymentKind, state, amountUsd, at }) => ({
            kind: 'payback',
            id: paymentId,
            paymentKind,
            state,
            amountUsd,
            earnedAt: at,
        })
    )
    for (const lot of rewards) {
        if (isLegacy(lot.reason)) continue
        // a refused reward keeps only what was already paid back from it: that part stays in "Earned so far",
        // so the row shows it and the rows still add up. nothing paid back reads $0, so the user still sees
        // the refusal (Kush, 9 dec 2026)
        const refused = lot.state === 'FORFEITED'
        const usable = isUsable(lot.state)
        rows.push({
            kind: 'reward',
            id: lot.id,
            state: lot.state,
            amountUsd: refused ? lot.spentUsd : lot.amountUsd,
            refusedUsd: refused ? cents(lot.amountUsd - lot.spentUsd) : 0,
            partlySpent: usable && lot.spentUsd > 0 && lot.spentUsd < lot.amountUsd,
            expiresAt: usable ? lot.expiresAt : null,
            unlocksAt: lot.state === 'LOCKED' ? lot.unlocksAt : null,
            earnedAt: lot.earnedAt,
            reason: rewardReasonLabel(lot, friends),
        })
    }
    return rows
        .sort(
            (a, b) =>
                Number(isWaiting(b)) - Number(isWaiting(a)) ||
                (a.earnedAt < b.earnedAt ? 1 : a.earnedAt > b.earnedAt ? -1 : 0)
        )
        .map(({ earnedAt: _earnedAt, ...row }) => row)
}

/**
 * the secondary text on the right of the last season row, or none when the badge says it all. money left is two
 * segments, "$X left" and "expires <day>": the total left and the first day any of it expires (no "from")
 */
export type LastSeasonLine =
    | { key: 'left'; amountUsd: number; at: string | null }
    | { key: 'amountExpired'; amountUsd: number }
    | { key: 'amountMovesSoon'; amountUsd: number }

/** the history's last row, "Last season", and the breakdown its tap opens */
export interface LastSeasonRow {
    /** everything earned before the cutover plus the moved lots, so the history adds up to "Earned so far" */
    amountUsd: number
    /** null: earned, but nothing moved and nothing waits to move. the row keeps an invisible badge for its height */
    badge: RewardBadge | null
    line: LastSeasonLine | null
    breakdown: {
        paidOutBeforeUsd: number
        spentUsd: number
        expiredUsd: number
        leftUsd: number
        /** what is left, by the day it expires, the first day first */
        lastDays: { amountUsd: number; at: string }[]
    }
}

/**
 * the history's last row: what was earned before the user's cutover plus the balance the cutover moved into
 * Rewards (Kush's spec, 11 dec 2026). money paid out before the move counts as spent. the badge, by priority:
 * money left: expiring soon, partly spent, partly expired, available; nothing left: spent and expired, spent,
 * expired; no lots: not moved yet while an old balance waits, else none. null when there is nothing to show
 */
export function earnedLastSeasonRow(
    data: Pick<RewardsResponse, 'earnedBeforeUsd' | 'legacyPendingUsd'> & {
        rewards: Pick<Reward, 'state' | 'reason' | 'amountUsd' | 'spentUsd' | 'expiresAt'>[]
    }
): LastSeasonRow | null {
    const lots = data.rewards.filter((lot) => isLegacy(lot.reason))
    // a refused lot counts only what was paid back from it, like every refused reward
    const amountUsd = cents(
        lots.reduce(
            (sum, lot) => sum + (lot.state === 'FORFEITED' ? lot.spentUsd : lot.amountUsd),
            data.earnedBeforeUsd
        )
    )
    if (amountUsd <= 0) return null

    const usable = lots.filter((lot) => isUsable(lot.state) && lot.amountUsd > lot.spentUsd)
    const spentUsd = cents(lots.reduce((sum, lot) => sum + (lot.state === 'SPENT' ? lot.amountUsd : lot.spentUsd), 0))
    const expiredUsd = cents(
        lots.reduce((sum, lot) => sum + (lot.state === 'EXPIRED' ? lot.amountUsd - lot.spentUsd : 0), 0)
    )
    const byDay = new Map<string, number>()
    for (const lot of usable) {
        if (lot.expiresAt) byDay.set(lot.expiresAt, (byDay.get(lot.expiresAt) ?? 0) + lot.amountUsd - lot.spentUsd)
    }
    // floored like the balance: a left amount never shows more than the user can spend
    const lastDays = [...byDay]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([at, usd]) => ({ amountUsd: spendableUsd(usd), at }))
    // before the move the api counts the old balance still waiting in earnedBeforeUsd: it was not paid out,
    // and the headline already counts it as money to spend (rewardsSpendUsd), so it is left here too
    const pendingUsd = data.legacyPendingUsd ?? 0
    const paidOutBeforeUsd = cents(Math.max(0, data.earnedBeforeUsd - pendingUsd))
    const leftUsd = spendableUsd(usable.reduce((sum, lot) => sum + lot.amountUsd - lot.spentUsd, 0) + pendingUsd)
    const spentAny = spentUsd > 0 || paidOutBeforeUsd > 0
    const expiredAny = expiredUsd > 0

    let badge: RewardBadge | null = null
    let line: LastSeasonLine | null = null
    if (lots.length === 0) {
        if (pendingUsd > 0) {
            badge = { status: 'processing', key: 'stateNotMovedYet' }
            line = { key: 'amountMovesSoon', amountUsd: spendableUsd(pendingUsd) }
        }
    } else if (leftUsd > 0) {
        // the expiring badge lives only on this row: the normal rows keep "Available" and their date
        if (usable.some((lot) => lot.state === 'EXPIRING')) badge = { status: 'pending', key: 'stateExpiringSoon' }
        else if (spentAny) badge = PARTLY_SPENT
        else if (expiredAny) badge = { status: 'completed', key: 'statePartlyExpired' }
        else badge = REWARD_BADGES.AVAILABLE
        // all that is left, with the first day any of it expires; the breakdown names each day
        line = { key: 'left', amountUsd: leftUsd, at: lastDays[0]?.at ?? null }
    } else if (spentAny && expiredAny) {
        badge = { status: 'neutral', key: 'stateSpentAndExpired' }
        line = { key: 'amountExpired', amountUsd: expiredUsd }
    } else if (spentAny) badge = REWARD_BADGES.SPENT
    else if (expiredAny) badge = REWARD_BADGES.EXPIRED

    return {
        amountUsd,
        badge,
        line,
        breakdown: { paidOutBeforeUsd, spentUsd, expiredUsd, leftUsd, lastDays },
    }
}

/** nobody invited, nothing to spend and nothing ever earned: the screen is only the balance card and the offer */
export const rewardsEmpty = (
    data: Pick<RewardsResponse, 'rewards' | 'friends' | 'balance' | 'legacyPendingUsd' | 'earnedSoFarUsd'>
): boolean =>
    data.rewards.length === 0 && data.friends.length === 0 && rewardsSpendUsd(data) === 0 && data.earnedSoFarUsd === 0

/** ios shows dollars like every platform (decided 9 dec, REFERRAL_V3_IOS_SHOWS_MONEY); false brings back the no-money screen */
export const rewardsShowMoney = (isIOSNative: boolean, iosShowsMoney: boolean): boolean => !isIOSNative || iosShowsMoney

/** peanut stopped the offer by hand, from the api or from the config stand-in */
export const rewardsOfferStopped = (apiOfferStopped: boolean, configOfferStopped: boolean): boolean =>
    apiOfferStopped || configOfferStopped

/**
 * which facts a friend's sheet shows besides activity and the "Pending" badge. ios shows none
 * of them (q4, TASK-25403: nothing that ties money or points to invites); a stopped offer shows no step
 */
export const friendFacts = (showMoney: boolean, offerStopped: boolean) => ({
    spendBand: showMoney,
    nextStep: showMoney && !offerStopped,
    earned: showMoney,
})

/** how far the ring on a friend's avatar reaches toward the next step, 0 to 1; 0 draws no ring */
export const friendRingProgress = (
    friend: Pick<InvitedFriend, 'nextStep'>,
    showMoney: boolean,
    offerStopped: boolean
): number => (friendFacts(showMoney, offerStopped).nextStep ? (friend.nextStep?.progress ?? 0) : 0)

// the circle is a bounded preview: each friend is an avatar on one ring, so it draws the first CIRCLE_MAX_FRIENDS
// friends (the newest, in api order) and up to CIRCLE_DOTS_PER_FRIEND blank circles each, which keeps every avatar
// clear of its neighbours at 375px. the list under it holds every friend and the friend sheet every exact count
export const CIRCLE_MAX_FRIENDS = 10
export const CIRCLE_DOTS_PER_FRIEND = 3

/** the user's place in the circle's 0-100 square */
export const CIRCLE_CENTRE = 50
const FRIEND_RADIUS = 28
const DOT_RADIUS = 44
const DOT_SPREAD_DEG = 20

/** friends the circle leaves out; when there are any, the screen says the circle shows the newest */
export const circleHiddenFriends = (friends: InvitedFriend[]): number =>
    Math.max(0, friends.length - CIRCLE_MAX_FRIENDS)

export type CirclePoint = { x: number; y: number }
export type CircleFriendNode = CirclePoint & { friend: InvitedFriend; dots: CirclePoint[] }

const circlePoint = (radius: number, deg: number): CirclePoint => {
    const rad = (deg * Math.PI) / 180
    // two decimals: positions are css percentages, and stable numbers keep the tests exact
    const round = (n: number) => Math.round(n * 100) / 100
    return { x: round(CIRCLE_CENTRE + radius * Math.cos(rad)), y: round(CIRCLE_CENTRE + radius * Math.sin(rad)) }
}

/**
 * "Your circle" (Konrad's mock, TASK-25297): each drawn friend evenly round the centre, and one blank circle per
 * person that friend invited (the api sends only invitedCount), fanned outward within the friend's own slice
 */
export function circleLayout(friends: InvitedFriend[]): CircleFriendNode[] {
    const drawn = friends.slice(0, CIRCLE_MAX_FRIENDS)
    const slice = 360 / Math.max(drawn.length, 1)
    return drawn.map((friend, i) => {
        const angle = -90 + slice * (i + 0.5)
        const count = Math.min(friend.invitedCount, CIRCLE_DOTS_PER_FRIEND)
        const step = Math.min(DOT_SPREAD_DEG, slice / (count + 1))
        const dots = Array.from({ length: count }, (_, j) =>
            circlePoint(DOT_RADIUS, angle + (j - (count - 1) / 2) * step)
        )
        return { friend, ...circlePoint(FRIEND_RADIUS, angle), dots }
    })
}

export type CircleBounds = { x: number; y: number; width: number; height: number }

/**
 * the part of the 0-100 square the circle uses: the centre, every friend and every blank circle. Your circle
 * sizes its card to this, so three friends do not sit in a card as tall as ten friends with their invitees.
 * at least one unit each way: one friend alone is a straight line, and a box needs a width
 */
export function circleBounds(nodes: CircleFriendNode[]): CircleBounds {
    const points = [{ x: CIRCLE_CENTRE, y: CIRCLE_CENTRE }, ...nodes.flatMap(({ x, y, dots }) => [{ x, y }, ...dots])]
    const xs = points.map((p) => p.x)
    const ys = points.map((p) => p.y)
    const [x, y] = [Math.min(...xs), Math.min(...ys)]
    return { x, y, width: Math.max(1, Math.max(...xs) - x), height: Math.max(1, Math.max(...ys) - y) }
}

/**
 * what the inviter earned from friends: their friend rewards that unlocked (available, spent or expired), as the
 * friend sheet counts "Earned", floored like the balance; a season id keeps only that season's rewards.
 * the api has no total for it, so it is summed from rewards[]
 */
export function earnedFromFriendsUsd(rewards: Reward[], seasonId?: string): number {
    return spendableUsd(
        rewards
            .filter(
                (reward) =>
                    reward.reason === 'REFERRAL_INVITER' &&
                    EARNED_STATES.has(reward.state) &&
                    (seasonId === undefined || reward.seasonId === seasonId)
            )
            .reduce((total, reward) => total + reward.amountUsd, 0)
    )
}

/** sum of API-reported pre-sweep pending step rewards for an invited friend */
const friendPendingLockedUsd = (
    friend: Pick<InvitedFriend, 'pendingSteps' | 'allStepsDone' | 'eligibility' | 'nextStep'>
): number => {
    if (friend.allStepsDone || friendEligibility(friend) === 'ALL_STEPS_DONE' || !friend.pendingSteps?.length) return 0
    return spendableUsd(friend.pendingSteps.reduce((total, step) => total + step.inviterRewardUsd, 0))
}

/**
 * smart sort for invited friend lists (no crm tabs):
 * 1) locked, pre-sweep pending, or in-review reward waiting, 2) active progress toward next step (highest first),
 * 3) eligible with next step (api order), 4) all steps done, 5) ineligible
 */
export function sortInvitedFriends(friends: InvitedFriend[], rewards: Reward[], seasonId?: string): InvitedFriend[] {
    const bucket = (friend: InvitedFriend): { rank: number; progress: number } => {
        const totals = friendRewardTotals(friend.id, rewards, seasonId)
        const pendingLockedUsd = friendPendingLockedUsd(friend)
        const eligibility = friendEligibility(friend)
        if (friend.inReview || totals.onTheWayUsd > 0 || totals.inReviewUsd > 0 || pendingLockedUsd > 0) {
            return { rank: 0, progress: 0 }
        }
        if (friend.nextStep && friend.nextStep.progress > 0) return { rank: 1, progress: friend.nextStep.progress }
        if (friend.nextStep || eligibility === 'ELIGIBLE') return { rank: 2, progress: 0 }
        if (friend.allStepsDone || eligibility === 'ALL_STEPS_DONE') return { rank: 3, progress: 0 }
        return { rank: 4, progress: 0 }
    }
    return friends
        .map((friend, index) => ({ friend, index, ...bucket(friend) }))
        .sort((a, b) => a.rank - b.rank || b.progress - a.progress || a.index - b.index)
        .map(({ friend }) => friend)
}

export type FriendRowDisplayLine =
    | { key: 'friendNext'; spendUsd: number; inviterRewardUsd: number }
    | { key: 'friendStepCompact'; spendUsd: number; inviterRewardUsd: number }
    | { key: 'friendAllStepsDone' }
    | { key: ReturnType<typeof friendStatusKey> }

export type FriendRowBadge =
    | { status: 'pending'; key: 'friendBadgeLocked'; amountUsd: number }
    | { status: 'processing'; key: 'statePending' }
    | { status: 'neutral'; key: 'statusSignedUp' }
    | { status: 'completed'; key: 'earnedAmount'; amountUsd: number }
    | { status: 'neutral'; key: 'friendBadgeNotEligible' }

/**
 * unified friend row body and trailing status badge, sized to fit 375px without truncation:
 * locked/pending and signed-up rows use compact step copy so the badge stays on one line
 */
export function friendRowDisplay(
    friend: Pick<InvitedFriend, 'status' | 'nextStep' | 'allStepsDone' | 'inReview' | 'eligibility' | 'pendingSteps'>,
    totals: FriendRewardTotals,
    showMoney: boolean,
    offerStopped: boolean
): { line: FriendRowDisplayLine; badge: FriendRowBadge | null } {
    if (!friendFacts(showMoney, offerStopped).nextStep) {
        return { line: { key: friendStatusKey(friend.status) }, badge: null }
    }
    const eligibility = friendEligibility(friend)
    const totalLockedUsd = spendableUsd(totals.onTheWayUsd + friendPendingLockedUsd(friend))
    const compactOrDone = (): FriendRowDisplayLine =>
        friend.nextStep
            ? {
                  key: 'friendStepCompact',
                  spendUsd: friend.nextStep.spendUsd,
                  inviterRewardUsd: friend.nextStep.inviterRewardUsd,
              }
            : friend.allStepsDone || eligibility === 'ALL_STEPS_DONE'
              ? { key: 'friendAllStepsDone' }
              : { key: friendStatusKey(friend.status) }

    if (friend.inReview || totals.inReviewUsd > 0) {
        return { line: compactOrDone(), badge: { status: 'processing', key: 'statePending' } }
    }
    if (totalLockedUsd > 0) {
        return {
            line: compactOrDone(),
            badge: { status: 'pending', key: 'friendBadgeLocked', amountUsd: totalLockedUsd },
        }
    }
    if (friend.nextStep) {
        if (friend.nextStep.progress > 0) {
            return {
                line: {
                    key: 'friendNext',
                    spendUsd: friend.nextStep.spendUsd,
                    inviterRewardUsd: friend.nextStep.inviterRewardUsd,
                },
                badge: null,
            }
        }
        if (friend.status === 'SIGNED_UP') {
            return {
                line: {
                    key: 'friendStepCompact',
                    spendUsd: friend.nextStep.spendUsd,
                    inviterRewardUsd: friend.nextStep.inviterRewardUsd,
                },
                badge: { status: 'neutral', key: 'statusSignedUp' },
            }
        }
        return {
            line: {
                key: 'friendNext',
                spendUsd: friend.nextStep.spendUsd,
                inviterRewardUsd: friend.nextStep.inviterRewardUsd,
            },
            badge: null,
        }
    }
    if (friend.allStepsDone || eligibility === 'ALL_STEPS_DONE') {
        return {
            line: { key: 'friendAllStepsDone' },
            badge:
                totals.earnedUsd > 0 ? { status: 'completed', key: 'earnedAmount', amountUsd: totals.earnedUsd } : null,
        }
    }
    return {
        line: { key: friendStatusKey(friend.status) },
        badge:
            totals.earnedUsd === 0 && eligibility !== 'ELIGIBLE'
                ? { status: 'neutral', key: 'friendBadgeNotEligible' }
                : null,
    }
}

const ACTIVE_SPEND_BAND_KEYS: Record<SpendBand, 'activeSpendUnder100' | 'activeSpend100To10k' | 'activeSpend10kPlus'> =
    {
        UNDER_100: 'activeSpendUnder100',
        FROM_100_TO_10K: 'activeSpend100To10k',
        FROM_10K: 'activeSpend10kPlus',
    }

/**
 * friend sheet top-row subtitle: a signed-up friend under $100 reads "Signed up" (never "Spent under $100");
 * an active friend pairs "Active" with their spend band
 */
export function friendSheetSubtitleKey(
    friend: Pick<InvitedFriend, 'status' | 'spendBand'>,
    showSpendBand: boolean
): ReturnType<typeof friendStatusKey> | ReturnType<typeof spendBandKey> | (typeof ACTIVE_SPEND_BAND_KEYS)[SpendBand] {
    if (!showSpendBand) return friendStatusKey(friend.status)
    if (friend.status === 'SIGNED_UP' && friend.spendBand === 'UNDER_100') return 'statusSignedUp'
    if (friend.status === 'ACTIVE') return ACTIVE_SPEND_BAND_KEYS[friend.spendBand]
    return spendBandKey(friend.spendBand)
}

export interface FriendSheetRewardRow {
    id: string
    amountUsd: number
    stepSpendUsd: number | null
    state: RewardDisplayState
    partlySpent: boolean
    unlocksAt: string | null
}

export interface FriendSheetModel {
    rewardRows: FriendSheetRewardRow[]
    /** api-backed steps crossed before the daily sweep creates the reward rows */
    pendingSteps: PendingFriendStep[]
    nextStep: InvitedFriend['nextStep']
    thenStep: { spendUsd: number; inviterRewardUsd: number } | null
    earnedSummaryUsd: number
    ineligible: Exclude<FriendEligibility, 'ELIGIBLE' | 'ALL_STEPS_DONE'> | null
    showShareOffer: boolean
    showUnderReviewCallout: boolean
    hasCard: boolean
}

/** pure view model for FriendSheet across eligible, locked, pre-sweep, in-review, done and ineligible states */
export function friendSheetModel(
    friend: InvitedFriend,
    rewards: Reward[],
    season: RewardsSeason | null,
    showMoney: boolean,
    offerStopped: boolean
): FriendSheetModel {
    const facts = friendFacts(showMoney, offerStopped)
    const seasonId = season?.id
    const totals = friendRewardTotals(friend.id, rewards, seasonId)
    const steps = season?.steps ?? []
    const nextStep = facts.nextStep ? friend.nextStep : null
    const eligibility = friendEligibility(friend)

    const rewardRows: FriendSheetRewardRow[] = []
    if (showMoney) {
        const matchedStepIndices = new Set<number>()
        const friendSeasonRewards = rewards
            .filter(
                (reward) =>
                    reward.friendId === friend.id &&
                    reward.reason === 'REFERRAL_INVITER' &&
                    reward.state !== RewardDisplayState.FORFEITED &&
                    (seasonId === undefined || reward.seasonId === seasonId)
            )
            .sort((a, b) => (a.earnedAt < b.earnedAt ? -1 : a.earnedAt > b.earnedAt ? 1 : 0))

        for (const reward of friendSeasonRewards) {
            const matchIdx = steps.findIndex(
                (step, idx) => !matchedStepIndices.has(idx) && step.inviterRewardUsd === reward.amountUsd
            )
            if (matchIdx >= 0) matchedStepIndices.add(matchIdx)
            const usable = isUsable(reward.state)
            rewardRows.push({
                id: reward.id,
                amountUsd: spendableUsd(reward.amountUsd),
                stepSpendUsd: matchIdx >= 0 ? steps[matchIdx].spendUsd : null,
                state: reward.state,
                partlySpent: usable && reward.spentUsd > 0 && reward.spentUsd < reward.amountUsd,
                unlocksAt: reward.state === RewardDisplayState.LOCKED ? reward.unlocksAt : null,
            })
        }
    }

    const firstStep = steps[0] ?? null
    // api-backed pre-sweep steps (never inferred from spendBand, which would misclassify pre-season spenders
    // or forfeited step-1 rewards); deduplicate any step that already has a reward row
    const pendingSteps: PendingFriendStep[] =
        showMoney && !offerStopped && eligibility !== 'ALL_STEPS_DONE' && !friend.allStepsDone
            ? (friend.pendingSteps ?? []).filter(
                  (step) => !rewardRows.some((row) => row.stepSpendUsd === step.spendUsd)
              )
            : []

    const thenStep = nextStep ? (steps.find((step) => step.spendUsd > nextStep.spendUsd) ?? null) : null
    const earnedSummaryUsd = facts.earned && friend.allStepsDone && totals.earnedUsd > 0 ? totals.earnedUsd : 0
    const showUnderReviewCallout = friend.inReview || (showMoney && totals.inReviewUsd > 0)

    const isIneligible =
        showMoney &&
        !offerStopped &&
        !nextStep &&
        !friend.allStepsDone &&
        rewardRows.length === 0 &&
        pendingSteps.length === 0 &&
        totals.earnedUsd === 0 &&
        totals.onTheWayUsd === 0 &&
        totals.inReviewUsd === 0

    let ineligible: FriendSheetModel['ineligible'] = null
    if (isIneligible) {
        ineligible = eligibility === 'ELIGIBLE' || eligibility === 'ALL_STEPS_DONE' ? 'NOT_ELIGIBLE' : eligibility
    }

    const showShareOffer =
        showMoney &&
        !offerStopped &&
        !!nextStep &&
        friend.spendBand === 'UNDER_100' &&
        pendingSteps.length === 0 &&
        totals.onTheWayUsd === 0 &&
        !friend.inReview &&
        totals.inReviewUsd === 0 &&
        !friend.allStepsDone &&
        (!firstStep || nextStep.spendUsd === firstStep.spendUsd)

    const hasCard = rewardRows.length > 0 || pendingSteps.length > 0 || !!nextStep || earnedSummaryUsd > 0

    return {
        rewardRows,
        pendingSteps,
        nextStep,
        thenStep,
        earnedSummaryUsd,
        ineligible,
        showShareOffer,
        showUnderReviewCallout,
        hasCard,
    }
}

export interface FriendOfferProgressView {
    spentUsd: number
    targetUsd: number
    remainingUsd: number
    percent: number
    timing: UnlockTiming | null
}

/** progress math shared by the friend-side $10 back card on Home and on /rewards */
export function friendOfferProgress(offer: MyFriendOffer, nowMs: number): FriendOfferProgressView {
    const spentUsd = spendableUsd(offer.spentUsd)
    const targetUsd = offer.targetUsd
    const remainingUsd = spendableUsd(Math.max(0, targetUsd - spentUsd))
    const percent =
        offer.state === 'IN_PROGRESS'
            ? targetUsd > 0
                ? Math.min(99, Math.max(0, Math.round((spentUsd / targetUsd) * 100)))
                : 0
            : 100
    const timing = offer.state === 'LOCKED' ? unlockTiming(offer.unlocksAt, nowMs) : null
    return { spentUsd, targetUsd, remainingUsd, percent, timing }
}
