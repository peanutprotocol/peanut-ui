import type { RewardsResponse } from '@/services/rewards'

// the contract's own example (peanut-api-ts src/routes/rewards/schema.ts REWARDS_RESPONSE_EXAMPLE):
// the screen in the proposal deck, as the api returns it on 15 dec 2026
const SAM = '00000000-0000-4000-8000-000000000201'
const MIA = '00000000-0000-4000-8000-000000000202'
const TOM = '00000000-0000-4000-8000-000000000203'
const BEN = '00000000-0000-4000-8000-000000000204'

// a user with no cutover yet gets the current time as the "Earned before" date (the fixtures' 15 dec 2026)
const NOW = '2026-12-15T12:00:00.000Z'
const CUTOVER_AT = '2026-12-01T12:00:00.000Z'

const reward = (
    n: number,
    state: RewardsResponse['rewards'][number]['state'],
    amountUsd: number,
    friendId: string | null,
    dates: { earnedAt: string; unlocksAt: string; expiresAt: string | null; closedAt: string | null },
    // what was paid back from it: all of a spent reward, nothing otherwise, unless the fixture says so
    spentUsd = state === 'SPENT' ? amountUsd : 0
): RewardsResponse['rewards'][number] => ({
    id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
    state,
    amountUsd,
    spentUsd,
    reason: friendId ? 'REFERRAL_INVITER' : 'BUG_BOUNTY',
    friendId,
    seasonId: friendId ? 'season-1' : null,
    ...dates,
})

export const REWARDS_EXAMPLE: RewardsResponse = {
    balance: {
        availableUsd: 30,
        lockedUsd: 30,
        inReviewUsd: 20,
        nextExpiry: { amountUsd: 20, expiresAt: '2027-03-05T12:00:00.000Z' },
    },
    rewards: [
        reward(1, 'IN_REVIEW', 20, MIA, {
            earnedAt: '2026-12-14T10:00:00.000Z',
            unlocksAt: '2026-12-17T10:00:00.000Z',
            expiresAt: null,
            closedAt: null,
        }),
        reward(2, 'LOCKED', 20, SAM, {
            earnedAt: '2026-12-13T09:00:00.000Z',
            unlocksAt: '2026-12-16T09:00:00.000Z',
            expiresAt: null,
            closedAt: null,
        }),
        reward(3, 'LOCKED', 10, MIA, {
            earnedAt: '2026-12-13T18:30:00.000Z',
            unlocksAt: '2026-12-16T18:30:00.000Z',
            expiresAt: null,
            closedAt: null,
        }),
        reward(4, 'AVAILABLE', 10, null, {
            earnedAt: '2026-12-10T15:00:00.000Z',
            unlocksAt: '2026-12-10T15:00:00.000Z',
            expiresAt: null,
            closedAt: null,
        }),
        reward(5, 'AVAILABLE', 20, BEN, {
            earnedAt: '2026-12-02T12:00:00.000Z',
            unlocksAt: '2026-12-05T12:00:00.000Z',
            expiresAt: '2027-03-05T12:00:00.000Z',
            closedAt: null,
        }),
        reward(6, 'SPENT', 1000, BEN, {
            earnedAt: '2026-12-08T08:00:00.000Z',
            unlocksAt: '2026-12-11T08:00:00.000Z',
            expiresAt: '2027-03-11T08:00:00.000Z',
            closedAt: '2026-12-12T20:15:00.000Z',
        }),
        reward(7, 'SPENT', 20, MIA, {
            earnedAt: '2026-12-03T11:00:00.000Z',
            unlocksAt: '2026-12-06T11:00:00.000Z',
            expiresAt: '2027-03-06T11:00:00.000Z',
            closedAt: '2026-12-09T13:40:00.000Z',
        }),
        reward(8, 'SPENT', 10, BEN, {
            earnedAt: '2026-12-01T16:00:00.000Z',
            unlocksAt: '2026-12-04T16:00:00.000Z',
            expiresAt: '2027-03-04T16:00:00.000Z',
            closedAt: '2026-12-07T09:30:00.000Z',
        }),
        reward(9, 'SPENT', 20, BEN, {
            earnedAt: '2026-11-30T19:00:00.000Z',
            unlocksAt: '2026-12-03T19:00:00.000Z',
            expiresAt: '2027-03-03T19:00:00.000Z',
            closedAt: '2026-12-04T10:00:00.000Z',
        }),
    ],
    friends: [
        {
            id: SAM,
            handle: 'sam',
            avatarKey: null,
            status: 'ACTIVE',
            spendBand: 'FROM_100_TO_10K',
            earnedUsd: 20,
            nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0.5 },
            allStepsDone: false,
            inReview: false,
            invitedCount: 2,
        },
        {
            id: MIA,
            handle: 'mia',
            avatarKey: null,
            status: 'ACTIVE',
            spendBand: 'FROM_100_TO_10K',
            earnedUsd: 20,
            nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0.3 },
            allStepsDone: false,
            inReview: true,
            invitedCount: 0,
        },
        {
            id: TOM,
            handle: 'tom',
            avatarKey: null,
            status: 'SIGNED_UP',
            spendBand: 'UNDER_100',
            earnedUsd: 0,
            nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0 },
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
        },
        {
            id: BEN,
            handle: 'ben',
            avatarKey: null,
            status: 'DORMANT',
            spendBand: 'FROM_10K',
            earnedUsd: 30,
            nextStep: null,
            allStepsDone: true,
            inReview: false,
            invitedCount: 1,
        },
    ],
    season: {
        id: 'season-1',
        name: 'Navidad',
        endDate: '2027-01-07',
        spendEndDate: '2027-02-06',
        steps: [
            { spendUsd: 100, inviterRewardUsd: 20 },
            { spendUsd: 250, inviterRewardUsd: 10 },
        ],
    },
    legacyEarnedUsd: 23.18,
    earnedSoFarUsd: 1223.18,
    earnedBeforeUsd: 93.18,
    earnedBeforeDate: NOW,
    rewardsV3Screen: true,
    legacyPendingUsd: 12.4,
    offerStopped: false,
    paybacks: [
        {
            paymentId: '00000000-0000-4000-8000-000000000301',
            paymentKind: 'QR_PAY',
            amountUsd: 2.5,
            state: 'PENDING',
            at: '2026-12-14T21:05:00.000Z',
        },
        {
            paymentId: '00000000-0000-4000-8000-000000000302',
            paymentKind: 'CARD_SPEND_AUTH',
            amountUsd: 20,
            state: 'PAID',
            at: '2026-12-12T20:15:30.000Z',
        },
    ],
}

const [SAM_FRIEND, MIA_FRIEND, TOM_FRIEND, BEN_FRIEND] = REWARDS_EXAMPLE.friends

/**
 * the default screen for the captures (round 6 X2): the $30 balance is the two Available rows in the history
 * preview ($20 + $10), the first expiry is sam's $20 on Mar 5, and mia keeps one reward held for review.
 * the contract example above stays the unit tests' data
 */
export const REWARDS_SCREEN_DEFAULT: RewardsResponse = {
    balance: {
        availableUsd: 30,
        lockedUsd: 0,
        inReviewUsd: 20,
        nextExpiry: { amountUsd: 20, expiresAt: '2027-03-05T12:00:00.000Z' },
    },
    rewards: [
        reward(1, 'IN_REVIEW', 20, MIA, {
            earnedAt: '2026-12-14T10:00:00.000Z',
            unlocksAt: '2026-12-15T10:00:00.000Z',
            expiresAt: null,
            closedAt: null,
        }),
        reward(3, 'AVAILABLE', 10, BEN, {
            earnedAt: '2026-12-08T08:00:00.000Z',
            unlocksAt: '2026-12-09T08:00:00.000Z',
            expiresAt: '2027-03-09T08:00:00.000Z',
            closedAt: null,
        }),
        reward(2, 'AVAILABLE', 20, SAM, {
            earnedAt: '2026-12-04T12:00:00.000Z',
            unlocksAt: '2026-12-05T12:00:00.000Z',
            expiresAt: '2027-03-05T12:00:00.000Z',
            closedAt: null,
        }),
        reward(5, 'SPENT', 20, BEN, {
            earnedAt: '2026-12-01T16:00:00.000Z',
            unlocksAt: '2026-12-02T16:00:00.000Z',
            expiresAt: '2027-03-02T16:00:00.000Z',
            closedAt: '2026-12-03T09:30:00.000Z',
        }),
        reward(4, 'SPENT', 20, MIA, {
            earnedAt: '2026-11-30T19:00:00.000Z',
            unlocksAt: '2026-12-01T19:00:00.000Z',
            expiresAt: '2027-03-01T19:00:00.000Z',
            closedAt: '2026-12-02T10:00:00.000Z',
        }),
    ],
    // earnedUsd as the api counts it: every state but FORFEITED
    friends: [
        { ...SAM_FRIEND, earnedUsd: 20 },
        { ...MIA_FRIEND, earnedUsd: 40 },
        TOM_FRIEND,
        { ...BEN_FRIEND, earnedUsd: 30 },
    ],
    season: REWARDS_EXAMPLE.season,
    legacyEarnedUsd: 23.18,
    earnedSoFarUsd: 113.18,
    earnedBeforeUsd: 23.18,
    earnedBeforeDate: NOW,
    rewardsV3Screen: true,
    offerStopped: false,
    paybacks: [],
}

/** one reward per history badge the 6 dec design lists: On the way, Under review, Available, Expired, Not approved */
export const REWARDS_ALL_STATES: RewardsResponse = {
    balance: {
        availableUsd: 20,
        lockedUsd: 20,
        inReviewUsd: 20,
        nextExpiry: { amountUsd: 20, expiresAt: '2027-03-05T12:00:00.000Z' },
    },
    rewards: [
        reward(1, 'IN_REVIEW', 20, MIA, {
            earnedAt: '2026-12-14T10:00:00.000Z',
            unlocksAt: '2026-12-15T10:00:00.000Z',
            expiresAt: null,
            closedAt: null,
        }),
        reward(3, 'LOCKED', 20, SAM, {
            earnedAt: '2026-12-13T09:00:00.000Z',
            unlocksAt: '2026-12-14T09:00:00.000Z',
            expiresAt: null,
            closedAt: null,
        }),
        // $5 was paid back before the refusal, so the row stays in the history with that amount
        reward(
            12,
            'FORFEITED',
            20,
            TOM,
            {
                earnedAt: '2026-12-12T10:00:00.000Z',
                unlocksAt: '2026-12-13T10:00:00.000Z',
                expiresAt: null,
                closedAt: '2026-12-13T10:00:00.000Z',
            },
            5
        ),
        reward(5, 'AVAILABLE', 20, BEN, {
            earnedAt: '2026-12-04T12:00:00.000Z',
            unlocksAt: '2026-12-05T12:00:00.000Z',
            expiresAt: '2027-03-05T12:00:00.000Z',
            closedAt: null,
        }),
        reward(11, 'EXPIRED', 10, BEN, {
            earnedAt: '2026-09-01T10:00:00.000Z',
            unlocksAt: '2026-09-02T10:00:00.000Z',
            expiresAt: '2026-12-02T10:00:00.000Z',
            closedAt: '2026-12-02T10:00:00.000Z',
        }),
    ],
    friends: [
        { ...SAM_FRIEND, earnedUsd: 20 },
        { ...MIA_FRIEND, earnedUsd: 20 },
        { ...TOM_FRIEND, earnedUsd: 0 },
        { ...BEN_FRIEND, earnedUsd: 30 },
    ],
    season: REWARDS_EXAMPLE.season,
    legacyEarnedUsd: 0,
    earnedSoFarUsd: 75,
    earnedBeforeUsd: 0,
    earnedBeforeDate: NOW,
    rewardsV3Screen: true,
    offerStopped: false,
    paybacks: [],
}

/** a new inviter: nothing earned, nobody invited, no old earnings */
export const REWARDS_NEW_INVITER: RewardsResponse = {
    balance: { availableUsd: 0, lockedUsd: 0, inReviewUsd: 0, nextExpiry: null },
    rewards: [],
    friends: [],
    season: REWARDS_EXAMPLE.season,
    legacyEarnedUsd: 0,
    earnedSoFarUsd: 0,
    earnedBeforeUsd: 0,
    earnedBeforeDate: NOW,
    rewardsV3Screen: true,
    offerStopped: false,
    paybacks: [],
}

/** one friend's first step is held for review: nothing spendable yet */
export const REWARDS_ONE_IN_REVIEW: RewardsResponse = {
    balance: { availableUsd: 0, lockedUsd: 0, inReviewUsd: 20, nextExpiry: null },
    rewards: [REWARDS_EXAMPLE.rewards[0]],
    friends: [
        {
            ...REWARDS_EXAMPLE.friends[1],
            earnedUsd: 20,
            nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0.3 },
        },
    ],
    season: REWARDS_EXAMPLE.season,
    legacyEarnedUsd: 0,
    earnedSoFarUsd: 20,
    earnedBeforeUsd: 0,
    earnedBeforeDate: NOW,
    rewardsV3Screen: true,
    offerStopped: false,
    paybacks: [],
}

/** an invited friend whose own first-spend reward just unlocked: what opens the invite prompt (TASK-25382) */
export const REWARDS_FIRST_FRIEND_REWARD: RewardsResponse = {
    balance: {
        availableUsd: 10,
        lockedUsd: 0,
        inReviewUsd: 0,
        nextExpiry: { amountUsd: 10, expiresAt: '2027-03-14T10:00:00.000Z' },
    },
    rewards: [
        {
            id: '00000000-0000-4000-8000-000000000110',
            state: 'AVAILABLE',
            amountUsd: 10,
            spentUsd: 0,
            reason: 'REFERRAL_FRIEND',
            friendId: null,
            seasonId: 'navidad-2026',
            earnedAt: '2026-12-11T10:00:00.000Z',
            unlocksAt: '2026-12-14T10:00:00.000Z',
            expiresAt: '2027-03-14T10:00:00.000Z',
            closedAt: null,
        },
    ],
    friends: [],
    season: REWARDS_EXAMPLE.season,
    legacyEarnedUsd: 0,
    earnedSoFarUsd: 10,
    earnedBeforeUsd: 0,
    earnedBeforeDate: NOW,
    rewardsV3Screen: true,
    offerStopped: false,
    paybacks: [],
}

// cutover 1 dec 2026; moved balances expire 30 days later (api LEGACY_REWARD_EXPIRY_DAYS)
const LEGACY_EXPIRES_AT = '2026-12-31T12:00:00.000Z'
const legacyLot = (
    n: number,
    reason: RewardsResponse['rewards'][number]['reason'],
    amountUsd: number
): RewardsResponse['rewards'][number] => ({
    id: `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`,
    state: 'AVAILABLE',
    amountUsd,
    spentUsd: 0,
    reason,
    friendId: null,
    seasonId: null,
    earnedAt: CUTOVER_AT,
    unlocksAt: CUTOVER_AT,
    expiresAt: LEGACY_EXPIRES_AT,
    closedAt: null,
})

/**
 * a v2 user after the cutover: the old invite balance and the june airdrop are AVAILABLE Rewards inside the
 * balance, expiring first; one v3 invite Reward next to them. the migrated user has no v2 pending left
 */
export const REWARDS_LEGACY: RewardsResponse = {
    balance: {
        availableUsd: 32.4,
        lockedUsd: 0,
        inReviewUsd: 0,
        nextExpiry: { amountUsd: 12.4, expiresAt: LEGACY_EXPIRES_AT },
    },
    rewards: [
        reward(10, 'AVAILABLE', 20, SAM, {
            earnedAt: '2026-12-08T12:00:00.000Z',
            unlocksAt: '2026-12-09T12:00:00.000Z',
            expiresAt: '2027-03-09T12:00:00.000Z',
            closedAt: null,
        }),
        legacyLot(1, 'LEGACY_REFERRAL', 8.4),
        legacyLot(2, 'LEGACY_AIRDROP', 4),
    ],
    friends: [{ ...REWARDS_EXAMPLE.friends[0], earnedUsd: 20 }],
    season: REWARDS_EXAMPLE.season,
    legacyEarnedUsd: 23.18,
    earnedSoFarUsd: 43.18,
    earnedBeforeUsd: 10.78,
    earnedBeforeDate: CUTOVER_AT,
    rewardsV3Screen: true,
    offerStopped: false,
    paybacks: [],
}

/**
 * the all-states screen for the captures, plus a refused reward nothing was paid back from (its history row
 * reads "Not approved $0.00") and a reward with $5 of its $20 spent ("Partly spent"). REWARDS_ALL_STATES
 * itself keeps one row per state
 */
export const REWARDS_ALL_STATES_REFUSED_UNSPENT: RewardsResponse = {
    ...REWARDS_ALL_STATES,
    balance: { ...REWARDS_ALL_STATES.balance, availableUsd: 35 },
    earnedSoFarUsd: 95,
    friends: REWARDS_ALL_STATES.friends.map((friend) => (friend.id === SAM ? { ...friend, earnedUsd: 40 } : friend)),
    rewards: [
        ...REWARDS_ALL_STATES.rewards,
        reward(
            15,
            'AVAILABLE',
            20,
            SAM,
            {
                earnedAt: '2026-12-09T12:00:00.000Z',
                unlocksAt: '2026-12-10T12:00:00.000Z',
                expiresAt: '2027-03-10T12:00:00.000Z',
                closedAt: null,
            },
            5
        ),
        reward(14, 'FORFEITED', 20, BEN, {
            earnedAt: '2026-12-10T10:00:00.000Z',
            unlocksAt: '2026-12-11T10:00:00.000Z',
            expiresAt: null,
            closedAt: '2026-12-11T10:00:00.000Z',
        }),
    ],
}

/**
 * ana's $20 reward paid back $12 of a card payment, then the review refused it: $8 was taken back, and the $12
 * already spent stays in "Earned so far" (Kush, 9 dec 2026)
 */
export const REWARDS_FORFEITED_PART_SPENT: RewardsResponse = {
    ...REWARDS_LEGACY,
    balance: { availableUsd: 0, lockedUsd: 0, inReviewUsd: 0, nextExpiry: null },
    rewards: [
        reward(
            13,
            'FORFEITED',
            20,
            SAM,
            {
                earnedAt: '2026-12-08T12:00:00.000Z',
                unlocksAt: '2026-12-09T12:00:00.000Z',
                expiresAt: null,
                closedAt: '2026-12-11T12:00:00.000Z',
            },
            12
        ),
    ],
    friends: [{ ...REWARDS_EXAMPLE.friends[0], handle: 'ana', earnedUsd: 0 }],
    legacyEarnedUsd: 0,
    earnedSoFarUsd: 12,
    earnedBeforeUsd: 0,
    paybacks: [
        {
            paymentId: '00000000-0000-4000-8000-000000000303',
            paymentKind: 'CARD_SPEND_AUTH',
            amountUsd: 12,
            state: 'PAID',
            at: '2026-12-10T12:00:00.000Z',
        },
    ],
}

/**
 * the default screen after Rewards paid back two payments (TASK-25308). each is the payment a receipt fixture
 * shows, so the screens agree: the qr payment of qr-receipt-rewards-pending ($2.50, Pending) and the card
 * payment of card-receipt-rewards-paid-back ($20, Completed)
 */
export const REWARDS_PAYBACKS: RewardsResponse = {
    ...REWARDS_SCREEN_DEFAULT,
    paybacks: [
        {
            paymentId: 'fixture-qr-avenia',
            paymentKind: 'QR_PAY',
            amountUsd: 2.5,
            state: 'PENDING',
            at: '2026-12-03T09:30:00.000Z',
        },
        {
            paymentId: '00000000-0000-4000-8000-000000000312',
            paymentKind: 'CARD_SPEND_AUTH',
            amountUsd: 20,
            state: 'PAID',
            at: '2026-12-02T10:00:00.000Z',
        },
    ],
}

/** an inviter whose friend sam just reached a step: the reward passed review, so it opens the invite prompt (TASK-25297) */
export const REWARDS_FRIEND_STEP: RewardsResponse = {
    balance: { availableUsd: 20, lockedUsd: 0, inReviewUsd: 0, nextExpiry: null },
    rewards: [
        reward(20, 'AVAILABLE', 20, SAM, {
            earnedAt: '2026-12-13T10:00:00.000Z',
            unlocksAt: '2026-12-14T10:00:00.000Z',
            expiresAt: '2027-03-14T10:00:00.000Z',
            closedAt: null,
        }),
    ],
    friends: [SAM_FRIEND],
    season: REWARDS_EXAMPLE.season,
    legacyEarnedUsd: 0,
    earnedSoFarUsd: 20,
    earnedBeforeUsd: 0,
    earnedBeforeDate: NOW,
    rewardsV3Screen: true,
    offerStopped: false,
    paybacks: [],
}

/** "Circle of friends" with friends who invited nobody yet: the centre and the four friends, no further dots */
export const REWARDS_CIRCLE_NO_INVITES: RewardsResponse = {
    ...REWARDS_SCREEN_DEFAULT,
    friends: REWARDS_SCREEN_DEFAULT.friends.map((f) => ({ ...f, invitedCount: 0 })),
}

/** "Circle of friends" for a busy inviter: six friends, four of whom invited people of their own; ben invited 250, drawn as 3 blank circles */
export const REWARDS_CIRCLE_BUSY: RewardsResponse = {
    ...REWARDS_SCREEN_DEFAULT,
    friends: [
        { ...REWARDS_SCREEN_DEFAULT.friends[0], invitedCount: 5 },
        { ...REWARDS_SCREEN_DEFAULT.friends[1], invitedCount: 3 },
        REWARDS_SCREEN_DEFAULT.friends[2],
        { ...REWARDS_SCREEN_DEFAULT.friends[3], invitedCount: 250 },
        { ...TOM_FRIEND, id: '00000000-0000-4000-8000-000000000205', handle: 'lea', invitedCount: 1 },
        { ...BEN_FRIEND, id: '00000000-0000-4000-8000-000000000206', handle: 'raj', earnedUsd: 0, invitedCount: 0 },
    ],
}

/** "Circle of friends" past its bound: 220 friends, so the circle draws the newest 10 and the list holds all 220 */
export const REWARDS_CIRCLE_CROWDED: RewardsResponse = {
    ...REWARDS_SCREEN_DEFAULT,
    friends: Array.from({ length: 220 }, (_, i) => ({
        ...TOM_FRIEND,
        id: `00000000-0000-4000-8000-${String(300 + i).padStart(12, '0')}`,
        handle: `friend${i + 1}`,
        invitedCount: i % 4,
    })),
}

/**
 * one user on each side of their cutover (decisions D2, D15). before: the balance not claimed yet is
 * legacyPendingUsd, outside the balance, and the history is empty. after: the same dollars are one moved lot
 * inside the balance. "Earned so far" is the same on both sides
 */
const cutoverPair = (
    earnedSoFarUsd: number,
    unclaimedUsd: number,
    reason: RewardsResponse['rewards'][number]['reason'],
    friends: RewardsResponse['friends']
): { before: RewardsResponse; after: RewardsResponse } => {
    const base = {
        friends,
        season: REWARDS_EXAMPLE.season,
        legacyEarnedUsd: earnedSoFarUsd,
        earnedSoFarUsd,
        rewardsV3Screen: true,
        offerStopped: false,
        paybacks: [],
    }
    return {
        before: {
            ...base,
            balance: { availableUsd: 0, lockedUsd: 0, inReviewUsd: 0, nextExpiry: null },
            rewards: [],
            legacyPendingUsd: unclaimedUsd,
            earnedBeforeUsd: earnedSoFarUsd,
            earnedBeforeDate: NOW,
        },
        after: {
            ...base,
            balance: {
                availableUsd: unclaimedUsd,
                lockedUsd: 0,
                inReviewUsd: 0,
                nextExpiry: { amountUsd: unclaimedUsd, expiresAt: LEGACY_EXPIRES_AT },
            },
            rewards: [legacyLot(1, reason, unclaimedUsd)],
            legacyPendingUsd: 0,
            // cents, so 275.38 - 265.97 reads 9.41
            earnedBeforeUsd: Math.round((earnedSoFarUsd - unclaimedUsd) * 100) / 100,
            earnedBeforeDate: CUTOVER_AT,
        },
    }
}

/** earned $275.38 over time, $265.97 of it not claimed at the cutover */
export const REWARDS_CUTOVER_MOST_UNCLAIMED = cutoverPair(275.38, 265.97, 'LEGACY_REFERRAL', REWARDS_EXAMPLE.friends)
/** earned $816.75 over time and claimed nearly all of it: 2 cents moved */
export const REWARDS_CUTOVER_MOST_CLAIMED = cutoverPair(816.75, 0.02, 'LEGACY_REFERRAL', REWARDS_EXAMPLE.friends)
/** only the june airdrop, never claimed, and nobody invited */
export const REWARDS_CUTOVER_AIRDROP_ONLY = cutoverPair(10, 10, 'LEGACY_AIRDROP', [])

const ANA_ID = '00000000-0000-4000-8000-000000000211'
const TOMAS_ID = '00000000-0000-4000-8000-000000000212'
const DIEGO_ID = '00000000-0000-4000-8000-000000000213'
const ELENA_ID = '00000000-0000-4000-8000-000000000214'
const CAMILA_ID = '00000000-0000-4000-8000-000000000215'
const MARIA_ID = '00000000-0000-4000-8000-000000000216'
const LIAM_ID = '00000000-0000-4000-8000-000000000217'
const SOFIA_ID = '00000000-0000-4000-8000-000000000218'
const MATEO_ID = '00000000-0000-4000-8000-000000000219'
const NICO_ID = '00000000-0000-4000-8000-000000000220'

/**
 * referrals v3 UX clarity fixture covering every approved state: $0 available + $20 locked unlocking tomorrow,
 * 1-line season row, smart-sorted friends (locked, active progress, signed up, pre-sweep, all done, and all 5
 * ineligible reasons)
 */
export const REWARDS_UX_CLARITY: RewardsResponse = {
    balance: { availableUsd: 0, lockedUsd: 20, inReviewUsd: 0, nextExpiry: null },
    rewards: [
        reward(31, 'LOCKED', 20, ANA_ID, {
            earnedAt: '2026-12-15T08:00:00.000Z',
            unlocksAt: '2026-12-16T08:00:00.000Z',
            expiresAt: null,
            closedAt: null,
        }),
        reward(32, 'SPENT', 20, CAMILA_ID, {
            earnedAt: '2026-12-03T10:00:00.000Z',
            unlocksAt: '2026-12-04T10:00:00.000Z',
            expiresAt: '2027-03-04T10:00:00.000Z',
            closedAt: '2026-12-06T12:00:00.000Z',
        }),
        reward(33, 'SPENT', 10, CAMILA_ID, {
            earnedAt: '2026-12-05T10:00:00.000Z',
            unlocksAt: '2026-12-06T10:00:00.000Z',
            expiresAt: '2027-03-06T10:00:00.000Z',
            closedAt: '2026-12-08T12:00:00.000Z',
        }),
    ],
    friends: [
        {
            id: MARIA_ID,
            handle: 'maria_b',
            avatarKey: null,
            status: 'ACTIVE',
            spendBand: 'FROM_100_TO_10K',
            earnedUsd: 0,
            nextStep: null,
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
            eligibility: 'PRE_SEASON_PASSED',
        },
        {
            id: CAMILA_ID,
            handle: 'camila_br',
            avatarKey: null,
            status: 'ACTIVE',
            spendBand: 'FROM_100_TO_10K',
            earnedUsd: 30,
            nextStep: null,
            allStepsDone: true,
            inReview: false,
            invitedCount: 1,
            eligibility: 'ALL_STEPS_DONE',
        },
        {
            id: DIEGO_ID,
            handle: 'diego_mx',
            avatarKey: null,
            status: 'SIGNED_UP',
            spendBand: 'UNDER_100',
            earnedUsd: 0,
            nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0 },
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
            eligibility: 'ELIGIBLE',
        },
        {
            id: TOMAS_ID,
            handle: 'tomas_ar',
            avatarKey: null,
            status: 'ACTIVE',
            spendBand: 'UNDER_100',
            earnedUsd: 0,
            nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0.7 },
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
            eligibility: 'ELIGIBLE',
        },
        {
            id: ANA_ID,
            handle: 'ana_b',
            avatarKey: null,
            status: 'ACTIVE',
            spendBand: 'FROM_100_TO_10K',
            earnedUsd: 20,
            nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0.4 },
            allStepsDone: false,
            inReview: false,
            invitedCount: 2,
            eligibility: 'ELIGIBLE',
        },
        {
            id: ELENA_ID,
            handle: 'elena_mx',
            avatarKey: null,
            status: 'ACTIVE',
            spendBand: 'FROM_100_TO_10K',
            earnedUsd: 0,
            nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0 },
            pendingSteps: [{ spendUsd: 100, inviterRewardUsd: 20 }],
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
            eligibility: 'ELIGIBLE',
        },
        {
            id: LIAM_ID,
            handle: 'liam_uk',
            avatarKey: null,
            status: 'ACTIVE',
            spendBand: 'FROM_100_TO_10K',
            earnedUsd: 0,
            nextStep: null,
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
            eligibility: 'UNSUPPORTED_REGION',
        },
        {
            id: SOFIA_ID,
            handle: 'sofia_ar',
            avatarKey: null,
            status: 'SIGNED_UP',
            spendBand: 'UNDER_100',
            earnedUsd: 0,
            nextStep: null,
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
            eligibility: 'PAID_FRIEND_LIMIT',
        },
        {
            id: MATEO_ID,
            handle: 'mateo_cl',
            avatarKey: null,
            status: 'SIGNED_UP',
            spendBand: 'UNDER_100',
            earnedUsd: 0,
            nextStep: null,
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
            eligibility: 'SPEND_WINDOW_CLOSED',
        },
        {
            id: NICO_ID,
            handle: 'nico_uy',
            avatarKey: null,
            status: 'SIGNED_UP',
            spendBand: 'UNDER_100',
            earnedUsd: 0,
            nextStep: null,
            allStepsDone: false,
            inReview: false,
            invitedCount: 0,
            eligibility: 'NOT_ELIGIBLE',
        },
    ],
    season: { ...REWARDS_EXAMPLE.season!, startDate: '2026-11-30' },
    legacyEarnedUsd: 0,
    earnedSoFarUsd: 50,
    earnedBeforeUsd: 0,
    earnedBeforeDate: NOW,
    rewardsV3Screen: true,
    offerStopped: false,
    paybacks: [],
}

/** invited friend at $64 / $100 spend toward their $10 back reward */
export const REWARDS_FRIEND_OFFER_PROGRESS: RewardsResponse = {
    ...REWARDS_NEW_INVITER,
    season: { ...REWARDS_EXAMPLE.season!, startDate: '2026-11-30' },
    myFriendOffer: {
        inviterHandle: 'kush',
        spentUsd: 64,
        targetUsd: 100,
        rewardUsd: 10,
        spendEndDate: '2027-02-06',
        state: 'IN_PROGRESS',
        unlocksAt: null,
    },
}

/** invited friend who crossed $100 and whose $10 reward unlocks tomorrow */
export const REWARDS_FRIEND_OFFER_LOCKED: RewardsResponse = {
    ...REWARDS_NEW_INVITER,
    season: { ...REWARDS_EXAMPLE.season!, startDate: '2026-11-30' },
    myFriendOffer: {
        inviterHandle: 'kush',
        spentUsd: 100,
        targetUsd: 100,
        rewardUsd: 10,
        spendEndDate: '2027-02-06',
        state: 'LOCKED',
        unlocksAt: '2026-12-16T09:00:00.000Z',
    },
}
